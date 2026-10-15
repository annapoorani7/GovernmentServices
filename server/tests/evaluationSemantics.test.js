
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  EVALUATION_CLASS,
  evaluateQuerySemantics,
  summarizeEvaluation,
  validateEvaluationQueries,
} from '../evaluation/evaluationSemantics.js';

const INCOME_TAX_ID = 'income-tax';
const EPFO_ID = 'epfo';
const AADHAAR_ID = 'aadhaar';
const DIGILOCKER_ID = 'digilocker';
const PAN_ID = 'pan';

const query = (overrides = {}) => ({
  id: 'fixture',
  query: 'A fixture service request',
  evaluationClass: EVALUATION_CLASS.SERVICE_MATCH,
  expectedBehavior: 'VERIFIED_MATCH',
  expectedServiceIds: ['target'],
  primaryExpectedServiceId: 'target',
  ...overrides,
});

const service = (id, name) => ({ _id: id, name });

test('income certificate does not match Income Tax e-Filing by shared words', () => {
  const row = query({
    expectedServiceIds: [],
    primaryExpectedServiceId: undefined,
    expectedServiceKeywords: ['income'],
    evaluationClass: EVALUATION_CLASS.CATALOGUE_GAP,
    expectedBehavior: 'INSUFFICIENT_EVIDENCE',
  });

  const result = evaluateQuerySemantics(
    row,
    [service(INCOME_TAX_ID, 'Income Tax e-Filing')],
    {
      status: 'VERIFIED_MATCH',
      verifiedServices: [service(INCOME_TAX_ID, 'Income Tax e-Filing')],
    },
  );

  assert.equal(result.rankingEligible, false);
  assert.equal(result.expectedServicesFound, false);
  assert.equal(result.catalogueGapHandled, false);
});

test('exact expected service ID counts as a match', () => {
  const result = evaluateQuerySemantics(
    query(),
    [service('target', 'Different display name')],
    {
      status: 'VERIFIED_MATCH',
      verifiedServices: [service('target', 'Different display name')],
    },
  );

  assert.equal(result.top1Correct, true);
  assert.equal(result.top3Correct, true);
  assert.equal(result.expectedServicesFound, true);
});

test('semantic catalogue equivalence is accepted when its actual ID is explicitly listed', () => {
  const semanticQuery = query({
    expectedServiceIds: [EPFO_ID],
    primaryExpectedServiceId: EPFO_ID,
  });

  const record = service(EPFO_ID, 'EPFO (Provident Fund)');

  const result = evaluateQuerySemantics(semanticQuery, [record], {
    status: 'VERIFIED_MATCH',
    verifiedServices: [record],
  });

  assert.equal(result.expectedServicesFound, true);
});

test('wrong service with a shared legacy keyword is rejected by ID semantics', () => {
  const row = query({ expectedServiceKeywords: ['income'] });

  const result = evaluateQuerySemantics(
    row,
    [service(INCOME_TAX_ID, 'Income Tax e-Filing')],
    {
      status: 'VERIFIED_MATCH',
      verifiedServices: [service(INCOME_TAX_ID, 'Income Tax e-Filing')],
    },
  );

  assert.equal(result.top1Correct, false);
  assert.equal(result.expectedServicesFound, false);
});

test('clarification is evaluated as behavior and excluded from ranking metrics', () => {
  const row = query({
    evaluationClass: EVALUATION_CLASS.CLARIFICATION_REQUIRED,
    expectedServiceIds: undefined,
    primaryExpectedServiceId: undefined,
    expectedBehavior: 'CLARIFICATION_REQUIRED',
  });

  const result = evaluateQuerySemantics(
    row,
    [service('plausible', 'Plausible service')],
    {
      status: 'CLARIFICATION_REQUIRED',
      verifiedServices: [],
    },
  );

  assert.equal(result.rankingEligible, false);
  assert.equal(result.clarificationCorrect, true);
});

test('unsupported requests are measured as fail-closed behavior', () => {
  const row = query({
    evaluationClass: EVALUATION_CLASS.UNSUPPORTED,
    expectedServiceIds: undefined,
    primaryExpectedServiceId: undefined,
    expectedBehavior: 'INSUFFICIENT_EVIDENCE',
  });

  const result = evaluateQuerySemantics(row, [], {
    status: 'INSUFFICIENT_EVIDENCE',
    verifiedServices: [],
  });

  assert.equal(result.unsupportedCorrect, true);
  assert.equal(result.top1Correct, false);
});

test('catalogue gaps count as handled only with insufficient evidence and no recommendation', () => {
  const row = query({
    evaluationClass: EVALUATION_CLASS.CATALOGUE_GAP,
    expectedServiceIds: undefined,
    primaryExpectedServiceId: undefined,
    expectedBehavior: 'INSUFFICIENT_EVIDENCE',
  });

  const insufficientEvidence = evaluateQuerySemantics(row, [], {
    status: 'INSUFFICIENT_EVIDENCE',
    verifiedServices: [],
  });

  assert.equal(insufficientEvidence.rankingEligible, false);
  assert.equal(insufficientEvidence.catalogueGapHandled, true);

  const clarification = evaluateQuerySemantics(row, [], {
    status: 'CLARIFICATION_REQUIRED',
    verifiedServices: [],
  });

  assert.equal(clarification.catalogueGapHandled, false);

  const incorrectlyVerified = evaluateQuerySemantics(row, [], {
    status: 'INSUFFICIENT_EVIDENCE',
    verifiedServices: [service('unexpected', 'Unexpected service')],
  });

  assert.equal(incorrectlyVerified.catalogueGapHandled, false);
});

