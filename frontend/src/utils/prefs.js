// Preferências salvas no navegador: visual (tema, verso) e jogo (som, animações, visão da mesa, dicas).
// O padrão da casa é o tema "clube" (Clube Verde). Quem nunca escolheu um tema (sem a marca pokerThemeChosen)
// passa a ver o padrão novo; escolhas feitas pelo jogador são respeitadas.
// Ids de tema são uma palavra só (\w+): o App troca a classe `theme-<id>` no <html>.
export const THEMES = ['clube', 'submundo', 'midnight', 'emerald', 'crimson', 'frost', 'neon', 'aurora'];
export const CARD_BACKS = ['submundo', 'classic', 'royal', 'emerald', 'sapphire', 'onyx', 'pearl'];
export const DEFAULT_THEME = 'clube';
export const DEFAULT_BACK = 'submundo';

const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignora */ } };

export function loadTheme() {
  const saved = get('pokerTheme');
  if (!THEMES.includes(saved)) return DEFAULT_THEME;
  if (get('pokerThemeChosen') !== '1') return DEFAULT_THEME; // nunca escolheu: padrão da casa
  return saved;
}
export function saveTheme(t) { set('pokerTheme', t); set('pokerThemeChosen', '1'); }

export function loadCardBack() {
  const saved = get('pokerCardBack');
  if (!CARD_BACKS.includes(saved)) return DEFAULT_BACK;
  if (saved === 'classic' && get('pokerCardBackChosen') !== '1') return DEFAULT_BACK; // padrão antigo
  return saved;
}
export function saveCardBack(b) { set('pokerCardBack', b); set('pokerCardBackChosen', '1'); }

// Preferências do jogo, escolhidas na área do cliente (Aparência) e lidas pela mesa ao abrir.
// As chaves antigas (performanceMode, seatViewFixed) continuam as mesmas para não perder o que já foi salvo.
const GAME_PREFS = {
  sound: { key: 'pokerSound', def: true },
  performance: { key: 'performanceMode', def: false },
  seatViewFixed: { key: 'seatViewFixed', def: true },
  beginner: { key: 'pokerBeginner', def: false },
};
export function loadGamePref(name) {
  const p = GAME_PREFS[name];
  const v = get(p.key);
  return v === null ? p.def : v === 'true';
}
export function saveGamePref(name, value) { set(GAME_PREFS[name].key, String(!!value)); }
