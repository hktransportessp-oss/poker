// Prévia ilustrativa da mesa na página inicial. Tudo aqui é fictício: não cria partida, não lê nem altera saldo.
// A arte (madeira, dourado, feltro e cadeiras) é um SVG; assentos, cartas, pote e fichas são elementos reais
// ancorados em porcentagem do contêiner (1000 × 700) e dimensionados em cqw, então acompanham o redimensionamento.
import React from 'react';

const SEATS = [
  { id: 'j1', name: 'Jogador 1', chips: '3.800', ax: 287, ay: 53, lx: 287, ly: 113 },
  { id: 'j2', name: 'Jogador 2', chips: '4.200', ax: 738, ay: 53, lx: 738, ly: 113 },
  { id: 'j3', name: 'Jogador 3', chips: '5.000', ax: 112, ay: 275, lx: 112, ly: 338 },
  { id: 'j4', name: 'Jogador 4', chips: '3.200', ax: 912, ay: 275, lx: 912, ly: 338 },
  { id: 'j5', name: 'Jogador 5', chips: '4.600', ax: 277, ay: 523, lx: 277, ly: 585 },
  { id: 'voce', name: 'Você', chips: '6.800', ax: 742, ay: 523, lx: 744, ly: 585, me: true },
];
const CARDS = [
  { r: '2', s: '♦', red: true }, { r: 'K', s: '♣' }, { r: 'A', s: '♣' }, { r: '6', s: '♠' }, { r: 'A', s: '♦', red: true },
];
const at = (x, y) => ({ left: `${x / 10}%`, top: `${y / 7}%` });

function Art() {
  return (
    <svg className="ht-art" viewBox="0 0 1000 700" aria-hidden="true" focusable="false" preserveAspectRatio="xMidYMid meet">
      <defs>
        <linearGradient id="ht-wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8a5a33" /><stop offset="0.5" stopColor="#5b3519" /><stop offset="1" stopColor="#3a210f" /></linearGradient>
        <linearGradient id="ht-gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff1b8" /><stop offset="0.45" stopColor="#d9a93b" /><stop offset="1" stopColor="#8a5f12" /></linearGradient>
        <linearGradient id="ht-chair" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7a4524" /><stop offset="1" stopColor="#2c1608" /></linearGradient>
        <radialGradient id="ht-felt" cx="50%" cy="48%" r="65%"><stop offset="0" stopColor="#1f55c8" /><stop offset="0.7" stopColor="#123a9c" /><stop offset="1" stopColor="#0a2672" /></radialGradient>
        <filter id="ht-blur" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="14" /></filter>
      </defs>
      <ellipse cx="500" cy="655" rx="440" ry="32" fill="#000" opacity="0.4" filter="url(#ht-blur)" />
      {/* cadeiras de couro */}
      {[[165, 4, 185, 112, -4], [650, 4, 185, 112, 4], [6, 205, 98, 195, 0], [896, 205, 98, 195, 0], [128, 566, 195, 118, 3], [712, 566, 195, 118, -3]].map(([x, y, w, h, r], i) => (
        <g key={i} transform={`rotate(${r} ${x + w / 2} ${y + h / 2})`}>
          <rect x={x} y={y} width={w} height={h} rx="44" fill="url(#ht-chair)" stroke="#1d0e05" strokeWidth="3" />
          <rect x={x + 10} y={y + 8} width={w - 20} height={h * 0.32} rx="26" fill="#fff" opacity="0.1" />
        </g>
      ))}
      {/* mesa */}
      <rect x="55" y="70" width="890" height="570" rx="285" fill="url(#ht-wood)" stroke="#24120a" strokeWidth="4" />
      <rect x="82" y="97" width="836" height="516" rx="258" fill="none" stroke="url(#ht-gold)" strokeWidth="11" />
      <rect x="96" y="111" width="808" height="488" rx="244" fill="#4d2c15" stroke="#24120a" strokeWidth="2" />
      <rect x="108" y="123" width="784" height="464" rx="232" fill="none" stroke="url(#ht-gold)" strokeWidth="5" />
      <rect x="118" y="133" width="764" height="444" rx="222" fill="url(#ht-felt)" stroke="#081c58" strokeWidth="3" />
      <rect x="152" y="167" width="696" height="376" rx="188" fill="none" stroke="#9fc0ff" strokeOpacity="0.14" strokeWidth="2" strokeDasharray="3 9" />
      {[[500, 104], [500, 606], [88, 350], [912, 350]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="8" fill="url(#ht-gold)" stroke="#6d4a0e" strokeWidth="1.5" />)}
      {/* espada central e filetes */}
      <path d="M500 410c-14 22-38 34-38 54 0 14 11 22 22 22 7 0 12-3 14-8-1 10-4 17-10 22h24c-6-5-9-12-10-22 2 5 7 8 14 8 11 0 22-8 22-22 0-20-24-32-38-54z" fill="#5f8de0" opacity="0.8" transform="translate(0 -26) scale(1)" />
      <path d="M330 432h120M550 432h120" stroke="#e7c76a" strokeOpacity="0.55" strokeWidth="2" />
    </svg>
  );
}

