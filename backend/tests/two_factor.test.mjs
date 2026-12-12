// Verificação em duas etapas por e-mail: ligar e desligar com código, login com código, aparelho lembrado,
// tentativas e reenvio limitados, desafio de uso único, e-mail travado, suporte do admin e envio pelo Resend e pelo Brevo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.mjs';
import { sendMessage, emailAvailable } from '../messaging.js';

const ENV = { REGISTRATION_MODE: 'off', MESSAGING_MODE: 'log' };

async function setup(srv, name) {
  const adm = await srv.api('/login', { username: 'Dono', password: 'senhaAdmin1' });
  await srv.api('/register', { username: name, password: 'senha12345', avatar: 'sombra' });
  const u = (await srv.api('/admin/users', { token: adm.token })).users.find((x) => x.username === name);
  await srv.api('/admin/approve', { token: adm.token, userId: u.id, roomIds: [] });
  const login = await srv.api('/login', { username: name, password: 'senha12345' });
  assert.ok(login.token, 'sem a verificação ligada, entra direto');
  return { token: login.token, userId: u.id, admin: adm.token };
}
async function confirmEmail(srv, token, email) {
  assert.equal((await srv.api('/account/contact', { token, email })).status, 200);
  const sent = await srv.api('/account/send-code', { token, channel: 'email' });
  assert.equal((await srv.api('/account/confirm-code', { token, channel: 'email', code: sent.devCode })).ok, true);
}
async function enable(srv, token) {
  const s = await srv.api('/account/2fa/start', { token, purpose: 'enable' });
  assert.equal(s.ok, true);
  assert.equal((await srv.api('/account/2fa/confirm', { token, purpose: 'enable', code: s.devCode })).enabled, true);
}

test('ligar exige e-mail confirmado e o código certo; login passa a pedir o código do e-mail', async () => {
  const srv = await startServer({ env: ENV });
  try {
    const { token } = await setup(srv, 'Ana2fa');
    assert.equal((await srv.api('/account/2fa/start', { token, purpose: 'enable' })).error, 'email_not_confirmed');
    await confirmEmail(srv, token, 'ana@exemplo.com');
    const st0 = await srv.api('/account/2fa/status', { token });
    assert.deepEqual([st0.enabled, st0.emailConfirmed, st0.available, st0.email], [false, true, true, 'an*@exemplo.com']);

    const s = await srv.api('/account/2fa/start', { token, purpose: 'enable' });
    assert.equal(s.to, 'an*@exemplo.com');
    const wrong = await srv.api('/account/2fa/confirm', { token, purpose: 'enable', code: '000000' === s.devCode ? '111111' : '000000' });
    assert.equal(wrong.error, 'wrong_code'); assert.equal(wrong.attemptsLeft, 4);
    assert.equal((await srv.api('/account/2fa/start', { token, purpose: 'enable' })).error, 'wait', 'reenvio só depois de 60 s');
    assert.equal((await srv.api('/account/2fa/confirm', { token, purpose: 'enable', code: s.devCode })).enabled, true);
    assert.equal((await srv.api('/account/2fa/status', { token })).enabled, true);

    // login: senha certa não abre sessão sem o código
    const l = await srv.api('/login', { username: 'Ana2fa', password: 'senha12345' });
    assert.equal(l.twoFactor, true); assert.equal(l.token, undefined); assert.ok(l.challenge); assert.equal(l.to, 'an*@exemplo.com');
    assert.equal((await srv.api('/login', { username: 'Ana2fa', password: 'errada123' })).error, 'invalid_credentials', 'senha errada nem manda código');
    // o login de cima não mandou código (senha errada); o desafio l ainda vale
    const bad = await srv.api('/login/code', { challenge: l.challenge, code: '12345x' });
    assert.equal(bad.status, 401); assert.equal(bad.error, 'wrong_code');
    const ok = await srv.api('/login/code', { challenge: l.challenge, code: l.devCode, remember: true });
    assert.equal(ok.status, 200); assert.ok(ok.token); assert.ok(ok.trustToken); assert.equal(ok.username, 'Ana2fa');
    assert.equal((await srv.api('/login/code', { challenge: l.challenge, code: l.devCode })).error, 'challenge_expired', 'código de uso único');
    assert.ok(!srv.log().includes(ok.trustToken), 'token do aparelho não vai para o log');

    // aparelho lembrado: entra direto; sem o token, pede código de novo
    const t = await srv.api('/login', { username: 'Ana2fa', password: 'senha12345', trustToken: ok.trustToken });
    assert.ok(t.token);
    assert.equal((await srv.api('/login', { username: 'Ana2fa', password: 'senha12345', trustToken: 'x'.repeat(64) })).twoFactor, true);

    // com a verificação ligada o e-mail não pode ser trocado
    assert.equal((await srv.api('/account/contact', { token, email: 'outro@exemplo.com' })).error, 'two_factor_email_locked');
  } finally { await srv.stop(); }
});

