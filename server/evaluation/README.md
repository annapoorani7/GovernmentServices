# Sahaayak Evaluation Dataset

This directory contains a lightweight evaluation set to test the retrieval and grounding flow against the real MongoDB service catalogue.

## Files

- `queries.json` — structured evaluation queries
- `runEvaluation.js` — executes retrieval + grounding and prints report metrics
- `evaluationSemantics.js` — deterministic ID-based matching, class metrics, and dataset validation
- `benchmark-semantics.md` — query class and metric contract
- `catalogue-audit.md` — live catalogue inventory and query-by-query evidence

## How it works

Each query has an explicit `evaluationClass`, `expectedBehavior`, and, for service matches, catalogue `expectedServiceIds`. The runner validates referenced IDs against MongoDB and evaluates retrieval plus deterministic grounding. The script reports separately:

- Top-1, Top-3, and verified expected-service-found over `SERVICE_MATCH` only
- Correct clarification behavior over `CLARIFICATION_REQUIRED`
- Correct fail-closed behavior over `UNSUPPORTED`
- Safely unavailable handling over `CATALOGUE_GAP`
- Candidate and grounded negative-recommendation violations by explicit service ID
- Leakage of verified recommendations for non-service classes

Legacy `expectedServiceKeywords` and `expectedOutcome` fields are retained as audit history only. They are not used for expected-service matching. Substring matching is intentionally not used; see [benchmark-semantics.md](benchmark-semantics.md).

## Running the evaluation

```bash
cd server
npm run evaluate
```

The script requires a working MongoDB connection configured via `MONGO_URI` or the default local database. It does not fabricate results or hardcode metrics.
