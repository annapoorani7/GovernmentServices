const STOP_WORDS = new Set([
  "i", "me", "my", "we", "you", "a", "an", "the", "and", "or", "to", "for",
  "of", "with", "what", "how", "can", "do", "does", "did", "need", "help",
  "want", "please", "recently", "currently", "should", "would", "could", "am",
  "is", "are", "was", "were", "be", "been", "this", "that", "it", "in", "on",
  "have", "has", "had", "from", "after", "myself", "your", "their", "our",
]);

export const GENERIC_TERMS = new Set([
  "government", "service", "services", "card", "document", "documents", "certificate",
  "certificates", "application", "applications", "apply", "online", "form", "forms",
  "get", "find", "issue", "information", "thing", "something", "status", "check",
  "help", "scheme", "schemes", "benefit", "benefits",
  "use", "using", "store", "save", "keep", "upload", "share", "access", "manage",
  "download", "track", "tracking",
]);

const DOMAIN_ALIASES = {
  epf: ["epfo", "provident fund", "pf", "uan"],
  pf: ["epfo", "provident fund", "epf", "uan"],
  epfo: ["epf", "provident fund", "pf", "uan"],
  aadhaar: ["aadhar", "uidai"],
  aadhar: ["aadhaar", "uidai"],
  uidai: ["aadhaar", "aadhar"],
  passport: ["passport seva"],
  gst: ["goods and services tax"],
  pan: ["permanent account number", "income tax"],
  cybercrime: ["cyber crime", "cyber complaint"],
  "cyber crime": ["cybercrime", "cyber complaint"],
  job: ["employment", "national career service"],
  employment: ["job", "national career service"],
  scholarship: ["national scholarship portal"],
  ration: ["one nation one ration card", "onorc"],
};

const WORD_SYNONYMS = {
  lost: ["missing", "misplaced"],
  missing: ["lost", "misplaced"],
  misplaced: ["lost", "missing"],
  apply: ["application", "register", "registration", "obtain"],
  application: ["apply", "register", "registration"],
  obtain: ["get", "apply"],
  renew: ["renewal", "reissue"],
  renewal: ["renew", "reissue"],
  update: ["correction", "correct", "change"],
  correction: ["update", "correct", "change"],
  correct: ["correction", "update", "change"],
  change: ["update", "correction"],
  address: ["residence", "residential"],
  residence: ["address", "residential"],
  damaged: ["replacement", "replace", "duplicate"],
  replacement: ["replace", "duplicate", "damaged"],
};

export const normalizeToken = (value = "") => {
  const token = String(value).toLowerCase();
  if (token.length > 5 && token.endsWith("sses")) return token.slice(0, -2);
  if (token.length > 4 && token.endsWith("ies")) return `${token.slice(0, -3)}y`;
  if (token.length > 5 && /(ses|xes|zes|ches|shes)$/.test(token)) return token.slice(0, -2);
  if (token.endsWith("us") || token.endsWith("is")) return token;
  if (token.length > 3 && token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);
  return token;
};

export const normalizeText = (value = "") => String(value)
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, " ")
  .split(/\s+/)
  .filter(Boolean)
  .map(normalizeToken)
  .join(" ");

export const tokenize = (message = "") => [...new Set(
  String(message)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token))
    .map(normalizeToken)
    .filter(Boolean)
)].slice(0, 24);

export const expandAliases = (tokens = []) => {
  const expanded = new Set(tokens);
  tokens.forEach((token) => {
    [...(DOMAIN_ALIASES[token] || []), ...(WORD_SYNONYMS[token] || [])].forEach((alias) => {
      expanded.add(normalizeText(alias));
    });
  });
  return [...expanded];
};

export const extractPhrases = (message = "") => {
  const normalized = normalizeText(message);
  const phrases = new Set();
  Object.entries(DOMAIN_ALIASES).forEach(([source, aliases]) => {
    [source, ...aliases].forEach((phrase) => {
      const normalizedPhrase = normalizeText(phrase);
      if (normalizedPhrase.includes(" ") && normalized.includes(normalizedPhrase)) phrases.add(normalizedPhrase);
    });
  });
  return [...phrases];
};

export const isGenericTerm = (value = "") => GENERIC_TERMS.has(normalizeToken(value));

export const searchVariants = (value = "") => {
  const normalized = normalizeText(value);
  const words = normalized.split(" ").filter(Boolean);
  const last = words.at(-1);
  if (!last || last.length < 3) return normalized ? [normalized] : [];

  const variants = new Set([normalized]);
  let plural;
  if (last.endsWith("y") && !/[aeiou]y$/.test(last)) plural = `${last.slice(0, -1)}ies`;
  else if (/(s|x|z|ch|sh)$/.test(last)) plural = `${last}es`;
  else plural = `${last}s`;
  words[words.length - 1] = plural;
  variants.add(words.join(" "));
  return [...variants];
};
