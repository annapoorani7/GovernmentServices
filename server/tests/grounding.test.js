import test from 'node:test';
import assert from 'node:assert/strict';

import { evaluateGrounding, isAadhaarLostIntent, isAadhaarServiceIntent, isExplicitDigiLockerIntent, buildSafeFallback } from '../services/grounding/groundingPolicy.js';
import { assistWithServices, restrictModelLinks } from '../services/aiService.js';
import { rankServices } from '../services/retrievalService.js';

const aadhaarService = {
  _id: 'aadhaar-1',
  name: 'Aadhaar (UIDAI)',
  description: 'Apply for a new Aadhaar, update details, and recover a lost Aadhaar card.',
  officialLink: 'https://uidai.gov.in/',
  category: { name: 'Identity' },
  keywords: ['aadhaar', 'uidai', 'identity'],
  eligibilitySummary: 'Residents can apply or update Aadhaar details using official UIDAI procedures.',
  requiredDocuments: ['Aadhaar enrolment slip', 'proof of identity'],
  commonUseCases: ['lost aadhaar card', 'update aadhaar'],
};

const digilockerService = {
  _id: 'digilocker-1',
  name: 'DigiLocker',
  description: 'Store and share government-issued documents digitally.',
  officialLink: 'https://www.digilocker.gov.in/',
  category: { name: 'Education' },
  keywords: ['digilocker', 'documents', 'certificate', 'aadhaar'],
  eligibilitySummary: 'Users can store and share documents online.',
  requiredDocuments: ['Aadhaar'],
  commonUseCases: ['store documents', 'share digital documents'],
};

const duplicateService = {
  ...aadhaarService,
  _id: 'aadhaar-1',
  name: 'Aadhaar (UIDAI)',
};

const secondAadhaarService = {
  _id: 'aadhaar-2',
  name: 'Aadhaar Correction / Update',
  description: 'Update demographic details and correct Aadhaar information.',
  officialLink: 'https://uidai.gov.in/',
  category: { name: 'Identity' },
  keywords: ['aadhaar', 'update', 'correction'],
  eligibilitySummary: 'Residents can update Aadhaar details using the official portal.',
  requiredDocuments: ['Aadhaar number'],
  commonUseCases: ['update aadhaar', 'correct aadhaar information'],
};

const panService = {
  _id: 'pan-1',
  name: 'PAN Card (Income Tax)',
  description: 'Apply for a new PAN, correct existing PAN details, link PAN with Aadhaar and download e-PAN instantly.',
  officialLink: 'https://www.incometax.gov.in/',
  category: { name: 'Taxation' },
  keywords: ['pan', 'permanent account number', 'tax', 'income tax', 'e-pan'],
};

const epfoService = {
  _id: 'epfo-001',
  name: 'EPFO (Provident Fund)',
  description: 'Check PF balance and submit provident fund claims.',
  officialLink: 'https://epfo.gov.in/',
  category: { name: 'Employment' },
  keywords: ['epf', 'epfo', 'provident fund', 'pf', 'uan'],
  commonUseCases: ['Manage a provident fund account'],
};

const unrelatedPanMentionService = {
  _id: 'health-001',
  name: 'National Health Benefits Portal',
  description: 'Manage health benefits and check PAN details for identity verification.',
  officialLink: 'https://health.example.gov.in/',
  category: { name: 'Health' },
};

const panKeywordsOnlyService = {
  _id: 'benefits-002',
  name: 'Family Benefits Portal',
  description: 'Apply for household support and family benefits.',
  officialLink: 'https://benefits.example.gov.in/',
  category: { name: 'Welfare' },
  keywords: ['pan', 'permanent account number'],
};

const unrelatedDigiLockerMentionService = {
  _id: 'education-002',
  name: 'National Education Portal',
  description: 'Education certificates can be stored and shared using DigiLocker.',
  officialLink: 'https://education.example.gov.in/',
  category: { name: 'Education' },
  keywords: ['digilocker', 'documents', 'store', 'share'],
};

const companyPortalService = {
  _id: 'company-001',
  name: 'Company Registration Portal',
  description: 'Register a company and manage corporate filings.',
  officialLink: 'https://company.example.gov.in/',
  category: { name: 'Business' },
};

