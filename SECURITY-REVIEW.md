# Security Review

## Scope and Methodology

This focused, read-only review examined the Bhashini callback client and its tests, plus the database seed script and its tests:

- `server/scripts/i18n/bhashiniClient.js`
- `server/tests/bhashiniClient.test.js`
- `server/scripts/seed.js`
- `server/tests/seed.test.js`

The review checked the callback URL and authentication-header handling, the order and safeguards around database deletion, and whether tests exercise the relevant success and failure cases. It was a source-and-test review, not a broader project audit or penetration test.

## Implemented Safeguards

### Bhashini Callback Security

- **HTTPS enforcement:** The callback URL must use HTTPS.
- **Exact hostname allowlist:** A dedicated `BHASHINI_CALLBACK_HOSTS` setting is required. The callback hostname must exactly match a configured hostname; wildcards and malformed entries are rejected. The CORS origin list is not used for this purpose.
- **Redirect rejection:** Both configuration and inference requests use `redirect: "error"`.
- **Dynamic authentication header validation:** A returned header name must be a valid HTTP token and cannot be a reserved header. Invalid names or values are rejected before the inference request.

### Database Seeding Safety

- **Both collections checked first:** The script checks the Service and Category collection counts before either collection is deleted.
- **Existing data protected by default:** If either collection contains records, the script aborts before deletion unless explicitly forced.
- **Explicit replacement:** Destructive replacement requires the exact `--force` command-line argument. Empty databases continue through the existing seed flow normally.

## Verification

The complete backend test suite passed: **117 passed, 0 failed, 0 skipped**.

The seed safety tests use mocked models and do not connect to MongoDB. The real database was not accessed as part of this verification.

## Follow-up Test Improvements

The follow-up review found **no vulnerabilities in the reviewed checks** and identified six low-severity test-coverage gaps. These are future test improvements, not confirmed vulnerabilities:

1. **Bhashini allowlist and callback edge cases:** Test a mixed allowlist containing a valid hostname and a malformed entry, and test a missing callback URL. Both should fail closed.
2. **Optional and unsafe authentication headers:** Test successful translation when `inferenceApiKey` is absent, case-insensitive reserved header names, and additional control characters in header values.
3. **Redirect status coverage:** Test 301, 303, 307, and 308 redirects for both configuration and inference requests, in addition to the existing 302 coverage.
4. **Both seed collections populated:** Test that when both collections contain records, both are checked and neither is deleted without `--force`.
5. **Collection-count failure:** Test that if either count check rejects, neither collection is deleted.
6. **Lookalike force arguments:** Test that arguments such as `--force=true`, `--FORCE`, or `--forceful` do not enable replacement.
