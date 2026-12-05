// Limites de mensagens por conexão WebSocket (balde de fichas) e tamanho máximo.
export const WS_MAX_PAYLOAD = 16 * 1024; // 16 KB: nenhuma mensagem legítima chega perto disso

const CHAT_TYPES = new Set(['chat', 'lobbyChat', 'privateMessage']);

export function createWsLimiter({ now = Date.now } = {}) {
  const mult = Math.max(1, Number(process.env.RATE_LIMIT_MULTIPLIER) || 1);
  const general = { cap: 40 * mult, perSec: 20 * mult, tokens: 40 * mult, at: now() };
  const chat = { cap: 5 * mult, perSec: 0.5 * mult, tokens: 5 * mult, at: now() }; // 5 de rajada, 1 a cada 2 s
  let strikes = 0;

  function take(bucket) {
    const t = now();
    bucket.tokens = Math.min(bucket.cap, bucket.tokens + ((t - bucket.at) / 1000) * bucket.perSec);
    bucket.at = t;
    if (bucket.tokens < 1) return false;
    bucket.tokens -= 1;
    return true;
  }

  /** Retorna 'ok', 'limited' (descartar a mensagem) ou 'abuse' (fechar a conexão). */
  return function check(type) {
    const okGeneral = take(general);
    const okChat = CHAT_TYPES.has(type) ? take(chat) : true;
    if (okGeneral && okChat) return 'ok';
    strikes += 1;
    return strikes >= 20 ? 'abuse' : 'limited';
  };
}
