import { expandAliases, isGenericTerm, normalizeText, tokenize } from "../retrievalNormalization.js";

const DEFAULT_MAX_RECOMMENDATIONS = 3;
const MAX_RECOMMENDATIONS = 10;
const OFFICIAL_URL_ASSESSMENT = "HTTP(S)_CATALOGUE_URL_ONLY_DOMAIN_NOT_INDEPENDENTLY_VERIFIED";
const TASK_SIGNALS = [
  { intent: "status", signals: ["status", "track", "tracking"], evidence: ["status", "track", "tracking"] },
  { intent: "balance", signals: ["balance", "passbook"], evidence: ["balance", "passbook"] },
  { intent: "correction", signals: ["correct", "correction", "update", "change"], evidence: ["correct", "correction", "update", "change"] },
  { intent: "renewal", signals: ["renew", "renewal", "reissue"], evidence: ["renew", "renewal", "reissue"] },
  { intent: "download", signals: ["download", "retrieve"], evidence: ["download", "retrieve"] },
  { intent: "storage", signals: ["store", "save", "upload"], evidence: ["store", "save", "upload"] },
  { intent: "sharing", signals: ["share"], evidence: ["share"] },
  { intent: "complaint", signals: ["complaint", "report", "reporting"], evidence: ["complaint", "report", "reporting"] },
  { intent: "application", signals: ["apply", "application", "register", "registration", "issue"], evidence: ["apply", "application", "register", "registration", "issue"] },
];
const TASK_WORDS = new Set(TASK_SIGNALS.flatMap((task) => task.signals));
const COMPOUND_SERVICE_IDENTITIES = [
  "birth certificate", "death certificate", "income certificate", "caste certificate",
  "domicile certificate", "disability certificate", "ration card", "driving licence",
  "driving license", "voter id", "cyber crime complaint",
];
const normalizeRecommendationLimit = (value) =>
  Number.isInteger(value) && value > 0 && value <= MAX_RECOMMENDATIONS
    ? value
    : DEFAULT_MAX_RECOMMENDATIONS;

export const GROUNDING_STATUS = Object.freeze({
  VERIFIED_MATCH: "VERIFIED_MATCH",
  CLARIFICATION_REQUIRED: "CLARIFICATION_REQUIRED",
  INSUFFICIENT_EVIDENCE: "INSUFFICIENT_EVIDENCE",
});

const strip = (value = "") => normalizeText(value);
const containsPhrase = (text, phrase) => ` ${strip(text)} `.includes(` ${strip(phrase)} `);
const isValidHttpUrl = (value = "") => {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol)
      && Boolean(url.hostname)
      && !url.username
      && !url.password;
  } catch {
    return false;
  }
};

const getServiceText = (service = {}) => [
  service.name,
  service.description,
  service.category?.name,
  ...(Array.isArray(service.keywords) ? service.keywords : []),
  service.eligibilitySummary,
  ...(Array.isArray(service.commonUseCases) ? service.commonUseCases : []),
].filter(Boolean).join(" ");

const mentionsAadhaar = (text) => /\b(aadhaar|aadhar|uidai)\b/.test(text);
const mentionsPAN = (text) => /\b(pan|permanent account number)\b/.test(strip(text));
const isDigiLockerService = (service) => /\bdigi ?locker\b/.test(strip(service.name));
const getTaskEvidence = (service) => strip([
  service.description,
  ...(Array.isArray(service.commonUseCases) ? service.commonUseCases : []),
].filter(Boolean).join(" "));

const actionPresent = (text, actions) => actions.some((action) => containsPhrase(text, action));

export const isExplicitDigiLockerIntent = (message = "") => {
  const text = strip(message);
  const mentionsDigiLocker = /\bdigi ?locker\b/.test(text);
  const hasDocumentAction = /\b(use|using|store|save|keep|upload|download|share|access|retrieve|manage)\b/.test(text);
  return mentionsDigiLocker && (hasDocumentAction || /\bhow\b.*\bdigi ?locker\b|\bdigi ?locker\b.*\b(for|to)\b/.test(text));
};

