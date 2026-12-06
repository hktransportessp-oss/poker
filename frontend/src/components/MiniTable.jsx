import React from 'react';

/**
 * Miniatura da mesa com 6 lugares, usada na prévia de temas (estilo PokerTH: tabela de estilos com prévia).
 * Tudo usa variáveis CSS; dentro de um elemento com classe `theme-<id>` mostra aquele tema.
 */
const SEATS = [
  [50, 90, true], [14, 68], [14, 30], [50, 8], [86, 30], [86, 68],
];
export default function MiniTable({ theme, back = 'classic', backDef, height = 150 }) {
  return (
    <div className={theme ? `theme-${theme}` : ''} style={{ width: '100%' }}>
      <div data-testid="mini-table" style={{ position: 'relative', width: '100%', height, borderRadius: 14, overflow: 'hidden', background: 'var(--bg-gradient)', border: '1px solid var(--panel-border)' }}>
        <div style={{ position: 'absolute', left: '12%', right: '12%', top: '8%', bottom: '8%', borderRadius: '50%', padding: 4, background: 'var(--table-rim)' }}>
          <div style={{ width: '100%', height: '100%', borderRadius: '50%', background: 'var(--table-felt)', boxShadow: 'inset 0 2px 10px rgba(0,0,0,.6)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
            <div style={{ display: 'flex', gap: 2 }}>
              {['A', 'K', 'Q', '', ''].map((r, i) => (
                <div key={i} style={{ width: 11, height: 15, borderRadius: 2, background: r ? 'var(--card-bg)' : 'transparent', border: r ? 'none' : '1px dashed rgba(255,255,255,.2)', color: i === 1 ? 'var(--card-suit-red)' : 'var(--card-suit-black)', fontSize: 8, fontWeight: 800, textAlign: 'center', lineHeight: '15px' }}>{r}</div>
              ))}
            </div>
            <div style={{ fontSize: 8, padding: '0 6px', borderRadius: 99, background: 'var(--pot-bg)', color: 'var(--text-primary)' }}>Pote 180</div>
          </div>
        </div>
        {SEATS.map(([x, y, me], i) => (
          <div key={i} style={{ position: 'absolute', left: `${x}%`, top: `${y}%`, transform: 'translate(-50%,-50%)', width: 34, height: 12, borderRadius: 5,
            background: 'var(--seat-bg)', border: `1px solid ${me ? 'var(--ds-turn)' : 'var(--seat-border)'}`, boxShadow: me ? '0 0 6px var(--ds-turn-glow)' : 'none' }} />
        ))}
        {backDef && <div style={{ position: 'absolute', right: 8, bottom: 8, width: 16, height: 23, borderRadius: 3, background: `linear-gradient(150deg, ${backDef.borderOuter}, ${backDef.bg})` }} />}
      </div>
    </div>
  );
}
