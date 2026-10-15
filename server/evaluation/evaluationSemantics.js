export const EVALUATION_CLASS = Object.freeze({
  SERVICE_MATCH: "SERVICE_MATCH",
  CLARIFICATION_REQUIRED: "CLARIFICATION_REQUIRED",
  UNSUPPORTED: "UNSUPPORTED",
  CATALOGUE_GAP: "CATALOGUE_GAP",
});

export const serviceIdOf = (service = {}) =>
  service._id?.toString?.() || service.id?.toString?.() || "";

const idsOf = (services = []) => new Set(services.map(serviceIdOf).filter(Boolean));
const countMatchingIds = (services, expectedIds = []) => {
  const present = idsOf(services);
  return expectedIds.filter((id) => present.has(String(id))).length;
};

export const evaluateQuerySemantics = (query, retrieved = [], grounding = {}) => {
  const evaluationClass = query.evaluationClass;
  const expectedIds = (query.expectedServiceIds || []).map(String);
  const verified = grounding.verifiedServices || [];
  const retrievedIds = idsOf(retrieved);
  const verifiedIds = idsOf(verified);
  const topIds = retrieved.slice(0, 3).map(serviceIdOf);
  const primaryId = String(query.primaryExpectedServiceId || expectedIds[0] || "");
  const forbiddenIds = (query.mustNotRecommendServiceIds || []).map(String);
  const candidateViolation = forbiddenIds.some((id) => retrievedIds.has(id));
  const groundedViolation = forbiddenIds.some((id) => verifiedIds.has(id));

  const rankingEligible = evaluationClass === EVALUATION_CLASS.SERVICE_MATCH;
  const top1Correct = rankingEligible && topIds[0] === primaryId;
  const top3Correct = rankingEligible && expectedIds.every((id) => topIds.includes(id));
  const expectedServicesFound = rankingEligible && expectedIds.every((id) => verifiedIds.has(id));
  const noRecommendation = verified.length === 0 && grounding.status !== "VERIFIED_MATCH";

  return {
    id: query.id,
    evaluationClass,
    retrievedServiceIds: [...retrievedIds],
    verifiedServiceIds: [...verifiedIds],
    rankingEligible,
    top1Correct,
    top3Correct,
    expectedServicesFound,
    clarificationCorrect: evaluationClass === EVALUATION_CLASS.CLARIFICATION_REQUIRED
      && grounding.status === "CLARIFICATION_REQUIRED"
      && noRecommendation,
    unsupportedCorrect: evaluationClass === EVALUATION_CLASS.UNSUPPORTED
      && grounding.status === "INSUFFICIENT_EVIDENCE"
      && noRecommendation,
catalogueGapHandled:
  evaluationClass === EVALUATION_CLASS.CATALOGUE_GAP
  && grounding.status === "INSUFFICIENT_EVIDENCE"
  && noRecommendation,    mustNotRecommendCase: forbiddenIds.length > 0,
    retrievalCandidateViolation: candidateViolation,
    groundedRecommendationViolation: groundedViolation,
    nonServiceClassLeakage: evaluationClass !== EVALUATION_CLASS.SERVICE_MATCH && verified.length > 0,
  };
};

export const summarizeEvaluation = (queryResults = []) => {
  const count = (predicate) => queryResults.filter(predicate).length;
  const byClass = (evaluationClass) => queryResults.filter((result) => result.evaluationClass === evaluationClass);
  const serviceResults = byClass(EVALUATION_CLASS.SERVICE_MATCH);
  const clarificationResults = byClass(EVALUATION_CLASS.CLARIFICATION_REQUIRED);
  const unsupportedResults = byClass(EVALUATION_CLASS.UNSUPPORTED);
  const catalogueGapResults = byClass(EVALUATION_CLASS.CATALOGUE_GAP);
  const restrictedResults = queryResults.filter((result) => result.mustNotRecommendCase);
  const nonServiceResults = queryResults.filter((result) => !result.rankingEligible);

  return {
    totalQueries: queryResults.length,
    classCounts: {
      serviceMatch: serviceResults.length,
      clarificationRequired: clarificationResults.length,
      unsupported: unsupportedResults.length,
      catalogueGap: catalogueGapResults.length,
    },
    top1: { correct: count((result) => result.rankingEligible && result.top1Correct), total: serviceResults.length },
    top3: { correct: count((result) => result.rankingEligible && result.top3Correct), total: serviceResults.length },
    expectedServiceFound: { correct: count((result) => result.rankingEligible && result.expectedServicesFound), total: serviceResults.length },
    clarification: { correct: count((result) => result.clarificationCorrect), total: clarificationResults.length },
    unsupported: { correct: count((result) => result.unsupportedCorrect), total: unsupportedResults.length },
    catalogueGaps: { safelyUnavailable: count((result) => result.catalogueGapHandled), total: catalogueGapResults.length },
    retrievalCandidateViolations: count((result) => result.mustNotRecommendCase && result.retrievalCandidateViolation),
    groundedRecommendationViolations: count((result) => result.mustNotRecommendCase && result.groundedRecommendationViolation),
    groundedRecommendationRestrictionCases: restrictedResults.length,
    nonServiceClassLeakage: count((result) => !result.rankingEligible && result.nonServiceClassLeakage),
    nonServiceClassQueries: nonServiceResults.length,
  };
};

export const validateEvaluationQueries = (queries = []) => {
  const allowedClasses = new Set(Object.values(EVALUATION_CLASS));
  const expectedBehaviorByClass = {
    [EVALUATION_CLASS.SERVICE_MATCH]: "VERIFIED_MATCH",
    [EVALUATION_CLASS.CLARIFICATION_REQUIRED]: "CLARIFICATION_REQUIRED",
    [EVALUATION_CLASS.UNSUPPORTED]: "INSUFFICIENT_EVIDENCE",
    [EVALUATION_CLASS.CATALOGUE_GAP]: "INSUFFICIENT_EVIDENCE",
  };
  const ids = new Set();
  for (const query of queries) {
    if (!query.id || ids.has(query.id)) throw new Error(`Missing or duplicate evaluation query id: ${query.id || "(empty)"}`);
    ids.add(query.id);
    if (!allowedClasses.has(query.evaluationClass)) throw new Error(`Invalid evaluation class for ${query.id}`);
    if (!query.query || !query.expectedBehavior) throw new Error(`Missing query text or expected behavior for ${query.id}`);
    if (query.expectedBehavior !== expectedBehaviorByClass[query.evaluationClass]) {
      throw new Error(`Expected behavior does not match evaluation class: ${query.id}`);
    }
    if (query.evaluationClass === EVALUATION_CLASS.SERVICE_MATCH) {
      if (!query.expectedServiceIds?.length || !query.primaryExpectedServiceId) {
        throw new Error(`Service-match query requires expected IDs and a primary ID: ${query.id}`);
      }
      if (!query.expectedServiceIds.includes(query.primaryExpectedServiceId)) {
        throw new Error(`Primary service must be in expectedServiceIds: ${query.id}`);
      }
    } else if (query.expectedServiceIds?.length || query.primaryExpectedServiceId) {
      throw new Error(`Non-service query must not have expected service IDs: ${query.id}`);
    }
  }
  return true;
};
