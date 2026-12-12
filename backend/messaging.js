// backend/messaging.js — envio de códigos por e-mail e SMS.
//
// Modos (MESSAGING_MODE):
//   log      (padrão fora de produção) escreve a mensagem no log do servidor; em desenvolvimento o código também volta
//            na resposta (devCode) para testar sem caixa de e-mail nem celular. Nunca em produção.
//   resend   e-mail direto pela API do Resend (plano grátis: 100 por dia, 3.000 por mês).
//            RESEND_API_KEY e MAIL_FROM (ex.: "Submundo Poker <nao-responda@submundopoker.tech>").
//   brevo    e-mail direto pela API do Brevo (plano grátis: 300 por dia). BREVO_API_KEY e MAIL_FROM.
//   webhook  faz POST em MESSAGING_WEBHOOK_URL com { channel: 'email'|'sms', to, subject, text }, assinado em
//            x-signature (HMAC-SHA256 do corpo com MESSAGING_WEBHOOK_SECRET). Serve para ligar qualquer serviço
//            por uma automação ou um pequeno conector.
//   off      não envia (a verificação de e-mail/celular fica impossível; use só em teste).
// Resend e Brevo só mandam e-mail: SMS nesses modos responde 'sms_not_supported'.
import crypto from 'node:crypto';

// Serviço configurado pelo dono no painel (mailSettings.js). Só vale quando MESSAGING_MODE não está no arquivo de configuração.
let panelProvider = null;
export function setPanelProvider(fn) { panelProvider = fn; }

export function messagingConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  if (!env.MESSAGING_MODE && env === process.env && panelProvider) {
    const p = panelProvider();
    if (p) {
      return {
        mode: p.provider, production, url: '', secret: '', exposeDevCode: false, from: p.from,
        resendKey: p.provider === 'resend' ? p.key : '', brevoKey: p.provider === 'brevo' ? p.key : '',
        resendUrl: env.RESEND_API_URL || 'https://api.resend.com/emails', brevoUrl: env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email',
      };
    }
  }
  const mode = ['log', 'webhook', 'off', 'resend', 'brevo'].includes(env.MESSAGING_MODE) ? env.MESSAGING_MODE : (production ? 'off' : 'log');
  return {
    mode, production, url: env.MESSAGING_WEBHOOK_URL || '', secret: env.MESSAGING_WEBHOOK_SECRET || '', exposeDevCode: mode === 'log' && !production,
    from: env.MAIL_FROM || '', resendKey: env.RESEND_API_KEY || '', brevoKey: env.BREVO_API_KEY || '',
    resendUrl: env.RESEND_API_URL || 'https://api.resend.com/emails', brevoUrl: env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email',
  };
}

/** Dá para mandar e-mail de verdade (ou de teste) agora? */
export function emailAvailable(env = process.env) {
  const c = messagingConfig(env);
  if (c.mode === 'log' || c.mode === 'webhook') return c.mode === 'log' || !!c.url;
  if (c.mode === 'resend') return !!(c.resendKey && c.from);
  if (c.mode === 'brevo') return !!(c.brevoKey && c.from);
  return false;
}

/** "Nome <email@dominio>" → { name, email } (formato do Brevo). */
function parseFrom(from) {
  const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from);
  return m ? { name: m[1].replace(/^"|"$/g, '') || undefined, email: m[2] } : { email: from.trim() };
}

async function sendEmailApi(cfg, { to, subject, text }, fetchImpl) {
  if (!cfg.from) return { ok: false, error: 'messaging_not_configured' };
  let url; let headers; let body;
  if (cfg.mode === 'resend') {
    if (!cfg.resendKey) return { ok: false, error: 'messaging_not_configured' };
    url = cfg.resendUrl;
    headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.resendKey}` };
    body = { from: cfg.from, to: [to], subject, text };
  } else {
    if (!cfg.brevoKey) return { ok: false, error: 'messaging_not_configured' };
    url = cfg.brevoUrl;
    headers = { 'Content-Type': 'application/json', Accept: 'application/json', 'api-key': cfg.brevoKey };
    body = { sender: parseFrom(cfg.from), to: [{ email: to }], subject, textContent: text };
  }
  try {
    const res = await fetchImpl(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
    if (res.ok) return { ok: true };
    // nunca registra a chave nem o código; só o status e o motivo devolvido pelo serviço
    let detail = ''; try { detail = (await res.text()).slice(0, 200).replace(/\d{6}/g, '******'); } catch { /* sem corpo */ }
    console.error(`[mensagem] ${cfg.mode} recusou o e-mail (${res.status}): ${detail}`);
    return { ok: false, error: res.status === 429 ? 'messaging_quota' : 'messaging_failed' };
  } catch (e) {
    console.error(`[mensagem] ${cfg.mode} sem resposta: ${e.name}`);
    return { ok: false, error: 'messaging_failed' };
  }
}

export async function sendMessage({ channel, to, subject, text }, { env = process.env, fetchImpl = fetch } = {}) {
  const cfg = messagingConfig(env);
  if (cfg.mode === 'off') return { ok: false, error: 'messaging_off' };
  if (cfg.mode === 'log') { console.log(`[mensagem:${channel}] para ${to}: ${text}`); return { ok: true }; }
  if (cfg.mode === 'resend' || cfg.mode === 'brevo') {
    if (channel !== 'email') return { ok: false, error: 'sms_not_supported' };
    return sendEmailApi(cfg, { to, subject, text }, fetchImpl);
  }
  if (!cfg.url) return { ok: false, error: 'messaging_not_configured' };
  const body = JSON.stringify({ channel, to, subject, text });
  try {
    const res = await fetchImpl(cfg.url, {
      method: 'POST', body, signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json', 'x-signature': crypto.createHmac('sha256', cfg.secret).update(body).digest('hex') },
    });
    return res.ok ? { ok: true } : { ok: false, error: 'messaging_failed' };
  } catch { return { ok: false, error: 'messaging_failed' }; }
}