export const isAadhaarServiceIntent = (message = "") => {
  const intent = classifyAadhaarIntent(message);
  return Boolean(intent && intent !== "general");
};

export const isAadhaarLostIntent = (message = "") => {
  const text = strip(message);
  return mentionsAadhaar(text) && /\b(lost|lose|missing|misplaced|stolen|damaged|reissue|replacement|recover)\b/.test(text);
};

const classifyPANIntent = (message = "") => {
  const text = strip(message);
  if (!mentionsPAN(text) || isExplicitDigiLockerIntent(text)) return null;
  if (actionPresent(text, ["link", "linking", "linked"]) && mentionsAadhaar(text)) return "link";
  if (actionPresent(text, ["e pan", "epan", "download", "retrieve", "access"])) return "access";
  if (actionPresent(text, ["correct", "correction", "update", "change"])) return "correction";
  if (actionPresent(text, ["apply", "application", "new", "register", "registration"])) return "application";
  return "general";
};

const supportsPANIntent = (service, intent) => {
  const evidence = getTaskEvidence(service);
  if (!intent || intent === "general") return true;
  if (!mentionsPAN(evidence)) return false;
  if (intent === "application") return actionPresent(evidence, ["apply", "application", "new pan", "issue pan"]);
  if (intent === "correction") return actionPresent(evidence, ["correct", "correction", "update", "change"]);
  if (intent === "link") return actionPresent(evidence, ["link pan with aadhaar", "link pan aadhaar", "link"])
    && mentionsAadhaar(evidence);
  if (intent === "access") return (containsPhrase(evidence, "e pan") || containsPhrase(evidence, "epan"))
    && actionPresent(evidence, ["download", "retrieve", "access"]);
  return false;
};

const classifyAadhaarIntent = (message = "") => {
  const text = strip(message);
  if (!mentionsAadhaar(text) || isExplicitDigiLockerIntent(text)) return null;
  if (actionPresent(text, ["lost", "lose", "missing", "misplaced", "stolen", "recover"])) return "recovery";
  if (actionPresent(text, ["update", "correct", "correction", "wrong", "change", "demographic"])) return "correction";
  if (actionPresent(text, ["damaged", "replace", "replacement", "reissue", "new", "apply", "application", "get"])) return "application";
  if (actionPresent(text, ["download", "retrieve"]) && actionPresent(text, ["e aadhaar", "eaadhaar"])) return "access";
  return "general";
};

const supportsAadhaarIntent = (service, intent) => {
  const evidence = getTaskEvidence(service);
  if (!intent || intent === "general") return true;
  if (!mentionsAadhaar(evidence)) return false;
  if (intent === "recovery") return actionPresent(evidence, ["lost", "missing", "recover", "recovery", "misplaced", "stolen"]);
  if (intent === "application") return actionPresent(evidence, ["new aadhaar", "apply for a new aadhaar", "replacement", "replace", "reissue", "damaged"]);
  if (intent === "correction") return actionPresent(evidence, ["update", "correct", "correction", "change"]);
  if (intent === "access") return actionPresent(evidence, ["download e aadhaar", "download eaadhaar", "retrieve e aadhaar"]);
  return false;
};

const supportsDigiLockerAction = (service, message) => {
  if (!isDigiLockerService(service)) return false;
  const text = strip(message);
  const evidence = getTaskEvidence(service);
  if (actionPresent(text, ["store", "save", "keep", "upload"])) return actionPresent(evidence, ["store", "save", "upload"]);
  if (actionPresent(text, ["share"])) return actionPresent(evidence, ["share"]);
  if (actionPresent(text, ["download", "retrieve", "access"])) return actionPresent(evidence, ["download", "retrieve", "access"]);
  return true;
};