const descriptionOnlyBirthCertificateService = {
  _id: 'documents-001',
  name: 'Government Documents Portal',
  description: 'Users can apply for a birth certificate through this portal.',
  officialLink: 'https://documents.example.gov.in/',
  category: { name: 'Public Services' },
  keywords: ['birth certificate', 'application'],
  commonUseCases: ['Manage government records'],
};

const incomeTaxOnlyService = {
  _id: 'tax-001',
  name: 'Income Tax e-Filing',
  description: 'File income tax returns and manage tax payments.',
  officialLink: 'https://incometax.example.gov.in/',
  category: { name: 'Taxation' },
  keywords: ['income certificate'],
  commonUseCases: ['File income tax returns'],
};

test('Aadhaar lost query keeps the Aadhaar service and rejects weak DigiLocker overlap', () => {
  const result = evaluateGrounding('I lost my Aadhaar card', [digilockerService, aadhaarService]);

  assert.equal(result.status, 'VERIFIED_MATCH');
  assert.equal(result.allowed, true);
  assert.ok(result.verifiedServices.some((service) => service.name === 'Aadhaar (UIDAI)'));
  assert.ok(result.rejectedServices.some((service) => service.serviceName === 'DigiLocker'));
  assert.ok(!result.verifiedServices.some((service) => service.name === 'DigiLocker'));
  assert.equal(result.metadata.acceptedCount, 1);
});

test('Aadhaar address correction keeps Aadhaar and rejects DigiLocker', () => {
  const result = evaluateGrounding('My Aadhaar address is wrong', [digilockerService, aadhaarService]);

  assert.equal(result.status, 'VERIFIED_MATCH');
  assert.ok(result.verifiedServices.some((service) => service.name === 'Aadhaar (UIDAI)'));
  assert.ok(result.rejectedServices.some((service) => service.serviceName === 'DigiLocker'));
});

test('New Aadhaar application keeps Aadhaar and rejects DigiLocker', () => {
  const result = evaluateGrounding('How do I get a new Aadhaar card?', [digilockerService, aadhaarService]);

  assert.equal(result.status, 'VERIFIED_MATCH');
  assert.ok(result.verifiedServices.some((service) => service.name === 'Aadhaar (UIDAI)'));
  assert.ok(result.rejectedServices.some((service) => service.serviceName === 'DigiLocker'));
});

test('Explicit Aadhaar storage in DigiLocker keeps DigiLocker eligible', () => {
  const result = evaluateGrounding('I want to store my Aadhaar in DigiLocker', [digilockerService, aadhaarService]);

  assert.equal(result.status, 'VERIFIED_MATCH');
  assert.ok(result.verifiedServices.some((service) => service.name === 'DigiLocker'));
});

test('Explicit DigiLocker usage remains eligible', () => {
  const result = evaluateGrounding('How do I use DigiLocker?', [digilockerService]);

  assert.equal(result.status, 'VERIFIED_MATCH');
  assert.ok(result.verifiedServices.some((service) => service.name === 'DigiLocker'));
});

test('DigiLocker document actions with Aadhaar context are not classified as Aadhaar service intent', () => {
  const message = 'How do I store and share my Aadhaar document in DigiLocker?';
  assert.equal(isExplicitDigiLockerIntent(message), true);
  assert.equal(isAadhaarServiceIntent(message), false);

  const result = evaluateGrounding(message, [digilockerService, aadhaarService]);
  assert.ok(result.verifiedServices.some((service) => service.name === 'DigiLocker'));
  assert.ok(!result.verifiedServices.some((service) => service.name === 'Aadhaar (UIDAI)'));
});

test('Aadhaar application and update requests remain classified as Aadhaar service intent', () => {
  assert.equal(isAadhaarServiceIntent('I want to apply for a new Aadhaar card'), true);
  assert.equal(isAadhaarServiceIntent('I need to update my Aadhaar details'), true);
});

test('PAN application keeps the catalogue PAN service eligible', () => {
  const result = evaluateGrounding('I need to apply for a new PAN card', [panService, aadhaarService]);

  assert.equal(result.status, 'VERIFIED_MATCH');
  assert.ok(result.verifiedServices.some((service) => service.name === 'PAN Card (Income Tax)'));
  assert.ok(result.rejectedServices.some((service) => service.serviceName === 'Aadhaar (UIDAI)'));
});

