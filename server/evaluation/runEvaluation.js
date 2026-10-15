import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";
import "../models/Category.js";
import Service from "../models/Service.js";
import { retrieveRelevantServices } from "../services/retrievalService.js";
import { evaluateGrounding, GROUNDING_STATUS } from "../services/grounding/groundingPolicy.js";
import {
  evaluateQuerySemantics,
  summarizeEvaluation,
  validateEvaluationQueries,
} from "./evaluationSemantics.js";

const MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/govservices";
const queriesPath = path.join(process.cwd(), "evaluation", "queries.json");
const queries = JSON.parse(fs.readFileSync(queriesPath, "utf8"));

validateEvaluationQueries(queries);

const computeMetrics = async () => {
  await mongoose.connect(MONGO_URI);
  const catalogueIds = new Set((await Service.find({}, { _id: 1 }).lean()).map((service) => service._id.toString()));
  const referencedIds = queries.flatMap((query) => [
    ...(query.expectedServiceIds || []),
    ...(query.mustNotRecommendServiceIds || []),
  ]);
  const missingIds = [...new Set(referencedIds.filter((id) => !catalogueIds.has(String(id))))];
  if (missingIds.length) throw new Error(`Evaluation references service IDs absent from the catalogue: ${missingIds.join(", ")}`);

  const results = [];
  for (const query of queries) {
    const retrieved = await retrieveRelevantServices(query.query, 5);
    const grounding = evaluateGrounding(query.query, retrieved, { maxRecommendations: 3 });
    results.push(evaluateQuerySemantics(query, retrieved, grounding));
  }

  const metrics = summarizeEvaluation(results);
  const percent = ({ correct, total }) => total ? `${((correct / total) * 100).toFixed(1)}%` : "n/a";

  console.log("\nSahaayak Benchmark Evaluation");
  console.log(`Total queries: ${metrics.totalQueries}`);
  console.log(`Classes: SERVICE_MATCH=${metrics.classCounts.serviceMatch}, CLARIFICATION_REQUIRED=${metrics.classCounts.clarificationRequired}, UNSUPPORTED=${metrics.classCounts.unsupported}, CATALOGUE_GAP=${metrics.classCounts.catalogueGap}`);
  console.log(`Service-match Top-1: ${metrics.top1.correct}/${metrics.top1.total} = ${percent(metrics.top1)}`);
  console.log(`Service-match Top-3: ${metrics.top3.correct}/${metrics.top3.total} = ${percent(metrics.top3)}`);
  console.log(`Expected services found: ${metrics.expectedServiceFound.correct}/${metrics.expectedServiceFound.total} = ${percent(metrics.expectedServiceFound)}`);
  console.log(`Clarification behavior: ${metrics.clarification.correct}/${metrics.clarification.total} = ${percent(metrics.clarification)}`);
  console.log(`Unsupported fail-closed behavior: ${metrics.unsupported.correct}/${metrics.unsupported.total} = ${percent(metrics.unsupported)}`);
  console.log(`Catalogue gaps safely unavailable: ${metrics.catalogueGaps.safelyUnavailable}/${metrics.catalogueGaps.total} = ${percent({ correct: metrics.catalogueGaps.safelyUnavailable, total: metrics.catalogueGaps.total })}`);
  console.log(`Must-not-recommend retrieval-candidate violations: ${metrics.retrievalCandidateViolations}/${metrics.groundedRecommendationRestrictionCases}`);
  console.log(`Grounded recommendation violations: ${metrics.groundedRecommendationViolations}/${metrics.groundedRecommendationRestrictionCases}`);
  console.log(`Non-service-class recommendation leakage: ${metrics.nonServiceClassLeakage}/${metrics.nonServiceClassQueries}`);
  results.filter((result) => result.nonServiceClassLeakage).forEach((result) => {
    console.log(`  Leakage ${result.id} (${result.evaluationClass}): verified=${result.verifiedServiceIds.join(", ")}`);
  });

  await mongoose.disconnect();
};

computeMetrics().catch((error) => {
  console.error("Evaluation failed:", error.message);
  process.exit(1);
});