test('tentativas e reenvios limitados; novo login invalida o desafio anterior', async () => {
  const srv = await startServer({ env: ENV });
  try {
    const { token } = await setup(srv, 'Bia2fa');
    await confirmEmail(srv, token, 'bia@exemplo.com');
    await enable(srv, token);
    const l = await srv.api('/login', { username: 'Bia2fa', password: 'senha12345' });
    const wrong = l.devCode === '999999' ? '999998' : '999999';
    for (let i = 0; i < 4; i++) assert.equal((await srv.api('/login/code', { challenge: l.challenge, code: wrong })).error, 'wrong_code');
    const last = await srv.api('/login/code', { challenge: l.challenge, code: wrong });
    assert.equal(last.error, 'too_many_attempts'); assert.equal(last.status, 429);
    assert.equal((await srv.api('/login/code', { challenge: l.challenge, code: l.devCode })).error, 'too_many_attempts', 'nem o código certo vale depois de 5 erros');
    assert.equal((await srv.api('/login/code/resend', { challenge: l.challenge })).error, 'wait');

    const a = await srv.api('/login', { username: 'Bia2fa', password: 'senha12345' });
    const b = await srv.api('/login', { username: 'Bia2fa', password: 'senha12345' });
    assert.equal((await srv.api('/login/code', { challenge: a.challenge, code: a.devCode })).error, 'challenge_expired', 'só o último login vale');
    assert.ok((await srv.api('/login/code', { challenge: b.challenge, code: b.devCode })).token);
    assert.equal((await srv.api('/login/code', { challenge: 'inventado', code: '123456' })).error, 'challenge_expired');
  } finally { await srv.stop(); }
});

test('desligar exige código no e-mail atual e esquece os aparelhos; suporte do admin desliga e encerra sessões', async () => {
  const srv = await startServer({ env: ENV });
  try {
    const { token, userId, admin } = await setup(srv, 'Caio2fa');
    await confirmEmail(srv, token, 'caio@exemplo.com');
    await enable(srv, token);
    const l = await srv.api('/login', { username: 'Caio2fa', password: 'senha12345' });
    const ok = await srv.api('/login/code', { challenge: l.challenge, code: l.devCode, remember: true });
    assert.equal((await srv.api('/account/2fa/confirm', { token, purpose: 'disable', code: '123456' })).error, 'no_code');
    const d = await srv.api('/account/2fa/start', { token, purpose: 'disable' });
    assert.equal((await srv.api('/account/2fa/confirm', { token, purpose: 'disable', code: d.devCode })).enabled, false);
    assert.equal((await srv.api('/account/2fa/status', { token })).trustedDevices, 0);
    assert.ok((await srv.api('/login', { username: 'Caio2fa', password: 'senha12345' })).token, 'desligada: entra direto');
    // liga de novo e o admin desliga pelo suporte
    await enable(srv, ok.token);
    assert.equal((await srv.api('/admin/user-2fa-off', { token: admin, userId })).ok, true);
    assert.equal((await srv.api('/account/2fa/status', { token: ok.token })).error, 'invalid_session', 'sessões encerradas');
    assert.ok((await srv.api('/login', { username: 'Caio2fa', password: 'senha12345' })).token);
    const users = (await srv.api('/admin/users', { token: admin })).users;
    assert.equal(users.find((u) => u.username === 'Dono').twoFactor, 0);
    assert.equal((await srv.api('/admin/user-2fa-off', { token: admin, userId: users.find((u) => u.username === 'Dono').id })).error, 'cannot_change_admin');
  } finally { await srv.stop(); }
});

