import os
import logging
from typing import Any, Dict, List

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from bson import ObjectId
from pymongo import MongoClient
from pymongo.errors import PyMongoError

try:
    from dotenv import load_dotenv
    load_dotenv()
except Exception:
    pass

logger = logging.getLogger("uvicorn.error")

MONGODB_URI = os.getenv("MONGODB_URI", "")
MONGODB_DB = os.getenv("MONGODB_DB", "resume_db")
COLL_PRIMARY = os.getenv("MONGODB_COLLECTION", "data_candidates")
COLL_SECONDARY = os.getenv("MONGODB_COLLECTION_ALT", "dev_candidates")

SERVER_SELECTION_TIMEOUT_MS = int(os.getenv("MONGO_SERVER_SELECTION_TIMEOUT_MS", "15000"))
CONNECT_TIMEOUT_MS = int(os.getenv("MONGO_CONNECT_TIMEOUT_MS", "10000"))
SOCKET_TIMEOUT_MS = int(os.getenv("MONGO_SOCKET_TIMEOUT_MS", "20000"))

API_DB_TIMEOUT_MS = int(os.getenv("API_DB_TIMEOUT_MS", "3000"))
API_DB_MAX_TIME_MS = int(os.getenv("API_DB_MAX_TIME_MS", str(API_DB_TIMEOUT_MS)))

USE_ATLAS_SEARCH = os.getenv("USE_ATLAS_SEARCH", "false").lower() == "true"
ATLAS_SEARCH_INDEX = os.getenv("ATLAS_SEARCH_INDEX", "default")

if not MONGODB_URI:
    logger.warning("MONGODB_URI not set; backend will not be able to query DB")

client = MongoClient(
    MONGODB_URI,
    serverSelectionTimeoutMS=SERVER_SELECTION_TIMEOUT_MS,
    connectTimeoutMS=CONNECT_TIMEOUT_MS,
    socketTimeoutMS=SOCKET_TIMEOUT_MS,
    maxPoolSize=5,
)
db = client[MONGODB_DB]


def to_row(r: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": str(r.get("_id", "")),
        "name": r.get("name", ""),
        "email": r.get("email", ""),
        "phone": r.get("phone", ""),
        "skills": [str(s) for s in (r.get("skills") or []) if s is not None],
        "total_months_experience": r.get("total_months_experience", r.get("total_months", 0)) or 0,
        "resume_url": r.get("resume_url", ""),
        "status": r.get("status", "not called"),
        "feedback": r.get("feedback", ""),
    }


class UpdateBody(BaseModel):
    id: str
    status: str = "not called"
    feedback: str = ""
    collection: str | None = None


class SaveScorecardBody(BaseModel):
    id: str
    collection: str
    scorecard: Dict[str, Any] | None = None
    ratings: Dict[str, Any] | None = None
    ratings_summary: Dict[str, Any] | None = None


app = FastAPI(title="Resume Backend", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health() -> Dict[str, Any]:
    try:
        client.admin.command("ping")
        mongo = "ok"
    except Exception as e:
        logger.warning(f"Health ping failed: {e}")
        mongo = "error"
    return {"status": "ok", "mongo": mongo}


def build_pipeline() -> List[Dict[str, Any]]:
    if USE_ATLAS_SEARCH:
        return [
            {
                "$search": {
                    "index": ATLAS_SEARCH_INDEX,
                    "compound": {
                        "filter": [
                            {"range": {"path": "total_months_experience", "gte": 1, "lte": 8}},
                        ]
                    },
                }
            },
            {"$match": {"skills.17": {"$exists": True}}},
            {
                "$project": {
                    "name": 1,
                    "email": 1,
                    "phone": 1,
                    "skills": 1,
                    "total_months_experience": 1,
                    "total_months": 1,
                    "resume_url": 1,
                    "status": 1,
                    "feedback": 1,
                }
            },
        ]
    return [
        {
            "$match": {
                "total_months_experience": {"$gte": 1, "$lte": 8},
                "skills.17": {"$exists": True},
            }
        }
    ]


def agg_rows(collection_name: str, limit: int = 500) -> List[Dict[str, Any]]:
    try:
        pipeline = build_pipeline()
        cursor = (
            db[collection_name]
            .aggregate(pipeline, allowDiskUse=True, maxTimeMS=min(API_DB_MAX_TIME_MS, 60000))
        )
        out: List[Dict[str, Any]] = []
        for i, doc in enumerate(cursor):
            if i >= limit:
                break
            out.append(to_row(doc))
        return out
    except PyMongoError as e:
        logger.error(f"Aggregate failed for {collection_name}: {e}")
        return []


@app.get("/api/main-candidates")
def main_candidates() -> Dict[str, Any]:
    return {"rows": agg_rows(COLL_PRIMARY)}


@app.get("/api/dev-candidates")
def dev_candidates() -> Dict[str, Any]:
    return {"rows": agg_rows(COLL_SECONDARY)}


@app.post("/api/update-candidate")
def update_candidate(body: UpdateBody) -> Dict[str, Any]:
    col = body.collection or COLL_PRIMARY
    # accept either ObjectId-like or string ids
    _id: Any
    try:
        _id = ObjectId(body.id)
    except Exception:
        _id = body.id
    try:
        db[col].update_one({"_id": _id}, {"$set": {"status": body.status, "feedback": body.feedback}}, upsert=False)
        return {"ok": True}
    except PyMongoError as e:
        logger.error(f"Update failed: {e}")
        raise HTTPException(status_code=500, detail="Update failed")


@app.post("/api/scorecard-save")
def scorecard_save(body: SaveScorecardBody) -> Dict[str, Any]:
    # accept either ObjectId-like or string ids
    _id: Any
    try:
        _id = ObjectId(body.id)
    except Exception:
        _id = body.id
    doc = {
        "scorecard": body.scorecard or {},
        "ratings": body.ratings or {},
        "ratings_summary": body.ratings_summary or None,
        "scorecard_updated_at": __import__("datetime").datetime.utcnow().isoformat() + "Z",
    }
    try:
        db[body.collection].update_one({"_id": _id}, {"$set": doc}, upsert=False)
        return {"ok": True}
    except PyMongoError as e:
        logger.error(f"Scorecard save failed: {e}")
        raise HTTPException(status_code=500, detail="save failed")


# Entry: `uvicorn backend.app:app --host 0.0.0.0 --port 8000`
