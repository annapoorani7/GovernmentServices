import Service from "../models/Service.js";
import {
  expandAliases,
  extractPhrases,
  isGenericTerm,
  normalizeText,
  searchVariants,
  tokenize,
} from "./retrievalNormalization.js";

export { expandAliases, normalizeText, searchVariants, tokenize } from "./retrievalNormalization.js";

const SCORE = { exactName: 120, name: 44, keyword: 36, useCase: 8, description: 5, eligibility: 3, category: 3, synonym: 3 };
const SERVICE_IDENTIFIERS = new Set(["epf", "pf", "uan", "uid", "uidai", "pan", "gst", "ncs", "nsp", "abha", "vahan", "cowin"]);
const IDENTIFIER_BONUS = 20;
const CONCEPT_COVERAGE_BONUS = 10;
const MIN_RELEVANCE_SCORE = 12;
const MIN_RELATIVE_SCORE = 0.35;
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const includesTerm = (value, term) => (` ${normalizeText(value)} `).includes(` ${normalizeText(term)} `);
const fieldText = (values) => normalizeText(values.filter(Boolean).join(" "));

const addReason = (reasons, amount, label) => {
  reasons.push({ amount, label });
  return amount;
};

export const scoreService = (service, tokens, phrases = []) => {
  const name = fieldText([service.name]);
  const keywordText = fieldText(service.keywords || []);
  const useCaseText = fieldText(service.commonUseCases || []);
  const eligibility = fieldText([service.eligibilitySummary]);
  const description = fieldText([service.description]);
  const category = fieldText([service.category?.name || (typeof service.category === "string" ? service.category : "")]);
  const queryText = ` ${tokens.join(" ")} `;
  const expanded = expandAliases(tokens).filter((term) => !tokens.includes(term));
  const reasons = [];
  const matchedConcepts = new Set();
  let score = 0;

  phrases.forEach((phrase) => {
    if (includesTerm(name, phrase)) score += addReason(reasons, SCORE.exactName, `exact service-name phrase: ${phrase}`);
    else if (includesTerm(keywordText, phrase)) score += addReason(reasons, SCORE.keyword, `phrase in keywords: ${phrase}`);
    else if (includesTerm(useCaseText, phrase)) score += addReason(reasons, SCORE.useCase, `phrase in common use cases: ${phrase}`);
  });

  const specificTokens = tokens.filter((token) => !isGenericTerm(token));
  const exactNamePhrase = name && queryText.includes(` ${name} `);
  if (exactNamePhrase) score += addReason(reasons, SCORE.exactName, `exact service name: ${name}`);

  specificTokens.forEach((token) => {
    const matchesName = includesTerm(name, token);
    const matchesKeyword = includesTerm(keywordText, token);
    const matchesUseCase = includesTerm(useCaseText, token);
    const matchesDescription = includesTerm(description, token);
    const matchesEligibility = includesTerm(eligibility, token);
    const matchesCategory = includesTerm(category, token);

    if (matchesName || matchesKeyword || matchesUseCase || matchesDescription || matchesEligibility || matchesCategory) {
      matchedConcepts.add(token);
    }
    if (matchesName) {
      score += addReason(reasons, SCORE.name, `service name match: ${token}`);
      if (SERVICE_IDENTIFIERS.has(token)) score += addReason(reasons, IDENTIFIER_BONUS, `specific service identifier: ${token}`);
    }
    if (matchesKeyword) {
      score += addReason(reasons, SCORE.keyword, `keyword match: ${token}`);
      if (SERVICE_IDENTIFIERS.has(token)) score += addReason(reasons, IDENTIFIER_BONUS, `specific service identifier: ${token}`);
    }
    if (matchesUseCase) score += addReason(reasons, SCORE.useCase, `common use case: ${token}`);
    if (matchesDescription) score += addReason(reasons, SCORE.description, `description match: ${token}`);
    if (matchesEligibility) score += addReason(reasons, SCORE.eligibility, `eligibility match: ${token}`);
    if (matchesCategory) score += addReason(reasons, SCORE.category, `category match: ${token}`);
  });

  if (matchedConcepts.size > 1) {
    score += addReason(reasons, (matchedConcepts.size - 1) * CONCEPT_COVERAGE_BONUS, `matched ${matchedConcepts.size} distinct query concepts`);
  }

  expanded.forEach((term) => {
    if (isGenericTerm(term)) return;
    if (includesTerm(name, term)) score += addReason(reasons, SCORE.synonym, `controlled synonym in service name: ${term}`);
    else if (includesTerm(keywordText, term)) score += addReason(reasons, SCORE.synonym, `controlled synonym in keywords: ${term}`);
    else if (includesTerm(useCaseText, term)) score += addReason(reasons, SCORE.synonym, `controlled synonym in common use cases: ${term}`);
    else if (includesTerm(description, term)) score += addReason(reasons, SCORE.synonym, `controlled synonym in description: ${term}`);
  });

  return { score, reasons };
};