test('sem serviço de e-mail configurado, não dá para ligar (ninguém fica trancado do lado de fora)', async () => {
  const srv = await startServer({ env: { ...ENV, MESSAGING_MODE: 'resend' } });
  try {
    const { token } = await setup(srv, 'Davi2fa');
    const st = await srv.api('/account/2fa/status', { token });
    assert.equal(st.available, false);
  } finally { await srv.stop(); }
});

test('Resend e Brevo: chamada certa, sem SMS, cota e falha viram erro claro', async () => {
  const calls = [];
  const fake = (status = 200) => async (url, init) => { calls.push({ url, init }); return { ok: status < 300, status, text: async () => 'limite 123456' }; };
  const resend = { MESSAGING_MODE: 'resend', RESEND_API_KEY: 're_teste', MAIL_FROM: 'Submundo Poker <nao-responda@submundopoker.tech>' };
  assert.equal(emailAvailable(resend), true);
  assert.equal(emailAvailable({ MESSAGING_MODE: 'resend', RESEND_API_KEY: 're_teste' }), false, 'sem remetente não envia');
  assert.deepEqual(await sendMessage({ channel: 'email', to: 'a@b.com', subject: 'S', text: 'código 123456' }, { env: resend, fetchImpl: fake() }), { ok: true });
  const r = calls.pop();
  assert.equal(r.url, 'https://api.resend.com/emails');
  assert.equal(r.init.headers.Authorization, 'Bearer re_teste');
  assert.deepEqual(JSON.parse(r.init.body), { from: 'Submundo Poker <nao-responda@submundopoker.tech>', to: ['a@b.com'], subject: 'S', text: 'código 123456' });

  const brevo = { MESSAGING_MODE: 'brevo', BREVO_API_KEY: 'xkeysib-teste', MAIL_FROM: 'Submundo Poker <nao-responda@submundopoker.tech>' };
  assert.deepEqual(await sendMessage({ channel: 'email', to: 'a@b.com', subject: 'S', text: 'T' }, { env: brevo, fetchImpl: fake() }), { ok: true });
  const b = calls.pop();
  assert.equal(b.url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(b.init.headers['api-key'], 'xkeysib-teste');
  assert.deepEqual(JSON.parse(b.init.body), { sender: { name: 'Submundo Poker', email: 'nao-responda@submundopoker.tech' }, to: [{ email: 'a@b.com' }], subject: 'S', textContent: 'T' });

  assert.equal((await sendMessage({ channel: 'sms', to: '+5511', subject: '', text: 'x' }, { env: brevo, fetchImpl: fake() })).error, 'sms_not_supported');
  assert.equal((await sendMessage({ channel: 'email', to: 'a@b.com', subject: 'S', text: 'T' }, { env: resend, fetchImpl: fake(429) })).error, 'messaging_quota');
  assert.equal((await sendMessage({ channel: 'email', to: 'a@b.com', subject: 'S', text: 'T' }, { env: resend, fetchImpl: fake(500) })).error, 'messaging_failed');
  const down = async () => { throw new Error('rede'); };
  assert.equal((await sendMessage({ channel: 'email', to: 'a@b.com', subject: 'S', text: 'T' }, { env: resend, fetchImpl: down })).error, 'messaging_failed');
});
