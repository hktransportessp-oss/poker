// Preferências visuais salvas no navegador.
// O padrão antigo era "midnight" (tema) e "classic" (verso). Quem nunca escolheu nada (sem a marca *Chosen)
// e ainda tem esses valores antigos salvos passa para o padrão Submundo. Escolhas feitas depois disso são respeitadas.
export const THEMES = ['submundo', 'midnight', 'emerald', 'crimson', 'frost', 'neon', 'aurora'];
export const CARD_BACKS = ['submundo', 'classic', 'royal', 'emerald', 'sapphire', 'onyx', 'pearl'];
export const DEFAULT_THEME = 'submundo';
export const DEFAULT_BACK = 'submundo';

const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignora */ } };

export function loadTheme() {
  const saved = get('pokerTheme');
  if (!THEMES.includes(saved)) return DEFAULT_THEME;
  if (saved === 'midnight' && get('pokerThemeChosen') !== '1') return DEFAULT_THEME; // padrão antigo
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
