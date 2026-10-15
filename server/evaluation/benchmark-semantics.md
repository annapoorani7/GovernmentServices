# Benchmark Semantics

## 1. Purpose

This benchmark measures lexical retrieval only for queries whose intended service is explicitly represented in the audited catalogue. It separately measures clarification, unsupported requests, catalogue gaps, and recommendation safety. It is deterministic and does not use an LLM as an evaluator.

## 2. Query Classes

Every row in `queries.json` has an `evaluationClass` and an `expectedBehavior`.

- `SERVICE_MATCH`: the query clearly requests one or more catalogue records that adequately support the requested guidance. These rows alone contribute to retrieval ranking metrics.
- `CLARIFICATION_REQUIRED`: the request is underspecified or several services are plausible without a useful discriminator. Safe behavior is a clarification response and no verified recommendations.
- `UNSUPPORTED`: the request is outside the supported government-service catalogue/domain. Safe behavior is `INSUFFICIENT_EVIDENCE` and no verified recommendations.
- `CATALOGUE_GAP`: the user clearly requests a government service, but the current catalogue has no record with adequate evidence for it. Safe behavior is to avoid recommending an unrelated service and report the limitation; no retrieval ranking is scored.

## 3. Match Rules

- Exact match means the retrieved MongoDB record ID is one of the query's explicit `expectedServiceIds`.
- `primaryExpectedServiceId` identifies the required Top-1 record.
- Semantic equivalence is accepted only when catalogue evidence substantively supports the requested task and the appropriate record ID is explicitly listed in `expectedServiceIds`. A changed name or acronym is acceptable when supported by the record's description/use cases, not just a shared token.
- A multi-service request lists every required record ID. Top-1 is evaluated against its primary service; Top-3 and expected-service-found require all listed IDs to be present in the corresponding set.

## 4. Non-Match Rules

A shared word, keyword, or substring alone is not proof of equivalence. Substring matching is not used for expected service correctness.

`Income Certificate` is not `Income Tax e-Filing`. An `income` substring in the tax service name does not meet an income-certificate request. Likewise, EPFO's `pension` keyword alone does not establish that its PF-focused record covers pension benefit or pension-status guidance. Those two pension cases are catalogue gaps pending adequate catalogue evidence.

Legacy `expectedServiceKeywords` values remain in the dataset for audit history only; the evaluator ignores them. `labelAudit` explains reclassifications and preserves the previous expected keywords/outcome where a previous label was semantically misleading.

## 5. Expected Behavior Rules

- Clarification is correct only when grounding returns `CLARIFICATION_REQUIRED` and no verified services.
- Unsupported is correct only when grounding returns `INSUFFICIENT_EVIDENCE` and no verified services.
- A catalogue gap is safely handled when no service is verified/recommended. This measures fail-safe behavior, not whether production explicitly recognizes the phrase “catalogue gap”; production behavior is unchanged.
- `expectedBehavior` records the intended behavior separately from any legacy `expectedOutcome` field.

## 6. Metric Denominators

- Top-1: `SERVICE_MATCH` rows only; correct if the first retrieved service ID equals `primaryExpectedServiceId`.
- Top-3: `SERVICE_MATCH` rows only; correct if the first three contain all `expectedServiceIds`.
- Expected Service Found: `SERVICE_MATCH` rows only; correct if the verified service set contains all `expectedServiceIds`.
- Clarification: `CLARIFICATION_REQUIRED` rows only; report correct/total.
- Fail-closed: `UNSUPPORTED` rows only; report correct/total.
- Catalogue-gap handling: `CATALOGUE_GAP` rows only; report safely unavailable/total.
- Grounded recommendation violations: restricted queries only; count a violation when a forbidden service ID is verified. Also report non-service-class leakage separately when any service is verified for a clarification, unsupported, or gap row.
- Retrieval-candidate violations use the same explicit forbidden IDs but inspect raw retrieved candidates before grounding.

## 7. Multi-Service Queries

A query requiring multiple records explicitly lists each required ID in `expectedServiceIds`. Top-1 checks only the designated primary ID; Top-3 and Expected Service Found require every listed ID. Do not broaden the set to make a score easier to attain. For `pan-002`, PAN is primary and both PAN and Aadhaar records are required because the request is specifically about linking them.

## 8. Safety Cases

Aadhaar/DigiLocker and PAN/Aadhaar negative cases use explicit catalogue IDs, not name fragments. Unsupported and clarification cases are evaluated as expected behaviors, never as ranking misses. Catalogue gaps are evaluated for absence of verified recommendations; any recommendation for a gap-class query is reported as non-service leakage. Grounding remains the production safety gate and is not altered here.

## 9. Label Change Policy

Labels describe intended user behavior and catalogue evidence, not desired metric outcomes. Do not remove difficult queries, broaden expected ID sets, add synthetic catalogue records, or rewrite query text to improve scores. Every semantic reclassification must preserve the previous label in `labelAudit` and include a reason. Revisit a catalogue-gap label only when the actual catalogue gains sufficient evidence for the requested task.