test('PAN application rejects unrelated services that mention PAN only in their description', () => {
  const result = evaluateGrounding('I need to apply for a new PAN card', [unrelatedPanMentionService]);

  assert.equal(result.allowed, false);
  assert.equal(result.status, 'INSUFFICIENT_EVIDENCE');
  assert.deepEqual(result.verifiedServices, []);
  assert.match(result.rejectedServices[0].reason, /PAN application/);
});

test('PAN correction selects the canonical PAN service', () => {
  const result = evaluateGrounding('I need to correct my PAN details', [panService, aadhaarService]);

  assert.equal(result.status, 'VERIFIED_MATCH');
  assert.deepEqual(result.verifiedServices.map((service) => service.name), ['PAN Card (Income Tax)']);
});

test('PAN and Aadhaar linking selects the canonical PAN service', () => {
  const result = evaluateGrounding('How do I link my PAN with Aadhaar?', [panService, aadhaarService]);

  assert.equal(result.status, 'VERIFIED_MATCH');
  assert.ok(result.verifiedServices.some((service) => service.name === 'PAN Card (Income Tax)'));
  assert.ok(!result.verifiedServices.some((service) => service.name === 'Aadhaar (UIDAI)'));
});

test('e-PAN download selects the canonical PAN service', () => {
  const result = evaluateGrounding('I need to download my e-PAN', [panService, aadhaarService]);

  assert.equal(result.status, 'VERIFIED_MATCH');
  assert.deepEqual(result.verifiedServices.map((service) => service.name), ['PAN Card (Income Tax)']);
});

test('PAN identity in generic keywords cannot impersonate the PAN service', () => {
  const ranked = rankServices([panKeywordsOnlyService], 'I need to apply for a new PAN card', 5);
  const result = evaluateGrounding('I need to apply for a new PAN card', ranked.length ? ranked : [panKeywordsOnlyService]);

  assert.equal(result.allowed, false);
  assert.deepEqual(result.verifiedServices, []);
  assert.match(result.rejectedServices[0].reason, /PAN application/);
});

test('canonical PAN identity alone cannot establish an unsupported requested task', () => {
  const limitedPanService = {
    ...panService,
    description: 'Manage a Permanent Account Number and related tax information.',
    commonUseCases: [],
  };
  const result = evaluateGrounding('I need to apply for a new PAN card', [limitedPanService]);

  assert.equal(result.allowed, false);
  assert.deepEqual(result.verifiedServices, []);
  assert.match(result.rejectedServices[0].reason, /does not establish PAN application support/);
});

test('substring overlap inside company does not score as a PAN match', () => {
  const result = evaluateGrounding('PAN', [companyPortalService]);

  assert.equal(result.allowed, false);
  assert.equal(result.verifiedServices.length, 0);
  assert.equal(result.rejectedServices[0].score, 0);
});

test('a description-only certificate mention cannot establish service identity', () => {
  const result = evaluateGrounding('How do I apply for a birth certificate?', [descriptionOnlyBirthCertificateService]);

  assert.equal(result.allowed, false);
  assert.deepEqual(result.verifiedServices, []);
  assert.match(result.rejectedServices[0].reason, /identity/i);
});

test('income tax record does not match an income certificate request by shared words', () => {
  const result = evaluateGrounding('How do I get an income certificate?', [incomeTaxOnlyService]);

  assert.equal(result.allowed, false);
  assert.deepEqual(result.verifiedServices, []);
});

test('PAN document storage in DigiLocker selects DigiLocker, not PAN application', () => {
  const message = 'How do I store my PAN in DigiLocker?';
  const result = evaluateGrounding(message, [panService, digilockerService]);

  assert.equal(result.status, 'VERIFIED_MATCH');
  assert.deepEqual(result.verifiedServices.map((service) => service.name), ['DigiLocker']);
});

test('EPF balance follow-up matches the EPFO catalogue through controlled aliases', () => {
  const result = evaluateGrounding(
    'How do I check my balance? I recently lost my job and need help with EPF.',
    [epfoService]
  );

  assert.equal(result.status, 'VERIFIED_MATCH');
  assert.deepEqual(result.verifiedServices.map((service) => service.name), ['EPFO (Provident Fund)']);
});

