# Sahaayak AI

AI-powered navigation for government services.

Sahaayak AI helps citizens describe a government-service need in natural language, find matching records from a verified service directory, understand why those services are relevant, and continue to the official portal.

## Problem

Government services are spread across many departmental websites. Citizens often know the problem they need to solve, but not the name of the service or the correct official portal.

## Solution

Sahaayak AI combines a searchable MongoDB service catalogue with a grounded AI assistant. Retrieval happens first, so the model receives only the small set of service records relevant to the request. Recommendations are linked back to real service records and their existing official URLs.

## Key Features

- Natural-language assistant at `/ai-assistant`
- Retrieval of a bounded set of relevant services before an AI call
- Natural conversational answers with bounded session memory
- Grounded recommendations and contextual follow-up suggestions
- Server-only OpenAI Responses API integration
- Graceful grounded fallback when OpenAI is unavailable
- Existing service search, category filtering, pagination, detail pages, and official links
- Responsive React interface with verified-directory signals

## Sahaayak AI Architecture

```text
User request
  -> intent understanding
  -> lexical retrieval from MongoDB service catalogue
  -> deterministic grounding policy
  -> verified context only
  -> AI explanation with safe/fail-closed fallback
  -> explainability metadata and UI
```

The current architecture intentionally keeps MongoDB service records as the source of truth. The LLM is used for understanding and explanation, not for inventing government-service facts. This prevents a model from becoming the authority on documents, eligibility, fees, departments, or URLs.

```text
React + Vite
  | Axios through Vite /api proxy
  v
Express API
  |-- /api/categories
  |-- /api/services
  |-- /api/ai/assist
  |-- /api/bhashini/translate
  v
MongoDB via Mongoose
  |-- Category
  |-- Service
```

The assistant flow is:

```text
User message
  -> request validation and session memory
  -> lexical retrieval and ranking
  -> deterministic grounding checks
  -> VERIFIED_MATCH / CLARIFICATION_REQUIRED / INSUFFICIENT_EVIDENCE decision
  -> safe fallback or verified-context AI explanation
  -> explainability metadata in the backend and UI
```

## Retrieval and Grounding

`server/services/retrievalService.js` tokenizes the request, removes stop words, searches service name, description, keywords, eligibility, and common use cases, then ranks candidates. This phase intentionally keeps lexical retrieval because the catalogue is still small and verified, and the project does not yet add a vector database or a new retrieval system.

The deterministic grounding layer in `server/services/grounding/groundingPolicy.js` validates retrieved records before any model call. It rejects invalid service records, duplicates, weak keyword-only matches, and service suggestions that do not fit the user intent. The Aadhaar/DigiLocker regression is handled here: a user saying "I lost my Aadhaar card" is matched to the Aadhaar service, while DigiLocker remains available as a valid document-storage tool but is not treated as the answer when the user is asking about Aadhaar replacement or lost-card recovery.

The AI prompt prohibits invented schemes, requirements, documents, fees, deadlines, URLs, and procedures. The fallback is fail-closed: when the evidence is weak or the request is ambiguous or unsupported, the system returns a safe response instead of asking the model to guess.

## Why lexical retrieval and why no vector DB in this phase?

The project uses lexical retrieval because the service catalogue is already in MongoDB, small enough to score efficiently, and fully trusted as the source of truth. Vector DBs were intentionally not introduced in this phase to avoid rewiring the app, changing working deployment assumptions, or adding storage complexity before the grounding layer is stable. The goal here is safer decision-making around verified government-service records, not a larger infrastructure shift.

## Evaluation dataset

The project includes a structured evaluation set under `server/evaluation/`. It contains realistic queries across Aadhaar, PAN, passport, driving licences, birth/death certificates, income and caste certificates, pension, ration cards, scholarships, healthcare, education, welfare, employment, and other government-service categories. The dataset mixes positive, ambiguous, and unsupported prompts and uses the actual MongoDB catalogue rather than fabricated government services.

The evaluation script computes metrics from real retrieval and grounding results, including Top-1, Top-3, expected-service found rate, must-not-recommend violations, fail-closed accuracy, and clarification accuracy.

Run it with:

```bash
cd server
npm run evaluate
```

## Fail-closed behavior

Fail-closed behavior matters because a government-service assistant must never become the source of truth. If the request is unsupported, ambiguous, or only weakly matched, the assistant says it cannot verify the answer and asks the user for more detail instead of inventing a service or procedure.

## How to run the evaluation

```bash
cd server
npm run evaluate
```

The script reads `server/evaluation/queries.json`, executes the current retrieval logic against MongoDB, applies the deterministic grounding policy, and prints a short report with the metrics. It does not invent hardcoded results.

## The fixed failure case

A real historical issue was the Aadhaar-vs-DigiLocker confusion: a query like "I lost my Aadhaar card" could retrieve DigiLocker because both records share the word "Aadhaar". The new grounding policy rejects keyword-only matches when the user intent clearly points to Aadhaar recovery or replacement rather than digital document storage.

