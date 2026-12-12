// backend/mailSettings.js — serviço de e-mail configurado pelo dono no painel (Configurações → Envio de e-mail).
//
// Serve para quem não usa o terminal da VPS: o dono cola a chave do Resend ou do Brevo no painel. A chave fica no banco
// cifrada (AES-256-GCM, mesma chave dos documentos do cadastro), nunca volta para a tela (só os 4 últimos caracteres)
// e nunca vai para o log. Se MESSAGING_MODE estiver definido no /etc/poker.env, o arquivo vale e o painel só mostra isso.
import { getSetting, setSetting, deleteSetting } from './settings.js';
import { sealSecret, openSecret } from './kyc.js';
import { setPanelProvider, sendMessage, emailAvailable } from './messaging.js';
import { validateEmail } from './registration.js';

const KEY = 'mail_config';
export const PROVIDERS = { resend: 'Resend', brevo: 'Brevo' };
const KEY_FORMAT = { resend: /^re_[A-Za-z0-9_]{16,120}$/, brevo: /^xkeysib-[A-Za-z0-9-]{20,200}$/ };

function read() { try { return JSON.parse(getSetting(KEY, 'null')); } catch { return null; } }

/** Configuração para o envio (com a chave aberta) — só usada dentro do servidor. */
export function panelConfig() {
  const c = read();
  if (!c?.provider || !c.key || !c.from) return null;
  let key; try { key = openSecret(c.key); } catch { console.error('[e-mail] não foi possível abrir a chave salva no painel (chave de cifra trocada?)'); return null; }
  return { provider: c.provider, key, from: c.from };
}
setPanelProvider(panelConfig);

/** "Nome <email>" ou só o e-mail. */
export function normalizeFrom(v) {
  const s = String(v || '').trim().slice(0, 160);
  const m = /^(.{0,80}?)\s*<([^<>\s]+)>$/.exec(s);
  const name = m ? m[1].replace(/["<>]/g, '').trim() : '';
  const e = validateEmail(m ? m[2] : s);
  if (e.error) return { error: 'invalid_from' };
  return { from: name ? `${name} <${e.email}>` : e.email };
}

export function summary() {
  const c = read();
  const envMode = process.env.MESSAGING_MODE || null;
  return {
    source: envMode ? 'env' : c ? 'panel' : 'none', envMode,
    provider: c?.provider || null, from: c?.from || null, keyEnding: c?.keyEnding || null,
    updatedAt: c?.updatedAt || null, updatedBy: c?.updatedBy || null, available: emailAvailable(),
  };
}

/** Salva. apiKey vazio mantém a chave atual (só se o serviço for o mesmo). */
export function save({ provider, from, apiKey }, byName) {
  if (!PROVIDERS[provider]) return { error: 'invalid_provider' };
  const f = normalizeFrom(from);
  if (f.error) return f;
  const cur = read();
  const k = String(apiKey || '').trim();
  let sealed = cur?.provider === provider ? cur.key : null;
  let keyEnding = cur?.provider === provider ? cur.keyEnding : null;
  if (k) {
    if (!KEY_FORMAT[provider].test(k)) return { error: 'invalid_api_key' };
    sealed = sealSecret(k); keyEnding = k.slice(-4);
  }
  if (!sealed) return { error: 'missing_api_key' };
  setSetting(KEY, JSON.stringify({ provider, from: f.from, key: sealed, keyEnding, updatedAt: Date.now(), updatedBy: byName || null }), byName);
  return { ok: true, ...summary() };
}

export function clear() { deleteSetting(KEY); return { ok: true, ...summary() }; }

/** E-mail de teste para o endereço informado pelo dono. */
export async function test(to) {
  const e = validateEmail(to);
  if (e.error) return { error: 'invalid_email' };
  if (!emailAvailable()) return { error: 'email_unavailable' };
  const r = await sendMessage({ channel: 'email', to: e.email, subject: 'Teste de envio do Submundo Poker', text: 'Se você recebeu este e-mail, o envio de códigos do Submundo Poker está funcionando.' });
  return r.ok ? { ok: true } : { error: r.error === 'messaging_quota' ? 'email_quota' : 'email_failed' };
}