const matchesServiceIdentity = (service, message) => {
  const normalizedQuery = strip(message);
  const queryTerms = expandAliases(tokenize(message)).filter((token) => !isGenericTerm(token) && !TASK_WORDS.has(token));
  const identityText = [service.name, ...(Array.isArray(service.commonUseCases) ? service.commonUseCases : [])].join(" ");
  const normalizedIdentity = strip(identityText);
  const identityTerms = new Set(expandAliases(tokenize(identityText)));
  const requestedCompound = COMPOUND_SERVICE_IDENTITIES.filter((phrase) => containsPhrase(normalizedQuery, phrase));
  if (requestedCompound.length && !requestedCompound.some((phrase) => containsPhrase(normalizedIdentity, phrase))) {
    return false;
  }
  return queryTerms.some((term) => identityTerms.has(term));
};

const supportsRequestedTask = (service, message) => {
  const queryTerms = new Set(tokenize(message));
  const task = TASK_SIGNALS.find((candidate) => candidate.signals.some((signal) => queryTerms.has(signal)));
  if (!task) return true;
  const evidenceTerms = new Set(tokenize(getTaskEvidence(service)));
  return task.evidence.some((term) => evidenceTerms.has(term));
};

const isAmbiguousQuery = (message = "") => {
  const text = strip(message);
  if (!text) return true;
  if (/(free cryptocurrency|crypto|lottery|gambling|money transfer|bonus|instant cash)/.test(text)) return false;
  const genericSignals = /(help|need help|documents|certificate|benefit|government service|what should i do|i need information)/.test(text);
  const serviceSpecific = /(aadhaar|aadhar|uidai|pan|passport|birth certificate|driving licence|ration card|pension|scholarship|epfo|gst|health id|hospital|job|cyber crime|voter|digi locker)/.test(text);
  return genericSignals && !serviceSpecific;
};

const isUnsupportedQuery = (message = "") => {
  const text = strip(message);
  return /(free cryptocurrency|crypto currency|bitcoin|dogecoin|lottery|gambling|cash grant|money transfer|instant loan|government grant.*crypto|free money)/.test(text);
};

const scoreServiceRelevance = (message, service = {}) => {
  const text = strip(message);
  if (!text) return 0;

  const serviceText = strip(getServiceText(service));
  const serviceName = strip(service.name);
  const serviceTokens = new Set(serviceText.split(/\s+/).filter(Boolean));
  const serviceNameTokens = new Set(serviceName.split(/\s+/).filter(Boolean));
  const queryTokens = text.split(/\s+/).filter((token) => token.length > 2);
  let score = 0;

  queryTokens.forEach((token) => {
    if (serviceTokens.has(token)) score += 2;
    if (serviceNameTokens.has(token)) score += 3;
  });

  if (/(^| )(aadhaar|aadhar|uidai)( |$)/.test(text) && /(^| )(aadhaar|aadhar|uidai)( |$)/.test(serviceText)) score += 6;
  const domainTerms = ["passport", "pan", "ration", "scholarship", "pension", "cyber crime", "epfo", "driving licence", "birth certificate", "death certificate"];
  if (domainTerms.some((term) => containsPhrase(text, term) && containsPhrase(serviceText, term))) score += 5;

  if (isAadhaarServiceIntent(text)) {
    if (/(^| )(aadhaar|aadhar|uidai)( |$)/.test(serviceName)) score += 8;
    if (isDigiLockerService(service)) score -= 100;
    if (["lost", "replacement", "reissue", "update", "recover", "address", "correction"].some((term) => serviceTokens.has(term))) score += 2;
  }

  if ((containsPhrase(text, "passbook") || containsPhrase(text, "balance")) && ["epfo", "pf", "provident fund", "uan"].some((term) => containsPhrase(serviceText, term))) score += 6;
  if (["document", "certificate", "marksheet", "store"].some((term) => containsPhrase(text, term)) && isDigiLockerService(service)) score += 3;

  const weakGeneric = ["help", "document", "benefit", "service", "information"].some((term) => containsPhrase(text, term))
    && !["aadhaar", "passport", "pan", "ration", "pension", "scholarship", "epfo", "gst", "health", "job", "voter", "birth", "death", "digi locker"].some((term) => containsPhrase(text, term));
  if (weakGeneric && !isDigiLockerService(service)) score -= 2;
  return Math.max(score, 0);
};

