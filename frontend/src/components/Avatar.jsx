import React, { useState, useEffect } from 'react';

// Seis retratos originais do Submundo, em grafite e prata. Cada um tem silhueta própria
// (chapéu, capuz, coque, barba, cabelo longo, óculos) para ser reconhecido em ~50px.
// mood: 'idle' | 'turn' | 'win' | 'fold' | 'allin' (a animação vem do CSS .avatar--<mood>).
export const AVATAR_IDS = ['estrategista', 'dama', 'veterano', 'sombra', 'blefadora', 'cartola', 'banqueiro', 'diplomata', 'apostador', 'ruiva', 'capitao', 'madame'];
export const AVATAR_LABELS = {
  estrategista: 'Estrategista', dama: 'Dama', veterano: 'Veterano', sombra: 'Sombra', blefadora: 'Blefadora', cartola: 'Cartola',
  banqueiro: 'Banqueiro', diplomata: 'Diplomata', apostador: 'Apostador', ruiva: 'Ruiva', capitao: 'Capitão', madame: 'Madame',
};
const LEGACY = { homem: 'estrategista', mulher: 'dama', neutro: 'sombra' };
export const normalizeAvatarId = (v) => (AVATAR_IDS.includes(v) ? v : LEGACY[v] || 'sombra');

const INK = '#14161a';
const GRAPHITE = '#23262c';
const SUIT = '#1b1e24';
const SILVER = '#d7dbe0';
const SILVER_D = '#8f959d';

// Boca por estado (a expressão base de cada retrato fica em `base`).
function mouthPath(mood, base) {
  if (mood === 'win') return 'M27.6 29.8 Q32 35.4 36.4 29.8';
  if (mood === 'fold') return 'M28.6 32.6 Q32 29.8 35.4 32.6';
  if (mood === 'allin') return 'M28.8 31.4 L35.2 31.4';
  return base;
}

function Brows({ y = 21, tilt = 0, color = INK, w = 1.1 }) {
  return (
    <g stroke={color} strokeWidth={w} fill="none" strokeLinecap="round">
      <path d={`M25.4 ${y + tilt} Q27.8 ${y - 1.4} 30.2 ${y}`} />
      <path d={`M33.8 ${y} Q36.2 ${y - 1.4} 38.6 ${y + tilt}`} />
    </g>
  );
}
function Eyes({ fill = INK, rx = 1.3, ry = 1.5, y = 24.4, wink = false }) {
  return (
    <g className="av-eyes">
      {wink
        ? <path d={`M26.2 ${y} Q27.8 ${y + 1.8} 29.4 ${y}`} stroke={fill} strokeWidth="1.3" fill="none" strokeLinecap="round" />
        : <ellipse cx="27.8" cy={y} rx={rx} ry={ry} fill={fill} />}
      <ellipse cx="36.2" cy={y} rx={rx} ry={ry} fill={fill} />
    </g>
  );
}

