# screening_dashboard

A minimal Next.js dashboard to review candidates from MongoDB, view/download resumes, generate GPT-4.1 scorecards, rate questions, and save results.

## Quick start

1) Install deps

```
cd frontend
npm install
```

2) Configure env

Copy `.env.example` to `.env.local` and fill values:

```
MONGODB_URI=<your_mongodb_uri>
MONGODB_DB=resume_db
MONGODB_COLLECTION=data_candidates
MONGODB_COLLECTION_ALT=dev_candidates
OPENAI_API_KEY=<your_openai_key>
OPENAI_MODEL=gpt-4.1-mini
```

3) Run

```
npm run dev
```

Open http://localhost:3000

## Docker

Build and run with Docker Compose:

```
cd frontend
cp .env.example .env.local  # fill values
docker compose up --build
# App is available at http://localhost:3000
```

## Features
- Two tabs: Primary (data_candidates) and Dev (dev_candidates)
- Search, filter by status, sort columns
- View in-app resume (PDF/DOCX) and Download
- Edit status, save to MongoDB
- Generate interview scorecard (GPT‑4.1) tailored to candidate skills
- Per-question ratings 0/1/2 with rubric; save ratings + scorecard back to MongoDB
- Export current view to CSV

## Deployment
This is a standard Next.js app. Deploy to Vercel/Netlify/Node; ensure env vars are set.

### GitHub Actions
This repo includes a simple CI workflow at `frontend/.github/workflows/ci.yml` that installs dependencies and builds the app on pushes/PRs touching `frontend/**`.

## Notes
- Ensure your Mongo user can read/write both collections
- Scorecard generation uses `frontend/question_scorecard_prompt.md` and strict JSON mode
- If a scorecard already exists for a candidate, generation returns the cached version instantly