## Tech Stack

- Frontend: React 18, React Router 6, Vite 5, Axios, plain CSS
- Backend: Node.js ES modules, Express 4, Mongoose 8
- Database: MongoDB
- AI integration: official OpenAI Node SDK and Responses API

## Environment Variables

Create `server/.env` from `server/.env.example` and keep real credentials out of source control.

```env
PORT=5000
NODE_ENV=development
MONGO_URI=mongodb://127.0.0.1:27017/govservices
AI_PROVIDER=fallback
OPENAI_API_KEY=
OPENAI_MODEL=gpt-4o-mini
HF_API_KEY=
HF_MODEL=openai/gpt-oss-120b:fastest
BHASHINI_USER_ID=
BHASHINI_API_KEY=
BHASHINI_PIPELINE_ID=
CORS_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
ADMIN_WRITE_ENABLED=false
ADMIN_API_KEY=
```

Canonical backend variables are `MONGO_URI` and `HF_API_KEY`. Older names such as `MONGODB_URI` and `HF_TOKEN` are supported as compatibility aliases only when present; the canonical names take precedence. `AI_PROVIDER` accepts `openai`, `huggingface`, or `fallback`. When `AI_PROVIDER=fallback`, the server does not require an AI API key. When `ADMIN_WRITE_ENABLED=true`, `ADMIN_API_KEY` must be configured and the write routes require a valid header or bearer token.

The React app never receives server secrets. Frontend configuration uses `VITE_API_URL` (optional) and the Vite proxy for local development.

## Installation and Running

Development mode:

```bash
cd server
npm install
cp .env.example .env
# fill in MONGO_URI and the desired AI provider values
node scripts/seed.js
npm run dev
```

In another terminal:

```bash
cd citizen-portal
npm install
npm run dev
```

Frontend: `http://localhost:3000`
Backend: `http://localhost:5000`

Production deployment:

```bash
cd server
npm install --omit=dev
NODE_ENV=production PORT=5000 MONGO_URI="mongodb://..." AI_PROVIDER=fallback ADMIN_WRITE_ENABLED=true ADMIN_API_KEY="<strong secret>" npm start
```

The backend requires MongoDB before becoming ready. Health and readiness endpoints are exposed through `/api/health` and `/api/health/readiness` so deployment checks can confirm the service is ready without exposing internals. Stateful in-memory chat sessions are intentionally bounded and expire automatically; this app is not designed as a shared multi-instance chat system.

## Dataset Summary

The seed script contains 10 categories and 31 services. Existing service names, categories, and official URLs are preserved. Each seeded service also receives optional structured context:

- `eligibilitySummary`
- `requiredDocuments`
- `commonUseCases`

The context is category-aware and intentionally concise. Official links are not generated by the enrichment logic.

## API Endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Liveness and database health summary |
| GET | `/api/health/liveness` | Service availability without DB dependency |
| GET | `/api/health/readiness` | Returns 503 until MongoDB is connected |
| GET | `/api/categories` | List categories |
| GET | `/api/services` | Search, filter, and paginate services |
| GET | `/api/services/:id` | Get one populated service |
| POST | `/api/ai/assist` | Retrieve grounded services and return assistant guidance |
| POST/PUT/DELETE | `/api/services`, `/api/categories` | Administrative write endpoints behind explicit auth |

Example request:

```json
{
  "message": "I lost my Aadhaar card. What should I do?",
  "sessionId": "browser-generated-session-id"
}
```

The response contains `answer`, `recommendedServices`, `followUpSuggestions`, `followUpQuestions`, `actionPlan`, `grounded`, `provider`, and `sessionId`.

For local ranking regression checks, run `node scripts/test-retrieval.js` from the `server` directory. The script covers Aadhaar, EPF/employment, passport, scholarships, cybercrime, and ambiguous requests.
For contextual follow-up checks, run `node scripts/test-conversation.js` from the `server` directory. It covers Aadhaar documents, EPF balance, passport documents, and ambiguous requests.

## Engineering Decisions

- Reused the existing service model, API conventions, and Express service layer.
- Chose transparent ranked retrieval over a vector database for this small verified dataset.
- Kept OpenAI behind a backend boundary and mapped recommendations to retrieved IDs.
- Added bounded recent-message session memory for contextual follow-up questions.
- Added optional schema fields with defaults so existing documents remain compatible.
- Preserved the existing catalogue routes and frontend workflows.

## Limitations

- OpenAI Responses API access requires `OPENAI_API_KEY`; without it, the grounded fallback remains available.
- Retrieval is lexical and ranking-based; it is not semantic vector search.
- The service directory is informational. Citizens should confirm current requirements on the official portal.
- A running MongoDB instance is required for real service retrieval.

## Future Improvements

- Add multilingual responses and language-aware retrieval.
- Add evaluation fixtures for groundedness and recommendation precision.
- Add semantic embeddings after the catalogue and evaluation set grow.
- Add source timestamps and department metadata to service records.
- Add observability for retrieval scores and provider latency without logging sensitive user content.
