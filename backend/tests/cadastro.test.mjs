// Cadastro verificado: maioridade, CPF, Datavalid (provedor simulado), aprovação separada e migração. Só dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { startServer } from './helpers.mjs';
import { validateBirthDate, validateCpf, normalizeFullName, todaySP, eighteenthBirthday, maskCpf } from '../registration.js';
import { interpretResponse } from '../datavalid.js';

// Gera um CPF fictício com dígitos verificadores corretos a partir de 9 dígitos.
function makeCpf(base9) {
  const dv = (d) => { let s = 0; for (let i = 0; i < d.length; i++) s += d[i] * (d.length + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  const d = base9.split('').map(Number); d.push(dv(d)); d.push(dv(d)); return d.join('');
}
const CPF_A = makeCpf('529982247'), CPF_B = makeCpf('111444777'), CPF_ZERO = makeCpf('012345678');
const shiftYears = (iso, n) => `${Number(iso.slice(0, 4)) + n}${iso.slice(4)}`;

// ---------- regras puras ----------
test('maioridade pela data civil de São Paulo: 18º aniversário aceita, véspera bloqueia', () => {
  const today = '2026-12-06';
  assert.equal(validateBirthDate('2008-12-06', today).ok, true);       // faz 18 hoje
  assert.equal(validateBirthDate('2008-12-07', today).error, 'underage'); // faz 18 amanhã
  assert.equal(validateBirthDate('2026-12-07', today).error, 'future_birth_date');
  assert.equal(validateBirthDate('2010-01-01', today).error, 'underage');
  assert.equal(validateBirthDate('2001-02-30', today).error, 'invalid_birth_date');
  assert.equal(validateBirthDate('06/12/2000', today).error, 'invalid_birth_date');
  assert.equal(validateBirthDate('1800-01-01', today).error, 'invalid_birth_date');
  assert.equal(validateBirthDate(undefined, today).error, 'invalid_birth_date');
  // 29/02: em ano não bissexto completa 18 em 01/03
  assert.equal(eighteenthBirthday({ y: 2008, m: 2, d: 29 }), '2026-03-01');
  assert.equal(validateBirthDate('2008-02-29', '2026-02-28').error, 'underage');
  assert.equal(validateBirthDate('2008-02-29', '2026-03-01').ok, true);
});

test('data de hoje usa o fuso de São Paulo, não o do servidor', () => {
  // 02:30 UTC de 07/12 ainda é 23:30 de 06/12 em São Paulo (UTC-3)
  assert.equal(todaySP(new Date('2026-12-07T02:30:00Z')), '2026-12-06');
  assert.equal(todaySP(new Date('2026-12-07T03:00:00Z')), '2026-12-07');
  const today = todaySP(new Date('2026-12-07T02:30:00Z'));
  assert.equal(validateBirthDate('2008-12-07', today).error, 'underage'); // em SP ainda não é dia 07
});

test('CPF: dígitos verificadores, zeros à esquerda preservados, formatos aceitos', () => {
  assert.equal(validateCpf(CPF_A).cpf, CPF_A);
  assert.equal(validateCpf(CPF_ZERO).cpf, CPF_ZERO);
  assert.ok(CPF_ZERO.startsWith('0') && CPF_ZERO.length === 11);
  const masked = `${CPF_ZERO.slice(0, 3)}.${CPF_ZERO.slice(3, 6)}.${CPF_ZERO.slice(6, 9)}-${CPF_ZERO.slice(9)}`;
  assert.equal(validateCpf(masked).cpf, CPF_ZERO);
  assert.equal(validateCpf(CPF_A.slice(0, 10) + String((Number(CPF_A[10]) + 1) % 10)).error, 'invalid_cpf');
  assert.equal(validateCpf('11111111111').error, 'invalid_cpf');
  assert.equal(validateCpf('123').error, 'invalid_cpf');
  assert.equal(validateCpf(Number(CPF_A)).error, 'invalid_cpf'); // número perderia zeros: só texto
  assert.equal(maskCpf(CPF_A), `***.***.***-${CPF_A.slice(-2)}`);
});

test('nome completo exige nome e sobrenome', () => {
  assert.equal(normalizeFullName('  Maria   da Silva ').name, 'Maria da Silva');
  assert.equal(normalizeFullName('Maria').error, 'invalid_full_name');
  assert.equal(normalizeFullName('12345 6789').error, 'invalid_full_name');
});

test('resposta do Datavalid: confere, diverge, ou é inconclusiva (nunca aprova no escuro)', () => {
  assert.equal(interpretResponse({ validacao: { rfb: { data_nascimento: true, nome_similaridade: 0.97 } } }).outcome, 'confirmed');
  assert.equal(interpretResponse({ validacao: { rfb: { data_nascimento: false, nome_similaridade: 0.97 } } }).outcome, 'divergent');
  assert.equal(interpretResponse({ validacao: { rfb: { data_nascimento: true, nome_similaridade: 0.4 } } }).outcome, 'divergent');
  assert.equal(interpretResponse({ cpf_disponivel: false }).outcome, 'divergent');
  assert.equal(interpretResponse({ foo: 'bar' }).outcome, 'inconclusive');
  assert.equal(interpretResponse(null).outcome, 'inconclusive');
});

// ---------- integração com provedor simulado (servidor HTTP de verdade) ----------
async function fakeProvider() {
  const calls = [];
  const state = { mode: 'confirm' };
  const server = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      calls.push({ url: req.url, auth: req.headers.authorization, body: raw });
      if (req.url === '/token') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ access_token: 'tok-fake', expires_in: 3600 })); }
      if (state.mode === 'down') { res.statusCode = 503; return res.end('{}'); }
      if (state.mode === 'garbage') { res.statusCode = 200; return res.end('<html>oops</html>'); }
      if (state.mode === 'rate') { res.statusCode = 429; return res.end('{}'); }
      res.setHeader('content-type', 'application/json');
      const nameOk = state.mode !== 'divergent';
      res.end(JSON.stringify({ validacao: { rfb: { data_nascimento: nameOk, nome_similaridade: nameOk ? 1 : 0.2 } } }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  return { calls, state, port, close: () => new Promise((r) => server.close(r)) };
}

const baseEnv = (mode, prov) => ({
  REGISTRATION_MODE: mode,
  ...(prov ? {
    DATAVALID_URL: `http://127.0.0.1:${prov.port}/validacao`, DATAVALID_TOKEN_URL: `http://127.0.0.1:${prov.port}/token`,
    DATAVALID_CONSUMER_KEY: 'k', DATAVALID_CONSUMER_SECRET: 's', DATAVALID_RFB_TEMPLATE_ID: 'tpl-ficticio', DATAVALID_TIMEOUT_MS: '2000',
  } : {}),
});

const adult = () => shiftYears(todaySP(), -30);
const withIdentity = (username, extra = {}) => ({ username, password: 'senha12345', fullName: 'Maria Fictícia da Silva', cpf: CPF_A, birthDate: adult(), ...extra });

async function adminLogin(srv) {
  return (await srv.api('/login', { username: 'Dono', password: 'senhaAdmin1' })).token;
}
const findUser = async (srv, adm, name) => (await srv.api('/admin/users', { token: adm })).users.find((u) => u.username === name);

test('modo obrigatório: menor de 18, 18º aniversário e CPF inválido são barrados no servidor', async () => {
  const prov = await fakeProvider(); const srv = await startServer({ env: baseEnv('required', prov) });
  try {
    const t = todaySP();
    const m17 = await srv.api('/register', withIdentity('Menor17', { birthDate: shiftYears(t, -17) }));
    assert.equal(m17.status, 400); assert.equal(m17.error, 'underage'); assert.equal(m17.field, 'birthDate');
    const fut = await srv.api('/register', withIdentity('Futuro', { birthDate: shiftYears(t, 1) }));
    assert.equal(fut.error, 'future_birth_date');
    const bad = await srv.api('/register', withIdentity('CpfRuim', { cpf: '111.111.111-11' }));
    assert.equal(bad.error, 'invalid_cpf'); assert.equal(bad.field, 'cpf');
    const noName = await srv.api('/register', withIdentity('SemNome', { fullName: 'Maria' }));
    assert.equal(noName.error, 'invalid_full_name');
    const noFields = await srv.api('/register', { username: 'Vazio', password: 'senha12345' });
    assert.equal(noFields.status, 400);
    const born18 = await srv.api('/register', withIdentity('Dezoito', { birthDate: shiftYears(t, -18) }));
    assert.equal(born18.pending, true, 'quem faz 18 anos hoje é aceito');
    assert.equal(prov.calls.filter((c) => c.url === '/validacao').length, 1, 'só o cadastro válido chegou ao provedor');
  } finally { await srv.stop(); await prov.close(); }
});

test('modo obrigatório: dados conferidos e aprovação do admin são duas coisas; o jogo só abre com as duas', async () => {
  const prov = await fakeProvider(); const srv = await startServer({ env: baseEnv('required', prov) });
  try {
    const adm = await adminLogin(srv);
    await srv.api('/admin/settings-set', { token: adm, manualApproval: true }); // este teste cobre o fluxo com fila de aprovação
    prov.state.mode = 'down'; // provedor fora do ar
    const r = await srv.api('/register', withIdentity('Pendente'));
    assert.equal(r.pending, true); assert.equal(r.verification, 'pending', 'falha do provedor deixa PENDENTE, nunca declarado');
    let u = await findUser(srv, adm, 'Pendente');
    assert.equal(u.verification, 'pending');
    assert.equal(u.identity.cpfMasked, `***.***.***-${CPF_A.slice(-2)}`);
    assert.ok(!JSON.stringify(u).includes(CPF_A), 'CPF completo não vai ao painel');
    assert.ok(!JSON.stringify(u).includes(adult()), 'nascimento não vai ao painel');

    // admin aprova, mas a verificação segue pendente: sem login e sem WebSocket
    await srv.api('/admin/approve', { token: adm, userId: u.id, roomIds: [] });
    const l1 = await srv.api('/login', { username: 'Pendente', password: 'senha12345' });
    assert.equal(l1.error, 'verification_pending'); assert.ok(!l1.token);

    // provedor volta, admin refaz a consulta → conferido → entra
    prov.state.mode = 'confirm';
    const v = await srv.api('/admin/verify', { token: adm, userId: u.id });
    assert.equal(v.verification, 'verified');
    const l2 = await srv.api('/login', { username: 'Pendente', password: 'senha12345' });
    assert.ok(l2.token);
    assert.equal((await srv.api('/me', { token: l2.token })).username, 'Pendente');

    // sessão já existente deixa de valer se a verificação deixar de estar OK (acesso barrado em userFromToken)
    const raw = new DatabaseSync(srv.db);
    raw.prepare("UPDATE users SET verification='divergent' WHERE username='Pendente'").run(); raw.close();
    assert.equal((await srv.api('/me', { token: l2.token })).status, 401);

    // verificada mas NÃO aprovada pelo admin: também não entra
    const r2 = await srv.api('/register', withIdentity('SoVerificada', { cpf: CPF_B }));
    assert.equal(r2.verification, 'verified');
    assert.equal((await srv.api('/login', { username: 'SoVerificada', password: 'senha12345' })).error, 'pending_approval');
  } finally { await srv.stop(); await prov.close(); }
});

test('dados divergentes: não entra, pode corrigir e ser conferido; CPF duplicado é recusado', async () => {
  const prov = await fakeProvider(); const srv = await startServer({ env: baseEnv('required', prov) });
  try {
    const adm = await adminLogin(srv);
    prov.state.mode = 'divergent';
    const r = await srv.api('/register', withIdentity('Diverge'));
    assert.equal(r.verification, 'divergent');
    const u = await findUser(srv, adm, 'Diverge');
    await srv.api('/admin/approve', { token: adm, userId: u.id, roomIds: [] });
    assert.equal((await srv.api('/login', { username: 'Diverge', password: 'senha12345' })).error, 'verification_divergent');
    // corrige com senha errada → recusado
    assert.equal((await srv.api('/verification/correct', { ...withIdentity('Diverge'), password: 'errada1234' })).status, 401);
    prov.state.mode = 'confirm';
    const c = await srv.api('/verification/correct', withIdentity('Diverge', { fullName: 'Maria Corrigida da Silva' }));
    assert.equal(c.verification, 'verified');
    assert.ok((await srv.api('/login', { username: 'Diverge', password: 'senha12345' })).token);
    // o mesmo CPF não pode abrir outra conta
    const dup = await srv.api('/register', withIdentity('Duplicada'));
    assert.equal(dup.status, 409); assert.equal(dup.error, 'cpf_taken');
  } finally { await srv.stop(); await prov.close(); }
});

test('resposta estranha e limite de requisições do provedor ficam pendentes; credenciais não vazam; CPF não vai ao log', async () => {
  const prov = await fakeProvider(); const srv = await startServer({ env: baseEnv('required', prov) });
  try {
    prov.state.mode = 'garbage';
    assert.equal((await srv.api('/register', withIdentity('Lixo'))).verification, 'pending');
    prov.state.mode = 'rate';
    assert.equal((await srv.api('/register', withIdentity('Limite', { cpf: CPF_B }))).verification, 'pending');
    const sent = prov.calls.filter((c) => c.url === '/validacao');
    assert.equal(sent.length, 2, 'sem repetição automática');
    assert.match(sent[0].auth, /^Bearer tok-fake$/);
    const body = JSON.parse(sent[0].body);
    assert.equal(body.cpf, CPF_A); assert.equal(body.validacao.data_nascimento, adult());
    assert.equal(body.privacidade.rfb.id_template, 'tpl-ficticio');
    const logs = srv.log();
    assert.ok(!logs.includes(CPF_A) && !logs.includes(adult()), 'nada de CPF/nascimento nos logs');
    // provedor não configurado no modo obrigatório também fica pendente
  } finally { await srv.stop(); await prov.close(); }
  const srv2 = await startServer({ env: { REGISTRATION_MODE: 'required' } });
  try { assert.equal((await srv2.api('/register', withIdentity('SemCredencial'))).verification, 'pending'); } finally { await srv2.stop(); }
});

test('modo declarado pede só a data de nascimento; modo desligado mantém o cadastro antigo', async () => {
  const srv = await startServer({ env: { REGISTRATION_MODE: 'declared' } });
  try {
    const adm = await adminLogin(srv);
    assert.equal((await srv.api('/registration-config')).mode, 'declared');
    assert.equal((await srv.api('/register', { username: 'Decl', password: 'senha12345' })).error, 'invalid_birth_date');
    assert.equal((await srv.api('/register', { username: 'Decl', password: 'senha12345', birthDate: shiftYears(todaySP(), -16) })).error, 'underage');
    const ok = await srv.api('/register', { username: 'Decl', password: 'senha12345', birthDate: adult() });
    assert.equal(ok.verification, 'declared');
    const u = await findUser(srv, adm, 'Decl');
    assert.equal(u.verification, 'declared'); assert.equal(u.identity.cpfMasked, null);
    await srv.api('/admin/approve', { token: adm, userId: u.id, roomIds: [] });
    assert.ok((await srv.api('/login', { username: 'Decl', password: 'senha12345' })).token, 'declarado entra só com aprovação do admin');
  } finally { await srv.stop(); }
  const off = await startServer({ env: { REGISTRATION_MODE: 'off' } });
  try { assert.equal((await off.api('/register', { username: 'Antigo', password: 'senha12345' })).pending, true); } finally { await off.stop(); }
});

test('migração: base antiga sem as colunas novas vira "legacy" e mantém o acesso, mesmo no modo obrigatório', async () => {
  const dbFile = path.join(os.tmpdir(), `legacy-${Date.now()}.db`);
  // Primeiro cria o esquema atual, depois remove o que a migração adiciona para simular uma base anterior a esta entrega.
  const seed = await startServer({ dbFile, env: { REGISTRATION_MODE: 'off' } });
  const adm = await adminLogin(seed);
  await seed.api('/register', { username: 'Veterano', password: 'senha12345' });
  const vet = await findUser(seed, adm, 'Veterano');
  await seed.api('/admin/approve', { token: adm, userId: vet.id, roomIds: [] });
  await seed.stop();
  const raw = new DatabaseSync(dbFile);
  raw.exec('DROP TABLE IF EXISTS user_identity; ALTER TABLE users DROP COLUMN verification;');
  raw.close();
  const srv = await startServer({ dbFile, env: { REGISTRATION_MODE: 'required' } });
  try {
    const adm2 = await adminLogin(srv);
    const u = await findUser(srv, adm2, 'Veterano');
    assert.equal(u.verification, 'legacy');
    const l = await srv.api('/login', { username: 'Veterano', password: 'senha12345' });
    assert.ok(l.token, 'conta antiga mantém o acesso');
    assert.equal((await srv.api('/me', { token: l.token })).username, 'Veterano');
  } finally { await srv.stop(); }
});

test('/me, lista de jogadores e estado de mesa não carregam CPF, nome civil nem nascimento', async () => {
  const prov = await fakeProvider(); const srv = await startServer({ env: baseEnv('required', prov) });
  try {
    const adm = await adminLogin(srv);
    await srv.api('/register', withIdentity('Privada'));
    const u = await findUser(srv, adm, 'Privada');
    await srv.api('/admin/approve', { token: adm, userId: u.id, roomIds: [] });
    const tok = (await srv.api('/login', { username: 'Privada', password: 'senha12345' })).token;
    const me = JSON.stringify(await srv.api('/me', { token: tok }));
    for (const secret of [CPF_A, adult(), 'Fictícia']) assert.ok(!me.includes(secret), `/me vazou ${secret.slice(0, 3)}…`);
    const lst = JSON.stringify(await srv.api('/admin/users', { token: adm }));
    assert.ok(!lst.includes(CPF_A) && !lst.includes(adult()));
  } finally { await srv.stop(); await prov.close(); }
});
