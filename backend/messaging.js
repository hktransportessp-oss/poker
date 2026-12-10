// backend/messaging.js — envio de códigos por e-mail e SMS.
//
// A casa ainda não escolheu o serviço. Modos (MESSAGING_MODE):
//   log      (padrão fora de produção) escreve a mensagem no log do servidor; em desenvolvimento o código também volta
//            na resposta (devCode) para testar sem caixa de e-mail nem celular. Nunca em produção.
//   webhook  faz POST em MESSAGING_WEBHOOK_URL com { channel: 'email'|'sms', to, subject, text }, assinado em
//            x-signature (HMAC-SHA256 do corpo com MESSAGING_WEBHOOK_SECRET). Serve para ligar qualquer serviço
//            (Resend, SendGrid, Zenvia, Twilio...) por uma automação ou um pequeno conector.
//   off      não envia (a verificação de e-mail/celular fica impossível; use só em teste).
import crypto from 'node:crypto';

export function messagingConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const mode = ['log', 'webhook', 'off'].includes(env.MESSAGING_MODE) ? env.MESSAGING_MODE : (production ? 'off' : 'log');
  return { mode, production, url: env.MESSAGING_WEBHOOK_URL || '', secret: env.MESSAGING_WEBHOOK_SECRET || '', exposeDevCode: mode === 'log' && !production };
}

export async function sendMessage({ channel, to, subject, text }, { env = process.env, fetchImpl = fetch } = {}) {
  const cfg = messagingConfig(env);
  if (cfg.mode === 'off') return { ok: false, error: 'messaging_off' };
  if (cfg.mode === 'log') { console.log(`[mensagem:${channel}] para ${to}: ${text}`); return { ok: true }; }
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
