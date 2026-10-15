import asyncHandler from "../middleware/asyncHandler.js";
import { retrieveRelevantServices } from "../services/retrievalService.js";
import { assistWithServices } from "../services/aiService.js";
import {
  appendConversation,
  createConversation,
  getConversation,
  isValidSessionId,
  resolveSessionId,
  resolveConversationContext,
} from "../services/conversationService.js";
import { evaluateGrounding, buildSafeFallback, GROUNDING_STATUS } from "../services/grounding/groundingPolicy.js";

export const validateAssistRequest = (body = {}) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    const error = new Error("A valid JSON request body is required.");
    error.statusCode = 400;
    throw error;
  }

  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) {
    const error = new Error("Please describe what you need help with.");
    error.statusCode = 400;
    throw error;
  }
  if (message.length > 1000) {
    const error = new Error("Please keep your request under 1000 characters.");
    error.statusCode = 400;
    throw error;
  }

  if (body.sessionId !== undefined && body.sessionId !== null && typeof body.sessionId !== "string") {
    const error = new Error("A valid conversation session is required.");
    error.statusCode = 400;
    throw error;
  }
  const suppliedSessionId = typeof body.sessionId === "string" ? body.sessionId.trim() : "";
  if (suppliedSessionId && !isValidSessionId(suppliedSessionId)) {
    const error = new Error("A valid conversation session is required.");
    error.statusCode = 400;
    throw error;
  }

  return { message, suppliedSessionId };
};

export const assist = asyncHandler(async (req, res) => {
  const { message, suppliedSessionId } = validateAssistRequest(req.body);
  const sessionId = suppliedSessionId ? resolveSessionId(suppliedSessionId) : createConversation();
  const history = getConversation(sessionId);
  const conversationContext = resolveConversationContext(message, history);
  const { retrievalQuery } = conversationContext;

  console.log(`[AI] Retrieval query mode: ${conversationContext.usedHistory ? "conversation-context" : "current-request"}`);

  const retrievedServices = await retrieveRelevantServices(retrievalQuery, 5);
  const grounding = evaluateGrounding(retrievalQuery, retrievedServices, { maxRecommendations: 3 });
  console.log(`[GROUNDING] retrieved=${grounding.metadata.retrievedCount} accepted=${grounding.metadata.acceptedCount} rejected=${grounding.metadata.rejectedCount} status=${grounding.status}`);

  if (grounding.status !== GROUNDING_STATUS.VERIFIED_MATCH) {
    const fallback = buildSafeFallback(message, grounding.status, {
      retrievedCount: grounding.metadata.retrievedCount,
      rejectedServices: grounding.rejectedServices,
      reason: grounding.reason,
      intent: retrievalQuery,
      maxRecommendations: 3,
    });

    appendConversation(sessionId, [
      { role: "user", content: message },
      { role: "assistant", content: fallback.answer },
    ]);

    return res.status(200).json({
      success: true,
      data: {
        ...fallback,
        sessionId,
        serviceMatchStatus: fallback.status,
        answerVerificationStatus: "NOT_INDEPENDENTLY_VERIFIED",
        status: fallback.status,
        grounding: fallback.grounding,
        audit: {
          ...fallback.audit,
          intent: retrievalQuery,
          currentMessage: message,
          contextUsed: conversationContext.usedHistory,
        },
      },
    });
  }

  const result = await assistWithServices(
    message,
    grounding.verifiedServices,
    conversationContext.contextHistory,
    { grounding }
  );

  appendConversation(sessionId, [
    { role: "user", content: message },
    {
      role: "assistant",
      content: `${result.answer}\nDirectory records discussed: ${(result.recommendedServices || []).map((service) => service.name).join(", ")}`,
    },
  ]);

  res.status(200).json({
    success: true,
    data: {
      ...result,
      sessionId,
      serviceMatchStatus: result.serviceMatchStatus || result.status || GROUNDING_STATUS.INSUFFICIENT_EVIDENCE,
      answerVerificationStatus: result.answerVerificationStatus || "NOT_INDEPENDENTLY_VERIFIED",
      status: result.status || GROUNDING_STATUS.INSUFFICIENT_EVIDENCE,
      grounding: result.grounding || grounding,
      audit: {
        ...result.audit,
        intent: retrievalQuery,
        currentMessage: message,
        contextUsed: conversationContext.usedHistory,
        retrieval: {
          ...result.audit?.retrieval,
          candidateCount: grounding.metadata.retrievedCount,
          approvedCount: grounding.metadata.approvedCount ?? grounding.verifiedServices.length,
          rejectedCount: grounding.metadata.rejectedCount,
          returnedRecommendationCount: result.recommendedServices?.length || 0,
        },
        grounding: {
          ...result.audit?.grounding,
          status: grounding.status,
        },
      },
    },
  });
});