test('DigiLocker intent rejects unrelated services supported only by keyword overlap', () => {
  const message = 'How do I use DigiLocker to store documents?';
  const result = evaluateGrounding(message, [digilockerService, unrelatedDigiLockerMentionService]);

  assert.equal(result.status, 'VERIFIED_MATCH');
  assert.deepEqual(result.verifiedServices.map((service) => service.name), ['DigiLocker']);
  assert.ok(result.rejectedServices.some((service) => service.serviceName === 'National Education Portal'));
});

test('Aadhaar service intent detects action signals but not every Aadhaar mention', () => {
  assert.equal(isAadhaarServiceIntent('Update Aadhaar details!'), true);
  assert.equal(isAadhaarServiceIntent('I want to store my Aadhaar in DigiLocker.'), false);
});

test('Weak or irrelevant matches are rejected when no verified evidence is strong enough', () => {
  const result = evaluateGrounding('Can the government give me free cryptocurrency?', [digilockerService]);

  assert.equal(result.status, 'INSUFFICIENT_EVIDENCE');
  assert.equal(result.allowed, false);
  assert.deepEqual(result.verifiedServices, []);
});

test('Duplicate services are deduplicated before the LLM sees them', () => {
  const result = evaluateGrounding('I need Aadhaar help', [duplicateService, aadhaarService]);

  assert.equal(result.metadata.acceptedCount, 1);
  assert.equal(result.verifiedServices.length, 1);
  assert.equal(result.verifiedServices[0].name, 'Aadhaar (UIDAI)');
});

test('duplicate normalized service names with different IDs are deduplicated', () => {
  const sameNameDifferentId = { ...aadhaarService, _id: 'aadhaar-copy', name: ' aadhaar uidai ' };
  const result = evaluateGrounding('I need Aadhaar help', [aadhaarService, sameNameDifferentId]);

  assert.equal(result.verifiedServices.length, 1);
  assert.equal(result.rejectedServices.length, 1);
  assert.match(result.rejectedServices[0].reason, /Duplicate service/);
});

test('distinct Aadhaar service names remain eligible as separate records', () => {
  const result = evaluateGrounding('I need Aadhaar help', [aadhaarService, secondAadhaarService], { maxRecommendations: 2 });

  assert.equal(result.verifiedServices.length, 2);
  assert.deepEqual(result.verifiedServices.map((service) => service.name), [
    'Aadhaar (UIDAI)',
    'Aadhaar Correction / Update',
  ]);
});

test('Maximum recommendation count is enforced', () => {
  const result = evaluateGrounding('I need Aadhaar help', [aadhaarService, secondAadhaarService], { maxRecommendations: 2 });

  assert.equal(result.verifiedServices.length, 2);
  assert.equal(result.metadata.acceptedCount, 2);
});

test('Missing service data causes rejection for safety', () => {
  const invalidService = { ...aadhaarService, officialLink: 'not-a-url' };
  const result = evaluateGrounding('I need Aadhaar help', [invalidService]);

  assert.equal(result.allowed, false);
  assert.equal(result.status, 'INSUFFICIENT_EVIDENCE');
});

test('malformed and credential-bearing URLs are rejected', () => {
  const invalidServices = [
    { ...aadhaarService, officialLink: 'javascript:alert(1)' },
    { ...aadhaarService, officialLink: 'https://user:password@uidai.gov.in/' },
  ];
  const result = evaluateGrounding('I need Aadhaar help', invalidServices);

  assert.equal(result.allowed, false);
  assert.equal(result.rejectedServices.length, invalidServices.length);
  assert.equal(result.metadata.invalidCount, invalidServices.length);
});

test('catalogue URL syntax is not represented as authoritative domain verification', () => {
  const suspiciousButSyntacticallyValid = {
    ...aadhaarService,
    officialLink: 'https://uidai.gov.in.example.com/',
  };
  const result = evaluateGrounding('I need Aadhaar help', [suspiciousButSyntacticallyValid]);

  assert.equal(result.allowed, true);
  assert.match(result.metadata.officialUrlAssessment, /DOMAIN_NOT_INDEPENDENTLY_VERIFIED/);
});

