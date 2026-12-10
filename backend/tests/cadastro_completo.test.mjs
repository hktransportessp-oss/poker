// Cadastro completo: campos obrigatórios, unicidade, códigos de e-mail/celular, documentos cifrados, revisão e trava do dinheiro.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spc-kyc-')), 'poker.db');
process.env.REGISTRATION_MODE = 'complete';
process.env.MESSAGING_MODE = 'log';
process.env.KYC_ENC_KEY = 'a'.repeat(64);
const { db } = await import('../db.js');
const auth = await import('../auth.js');
const kyc = await import('../kyc.js');
const reg = await import('../registration.js');

const verifyOk = async () => ({ outcome: 'confirmed' });
const base = (n, extra = {}) => ({
  username: `jog${n}`, password: 'senha12345', fullName: 'Maria da Silva Souza', cpf: ['52998224725', '11144477735', '39053344705', '15350946056'][n], birthDate: '1990-05-10',
  email: `jog${n}@exemplo.com`, phone: `1198765432${n}`,
  address: { cep: '01310-100', street: 'Avenida Paulista', number: '1000', district: 'Bela Vista', city: 'São Paulo', uf: 'SP' },
  declarations: { adult: true, terms: true, privacy: true, responsible: true, pep: false }, ...extra,
});
// JPEG de verdade (cabeçalho) com tamanho suficiente
const jpeg = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), zlib.deflateSync(Buffer.alloc(1)), Buffer.alloc(20_000, 7)]).toString('base64');

test('validações do cadastro completo', () => {
  assert.equal(reg.validatePhone('(11) 8765-4321').error, 'invalid_phone');
  assert.equal(reg.validatePhone('(20) 98765-4321').error, 'invalid_phone'); // DDD inexistente
  assert.equal(reg.validateEmail('sem-arroba').error, 'invalid_email');
  assert.equal(reg.validateAddress({ cep: '123' }).error, 'invalid_cep');
  assert.equal(reg.validateAddress({ ...base(0).address, uf: 'XX' }).error, 'invalid_uf');
  assert.equal(reg.validateDeclarations({ adult: true, terms: true, privacy: true, responsible: true }).error, 'pep_required');
  assert.equal(reg.validateDeclarations({ adult: true, terms: true, privacy: true, responsible: true, pep: true }).error, 'pep_detail_required');
  assert.equal(reg.validateDeclarations({ adult: true, terms: false, privacy: true, responsible: true, pep: false }).error, 'terms_required');
});

test('cria a conta com tudo; e-mail, celular e CPF não se repetem; falha não deixa conta pela metade', async () => {
  const r = await auth.register(base(0), null, null, { verify: verifyOk, manualApproval: false });
  assert.equal(r.verification, 'verified');
  const u = db.prepare('SELECT * FROM users WHERE username = ?').get('jog0');
  assert.equal(u.email, 'jog0@exemplo.com'); assert.equal(u.phone, '+5511987654320'); assert.equal(u.kyc_profile, 'complete');
  assert.ok(u.terms_version);
  assert.equal(db.prepare('SELECT city FROM user_profile WHERE user_id = ?').get(u.id).city, 'São Paulo');
  assert.equal((await auth.register(base(1, { email: 'JOG0@exemplo.com' }), null, null, { verify: verifyOk })).error, 'email_taken');
  assert.equal((await auth.register(base(1, { phone: '11987654320' }), null, null, { verify: verifyOk })).error, 'phone_taken');
  assert.equal((await auth.register(base(1, { cpf: '52998224725' }), null, null, { verify: verifyOk })).error, 'cpf_taken');
  assert.equal((await auth.register(base(1, { address: { cep: '00000000' } }), null, null, { verify: verifyOk })).error, 'invalid_cep');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE username = 'jog1'").get().n, 0);
});

test('conferência pendente não impede o login no cadastro completo, mas trava o dinheiro', async () => {
  await auth.register(base(2), null, null, { verify: async () => ({ outcome: 'inconclusive' }), manualApproval: false });
  const l = auth.login('jog2', 'senha12345');
  assert.ok(l.token, JSON.stringify(l));
  const u = auth.userFromToken(l.token);
  assert.ok(u);
  const m = kyc.moneyReady(u.id);
  assert.equal(m.error, 'kyc_required');
  assert.match(m.message, /CPF/);
});