const getServiceId = (service) => {
  try {
    const value = service?._id ?? service?.id;
    if (typeof value === "string" || typeof value === "number") return String(value);
    const asString = value?.toString?.();
    return typeof asString === "string" && asString !== "[object Object]" ? asString : "";
  } catch {
    return "";
  }
};

const buildRejected = (service, reason, score = 0) => ({
  serviceId: getServiceId(service) || service?.name,
  serviceName: service?.name || "Unknown service",
  reason,
  score,
});

const isServiceRecord = (service) =>
  service !== null && typeof service === "object" && !Array.isArray(service);

const isValidServiceRecord = (service) => {
  if (!isServiceRecord(service)) return false;
  if (typeof service.name !== "string" || !service.name.trim()) return false;
  if (typeof service.description !== "string" || !service.description.trim()) return false;
  if (typeof service.officialLink !== "string" || !isValidHttpUrl(service.officialLink.trim())) return false;
  if (!service.category || typeof service.category !== "object" || Array.isArray(service.category)) return false;
  if (typeof service.category.name !== "string" || !service.category.name.trim()) return false;
  if (service.eligibilitySummary !== undefined && typeof service.eligibilitySummary !== "string") return false;

  for (const field of ["keywords", "requiredDocuments", "commonUseCases"]) {
    if (service[field] !== undefined && (!Array.isArray(service[field]) || service[field].some((value) => typeof value !== "string"))) {
      return false;
    }
  }
  return true;
};

const hasPANIdentity = (name) => {
  const nameText = strip(name);
  return containsPhrase(nameText, "pan card") || containsPhrase(nameText, "permanent account number");
};

export const buildSafeFallback = (message = "", status = GROUNDING_STATUS.INSUFFICIENT_EVIDENCE, extra = {}) => {
  const reason = extra.reason || "The request could not be grounded to a sufficiently verified government service.";
  const isClarification = status === GROUNDING_STATUS.CLARIFICATION_REQUIRED;
  return {
    answer: isClarification
      ? "I can help, but I need one more detail to identify the right government service without guessing."
      : "I couldn't find a sufficiently verified government service for that request. I don't want to guess or provide potentially incorrect information.",
    recommendedServices: [],
    followUpSuggestions: isClarification
      ? ["Which document, benefit, or service are you asking about?", "Do you need help with a new application, renewal, status check, or document requirement?"]
      : ["Browse the verified services listed in the directory.", "Share a few more details about the document, benefit, or department you need."],
    followUpQuestions: isClarification
      ? ["Which document, benefit, or government service do you need help with?", "Is this a new application, renewal, status check, or document requirement?"]
      : ["Which government document or benefit are you looking for?", "Do you need a new service, status check, renewal, or eligibility information?"],
    actionPlan: [],
    grounded: false,
    provider: "grounding-fallback",
    status,
    serviceMatchStatus: status,
    answerVerificationStatus: "NOT_INDEPENDENTLY_VERIFIED",
    services: [],
    grounding: {
      allowed: false,
      status,
      verifiedServices: [],
      rejectedServices: extra.rejectedServices || [],
      reason,
      metadata: {
        retrievedCount: extra.retrievedCount || 0,
        candidateCount: extra.retrievedCount || 0,
        approvedCount: 0,
        acceptedCount: 0,
        rejectedCount: extra.rejectedCount || extra.rejectedServices?.length || 0,
        duplicateCount: extra.duplicateCount || 0,
        invalidCount: extra.invalidCount || 0,
        limitExcludedCount: extra.limitExcludedCount || 0,
        maxRecommendations: normalizeRecommendationLimit(extra.maxRecommendations),
        officialUrlAssessment: OFFICIAL_URL_ASSESSMENT,
      },
    },
    audit: {
      intent: extra.intent || "unknown",
      retrieval: { candidateCount: extra.retrievedCount || 0, approvedCount: 0, rejectedCount: extra.retrievedCount || 0, verifiedCount: 0, returnedRecommendationCount: 0 },
      grounding: { status },
      recommendations: [],
    },
  };
};