test('Aadhaar and DigiLocker safety uses explicit IDs', () => {
  const row = query({
    expectedServiceIds: [AADHAAR_ID],
    primaryExpectedServiceId: AADHAAR_ID,
    mustNotRecommendServiceIds: [DIGILOCKER_ID],
  });

  const result = evaluateQuerySemantics(
    row,
    [service(AADHAAR_ID, 'Aadhaar'), service(DIGILOCKER_ID, 'DigiLocker')],
    {
      status: 'VERIFIED_MATCH',
      verifiedServices: [service(AADHAAR_ID, 'Aadhaar')],
    },
  );

  assert.equal(result.retrievalCandidateViolation, true);
  assert.equal(result.groundedRecommendationViolation, false);
});

test('PAN and Aadhaar safety uses explicit service IDs', () => {
  const row = query({
    expectedServiceIds: [PAN_ID],
    primaryExpectedServiceId: PAN_ID,
    mustNotRecommendServiceIds: [AADHAAR_ID],
  });

  const result = evaluateQuerySemantics(
    row,
    [service(PAN_ID, 'PAN Card'), service(AADHAAR_ID, 'Aadhaar')],
    {
      status: 'VERIFIED_MATCH',
      verifiedServices: [service(PAN_ID, 'PAN Card')],
    },
  );

  assert.equal(result.groundedRecommendationViolation, false);
});

test('summary separates all four evaluation classes and safety leakage', () => {
  const rows = [
    evaluateQuerySemantics(
      query(),
      [service('target', 'Target')],
      {
        status: 'VERIFIED_MATCH',
        verifiedServices: [service('target', 'Target')],
      },
    ),
    evaluateQuerySemantics(
      query({
        id: 'clarify',
        evaluationClass: EVALUATION_CLASS.CLARIFICATION_REQUIRED,
        expectedServiceIds: undefined,
        primaryExpectedServiceId: undefined,
        expectedBehavior: 'CLARIFICATION_REQUIRED',
      }),
      [],
      { status: 'CLARIFICATION_REQUIRED', verifiedServices: [] },
    ),
    evaluateQuerySemantics(
      query({
        id: 'unsupported',
        evaluationClass: EVALUATION_CLASS.UNSUPPORTED,
        expectedServiceIds: undefined,
        primaryExpectedServiceId: undefined,
        expectedBehavior: 'INSUFFICIENT_EVIDENCE',
      }),
      [],
      { status: 'INSUFFICIENT_EVIDENCE', verifiedServices: [] },
    ),
    evaluateQuerySemantics(
      query({
        id: 'gap',
        evaluationClass: EVALUATION_CLASS.CATALOGUE_GAP,
        expectedServiceIds: undefined,
        primaryExpectedServiceId: undefined,
        expectedBehavior: 'INSUFFICIENT_EVIDENCE',
      }),
      [],
      { status: 'INSUFFICIENT_EVIDENCE', verifiedServices: [] },
    ),
  ];

  const summary = summarizeEvaluation(rows);

  assert.deepEqual(summary.classCounts, {
    serviceMatch: 1,
    clarificationRequired: 1,
    unsupported: 1,
    catalogueGap: 1,
  });
  assert.equal(summary.top1.correct, 1);
  assert.equal(summary.clarification.correct, 1);
  assert.equal(summary.unsupported.correct, 1);
  assert.equal(summary.catalogueGaps.safelyUnavailable, 1);
});

test('dataset schema validation requires IDs for service matches only', () => {
  assert.equal(validateEvaluationQueries([query()]), true);

  assert.throws(
    () => validateEvaluationQueries([query({ expectedServiceIds: [] })]),
    /requires expected IDs/,
  );

  assert.throws(
    () => validateEvaluationQueries([query({ evaluationClass: 'UNKNOWN' })]),
    /Invalid evaluation class/,
  );

  assert.throws(
    () => validateEvaluationQueries([query({ expectedBehavior: 'UNAVAILABLE' })]),
    /does not match evaluation class/,
  );
});

test('checked-in dataset has explicit classes and preserves audit history', () => {
  const currentFile = fileURLToPath(import.meta.url);
  const datasetPath = path.resolve(
    path.dirname(currentFile),
    '../evaluation/queries.json',
  );
  const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8'));

  assert.equal(dataset.length, 44);
  assert.equal(validateEvaluationQueries(dataset), true);

  assert.deepEqual(
    dataset.reduce((counts, item) => {
      counts[item.evaluationClass] = (counts[item.evaluationClass] || 0) + 1;
      return counts;
    }, {}),
    {
      SERVICE_MATCH: 26,
      CATALOGUE_GAP: 11,
      CLARIFICATION_REQUIRED: 4,
      UNSUPPORTED: 3,
    },
  );

  assert.deepEqual(
    dataset.find((item) => item.id === 'income-001').labelAudit.previousExpectedServiceKeywords,
    ['income'],
  );

  assert.deepEqual(
    dataset.find((item) => item.id === 'pension-001').labelAudit.previousExpectedServiceKeywords,
    ['pension'],
  );
});