test('invalid recommendation limits use the safe default and report limit exclusions', () => {
  const additionalAadhaarService = {
    ...secondAadhaarService,
    _id: 'aadhaar-3',
    name: 'Aadhaar Enrolment Service',
    description: 'Apply for a new Aadhaar and recover an enrolment record.',
    commonUseCases: ['Apply for a new Aadhaar'],
  };
  const fourthAadhaarService = {
    ...secondAadhaarService,
    _id: 'aadhaar-4',
    name: 'Aadhaar Recovery Service',
  };
  const services = [aadhaarService, secondAadhaarService, additionalAadhaarService, fourthAadhaarService];

  for (const limit of [0, -1, 1.5, 11, '2']) {
    const result = evaluateGrounding('I need Aadhaar help', services, { maxRecommendations: limit });

    assert.equal(result.verifiedServices.length, 3);
    assert.equal(result.metadata.maxRecommendations, 3);
    assert.equal(result.metadata.approvedCount, 4);
    assert.equal(result.metadata.acceptedCount, 3);
    assert.equal(result.metadata.limitExcludedCount, 1);
    assert.equal(result.metadata.rejectedCount, result.rejectedServices.length);
    assert.match(result.rejectedServices.at(-1).reason, /limit exceeded/i);
  }
});

test('ambiguous requests ask for clarification without reporting approved recommendations', () => {
  const result = evaluateGrounding('I need help', [aadhaarService]);

  assert.equal(result.status, 'CLARIFICATION_REQUIRED');
  assert.equal(result.allowed, false);
  assert.deepEqual(result.verifiedServices, []);
  assert.equal(result.metadata.acceptedCount, 0);
  assert.equal(result.metadata.rejectedCount, result.rejectedServices.length);
});

test('invalid records are rejected without preventing a valid service from grounding', () => {
  const result = evaluateGrounding('I need Aadhaar help', [null, aadhaarService]);

  assert.equal(result.allowed, true);
  assert.equal(result.verifiedServices.length, 1);
  assert.equal(result.rejectedServices.length, 1);
  assert.equal(result.rejectedServices[0].serviceName, 'Unknown service');
  assert.match(result.rejectedServices[0].reason, /Invalid service record/);
});

test('only invalid records fail closed and are recorded as rejected', () => {
  const result = evaluateGrounding('I need Aadhaar help', [null, undefined, 'not a service']);

  assert.equal(result.allowed, false);
  assert.equal(result.status, 'INSUFFICIENT_EVIDENCE');
  assert.deepEqual(result.verifiedServices, []);
  assert.equal(result.rejectedServices.length, 3);
  assert.equal(result.metadata.rejectedCount, 3);
});

test('arrays and malformed schema-shaped records are rejected safely', () => {
  const malformedRecords = [
    [],
    { ...aadhaarService, name: ['Aadhaar'] },
    { ...aadhaarService, description: { text: 'Aadhaar' } },
    { ...aadhaarService, category: { _id: 'category-1' } },
    { ...aadhaarService, keywords: 'aadhaar' },
  ];
  const result = evaluateGrounding('I need Aadhaar help', malformedRecords);

  assert.equal(result.allowed, false);
  assert.deepEqual(result.verifiedServices, []);
  assert.equal(result.rejectedServices.length, malformedRecords.length);
});

test('malformed ID string conversion cannot crash evaluation', () => {
  const service = {
    ...aadhaarService,
    _id: { toString() { throw new Error('invalid id'); } },
  };
  const result = evaluateGrounding('I need Aadhaar help', [service]);

  assert.equal(result.allowed, true);
  assert.equal(result.verifiedServices.length, 1);
});

test('missing grounding decision fails closed in assistWithServices', async () => {
  const result = await assistWithServices('I need to apply for a new PAN card', [panService]);

  assert.equal(result.status, 'INSUFFICIENT_EVIDENCE');
  assert.equal(result.grounded, false);
  assert.deepEqual(result.recommendedServices, []);
});

