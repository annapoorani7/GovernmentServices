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
BHASHINI_CALLBACK_HOSTS=
CORS_ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
ADMIN_WRITE_ENABLED=false
ADMIN_API_KEY=
```

Canonical backend variables are `MONGO_URI` and `HF_API_KEY`. Older names such as `MONGODB_URI` and `HF_TOKEN` are supported as compatibility aliases only when present; the canonical names take precedence. `AI_PROVIDER` accepts `openai`, `huggingface`, or `fallback`. When `AI_PROVIDER=fallback`, the server does not require an AI API key. When `ADMIN_WRITE_ENABLED=true`, `ADMIN_API_KEY` must be configured and the write routes require a valid header or bearer token.

The React app never receives server secrets. Frontend configuration uses `VITE_API_URL` (optional) and the Vite proxy for local development.

`BHASHINI_CALLBACK_HOSTS` is a comma-separated allowlist of exact HTTPS callback hostnames confirmed by the Bhashini provider for your pipeline. Configure only hostnames the provider has confirmed; do not include schemes, ports, paths, or wildcards. The callback hostname is returned dynamically by the Bhashini pipeline configuration.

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

The seed command works normally with empty collections. If either the `Service` or `Category` collection already contains records, seeding stops before deleting anything. Use `node scripts/seed.js --force` only when you explicitly intend to replace existing services and categories; back up the database first.

In another terminal:

```bash
cd citizen-portal
npm install
npm run dev
```

Frontend: `http://localhost:3000`
Backend: `http://localhost:5000`

The Vite development server listens on port `3000` and proxies `/api` to `http://127.0.0.1:5000`. The backend defaults to port `5000` (`PORT` can override it). `CORS_ALLOWED_ORIGINS` is a comma-separated list of exact frontend origins; for local development, use `http://localhost:3000,http://127.0.0.1:3000`. For a frontend hosted on a different origin, configure that exact origin. The Vite proxy applies only to local development.

Backend production start example (not a complete deployment recipe):

```bash
cd server
npm install --omit=dev
NODE_ENV=production PORT=5000 MONGO_URI="mongodb://..." AI_PROVIDER=fallback ADMIN_WRITE_ENABLED=true ADMIN_API_KEY="<strong secret>" npm start
```

This example documents how to start the backend only. A complete production deployment also requires building and hosting the frontend with a correct `VITE_API_URL` or a hosting-level `/api` route to the backend. Production deployment of the full application is not claimed as verified here.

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

## Automated Testing

Run the backend test suite from the repository root:

```bash
cd server
node --test
```

Verified result: **117 passed, 0 failed**. The frontend production build can be checked with:

```bash
cd citizen-portal
npm run build
```

## Code0 Development Experience

Code0 assisted with focused investigation, implementation, and review. I set the requested scope and acceptance criteria, reviewed the changes, and independently checked the outcomes described below; Code0 did not make these decisions on my behalf.

### Eligibility recommendation improvements

- **Code0 contribution:** Traced the quiz-to-services flow and helped implement need-to-category recommendations, separate requests for multi-category needs, result deduplication, and an eight-service cap. Demographic tags are not sent as broad search terms.
- **My verification:** I tested the Eligibility page locally and ran the frontend production build.
- **Outcome:** Recommendations use the selected need's mapped service categories while preserving the official eligibility disclaimer.

### Life Events request handling

- **Code0 contribution:** Added explicit loading, success, empty, request-error, and unexpected-response states, retry controls, and protection against stale responses from earlier event selections.
- **My verification:** I tested all eight Life Events locally and ran the frontend production build.
- **Outcome:** Genuine empty results are distinct from request and response errors; late requests cannot replace the selected event's results.

### Bhashini callback and authentication security

- **Code0 contribution:** Helped add HTTPS enforcement, an exact provider-confirmed hostname allowlist, redirect rejection, and validation of dynamically returned authentication headers.
- **My verification:** I reviewed the focused changes and ran the Bhashini client tests (25 passed).
- **Outcome:** Unapproved callback hosts and unsafe authentication headers are rejected before inference requests.

### Database seed safety

- **Code0 contribution:** Helped add checks for both `Service` and `Category` collections before deletion and require explicit `--force` for replacing existing records.
- **My verification:** I ran the focused seed tests (5 passed). These tests use mocked models; the real database was not accessed.
- **Outcome:** Empty databases can be seeded normally, while existing data is protected by default.

### Automated testing and security review

- **Code0 contribution:** Helped add focused Bhashini and seed tests and prepare a scoped security review of those safeguards.
- **My verification:** I ran the full backend suite using `node --test` (117 passed, 0 failed) and reviewed the focused findings.
- **Outcome:** No vulnerabilities were found in the reviewed checks. The review identified six low-severity test-coverage opportunities, which are future test improvements, not confirmed vulnerabilities.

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

## Screenshots and Demo

### Screenshots

![Am I Eligible?](screenshots/Am%20I%20Eligible.png)

![Ask Sahaayak AI](screenshots/Ask%20Sahaayak%20AI.png)

![Home](screenshots/Home.png)

![Life Events](screenshots/Life%20Events.png)

![Scam Shield](screenshots/Scam%20Shield.png)

![Services Catalog](screenshots/Services%20Catalog.png)

### Demo

- **Demo:** Pending — no verified public demo link is currently included.