const PORTRAITS = {
  // Cabelo curto repartido, óculos retangulares, sorriso de canto, gravata prateada.
  estrategista: {
    skin: '#ced2d8',
    back: null,
    body: (
      <g>
        <path d="M6 64 C6 47 18 41 32 41 C46 41 58 47 58 64 Z" fill={SUIT} />
        <path d="M32 41 L25 64 L32 50 L39 64 Z" fill="#eceef0" />
        <path d="M30.6 45 L33.4 45 L34.4 57 L32 60 L29.6 57 Z" fill={SILVER_D} />
        <path d="M32 41 C27 42 23 45 21 49 L25 64 L30 48 Z M32 41 C37 42 41 45 43 49 L39 64 L34 48 Z" fill={SILVER} opacity=".85" />
      </g>
    ),
    hair: <path d="M21.6 22.5 C18.6 10 24 3 33.5 2.6 C42 2.6 47.5 7.6 42.4 22.5 C40.5 15.6 36 13.4 30.5 14 C26 14.6 23.4 18 21.6 22.5 Z" fill={GRAPHITE} />,
    face: (
      <g>
        <Brows tilt={0} />
        <Eyes />
        <g stroke={SILVER_D} strokeWidth="1.1" fill="none"><rect x="24.2" y="21.9" width="7.2" height="5.2" rx="1.6" /><rect x="32.6" y="21.9" width="7.2" height="5.2" rx="1.6" /><path d="M31.4 24 L32.6 24" /></g>
      </g>
    ),
    mouth: 'M28.6 30.9 Q32.4 32.6 36.2 29.9', mouthColor: '#6c4f4a',
  },
  // Cabelo longo e ondulado cobrindo os ombros, brincos, batom escuro, colar.
  dama: {
    skin: '#dfe2e6',
    back: <path d="M14.6 27 C11.4 8 24 3.2 32 3.2 C40 3.2 52.6 8 49.4 27 C50 34 53.6 38.4 49 41.4 C44 42.4 42 38 42.6 33 L21.4 33 C22 38 20 42.4 15 41.4 C10.4 38.4 14 34 14.6 27 Z" fill={INK} />,
    body: (
      <g>
        <path d="M8 64 C8 48 19 41.6 32 41.6 C45 41.6 56 48 56 64 Z" fill={SUIT} />
        <path d="M24 42 C26 49 38 49 40 42 C38 53 26 53 24 42 Z" fill={SILVER} opacity=".9" />
        <circle cx="32" cy="50.8" r="1.7" fill="#f2f4f6" />
      </g>
    ),
    hair: <path d="M20.6 24 C21 11 30 9.4 34 10.4 C41 12 44 17 43.4 24 C41.4 17.4 33 14.6 26 17.4 C23.6 18.4 21.6 21 20.6 24 Z" fill={INK} />,
    face: (
      <g>
        <Brows tilt={-0.4} />
        <Eyes ry="1.6" />
        <path d="M25.6 23.4 Q27.8 22 30 23.2 M34 23.2 Q36.2 22 38.4 23.4" stroke={INK} strokeWidth=".9" fill="none" strokeLinecap="round" />
        <circle cx="21.3" cy="29.6" r="1.5" fill="#f2f4f6" /><circle cx="42.7" cy="29.6" r="1.5" fill="#f2f4f6" />
      </g>
    ),
    mouth: 'M28.2 30.4 Q32 33.8 35.8 30.4', mouthColor: '#4a2f36', mouthW: 1.9,
  },
  // Careca, barba prateada cheia, sobrancelhas grossas, colete com botões.
  veterano: {
    skin: '#b7bcc4',
    back: null,
    body: (
      <g>
        <path d="M4 64 C4 47 17 41 32 41 C47 41 60 47 60 64 Z" fill={SUIT} />
        <path d="M32 41 C26 42 22 46 21 52 L27 64 L32 52 L37 64 L43 52 C42 46 38 42 32 41 Z" fill="#2c3037" />
        <circle cx="32" cy="55" r="1" fill={SILVER} /><circle cx="32" cy="59.5" r="1" fill={SILVER} />
        <path d="M27 41.6 L32 47 L37 41.6" stroke="#eceef0" strokeWidth="2" fill="none" strokeLinejoin="round" />
      </g>
    ),
    headRx: 10.8,
    hair: (
      <g>
        <path d="M21.2 21 C20.2 20 19.4 22.4 19.8 25 C20.2 26.4 21.4 26.4 21.4 24.6 Z M42.8 21 C43.8 20 44.6 22.4 44.2 25 C43.8 26.4 42.6 26.4 42.6 24.6 Z" fill={SILVER_D} />
        <path d="M23.4 14.6 C28 11.2 36 11.2 40.6 14.6" stroke="#e9ecef" strokeWidth="1" fill="none" opacity=".5" strokeLinecap="round" />
      </g>
    ),
    face: (
      <g>
        <Brows tilt={0.9} w={1.9} />
        <Eyes ry="1.2" />
        <path d="M20.6 26 C16.8 42 47.2 42 43.4 26 C40.8 31 38 29.6 32 29.6 C26 29.6 23.2 31 20.6 26 Z" fill="#aeb4bc" />
        <path d="M26 28.6 Q32 27 38 28.6" stroke="#8f959d" strokeWidth="1.2" fill="none" strokeLinecap="round" />
      </g>
    ),
    mouth: 'M29.2 31.8 L34.8 31.8', mouthColor: INK, mouthW: 1.2, mouthY: 0.4,
  },
  // Capuz pontudo e capa; rosto na sombra com olhos prateados luminosos.
  sombra: {
    skin: '#2b2f36',
    back: <path d="M32 -4 C34 6 53 12 52 40 L47 50 L17 50 L12 40 C11 12 30 6 32 -4 Z" fill="#0d0e11" />,
    body: (
      <g>
        <path d="M0 64 C2 46 16 40 32 40 C48 40 62 46 64 64 Z" fill="#101216" />
        <path d="M32 40 L22 64 M32 40 L42 64" stroke="#3b4048" strokeWidth="1.2" />
        <path d="M24 42 C28 47 36 47 40 42" stroke={SILVER_D} strokeWidth="1.6" fill="none" />
        <circle cx="32" cy="46" r="2" fill={SILVER} />
      </g>
    ),
    hair: <path d="M32 -1 C34 7 49 12 49 40 L44 42 C45 28 41 17 32 14.4 C23 17 19 28 20 42 L15 40 C15 12 30 7 32 -1 Z" fill="#17191d" />,
    face: (
      <g>
        <path d="M25 22.6 L30 23.6 M39 22.6 L34 23.6" stroke="#bfc4cb" strokeWidth="1" strokeLinecap="round" />
        <g className="av-eyes"><rect x="25.8" y="24.2" width="4.4" height="1.9" rx=".9" fill="#f2f4f6" /><rect x="33.8" y="24.2" width="4.4" height="1.9" rx=".9" fill="#f2f4f6" /></g>
      </g>
    ),
    mouth: 'M29.4 31.4 L34.6 31.4', mouthColor: '#7a8088', mouthW: 1.1, noEyes: true,
  },
  // Coque alto, franja, piscadela, sorriso largo, argolas e gola alta.
  blefadora: {
    skin: '#e3e5e9',
    back: <circle cx="32" cy="5.6" r="6" fill={INK} />,
    body: (
      <g>
        <path d="M7 64 C7 47 19 41 32 41 C45 41 57 47 57 64 Z" fill={SUIT} />
        <path d="M22 41.4 L26 49 L32 43 L38 49 L42 41.4 C38 39.8 26 39.8 22 41.4 Z" fill={SILVER} opacity=".9" />
        <path d="M32 43 L32 64" stroke={SILVER_D} strokeWidth="1" />
      </g>
    ),
    hair: <path d="M21.4 23 C20.6 11.6 27 8.6 32 8.6 C37 8.6 43.4 11.6 42.6 23 C40.6 17.6 37.4 15 33 14.6 C30 17 25.6 19.6 21.4 23 Z" fill={INK} />,
    face: (
      <g>
        <Brows tilt={-0.6} />
        <Eyes wink ry="1.5" />
        <path d="M25.6 23 L24.4 22" stroke={INK} strokeWidth=".8" strokeLinecap="round" />
        <circle cx="21" cy="30.8" r="2" fill="none" stroke="#f2f4f6" strokeWidth="1" /><circle cx="43" cy="30.8" r="2" fill="none" stroke="#f2f4f6" strokeWidth="1" />
      </g>
    ),
    mouth: 'M27.6 29.8 Q32.4 35 37.2 29', mouthColor: '#5a3038', mouthW: 1.8,
  },
  // Cartola com faixa prateada, bigode, monóculo e sobrancelhas arqueadas.
  cartola: {
    skin: '#c5cad1',
    back: null,
    body: (
      <g>
        <path d="M6 64 C6 47 18 41 32 41 C46 41 58 47 58 64 Z" fill="#101216" />
        <path d="M32 41 L24 64 L32 52 L40 64 Z" fill="#eceef0" />
        <path d="M32 47.4 L27 45 L27 50 Z M32 47.4 L37 45 L37 50 Z" fill={SILVER} /><circle cx="32" cy="47.4" r="1.6" fill={SILVER_D} />
      </g>
    ),
    hair: (
      <g>
        <ellipse cx="32" cy="14.6" rx="15.4" ry="3.4" fill="#0e0f12" />
        <path d="M22.4 14 L23.4 -2.4 C23.4 -3.4 24.4 -3.8 25.4 -3.8 L38.6 -3.8 C39.6 -3.8 40.6 -3.4 40.6 -2.4 L41.6 14 Z" fill="#14161a" />
        <rect x="22.7" y="8" width="18.6" height="3.8" fill={SILVER} />
        <path d="M25.6 -1.6 L25.6 6" stroke="#3b4048" strokeWidth="1" />
      </g>
    ),
    face: (
      <g>
        <Brows tilt={-0.8} w={1.3} />
        <Eyes ry="1.4" />
        <circle cx="36.2" cy="24.4" r="3.6" fill="none" stroke={SILVER} strokeWidth="1" /><path d="M39.6 26 C41 30 41 34 39 38" stroke={SILVER} strokeWidth=".8" fill="none" />
        <path d="M32 29.6 C29 27.8 25 29 24.4 31.6 C27 30.4 29.6 30.6 32 31.4 C34.4 30.6 37 30.4 39.6 31.6 C39 29 35 27.8 32 29.6 Z" fill={GRAPHITE} />
      </g>
    ),
    mouth: 'M30 33.4 Q32 34.4 34 33.4', mouthColor: '#3a2f2f', mouthW: 1.1,
  },
};

