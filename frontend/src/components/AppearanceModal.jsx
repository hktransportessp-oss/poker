import React, { useState, useEffect } from 'react';
import Avatar, { AVATAR_LABELS, AVATAR_IDS, normalizeAvatarId } from './Avatar.jsx';
import { API_BASE } from '../constants.js';
import { patternDefs } from './Card.jsx';
import MiniTable from './MiniTable.jsx';
import { loadCardBack, saveCardBack, loadGamePref, saveGamePref } from '../utils/prefs.js';
import { loadA11y, saveA11y, TEXT_SCALES } from '../utils/a11y.js';

export const THEME_OPTIONS = [
  { id: 'clube', name: 'Clube Verde (padrão)', swatch: 'linear-gradient(135deg, #0e3d1d 0%, #2f9a4f 60%, #1d1e21 100%)' },
    { id: 'submundo', name: 'Submundo (grafite e prata)', swatch: 'linear-gradient(135deg, #2b2e34 0%, #d3d7dc 100%)' },
  { id: 'midnight', name: 'Meia-noite Dourada', swatch: 'linear-gradient(135deg, #0b0f1c 0%, #c9a227 100%)' },
  { id: 'emerald', name: 'Esmeralda Real', swatch: 'linear-gradient(135deg, #051d13 0%, #b08d3e 100%)' },
  { id: 'crimson', name: 'Dinastia Carmesim', swatch: 'linear-gradient(135deg, #17060b 0%, #caa04a 100%)' },
  { id: 'frost', name: 'Gelo Ártico', swatch: 'linear-gradient(135deg, #0a111c 0%, #9fb4c7 100%)' },
  { id: 'neon', name: 'Circuito Neon', swatch: 'linear-gradient(135deg, #030509 0%, #2de2ff 55%, #b04df0 100%)' },
  { id: 'aurora', name: 'Aurora', swatch: 'linear-gradient(135deg, #070512 0%, #8b5cf6 50%, #2dd4bf 100%)' },
];
export const CARD_BACK_OPTIONS = [
  { id: 'submundo', name: 'Submundo' }, { id: 'classic', name: 'Meia-noite' }, { id: 'royal', name: 'Real' }, { id: 'emerald', name: 'Esmeralda' },
  { id: 'sapphire', name: 'Safira' }, { id: 'onyx', name: 'Ônix' }, { id: 'pearl', name: 'Pérola' },
];

function Back({ id, w = 36, h = 52 }) {
  const def = patternDefs[id] || patternDefs.submundo;
  return <div style={{ width: w, height: h, borderRadius: 5, padding: 2, background: `linear-gradient(150deg, ${def.borderOuter}, ${def.bg})`, boxShadow: '0 2px 6px rgba(0,0,0,.5)' }}>
    <div style={{ width: '100%', height: '100%', borderRadius: 3, background: def.bg }} /></div>;
}

const GAME_OPTIONS = [
  { id: 'sound', label: 'Sons do jogo', on: 'Ligados', off: 'Desligados' },
  { id: 'performance', label: 'Animações reduzidas', on: 'Ligado: a mesa fica mais rápida', off: 'Desligado: animações completas' },
  { id: 'seatViewFixed', label: 'Meu lugar na mesa', on: 'Sempre embaixo', off: 'Gira com a mesa' },
  { id: 'beginner', label: 'Modo Noob', on: 'Mostra chance de vitória e dicas', off: 'Desligado' },
];

/** Área do cliente: mesa (tema), verso da carta, retrato e preferências do jogo, com prévia ao vivo.
 *  A mesa não tem mais menu de aparência: tudo é escolhido aqui e vale na próxima mesa aberta. */
