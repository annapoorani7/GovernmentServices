import test from 'node:test';
import assert from 'node:assert/strict';

import { evaluateGrounding } from '../services/grounding/groundingPolicy.js';
import { expandAliases, normalizeText, rankServices, searchVariants, tokenize } from '../services/retrievalService.js';

const aadhaar = {
  _id: 'aadhaar-1',
  name: 'Aadhaar (UIDAI)',
  description: 'Apply for new Aadhaar, correct details, and recover a lost or misplaced Aadhaar card.',
  officialLink: 'https://uidai.gov.in/',
  category: { name: 'Identity' },
  keywords: ['aadhaar', 'uidai', 'identity'],
  commonUseCases: ['Apply for an identity document', 'Correct personal details'],
};

const digilocker = {
  _id: 'digilocker-1',
  name: 'DigiLocker',
  description: 'Store and share government-issued documents digitally.',
  officialLink: 'https://www.digilocker.gov.in/',
  category: { name: 'Education' },
  keywords: ['digilocker', 'documents', 'certificate', 'aadhaar', 'marksheet'],
  commonUseCases: ['Store or share an education document'],
};

const pan = {
  _id: 'pan-1',
  name: 'PAN Card (Income Tax)',
  description: 'Apply for a new PAN, correct PAN details, and download e-PAN.',
  officialLink: 'https://www.incometax.gov.in/',
  category: { name: 'Identity' },
  keywords: ['pan', 'permanent account number', 'income tax', 'e-pan'],
  commonUseCases: ['Apply for an identity document'],
};

const passport = {
  _id: 'passport-1',
  name: 'Passport Seva',
  description: 'Apply for, re-issue, or renew a passport.',
  officialLink: 'https://www.passportindia.gov.in/',
  category: { name: 'Travel' },
  keywords: ['passport', 'passport seva'],
  commonUseCases: ['Apply for or renew a travel document'],
};

const ayushman = {
  _id: 'ayushman-1',
  name: 'Ayushman Bharat (PM-JAY)',
  description: 'Check eligibility, apply for Ayushman card, and access health insurance coverage for families.',
  officialLink: 'https://pmjay.gov.in/',
  category: { name: 'Health' },
  keywords: ['ayushman', 'pmjay', 'health', 'insurance', 'cashless'],
  commonUseCases: ['Check health scheme eligibility'],
};

const abha = {
  _id: 'abha-1',
  name: 'ABHA (Health ID)',
  description: 'Create a health account, link medical records, and access unified health data.',
  officialLink: 'https://abha.abdm.gov.in/',
  category: { name: 'Health' },
  keywords: ['abha', 'health id', 'health records', 'digital health'],
  commonUseCases: ['Create or manage a health ID'],
};

test('normalization handles case, punctuation, whitespace, and simple plurals', () => {
  assert.equal(normalizeText('  CERTIFICATES!!!   Online '), 'certificate online');
  assert.equal(normalizeText('documents'), 'document');
  assert.ok(searchVariants('document').includes('documents'));
  const lostSignals = expandAliases(tokenize('Lost my Aadhaar card'));
  const misplacedSignals = expandAliases(tokenize('I have misplaced my AADHAAR!'));
  assert.ok(lostSignals.some((signal) => misplacedSignals.includes(signal)));
  assert.ok(lostSignals.includes('misplaced'));
});

test('controlled action synonyms rank the matching passport service', () => {
  const ranked = rankServices([aadhaar, passport], 'How can I renew my passport?', 5);
  assert.equal(ranked[0]?.name, 'Passport Seva');
});

test('distinct health and insurance concepts outrank broad health-only overlap', () => {
  const ranked = rankServices([abha, ayushman], 'I need health insurance support for my family', 5);
  assert.equal(ranked[0]?.name, 'Ayushman Bharat (PM-JAY)');
});

test('exact service-name intent ranks DigiLocker above incidental document overlap', () => {
  const ranked = rankServices([aadhaar, digilocker, pan], 'DigiLocker', 5);
  assert.equal(ranked[0]?.name, 'DigiLocker');
});

test('generic certificate and online words do not produce a recommendation', () => {
  const ranked = rankServices([digilocker, aadhaar, pan], 'government service certificate online', 5);
  assert.deepEqual(ranked, []);
});

test('Aadhaar loss ranks Aadhaar above DigiLocker and grounding rejects DigiLocker', () => {
  const ranked = rankServices([digilocker, aadhaar], 'I lost my Aadhaar card', 5);
  assert.equal(ranked[0]?.name, 'Aadhaar (UIDAI)');
  const grounded = evaluateGrounding('I lost my Aadhaar card', ranked);
  assert.ok(grounded.verifiedServices.some((service) => service.name === 'Aadhaar (UIDAI)'));
  assert.ok(!grounded.verifiedServices.some((service) => service.name === 'DigiLocker'));
});

test('PAN application ranks PAN and grounding rejects unrelated Aadhaar', () => {
  const ranked = rankServices([aadhaar, pan], 'I need to apply for a new PAN card', 5);
  assert.equal(ranked[0]?.name, 'PAN Card (Income Tax)');
  const grounded = evaluateGrounding('I need to apply for a new PAN card', ranked);
  assert.ok(grounded.verifiedServices.some((service) => service.name === 'PAN Card (Income Tax)'));
  assert.ok(!ranked.some((service) => service.name === 'Aadhaar (UIDAI)'));
  assert.ok(!grounded.verifiedServices.some((service) => service.name === 'Aadhaar (UIDAI)'));
});

test('unsupported crypto query remains fail-closed', () => {
  const ranked = rankServices([aadhaar, digilocker, pan], 'Can the government give me free cryptocurrency?', 5);
  assert.deepEqual(ranked, []);
  assert.equal(evaluateGrounding('Can the government give me free cryptocurrency?', ranked).status, 'INSUFFICIENT_EVIDENCE');
});