export default function Avatar({ kind = 'sombra', mood = 'idle', size = 40, delay = 0, className = '' }) {
  const id = normalizeAvatarId(kind);
  // Arte semirrealista: um arquivo por retrato em /avatars, baixado só quando aparece (loading=lazy).
  // Se o arquivo não carregar, usa o desenho vetorial embutido (os seis originais) ou o retrato padrão.
  const [artFailed, setArtFailed] = useState(false);
  useEffect(() => { setArtFailed(false); }, [id]);
  const d = PORTRAITS[id] || PORTRAITS.sombra;
  if (!artFailed) {
    return (
      <span
        className={`avatar avatar--art avatar--${id} avatar--${mood} ${className}`}
        style={{ width: size, height: size, '--av-delay': `${delay}s` }}
        role="img"
        aria-label={`Retrato: ${AVATAR_LABELS[id]}`}
        data-avatar={id}
        data-mood={mood}
      >
        <img src={`/avatars/${id}.svg`} alt="" width={size} height={size} loading="lazy" decoding="async" draggable="false" onError={() => setArtFailed(true)} />
      </span>
    );
  }
  return (
    <span
      className={`avatar avatar--${id} avatar--${mood} ${className}`}
      style={{ width: size, height: size, '--av-delay': `${delay}s` }}
      role="img"
      aria-label={`Retrato: ${AVATAR_LABELS[id]}`}
      data-avatar={id}
      data-mood={mood}
    >
      <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
        <g className="av-body">
          {d.back}
          {d.body}
          <rect x="28" y="33" width="8" height="9" rx="3" fill={d.skin} style={{ filter: 'brightness(.82)' }} />
          <g className="av-head">
            <ellipse cx="32" cy="24" rx={d.headRx || 10.2} ry="11.2" fill={d.skin} />
            {d.hair}
            {d.face}
            <path d={mouthPath(mood, d.mouth)} transform={d.mouthY ? `translate(0 ${d.mouthY})` : undefined} stroke={d.mouthColor} strokeWidth={d.mouthW || 1.4} fill="none" strokeLinecap="round" />
          </g>
        </g>
      </svg>
    </span>
  );
}