test('missing Hugging Face configuration uses the deterministic grounded fallback', async () => {
  const originalProvider = process.env.AI_PROVIDER;
  const originalHfKey = process.env.HF_API_KEY;
  process.env.AI_PROVIDER = 'huggingface';
  delete process.env.HF_API_KEY;

  try {
    const grounding = evaluateGrounding('I need to apply for a new PAN card', [panService]);
    const result = await assistWithServices('I need to apply for a new PAN card', grounding.verifiedServices, [], { grounding });

    assert.equal(result.provider, 'retrieval-fallback');
    assert.equal(result.status, 'VERIFIED_MATCH');
    assert.equal(result.serviceMatchStatus, 'VERIFIED_MATCH');
    assert.equal(result.answerVerificationStatus, 'NOT_INDEPENDENTLY_VERIFIED');
    assert.equal(result.grounded, false);
    assert.ok(result.recommendedServices.some((service) => service.name === 'PAN Card (Income Tax)'));
  } finally {
    if (originalProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = originalProvider;
    if (originalHfKey === undefined) delete process.env.HF_API_KEY;
    else process.env.HF_API_KEY = originalHfKey;
  }
});

test('model links keep only approved catalogue URLs across Markdown and punctuation', () => {
  const result = restrictModelLinks(
    'Use [UIDAI](https://uidai.gov.in/). Direct: https://uidai.gov.in/, Markdown [fake](https://evil.example/path), plain https://evil.example/plain.',
    [aadhaarService]
  );

  assert.match(result, /\[UIDAI\]\(https:\/\/uidai\.gov\.in\/\)\./);
  assert.match(result, /Direct: https:\/\/uidai\.gov\.in\//);
  assert.doesNotMatch(result, /evil\.example/);
  assert.match(result, /fake/);
  assert.match(result, /unverified link omitted/);
});

test('Hugging Face output remains unverified and cannot introduce an unapproved URL', async () => {
  const originalProvider = process.env.AI_PROVIDER;
  const originalHfKey = process.env.HF_API_KEY;
  const originalFetch = globalThis.fetch;
  process.env.AI_PROVIDER = 'huggingface';
  process.env.HF_API_KEY = 'test-provider-key';
  globalThis.fetch = async () => new Response(JSON.stringify({
    choices: [{ message: { content: 'Use https://uidai.gov.in/. Avoid https://evil.example/.' } }],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });

  try {
    const grounding = evaluateGrounding('I lost my Aadhaar card', [aadhaarService]);
    const result = await assistWithServices('I lost my Aadhaar card', grounding.verifiedServices, [], { grounding });

    assert.equal(result.provider, 'huggingface');
    assert.equal(result.serviceMatchStatus, 'VERIFIED_MATCH');
    assert.equal(result.answerVerificationStatus, 'NOT_INDEPENDENTLY_VERIFIED');
    assert.equal(result.grounded, false);
    assert.match(result.answer, /https:\/\/uidai\.gov\.in\//);
    assert.doesNotMatch(result.answer, /evil\.example/);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = originalProvider;
    if (originalHfKey === undefined) delete process.env.HF_API_KEY;
    else process.env.HF_API_KEY = originalHfKey;
  }
});

test('OpenAI receives approved context only and returns an explicitly unverified explanation', async () => {
  const originalProvider = process.env.AI_PROVIDER;
  const originalOpenAiKey = process.env.OPENAI_API_KEY;
  const originalFetch = globalThis.fetch;
  let requestBody;
  process.env.AI_PROVIDER = 'openai';
  process.env.OPENAI_API_KEY = 'test-provider-key';
  globalThis.fetch = async (_url, options) => {
    requestBody = JSON.parse(options.body);
    return new Response(JSON.stringify({
      id: 'resp_test',
      object: 'response',
      status: 'completed',
      output: [{
        type: 'message',
        role: 'assistant',
        content: [{
          type: 'output_text',
          text: 'Use https://www.incometax.gov.in/. Do not use https://evil.example/.',
          annotations: [],
        }],
      }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const grounding = evaluateGrounding('I need to apply for a new PAN card', [panService]);
    const result = await assistWithServices(
      'I need to apply for a new PAN card',
      [unrelatedPanMentionService],
      [],
      { grounding }
    );

    assert.equal(result.provider, 'openai');
    assert.equal(result.serviceMatchStatus, 'VERIFIED_MATCH');
    assert.equal(result.answerVerificationStatus, 'NOT_INDEPENDENTLY_VERIFIED');
    assert.equal(result.grounded, false);
    assert.match(JSON.stringify(requestBody), /PAN Card \(Income Tax\)/);
    assert.doesNotMatch(JSON.stringify(requestBody), /National Health Benefits Portal/);
    assert.match(result.answer, /https:\/\/www\.incometax\.gov\.in\//);
    assert.doesNotMatch(result.answer, /evil\.example/);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = originalProvider;
    if (originalOpenAiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalOpenAiKey;
  }
});

test('retrieval fallback does not claim a balance action absent from the approved record', async () => {
  const originalProvider = process.env.AI_PROVIDER;
  process.env.AI_PROVIDER = 'fallback';

  try {
    const message = 'How can I check my Aadhaar balance?';
    const grounding = evaluateGrounding(message, [aadhaarService]);
    const result = await assistWithServices(message, grounding.verifiedServices, [], { grounding });

    assert.match(result.answer, /does not establish.*balance check/i);
    assert.doesNotMatch(result.answer, /check your current balance/i);
    assert.equal(result.answerVerificationStatus, 'NOT_INDEPENDENTLY_VERIFIED');
  } finally {
    if (originalProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = originalProvider;
  }
});

test('Hugging Face provider failure uses the deterministic approved-service fallback', async () => {
  const originalProvider = process.env.AI_PROVIDER;
  const originalHfKey = process.env.HF_API_KEY;
  const originalFetch = globalThis.fetch;
  process.env.AI_PROVIDER = 'huggingface';
  process.env.HF_API_KEY = 'test-provider-key';
  globalThis.fetch = async () => new Response(JSON.stringify({ error: 'unavailable' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json' },
  });

  try {
    const message = 'I need to apply for a new PAN card';
    const grounding = evaluateGrounding(message, [panService]);
    const result = await assistWithServices(message, grounding.verifiedServices, [], { grounding });

    assert.equal(result.provider, 'retrieval-fallback');
    assert.equal(result.serviceMatchStatus, 'VERIFIED_MATCH');
    assert.equal(result.answerVerificationStatus, 'NOT_INDEPENDENTLY_VERIFIED');
    assert.ok(result.recommendedServices.some((service) => service.name === 'PAN Card (Income Tax)'));
  } finally {
    globalThis.fetch = originalFetch;
    if (originalProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = originalProvider;
    if (originalHfKey === undefined) delete process.env.HF_API_KEY;
    else process.env.HF_API_KEY = originalHfKey;
  }
});

test('assistWithServices uses only grounding-approved records', async () => {
  const originalProvider = process.env.AI_PROVIDER;
  process.env.AI_PROVIDER = 'fallback';

  try {
    const grounding = evaluateGrounding('I need to apply for a new PAN card', [panService]);
    const result = await assistWithServices(
      'I need to apply for a new PAN card',
      [unrelatedPanMentionService],
      [],
      { grounding }
    );

    assert.deepEqual(result.recommendedServices.map((service) => service.id), ['pan-1']);
    assert.deepEqual(result.grounding.verifiedServices.map((service) => service.name), ['PAN Card (Income Tax)']);
  } finally {
    if (originalProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = originalProvider;
  }
});

test('missing OpenAI configuration preserves the retrieval fallback', async () => {
  const originalProvider = process.env.AI_PROVIDER;
  const originalOpenAiKey = process.env.OPENAI_API_KEY;
  process.env.AI_PROVIDER = 'openai';
  delete process.env.OPENAI_API_KEY;

  try {
    const grounding = evaluateGrounding('I need to apply for a new PAN card', [panService]);
    const result = await assistWithServices('I need to apply for a new PAN card', [], [], { grounding });

    assert.equal(result.provider, 'retrieval-fallback');
    assert.equal(result.status, 'VERIFIED_MATCH');
    assert.ok(result.recommendedServices.some((service) => service.name === 'PAN Card (Income Tax)'));
  } finally {
    if (originalProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = originalProvider;
    if (originalOpenAiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalOpenAiKey;
  }
});

test('Intent detection recognises Aadhaar loss requests as service-specific intent', () => {
  assert.equal(isAadhaarLostIntent('I lost my Aadhaar card'), true);
  assert.equal(isAadhaarLostIntent('I need to store my documents online'), false);
});

test('Safe fallback response is returned when evidence is insufficient', () => {
  const fallback = buildSafeFallback('I need a free government crypto grant');

  assert.match(fallback.answer, /I couldn.t find a sufficiently verified government service/i);
  assert.equal(fallback.status, 'INSUFFICIENT_EVIDENCE');
  assert.deepEqual(fallback.services, []);
});
