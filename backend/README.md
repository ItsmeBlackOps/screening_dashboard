Python FastAPI backend for Resume app

Run locally
- Python 3.10+
- Create a virtualenv and install deps:
  - python -m venv .venv && .venv/Scripts/activate (Windows) or source .venv/bin/activate (Unix)
  - pip install -r backend/requirements.txt
- Set environment variables (see examples below) or create a .env in repo root.
- Start server:
  - uvicorn backend.app:app --host 0.0.0.0 --port 8000

Environment
- MONGODB_URI=mongodb+srv://user:pass@cluster.mongodb.net/resume_db?retryWrites=true&w=majority
- MONGODB_DB=resume_db
- MONGODB_COLLECTION=data_candidates
- MONGODB_COLLECTION_ALT=dev_candidates
- MONGO_SERVER_SELECTION_TIMEOUT_MS=15000
- MONGO_CONNECT_TIMEOUT_MS=10000
- MONGO_SOCKET_TIMEOUT_MS=20000
- API_DB_TIMEOUT_MS=3000
- API_DB_MAX_TIME_MS=3000
- USE_ATLAS_SEARCH=false
- ATLAS_SEARCH_INDEX=default

Endpoints
- GET /health
- GET /api/main-candidates
- GET /api/dev-candidates
- POST /api/update-candidate { id, status, feedback, collection? }
- POST /api/scorecard-save { id, collection, scorecard?, ratings?, ratings_summary? }

Frontend integration
- Set NEXT_PUBLIC_API_BASE to http://127.0.0.1:8000 (or your server URL) to have the frontend use this backend.
