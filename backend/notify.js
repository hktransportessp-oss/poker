// backend/notify.js — aviso para fora do jogo (Slack, Discord ou qualquer webhook que aceite JSON).
// Configure ALERT_WEBHOOK_URL. Sem ele, os avisos ficam só no painel e no log.
const sent = new Map(); // texto → último envio (não repete o mesmo aviso em menos de 30 min)

export async function notify(text) {
  const url = process.env.ALERT_WEBHOOK_URL;
  console.warn('[alerta]', text);
  if (!url) return false;
  const last = sent.get(text) || 0;
  if (Date.now() - last < 30 * 60_000) return false;
  sent.set(text, Date.now());
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, content: text }), signal: AbortSignal.timeout(5000) });
    return r.ok;
  } catch { return false; }
}
