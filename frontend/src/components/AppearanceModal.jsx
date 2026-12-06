import React, { useState } from 'react';
import { patternDefs } from './Card.jsx';

export const THEME_OPTIONS = [
  { id: 'submundo', name: 'Submundo (grafite e prata)', swatch: 'linear-gradient(135deg, #2b2e34 0%, #d3d7dc 100%)' },
  { id: 'midnight', name: 'Meia-noite Dourada', swatch: 'linear-gradient(135deg, #0b0f1c 0%, #c9a227 100%)' },
  { id: 'emerald', name: 'Esmeralda Real', swatch: 'linear-gradient(135deg, #051d13 0%, #b08d3e 100%)' },
  { id: 'crimson', name: 'Dinastia Carmesim', swatch: 'linear-gradient(135deg, #17060b 0%, #caa04a 100%)' },
  { id: 'frost', name: 'Gelo Ártico', swatch: 'linear-gradient(135deg, #0a111c 0%, #9fb4c7 100%)' },
  { id: 'neon', name: 'Circuito Neon', swatch: 'linear-gradient(135deg, #030509 0%, #2de2ff 55%, #b04df0 100%)' },
  { id: 'aurora', name: 'Aurora', swatch: 'linear-gradient(135deg, #070512 0%, #8b5cf6 50%, #2dd4bf 100%)' },
];
export const CARD_BACK_OPTIONS = [
  { id: 'classic', name: 'Meia-noite' }, { id: 'royal', name: 'Real' }, { id: 'emerald', name: 'Esmeralda' },
  { id: 'sapphire', name: 'Safira' }, { id: 'onyx', name: 'Ônix' }, { id: 'pearl', name: 'Pérola' },
];

function Back({ id, w = 36, h = 52 }) {
  const def = patternDefs[id] || patternDefs.classic;
  return <div style={{ width: w, height: h, borderRadius: 5, padding: 2, background: `linear-gradient(150deg, ${def.borderOuter}, ${def.bg})`, boxShadow: '0 2px 6px rgba(0,0,0,.5)' }}>
    <div style={{ width: '100%', height: '100%', borderRadius: 3, background: def.bg }} /></div>;
}

/** Aparência: escolha de tema e verso da carta, com prévia ao vivo (a escolha é salva no navegador). */
export default function AppearanceModal({ theme, onThemeChange, onClose }) {
  const [back, setBack] = useState(() => localStorage.getItem('pokerCardBack') || 'classic');
  const pickBack = (id) => { setBack(id); try { localStorage.setItem('pokerCardBack', id); } catch { /* ignora */ } };
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-3" style={{ background: 'rgba(0,0,0,.7)' }} onClick={onClose} role="dialog" aria-modal="true" aria-label="Aparência">
      <div className="w-full rounded-xl p-4 overflow-y-auto" style={{ maxWidth: 420, maxHeight: '90vh', background: 'var(--panel-bg)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-bold text-lg" style={{ fontFamily: 'var(--font-display)' }}>Aparência</h3>
          <button onClick={onClose} aria-label="Fechar" className="rounded-lg" style={{ minHeight: 44, minWidth: 44, border: '1px solid var(--panel-border)' }}>✕</button>
        </div>
        <div className="rounded-xl mb-4 flex items-center justify-center gap-3" data-testid="appearance-preview"
          style={{ height: 110, background: 'var(--table-felt)', border: '3px solid var(--rail-border, var(--panel-border))' }}>
          <Back id={back} /><Back id={back} /><div className="text-xs font-bold px-2 py-1 rounded-full" style={{ background: 'rgba(0,0,0,.45)', color: 'var(--accent)' }}>Pote 1.200</div>
        </div>
        <div className="text-xs uppercase tracking-wider mb-2" style={{ color: 'var(--text-muted)' }}>Tema</div>
        <div className="grid grid-cols-1 gap-2 mb-4">
          {THEME_OPTIONS.map((t) => (
            <button key={t.id} onClick={() => onThemeChange(t.id)} aria-pressed={theme === t.id} data-testid={`theme-${t.id}`}
              className="flex items-center gap-3 rounded-lg px-3 text-left text-sm" style={{ minHeight: 44, border: `1px solid ${theme === t.id ? 'var(--accent)' : 'var(--panel-border)'}`, background: theme === t.id ? 'var(--accent-soft)' : 'transparent' }}>
              <span className="rounded-full shrink-0" style={{ width: 26, height: 26, background: t.swatch, border: '1px solid rgba(255,255,255,.3)' }} />
              <span className="flex-1">{t.name}</span>{theme === t.id && <span style={{ color: 'var(--accent)' }}>✓</span>}
            </button>
          ))}
        </div>
        <div className="text-xs uppercase tracking-wider mb-2" style={{ color: 'var(--text-muted)' }}>Verso da carta</div>
        <div className="grid grid-cols-3 gap-2">
          {CARD_BACK_OPTIONS.map((c) => (
            <button key={c.id} onClick={() => pickBack(c.id)} aria-pressed={back === c.id} data-testid={`back-${c.id}`}
              className="flex flex-col items-center gap-1 rounded-lg py-2 text-xs" style={{ minHeight: 44, border: `1px solid ${back === c.id ? 'var(--accent)' : 'var(--panel-border)'}`, background: back === c.id ? 'var(--accent-soft)' : 'transparent' }}>
              <Back id={c.id} /><span>{c.name}</span>
            </button>
          ))}
        </div>
        <p className="text-xs mt-3" style={{ color: 'var(--text-muted)' }}>Sua escolha fica salva neste navegador.</p>
      </div>
    </div>
  );
}