export default function AppearanceModal({ theme, onThemeChange, onCardBackChange, onClose }) {
  const [back, setBack] = useState(() => loadCardBack());
  const [avatar, setAvatar] = useState(null);
  const token = localStorage.getItem('pokerToken');
  useEffect(() => {
    if (!token) return;
    fetch(`${API_BASE}/api/me`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) })
      .then((r) => r.json()).then((d) => setAvatar(normalizeAvatarId(d.avatar))).catch(() => {});
  }, [token]);
  const pickAvatar = (k) => {
    setAvatar(k);
    fetch(`${API_BASE}/api/avatar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, avatar: k }) }).catch(() => {});
  };
  const pickBack = (id) => { setBack(id); saveCardBack(id); onCardBackChange?.(id); };
  const [game, setGame] = useState(() => Object.fromEntries(GAME_OPTIONS.map((o) => [o.id, loadGamePref(o.id)])));
  const flip = (id) => setGame((g) => { const v = !g[id]; saveGamePref(id, v); return { ...g, [id]: v }; });
  return (
    <div className="fixed inset-0 flex items-end sm:items-center justify-center p-3" style={{ zIndex: 100, background: 'rgba(0,0,0,.7)' }} onClick={onClose} role="dialog" aria-modal="true" aria-label="Mesa, baralho e jogo">
      <div className="w-full rounded-xl p-4 overflow-y-auto" style={{ maxWidth: 420, maxHeight: '90vh', background: 'linear-gradient(var(--panel-bg), var(--panel-bg)), var(--bg-solid, #0b0d10)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-semibold text-lg">Mesa, baralho e jogo</h3>
          <button onClick={onClose} aria-label="Fechar" className="rounded-lg" style={{ minHeight: 44, minWidth: 44, border: '1px solid var(--panel-border)' }}>✕</button>
        </div>
        <div className="mb-4" data-testid="appearance-preview"><MiniTable height={170} backDef={patternDefs[back]} /></div>
        <div className="text-sm font-semibold mb-2">Mesa</div>
        <div className="grid grid-cols-2 gap-2 mb-4">
          {THEME_OPTIONS.map((t) => (
            <button key={t.id} onClick={() => onThemeChange(t.id)} aria-pressed={theme === t.id} data-testid={`theme-${t.id}`}
              className="rounded-lg p-1.5 text-left text-xs" style={{ minHeight: 44, border: `1px solid ${theme === t.id ? 'var(--ds-turn)' : 'var(--panel-border)'}`, background: theme === t.id ? 'var(--accent-soft)' : 'transparent' }}>
              <MiniTable theme={t.id} height={64} />
              <div className="mt-1 px-0.5 flex items-center justify-between gap-1"><span className="truncate">{t.name}</span>{theme === t.id && <span style={{ color: 'var(--ds-turn)' }}>✓</span>}</div>
            </button>
          ))}
        </div>
        <div className="text-sm font-semibold mb-2">Verso da carta</div>
        <div className="grid grid-cols-3 gap-2">
          {CARD_BACK_OPTIONS.map((c) => (
            <button key={c.id} onClick={() => pickBack(c.id)} aria-pressed={back === c.id} data-testid={`back-${c.id}`}
              className="flex flex-col items-center gap-1 rounded-lg py-2 text-[10px]" style={{ minHeight: 44, border: `1px solid ${back === c.id ? 'var(--accent)' : 'var(--panel-border)'}`, background: back === c.id ? 'var(--accent-soft)' : 'transparent' }}>
              <Back id={c.id} /><span>{c.name}</span>
            </button>
          ))}
        </div>
        {avatar && (
          <>
            <div className="text-sm font-semibold mb-2 mt-4">Retrato na mesa</div>
            <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Retrato na mesa">
              {AVATAR_IDS.map((k) => (
                <button key={k} role="radio" aria-checked={avatar === k} onClick={() => pickAvatar(k)} data-testid={`avatar-${k}`}
                  className="flex flex-col items-center gap-1 rounded-lg py-2 text-xs" style={{ minHeight: 44, border: `1px solid ${avatar === k ? 'var(--accent)' : 'var(--panel-border)'}`, background: avatar === k ? 'var(--accent-soft)' : 'transparent' }}>
                  <Avatar kind={k} size={52} /><span>{AVATAR_LABELS[k]}</span>
                </button>
              ))}
            </div>
            <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>Salvo na sua conta: os outros jogadores veem o retrato escolhido na mesa.</p>
          </>
        )}
        <div className="text-sm font-semibold mb-2 mt-5">Jogo</div>
        <div className="flex flex-col gap-2" data-testid="game-prefs">
          {GAME_OPTIONS.map((o) => (
            <button key={o.id} type="button" role="switch" aria-checked={game[o.id]} onClick={() => flip(o.id)} data-testid={`pref-${o.id}`}
              className="flex items-center justify-between gap-3 rounded-lg px-3 text-left" style={{ minHeight: 52, border: '1px solid var(--panel-border)', background: game[o.id] ? 'var(--accent-soft)' : 'transparent' }}>
              <span className="flex flex-col"><span className="text-sm font-medium">{o.label}</span><span className="text-xs" style={{ color: 'var(--text-muted)' }}>{game[o.id] ? o.on : o.off}</span></span>
              <span aria-hidden="true" className="relative inline-block rounded-full" style={{ width: 40, height: 24, flex: 'none', background: game[o.id] ? 'var(--ds-turn)' : 'rgba(255,255,255,.14)' }}>
                <span className="absolute rounded-full" style={{ top: 3, left: game[o.id] ? 19 : 3, width: 18, height: 18, background: '#fff', transition: 'left .15s' }} />
              </span>
            </button>
          ))}
        </div>
        <p className="text-xs mt-3" style={{ color: 'var(--text-muted)' }}>Fica salvo neste navegador e vale a partir da próxima mesa que você abrir.</p>
        <A11ySection />
      </div>
    </div>
  );
}

/** Acessibilidade: tamanho do texto, contraste, movimento e avisos para leitor de tela. Vale na hora, neste aparelho. */
function A11ySection() {
  const [a, setA] = useState(loadA11y);
  const put = (patch) => setA(saveA11y(patch));
  const SW = [
    ['highContrast', 'Alto contraste', 'Textos e bordas mais fortes, foco bem visível'],
    ['reduceMotion', 'Menos movimento', 'Sem animações de cartas e fichas'],
    ['announce', 'Avisos para leitor de tela', 'Anuncia sua vez, as cartas da mesa e quem ganhou'],
  ];
  return (
    <div data-testid="a11y-prefs">
      <div className="text-sm font-semibold mb-2 mt-5">Acessibilidade</div>
      <div className="text-xs mb-1" style={{ color: 'var(--text-muted)' }} id="a11y-size">Tamanho do texto</div>
      <div className="grid grid-cols-4 gap-2 mb-1" role="radiogroup" aria-labelledby="a11y-size">
        {TEXT_SCALES.map((v) => (
          <button key={v} type="button" role="radio" aria-checked={a.textScale === v} onClick={() => put({ textScale: v })} data-testid={`a11y-size-${v}`}
            className="rounded-lg text-sm font-semibold" style={{ minHeight: 44, border: '1px solid var(--panel-border)', background: a.textScale === v ? 'var(--accent-soft)' : 'transparent' }}>{v}%</button>
        ))}
      </div>
      <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>Na mesa o texto vai até 125%, para as cartas e os lugares não se sobreporem.</p>
      <div className="flex flex-col gap-2">
        {SW.map(([id, label, hint]) => (
          <button key={id} type="button" role="switch" aria-checked={!!a[id]} onClick={() => put({ [id]: !a[id] })} data-testid={`a11y-${id}`}
            className="flex items-center justify-between gap-3 rounded-lg px-3 text-left" style={{ minHeight: 52, border: '1px solid var(--panel-border)', background: a[id] ? 'var(--accent-soft)' : 'transparent' }}>
            <span className="flex flex-col"><span className="text-sm font-medium">{label}</span><span className="text-xs" style={{ color: 'var(--text-muted)' }}>{hint}</span></span>
            <span aria-hidden="true" className="relative inline-block rounded-full" style={{ width: 40, height: 24, flex: 'none', background: a[id] ? 'var(--ds-turn)' : 'rgba(255,255,255,.14)' }}>
              <span className="absolute rounded-full" style={{ top: 3, left: a[id] ? 19 : 3, width: 18, height: 18, background: '#fff' }} />
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