export const rankServices = (services, message, limit = 5) => {
  const tokens = tokenize(message);
  const phrases = extractPhrases(message);
  const expanded = expandAliases(tokens);
  return services
    .map((service) => ({ service, ...scoreService(service, tokens, phrases) }))
    .filter(({ score }) => score >= MIN_RELEVANCE_SCORE)
    .sort((a, b) => b.score - a.score || a.service.name.localeCompare(b.service.name))
    .filter(({ score }, index, ranked) => (
      index === 0 || score >= Math.max(MIN_RELEVANCE_SCORE, ranked[0].score * MIN_RELATIVE_SCORE)
    ))
    .slice(0, limit)
    .map(({ service, score, reasons }) => {
      service._retrievalScore = score;
      service._retrievalReasons = reasons;
      return service;
    });
};

const debugRanking = ({ message, tokens, expanded, phrases, ranked }) => {
  if (process.env.DEBUG_RETRIEVAL !== "true") return;
  console.log(`[RETRIEVAL] Query: ${message}`);
  console.log(`[RETRIEVAL] Tokens: ${tokens.join(", ") || "(none)"}`);
  console.log(`[RETRIEVAL] Expanded: ${expanded.join(", ") || "(none)"}`);
  console.log(`[RETRIEVAL] Phrases: ${phrases.join(", ") || "(none)"}`);
  ranked.forEach(({ service, score, reasons }) => {
    console.log(`[RETRIEVAL] ${service.name}: ${score} (${reasons.map(({ amount, label }) => `+${amount} ${label}`).join("; ")})`);
  });
  console.log(`[RETRIEVAL] Final: ${ranked.map(({ service }) => service.name).join(" > ") || "(none)"}`);
};

export const retrieveRelevantServices = async (message, limit = 5) => {
  const tokens = tokenize(message);
  const phrases = extractPhrases(message);
  const expanded = expandAliases(tokens);
  if (!tokens.length && !phrases.length) return [];

  const searchTerms = [...new Set([...tokens, ...expanded, ...phrases])]
    .filter((term) => !isGenericTerm(term))
    .map(normalizeText)
    .filter(Boolean);
  if (!searchTerms.length) return [];
  const expressions = searchTerms.map((term) => {
    const variants = searchVariants(term).map(escapeRegex).join("|");
    const pattern = `(^|[^a-z0-9])(?:${variants})($|[^a-z0-9])`;
    return {
      $or: [
        { name: { $regex: pattern, $options: "i" } },
        { description: { $regex: pattern, $options: "i" } },
        { keywords: { $regex: pattern, $options: "i" } },
        { eligibilitySummary: { $regex: pattern, $options: "i" } },
        { commonUseCases: { $regex: pattern, $options: "i" } },
      ],
    };
  });
  const services = await Service.find({ $or: expressions })
    .populate("category", "name")
    .limit(100)
    .lean();
  const ranked = rankServices(services, message, limit);
  debugRanking({
    message,
    tokens,
    expanded,
    phrases,
    ranked: ranked.map((service) => ({ service, score: service._retrievalScore, reasons: service._retrievalReasons })),
  });
  return ranked;
};