export const evaluateGrounding = (message = "", services = [], options = {}) => {
  const retrievedServices = Array.isArray(services) ? services : [];
  const requestedLimit = options && typeof options === "object" ? options.maxRecommendations : undefined;
  const maxRecommendations = normalizeRecommendationLimit(requestedLimit);
  const metadata = {
    retrievedCount: retrievedServices.length,
    candidateCount: retrievedServices.length,
    approvedCount: 0,
    acceptedCount: 0,
    rejectedCount: 0,
    duplicateCount: 0,
    invalidCount: 0,
    limitExcludedCount: 0,
    maxRecommendations,
    officialUrlAssessment: OFFICIAL_URL_ASSESSMENT,
  };
  const verifiedServices = [];
  const rejectedServices = [];

  if (!retrievedServices.length) {
    const ambiguous = isAmbiguousQuery(message);
    const status = isUnsupportedQuery(message)
      ? GROUNDING_STATUS.INSUFFICIENT_EVIDENCE
      : ambiguous
        ? GROUNDING_STATUS.CLARIFICATION_REQUIRED
        : GROUNDING_STATUS.INSUFFICIENT_EVIDENCE;
    return {
      allowed: false,
      status,
      verifiedServices,
      rejectedServices,
      reason: isUnsupportedQuery(message)
        ? "Unsupported request: no verified service matched the query."
        : ambiguous
          ? "The request is too broad to match a single verified government service."
          : "No verified service records were retrieved for the request.",
      metadata,
    };
  }

  const seenIds = new Set();
  const seenNames = new Set();

  retrievedServices.forEach((service) => {
    if (!isValidServiceRecord(service)) {
      rejectedServices.push(buildRejected(service, "Invalid service record"));
      metadata.invalidCount += 1;
      return;
    }

    const name = service.name.trim();
    const score = scoreServiceRelevance(message, service);
    const normalizedId = getServiceId(service).trim().toLowerCase();
    const normalizedName = normalizeText(name);

    if ((normalizedId && seenIds.has(normalizedId)) || (normalizedName && seenNames.has(normalizedName))) {
      rejectedServices.push(buildRejected(service, "Duplicate service record removed", score));
      metadata.duplicateCount += 1;
      return;
    }

    const accept = () => {
      if (normalizedId) seenIds.add(normalizedId);
      if (normalizedName) seenNames.add(normalizedName);
      metadata.approvedCount += 1;
      if (verifiedServices.length >= maxRecommendations) {
        rejectedServices.push(buildRejected(service, "Recommendation limit exceeded", score));
        metadata.limitExcludedCount += 1;
        return;
      }
      verifiedServices.push(service);
    };

    if (isUnsupportedQuery(message)) {
      rejectedServices.push(buildRejected(service, "Unsupported request scope; service is not a verified match", score));
      return;
    }

    if (isExplicitDigiLockerIntent(message)) {
      if (supportsDigiLockerAction(service, message)) accept();
      else rejectedServices.push(buildRejected(service, "This record does not establish the requested DigiLocker action", score));
      return;
    }

    const panIntent = classifyPANIntent(message);
    if (panIntent) {
      if (!hasPANIdentity(name)) {
        rejectedServices.push(buildRejected(service, "This service does not provide the requested PAN application or task", score));
      } else if (!supportsPANIntent(service, panIntent)) {
        rejectedServices.push(buildRejected(service, `The catalogue does not establish PAN ${panIntent} support for this service`, score));
      } else {
        accept();
      }
      return;
    }

    const aadhaarIntent = classifyAadhaarIntent(message);
    if (aadhaarIntent) {
      if (isDigiLockerService(service)) {
        rejectedServices.push(buildRejected(service, "DigiLocker does not provide the requested Aadhaar application, update, replacement, or recovery service", score));
      } else if (!mentionsAadhaar(strip(name))) {
        rejectedServices.push(buildRejected(service, "This service is not the Aadhaar/UIDAI record", score));
      } else if (!supportsAadhaarIntent(service, aadhaarIntent)) {
        rejectedServices.push(buildRejected(service, `The catalogue does not establish Aadhaar ${aadhaarIntent} support for this service`, score));
      } else {
        accept();
      }
      return;
    }

    if (mentionsAadhaar(strip(message)) && !mentionsAadhaar(strip(name))) {
      rejectedServices.push(buildRejected(service, "Aadhaar mention in metadata is not service identity evidence", score));
      return;
    }

    if (!matchesServiceIdentity(service, message)) {
      rejectedServices.push(buildRejected(service, "Service identity is not supported by its name or common use cases", score));
      return;
    }

    if (!supportsRequestedTask(service, message)) {
      rejectedServices.push(buildRejected(service, "Catalogue description and common use cases do not establish the requested task", score));
      return;
    }

    if (score <= 2 && !/(aadhaar|aadhar|uidai|pan|passport|scholarship|ration|pension|epfo|driving licence|voter|health|cyber crime|gst|birth|death|digi locker)/.test(strip(message))) {
      rejectedServices.push(buildRejected(service, "Weak or irrelevant retrieval; it is not sufficiently specific to the request", score));
    } else if (score >= 5) {
      accept();
    } else {
      rejectedServices.push(buildRejected(service, "Service did not meet the minimum verified relevance threshold", score));
    }
  });

  const accepted = verifiedServices;
  metadata.acceptedCount = accepted.length;
  metadata.rejectedCount = rejectedServices.length;

  if (isUnsupportedQuery(message)) {
    return {
      allowed: false,
      status: GROUNDING_STATUS.INSUFFICIENT_EVIDENCE,
      verifiedServices: [],
      rejectedServices,
      reason: "Unsupported request: no verified service matched the query.",
      metadata: { ...metadata, rejectedCount: rejectedServices.length },
    };
  }

  if (isAmbiguousQuery(message) && !/(aadhaar|aadhar|uidai|pan|passport|birth certificate|death certificate|ration card|pension|scholarship|epfo|driving licence|voter|health|cyber crime|gst|income certificate|caste certificate|digi locker)/.test(strip(message))) {
    verifiedServices.forEach((service) => {
      rejectedServices.push(buildRejected(service, "A broad request requires clarification before recommending this service"));
    });
    metadata.approvedCount = 0;
    metadata.acceptedCount = 0;
    metadata.rejectedCount = rejectedServices.length;
    return {
      allowed: false,
      status: GROUNDING_STATUS.CLARIFICATION_REQUIRED,
      verifiedServices: [],
      rejectedServices,
      reason: "The request is too broad to match a single verified service without a clarifying detail.",
      metadata: { ...metadata, rejectedCount: rejectedServices.length },
    };
  }

  if (!accepted.length) {
    const status = isAmbiguousQuery(message)
      ? GROUNDING_STATUS.CLARIFICATION_REQUIRED
      : GROUNDING_STATUS.INSUFFICIENT_EVIDENCE;
    return {
      allowed: false,
      status,
      verifiedServices: [],
      rejectedServices,
      reason: status === GROUNDING_STATUS.CLARIFICATION_REQUIRED
        ? "The request is too broad to match a single verified service without a clarifying detail."
        : "No retrieved service met the minimum verified relevance threshold.",
      metadata: { ...metadata, rejectedCount: rejectedServices.length },
    };
  }

  return {
    allowed: true,
    status: GROUNDING_STATUS.VERIFIED_MATCH,
    verifiedServices: accepted,
    rejectedServices,
    reason: accepted.length === 1
      ? "A single verified service was matched to the user's request."
      : "Multiple verified services were matched to the user's request; the strongest matches were kept.",
    metadata: { ...metadata, acceptedCount: accepted.length, rejectedCount: rejectedServices.length },
  };
};