test('códigos de e-mail e celular: errado, certo, reenvio controlado e troca de número', async () => {
  const id = db.prepare("SELECT id FROM users WHERE username = 'jog0'").get().id;
  const s = await kyc.sendCode(id, 'email');
  assert.equal(s.ok, true); assert.match(s.devCode, /^\d{6}$/);
  assert.equal((await kyc.sendCode(id, 'email')).error, 'wait');
  assert.equal(kyc.confirmCode(id, 'email', '000000' === s.devCode ? '111111' : '000000').error, 'wrong_code');
  assert.equal(kyc.confirmCode(id, 'email', s.devCode).ok, true);
  assert.equal((await kyc.sendCode(id, 'email')).error, 'already_verified');
  const p = await kyc.sendCode(id, 'phone');
  assert.equal(kyc.confirmCode(id, 'phone', p.devCode).ok, true);
  assert.equal(kyc.status(id).steps.phone, 'done');
  kyc.setContact(id, { phone: '21998887777' });
  assert.equal(kyc.status(id).steps.phone, 'waiting'); // número novo precisa confirmar
  const p2 = await kyc.sendCode(id, 'phone');
  kyc.confirmCode(id, 'phone', p2.devCode);
});

test('documentos: só imagem, cifrados no disco, revisão libera o dinheiro', async () => {
  const id = db.prepare("SELECT id FROM users WHERE username = 'jog0'").get().id;
  assert.equal(kyc.uploadDocument(id, { kind: 'doc_front', docType: 'cnh', data: Buffer.alloc(20_000).toString('base64') }).error, 'invalid_image');
  assert.equal(kyc.uploadDocument(id, { kind: 'doc_front', docType: 'xx', data: jpeg() }).error, 'invalid_doc_type');
  assert.equal(kyc.submitDocuments(id).error, 'missing_document');
  for (const kind of ['doc_front', 'doc_back', 'selfie']) assert.equal(kyc.uploadDocument(id, { kind, docType: 'cnh', data: jpeg() }).ok, true);
  const doc = db.prepare('SELECT * FROM kyc_documents WHERE user_id = ? LIMIT 1').get(id);
  const raw = fs.readFileSync(doc.path);
  assert.notEqual(raw[0], 0xff); // não é o JPEG em claro
  assert.equal(kyc.readDocument(doc.id).data[0], 0xff);
  assert.equal(kyc.submitDocuments(id).ok, true);
  assert.equal(kyc.uploadDocument(id, { kind: 'selfie', data: jpeg() }).error, 'under_review');
  assert.equal(kyc.adminQueue().length, 1);
  assert.equal(kyc.review(id, 'rejected', 'Dono', '').error, 'reason_required');
  kyc.review(id, 'rejected', 'Dono', 'Selfie sem o rosto visível');
  assert.equal(kyc.status(id).steps.documents, 'problem');
  assert.equal(kyc.submitDocuments(id).error, 'missing_document'); // precisa mandar de novo
  for (const kind of ['doc_front', 'doc_back', 'selfie']) kyc.uploadDocument(id, { kind, docType: 'cnh', data: jpeg() });
  kyc.submitDocuments(id);
  kyc.review(id, 'approved', 'Dono');
  assert.equal(kyc.status(id).complete, true);
  assert.equal(kyc.moneyReady(id).ok, true);
});

test('conta antiga completa os dados pessoais e o endereço pelo "Meu cadastro"', async () => {
  db.prepare("INSERT INTO users (id, username, password_hash, chips, created_at) VALUES ('velho', 'velho', 'x', 0, 0)").run();
  assert.equal(kyc.status('velho').steps.identity, 'todo');
  assert.equal(kyc.saveIdentity('velho', { fullName: 'João Pereira Lima', cpf: '52998224725', birthDate: '1980-01-01' }).error, 'cpf_taken');
  assert.equal(kyc.saveIdentity('velho', { fullName: 'João Pereira Lima', cpf: '15350946056', birthDate: '1980-01-01' }).ok, true);
  assert.equal(kyc.status('velho').steps.identity, 'waiting');
  assert.equal(kyc.saveProfile('velho', { address: base(0).address, declarations: { ...base(0).declarations, pep: true, pepDetail: 'Vereador' } }).ok, true);
  assert.equal(kyc.status('velho').steps.address, 'done');
  assert.equal(kyc.status('velho').steps.terms, 'done');
});
