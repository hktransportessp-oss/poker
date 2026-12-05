export const MAX_PLAYERS = 10;
export const DEFAULT_STARTING_CHIPS = 1000;
export const MAX_STARTING_CHIPS = 1000000;
export const DEFAULT_SMALL_BLIND = 10;
export const DEFAULT_BIG_BLIND = 20;
export const TURN_TIMEOUT_MS = 20000;
export const TIMER_BROADCAST_INTERVAL_MS = 500;
export const CHAT_HISTORY_SIZE = 200;
export const HAND_HISTORY_SIZE = 50;
export const MAX_NAME_LENGTH = 15;
// POKER_FAST_TEST=1 (só nos testes automáticos) encurta as pausas de animação.
const FAST = process.env.POKER_FAST_TEST === '1';
export const REVEAL_STEP_DELAY_MS = FAST ? 20 : 2000;
export const AUTO_HAND_START_DELAY_MS = FAST ? 60_000 : 7000;
export const RESUME_HAND_START_DELAY_MS = 4000;
// Reconexão: quanto tempo o assento é guardado após a conexão cair, e em quanto tempo
// o servidor joga (passa/desiste) pelo jogador desconectado na vez dele.
export const RECONNECT_GRACE_MS = Number(process.env.RECONNECT_GRACE_MS) || 60_000;
export const DISCONNECTED_ACTION_MS = Number(process.env.DISCONNECTED_ACTION_MS) || 8_000;
