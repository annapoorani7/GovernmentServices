// bhashiniClient.js
// Thin wrapper around the Bhashini (ULCA) two-step translation API.
//
// Step 1 (config): POST to the ULCA pipeline-config endpoint with the
//   source/target language pair. It returns the serviceId to use plus a
//   dynamically-issued inference endpoint + auth header (callbackUrl).
// Step 2 (compute): POST the actual text[] to that inference endpoint.
//
// Docs: https://bhashini.gov.in  (ULCA "Pipeline" APIs)
//
// The config response is cached per language-pair so we only pay the
// handshake cost once per target language, not once per string.

import "dotenv/config";

const USER_ID = process.env.BHASHINI_USER_ID;
const API_KEY = process.env.BHASHINI_API_KEY;
const PIPELINE_ID = process.env.BHASHINI_PIPELINE_ID;
const parseCallbackHosts = (value) => {
  if (typeof value !== "string" || !value.trim()) return [];

  const hosts = value.split(",").map((host) => host.trim().toLowerCase());
  const validHostname = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))+$/;
  return hosts.every((host) => validHostname.test(host)) ? hosts : [];
};
const CALLBACK_HOSTS = parseCallbackHosts(process.env.BHASHINI_CALLBACK_HOSTS);

const validateCallbackUrl = (value) => {
  let url;
  try {
    if (typeof value !== "string" || value !== value.trim()) throw new Error();
    url = new URL(value);
  } catch {
    throw new Error("Bhashini returned an invalid inference callback URL.");
  }

  if (
    url.protocol !== "https:"
    || !url.hostname
    || url.username
    || url.password
    || url.port
    || !CALLBACK_HOSTS.includes(url.hostname.toLowerCase())
  ) {
    throw new Error("Bhashini inference callback URL is not an approved HTTPS host.");
  }

  return url.href;
};

const RESERVED_AUTH_HEADERS = new Set([
  "connection",
  "content-length",
  "content-type",
  "cookie",
  "host",
  "keep-alive",
  "proxy-authorization",
  "proxy-connection",
  "set-cookie",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);
const isValidInferenceKey = (name, value) =>
  typeof name === "string"
  && /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)
  && !RESERVED_AUTH_HEADERS.has(name.toLowerCase())
  && typeof value === "string"
  && value.length > 0
  && !/[\r\n]/.test(value);

console.info("BHASHINI_USER_ID configured:", Boolean(USER_ID));
console.info("BHASHINI_API_KEY configured:", Boolean(API_KEY));
console.info("BHASHINI_PIPELINE_ID configured:", Boolean(PIPELINE_ID));

export function isBhashiniConfigured() {
  return Boolean(USER_ID && API_KEY && PIPELINE_ID && CALLBACK_HOSTS.length);
}

const CONFIG_URL =
  "https://meity-auth.ulcacontrib.org/ulca/apis/v0/model/getModelsPipeline";

const TRANSLATION_TASK = "translation";

if (!isBhashiniConfigured()) {
  console.warn(
    "⚠️  BHASHINI configuration is incomplete. Set BHASHINI_USER_ID, BHASHINI_API_KEY, BHASHINI_PIPELINE_ID, and BHASHINI_CALLBACK_HOSTS before using runtime translation."
  );
}

// Cache: `${source}:${target}` -> { serviceId, endpoint, authKey, authValue }
const pipelineCache = new Map();

/**
 * Step 1 — resolve the translation pipeline for a language pair.
 * Returns the serviceId + the dynamically-issued inference endpoint/auth.
 */
async function resolvePipeline(sourceLang, targetLang) {
  if (!CALLBACK_HOSTS.length) {
    throw new Error("BHASHINI_CALLBACK_HOSTS must contain comma-separated exact callback hostnames.");
  }

  const cacheKey = `${sourceLang}:${targetLang}`;
  if (pipelineCache.has(cacheKey)) return pipelineCache.get(cacheKey);

  const res = await fetch(CONFIG_URL, {
    method: "POST",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      userID: USER_ID,
      ulcaApiKey: API_KEY,
    },
    body: JSON.stringify({
      pipelineTasks: [
        {
          taskType: TRANSLATION_TASK,
          config: { language: { sourceLanguage: sourceLang, targetLanguage: targetLang } },
        },
      ],
      pipelineRequestConfig: { pipelineId: PIPELINE_ID },
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Bhashini config failed (${res.status}) for ${cacheKey}: ${body}`);
  }

  const data = await res.json();

  // serviceId for the translation task
  const taskConfig = data.pipelineResponseConfig?.find((t) => t.taskType === TRANSLATION_TASK);
  const serviceId = taskConfig?.config?.[0]?.serviceId;

  // dynamically-issued inference endpoint + auth header
  const inference = data.pipelineInferenceAPIEndPoint;
  const endpoint = validateCallbackUrl(inference?.callbackUrl);
  const authKey = inference?.inferenceApiKey?.name;
  const authValue = inference?.inferenceApiKey?.value;

  if (!serviceId) {
    throw new Error(`Bhashini config incomplete for ${cacheKey}: translation service ID is missing.`);
  }

  if (inference?.inferenceApiKey && !isValidInferenceKey(authKey, authValue)) {
    throw new Error("Bhashini returned an invalid inference API key header.");
  }

  const resolved = { serviceId, endpoint, authKey, authValue };
  pipelineCache.set(cacheKey, resolved);
  return resolved;
}

/**
 * Step 2 — translate an array of strings.
 * Bhashini accepts a batch of {source} inputs and returns {target} outputs
 * in the same order. Empty/undefined inputs are passed through as "".
 *
 * @param {string[]} texts
 * @param {string} sourceLang  ISO code, e.g. "en"
 * @param {string} targetLang  ISO code, e.g. "ta", "bn", "te"
 * @returns {Promise<string[]>}
 */
export async function translateBatch(texts, sourceLang, targetLang) {
  if (!texts.length) return [];
  const { serviceId, endpoint, authKey, authValue } = await resolvePipeline(sourceLang, targetLang);

  const headers = new Headers({ "Content-Type": "application/json" });
  if (authKey && authValue) headers.set(authKey, authValue);

  const res = await fetch(endpoint, {
    method: "POST",
    redirect: "error",
    headers,
    body: JSON.stringify({
      pipelineTasks: [
        {
          taskType: TRANSLATION_TASK,
          config: {
            language: { sourceLanguage: sourceLang, targetLanguage: targetLang },
            serviceId,
          },
        },
      ],
      inputData: { input: texts.map((t) => ({ source: t ?? "" })) },
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Bhashini translate failed (${res.status}) ${sourceLang}->${targetLang}: ${body}`);
  }

  const data = await res.json();
  const output = data.pipelineResponse?.find((t) => t.taskType === TRANSLATION_TASK)?.output || [];
  // output is [{ source, target }] aligned to input order
  return texts.map((_, i) => output[i]?.target ?? "");
}

/**
 * Translate a single string (convenience).
 */
export async function translateText(text, sourceLang, targetLang) {
  const [out] = await translateBatch([text], sourceLang, targetLang);
  return out;
}
