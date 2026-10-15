import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { validateAssistRequest } from '../controllers/aiController.js';
import {
  appendConversation,
  conversationLimits,
  createConversation,
  getConversation,
  hasConversation,
  resolveConversationContext,
  resolveSessionId,
} from '../services/conversationService.js';

const priorTurn = (message, answer = 'Please check the matching service record.') => [
  { role: 'user', content: message },
  { role: 'assistant', content: answer },
];

test('Aadhaar to birth-certificate requests do not inherit Aadhaar context', () => {
  const result = resolveConversationContext(
    'I need a birth certificate',
    priorTurn('I lost my Aadhaar card')
  );

  assert.equal(result.retrievalQuery, 'I need a birth certificate');
  assert.equal(result.usedHistory, false);
  assert.deepEqual(result.contextHistory, []);
});

test('PAN to scholarship requests do not inherit PAN context', () => {
  const result = resolveConversationContext(
    'How do I apply for a scholarship?',
    priorTurn('How do I apply for a new PAN card?')
  );

  assert.equal(result.retrievalQuery, 'How do I apply for a scholarship?');
  assert.equal(result.usedHistory, false);
  assert.deepEqual(result.contextHistory, []);
});

test('a referential document follow-up uses only the immediately preceding turn', () => {
  const history = [
    ...priorTurn('I need to apply for a PAN card', 'Use the PAN service.'),
    ...priorTurn('I lost my Aadhaar card', 'The Aadhaar service can help with recovery.'),
  ];
  const result = resolveConversationContext('What documents do I need for that?', history);

  assert.equal(result.retrievalQuery, 'What documents do I need for that? I lost my Aadhaar card');
  assert.equal(result.usedHistory, true);
  assert.deepEqual(result.contextHistory, history.slice(-2));
});

test('explicit new-topic language does not reuse prior context', () => {
  const result = resolveConversationContext(
    'Different question: how do I update my ration card?',
    priorTurn('I need help with my passport')
  );

  assert.equal(result.usedHistory, false);
  assert.equal(result.retrievalQuery, 'Different question: how do I update my ration card?');
});

test('malformed session IDs and oversized user messages are rejected', () => {
  assert.throws(
    () => validateAssistRequest({ message: 'Help', sessionId: 'known-session-id' }),
    (error) => error.statusCode === 400
  );
  assert.throws(
    () => validateAssistRequest({ message: 'x'.repeat(1001) }),
    (error) => error.statusCode === 400
  );
  assert.throws(
    () => validateAssistRequest({ message: 'Help', sessionId: 42 }),
    (error) => error.statusCode === 400
  );
  assert.throws(() => validateAssistRequest(null), (error) => error.statusCode === 400);
  assert.equal(validateAssistRequest({ message: 'Help' }).message, 'Help');
});

test('sessions remain isolated by their unguessable bearer IDs', () => {
  const firstSessionId = createConversation();
  const secondSessionId = createConversation();
  appendConversation(firstSessionId, [{ role: 'user', content: 'Aadhaar question' }]);
  appendConversation(secondSessionId, [{ role: 'user', content: 'PAN question' }]);

  assert.match(firstSessionId, /^[0-9a-f-]{36}$/i);
  assert.notEqual(firstSessionId, secondSessionId);
  assert.equal(getConversation(firstSessionId)[0].content, 'Aadhaar question');
  assert.equal(getConversation(secondSessionId)[0].content, 'PAN question');
  assert.equal(getConversation(randomUUID()).length, 0);
  assert.equal(appendConversation(randomUUID(), [{ role: 'user', content: 'injected' }]).length, 0);
  assert.equal(getConversation(secondSessionId)[0].content, 'PAN question');
});

test('unknown supplied IDs are replaced rather than claimed as session keys', () => {
  const supplied = randomUUID();
  const resolved = resolveSessionId(supplied);

  assert.notEqual(resolved, supplied);
  assert.equal(hasConversation(supplied), false);
  assert.equal(hasConversation(resolved), true);
  assert.equal(resolveSessionId(resolved), resolved);
});

test('session history and message lengths stay bounded', () => {
  const sessionId = createConversation();
  appendConversation(sessionId, Array.from({ length: conversationLimits.MAX_MESSAGES + 2 }, (_, index) => ({
    role: 'user',
    content: `${index}:${'x'.repeat(conversationLimits.MAX_MESSAGE_LENGTH + 10)}`,
  })));
  const history = getConversation(sessionId);

  assert.equal(history.length, conversationLimits.MAX_MESSAGES);
  assert.ok(history.every((message) => message.content.length <= conversationLimits.MAX_MESSAGE_LENGTH));
});

test('expired sessions are no longer readable or appendable', { concurrency: false }, () => {
  const originalNow = Date.now;
  let now = originalNow();
  Date.now = () => now;

  try {
    const sessionId = createConversation();
    appendConversation(sessionId, [{ role: 'user', content: 'private message' }]);
    now += conversationLimits.SESSION_TTL_MS + 1;

    assert.equal(hasConversation(sessionId), false);
    assert.deepEqual(getConversation(sessionId), []);
    assert.deepEqual(appendConversation(sessionId, [{ role: 'user', content: 'late message' }]), []);
  } finally {
    Date.now = originalNow;
  }
});
