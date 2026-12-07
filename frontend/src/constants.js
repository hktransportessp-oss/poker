export const WS_PORT = 3000;
// Endereço do servidor. Em desenvolvimento usa a porta 3000 da própria máquina.
// Em produção: VITE_API_BASE definido no build. "same-origin" (ou vazio) = mesmo domínio do site
// (VPS com nginx na frente); uma URL completa = outro servidor; sem a variável = Render (padrão antigo).
const envBase = import.meta.env.VITE_API_BASE;
const sameOrigin = envBase === 'same-origin' || envBase === '';
export const API_BASE = import.meta.env.DEV
  ? `${window.location.protocol}//${window.location.hostname}:${WS_PORT}`
  : sameOrigin
    ? ''
    : (envBase || 'https://strateg-poker-beckend.onrender.com');
// WebSocket: no mesmo domínio usa o caminho /ws (o nginx repassa só esse caminho ao backend).
export const WS_URL = API_BASE
  ? API_BASE.replace(/^http/, 'ws')
  : `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws`;
export const DEFAULT_SMALL_BLIND = 10;
export const DEFAULT_BIG_BLIND = 20;
export const MAX_STARTING_CHIPS = 1000000;
export const MIN_RAISE = 20;
export const TIMER_COLOR_BREAKPOINTS = {
  BLUE: 15,
  GREEN: 10,
  YELLOW: 5,
};
export const WINNER_CHIP_ANIMATION_COUNT = 6;
export const WINNER_CHIP_ANIMATION_INTERVAL = 120;
export const TOAST_DURATION = 3000;
export const SIDE_BET_WIN_DURATION = 4000;
export const MONTE_CARLO_TRIALS = 2000;
export const CARD_REVEAL_TIMEOUT = 600;
export const CHAT_AUTO_CLOSE_DELAY = 5000;
export const SPEECH_BUBBLE_DURATION = 5000;
export const MAX_FLYING_CHIPS = 6;
export const CHIP_FLIGHT_DURATION = 800;
export const CHIP_QUEUE_DELAY = 100;
export const WIN_CHIP_DURATION = 450;
