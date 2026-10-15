import { randomUUID } from "node:crypto";
import { expandAliases, normalizeText, tokenize } from "./retrievalNormalization.js";

const MAX_SESSIONS = 500;
const MAX_MESSAGES = 12;
const MAX_MESSAGE_LENGTH = 4000;
const SESSION_TTL_MS = 30 * 60 * 1000;
const SESSION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const sessions = new Map();

const SERVICE_TOPICS = [
  "aadhaar", "uidai", "pan", "passport", "birth certificate", "death certificate",
  "driving licence", "driving license", "voter id", "ration card", "pension",
  "scholarship", "epf", "epfo", "provident fund", "gst", "cyber crime",
  "digilocker", "digi locker", "health id", "ayushman", "job", "employment",
];
const CONTINUATION_SIGNALS = new Set([
  "that", "this", "it", "there", "those", "these", "same", "documents", "document",
  "eligibility", "status", "steps", "fees", "fee", "balance", "renewal", "renew",
  "track", "tracking", "process", "requirements", "requirement",
]);
const NEW_TOPIC_SIGNALS = ["new topic", "different question", "another question", "different issue", "unrelated question"];

const cleanMessage = (message) => ({
  role: message.role === "assistant" ? "assistant" : "user",
  content: String(message.content || "").slice(0, MAX_MESSAGE_LENGTH),
});

const pruneExpiredSessions = (now = Date.now()) => {
  for (const [sessionId, session] of sessions) {
    if (session.expiresAt <= now) sessions.delete(sessionId);
  }
};

const touchSession = (sessionId, session) => {
  session.expiresAt = Date.now() + SESSION_TTL_MS;
  sessions.delete(sessionId);
  sessions.set(sessionId, session);
};

export const isValidSessionId = (sessionId) =>
  typeof sessionId === "string" && SESSION_ID_PATTERN.test(sessionId);

export const createConversation = () => {
  pruneExpiredSessions();
  const sessionId = randomUUID();
  sessions.set(sessionId, { messages: [], expiresAt: Date.now() + SESSION_TTL_MS });

  while (sessions.size > MAX_SESSIONS) {
    sessions.delete(sessions.keys().next().value);
  }

  return sessionId;
};

export const resolveSessionId = (suppliedSessionId) =>
  isValidSessionId(suppliedSessionId) && hasConversation(suppliedSessionId)
    ? suppliedSessionId
    : createConversation();

export const hasConversation = (sessionId) => {
  if (!isValidSessionId(sessionId)) return false;
  pruneExpiredSessions();
  const session = sessions.get(sessionId);
  if (!session) return false;
  touchSession(sessionId, session);
  return true;
};

export const getConversation = (sessionId) => {
  if (!hasConversation(sessionId)) return [];
  return sessions.get(sessionId).messages.map((message) => ({ ...message }));
};

export const appendConversation = (sessionId, messages) => {
  if (!hasConversation(sessionId) || !Array.isArray(messages)) return [];
  const session = sessions.get(sessionId);
  session.messages = [...session.messages, ...messages.map(cleanMessage)].slice(-MAX_MESSAGES);
  touchSession(sessionId, session);
  return session.messages.map((message) => ({ ...message }));
};

const hasServiceTopic = (message) => {
  const normalized = ` ${normalizeText(message)} `;
  const expanded = new Set(expandAliases(tokenize(message)));
  return SERVICE_TOPICS.some((topic) => {
    const normalizedTopic = normalizeText(topic);
    return normalized.includes(` ${normalizedTopic} `)
      || normalizedTopic.split(" ").every((token) => expanded.has(token));
  });
};

const isExplicitNewTopic = (message) => {
  const normalized = normalizeText(message);
  return NEW_TOPIC_SIGNALS.some((signal) => normalized.includes(normalizeText(signal)));
};

export const resolveConversationContext = (message, history = []) => {
  const previousUserIndex = Array.isArray(history)
    ? history.map((item) => item?.role).lastIndexOf("user")
    : -1;
  const previousUser = previousUserIndex >= 0 ? history[previousUserIndex] : null;
  const tokens = tokenize(message);
  const needsContext = Boolean(previousUser)
    && !hasServiceTopic(message)
    && !isExplicitNewTopic(message)
    && tokens.some((token) => CONTINUATION_SIGNALS.has(token));

  if (!needsContext) {
    return { retrievalQuery: message, contextHistory: [], usedHistory: false };
  }

  const priorAssistant = history[previousUserIndex + 1]?.role === "assistant"
    ? history[previousUserIndex + 1]
    : null;
  const contextHistory = [previousUser, priorAssistant]
    .filter(Boolean)
    .map(cleanMessage);

  return {
    retrievalQuery: `${message} ${previousUser.content}`.trim(),
    contextHistory,
    usedHistory: true,
  };
};

export const conversationLimits = {
  MAX_MESSAGES,
  MAX_SESSIONS,
  MAX_MESSAGE_LENGTH,
  SESSION_TTL_MS,
};