function Chips() {
  const stack = (cx, cy, n, face, edge) => Array.from({ length: n }, (_, i) => (
    <g key={`${cx}-${i}`} transform={`translate(${cx} ${cy - i * 11})`}>
      <ellipse cx="0" cy="8" rx="30" ry="12" fill={edge} />
      <rect x="-30" y="-3" width="60" height="11" fill={edge} />
      <ellipse cx="0" cy="-3" rx="30" ry="12" fill={face} stroke="#f4e5c4" strokeWidth="1.5" />
      <ellipse cx="0" cy="-3" rx="19" ry="7" fill="none" stroke="#f4e5c4" strokeOpacity="0.7" strokeWidth="2" strokeDasharray="6 5" />
    </g>
  ));
  return (
    <svg className="ht-art" viewBox="0 0 1000 700" aria-hidden="true" focusable="false">
      {stack(452, 492, 5, '#2a63d6', '#143d93')}
      {stack(516, 508, 4, '#d23a35', '#8e1f1c')}
      {stack(572, 524, 2, '#2a63d6', '#143d93')}
    </svg>
  );
}

export default function HomeTable() {
  return (
    <figure className="ht" data-testid="home-table" role="group" aria-label="Prévia ilustrativa de uma mesa de Texas Hold’em, com dados fictícios">
      <Art />
      <div className="ht-pot" style={at(512, 202)}>Pote · 1.200 fichas</div>
      <ol className="ht-cards" aria-label="Cartas comunitárias da prévia">
        {CARDS.map((c, i) => (
          <li key={i} className={`ht-card ${c.red ? 'is-red' : ''}`} style={{ left: `${25.8 + i * 10.5}%`, top: `${254 / 7}%` }}>
            <span className="r">{c.r}</span><span className="s">{c.s}</span>
          </li>
        ))}
      </ol>
      <Chips />
      {SEATS.map((s) => (
        <React.Fragment key={s.id}>
          <span className={`ht-avatar ${s.me ? 'is-me' : ''}`} style={at(s.ax, s.ay)} aria-hidden="true">
            <svg viewBox="0 0 40 40" focusable="false"><path d="M20 7c-3 5-9 8-9 13 0 3.4 2.6 5.4 5.4 5.4 1.6 0 2.8-.6 3.6-1.7-.2 2.4-1.1 4.2-2.6 5.5h5.2c-1.5-1.3-2.4-3.1-2.6-5.5.8 1.1 2 1.7 3.6 1.7 2.8 0 5.4-2 5.4-5.4C29 15 23 12 20 7z" fill="#f4d98a" /></svg>
          </span>
          <div className={`ht-label ${s.me ? 'is-me' : ''}`} style={at(s.lx, s.ly)}>
            <strong>{s.name}</strong><span>{s.chips} fichas</span>
          </div>
        </React.Fragment>
      ))}
    </figure>
  );
}
