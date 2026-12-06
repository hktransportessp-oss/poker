import React from 'react';

// Personagens originais do Submundo: busto noir (preto e prata), desenhados em SVG.
// kind: 'homem' | 'mulher' | 'neutro'. mood: 'idle' | 'turn' | 'win' | 'fold' | 'allin'.
export const AVATAR_LABELS = { homem: 'Homem', mulher: 'Mulher', neutro: 'Prefiro não dizer' };

const SKIN = '#d8b79b';
const SKIN_SHADE = '#b99478';
const HAIR = '#16181d';
const HAIR_HI = '#59606b';
const SUIT = '#1b1e24';
const LAPEL = '#c9ced6';

function Hair({ kind }) {
  if (kind === 'mulher') {
    return (
      <g>
        {/* cabelo comprido atrás dos ombros */}
        <path d="M18 26 C16 10 26 5 32 5 C38 5 48 10 46 26 C47 38 49 44 45 50 L19 50 C15 44 17 38 18 26 Z" fill={HAIR} />
        <path d="M22 20 C26 12 38 12 42 20 C38 16 26 16 22 20 Z" fill={HAIR_HI} opacity=".55" />
      </g>
    );
  }
  if (kind === 'homem') {
    return (
      <g>
        <path d="M21.5 22 C20 11 27 7 32 7 C37 7 44 11 42.5 22 C40 16 36 14.5 32 14.5 C28 14.5 24 16 21.5 22 Z" fill={HAIR} />
        <path d="M25 11.5 C29 9.5 35 9.5 39 11.5" stroke={HAIR_HI} strokeWidth="1.1" fill="none" opacity=".6" />
      </g>
    );
  }
  return (
    <g>
      <path d="M21.5 22.5 C20.5 12 27 8.5 32 8.5 C37 8.5 43.5 12 42.5 22.5 C40.5 17.5 36.5 16 32 16 C27.5 16 23.5 17.5 21.5 22.5 Z" fill={HAIR} />
      <path d="M26 12.5 C29.5 11 34.5 11 38 12.5" stroke={HAIR_HI} strokeWidth="1" fill="none" opacity=".55" />
    </g>
  );
}

export default function Avatar({ kind = 'neutro', mood = 'idle', size = 40, delay = 0, className = '' }) {
  const k = ['homem', 'mulher'].includes(kind) ? kind : 'neutro';
  const smile = mood === 'win';
  const mouth = smile ? 'M28.2 30.2 Q32 34 35.8 30.2' : mood === 'fold' ? 'M29 32 Q32 30.4 35 32' : mood === 'allin' ? 'M29 31.2 L35 31.2' : 'M29.2 31.2 Q32 32.6 34.8 31.2';
  return (
    <span
      className={`avatar avatar--${k} avatar--${mood} ${className}`}
      style={{ width: size, height: size, '--av-delay': `${delay}s` }}
      role="img"
      aria-label={`Personagem: ${AVATAR_LABELS[k]}`}
      data-avatar={k}
      data-mood={mood}
    >
      <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
        <g className="av-body">
          {k === 'mulher' && <Hair kind="mulher" />}
          {/* ombros e paletó */}
          <path d="M6 64 C6 47 18 41 32 41 C46 41 58 47 58 64 Z" fill={SUIT} />
          <path d="M32 41 L25 64 L32 50 L39 64 Z" fill="#f1f2f4" />
          <path d="M32 41 C27 42 23 45 21 49 L25 64 L30 48 Z" fill={LAPEL} opacity=".9" />
          <path d="M32 41 C37 42 41 45 43 49 L39 64 L34 48 Z" fill={LAPEL} opacity=".9" />
          {k === 'homem' && <path d="M30.6 45 L33.4 45 L34.2 56 L32 58.5 L29.8 56 Z" fill="#8a919c" />}
          {k === 'mulher' && <circle cx="32" cy="47.5" r="1.6" fill={LAPEL} />}
          {/* pescoço e cabeça */}
          <rect x="28" y="33" width="8" height="9" rx="3" fill={SKIN_SHADE} />
          <g className="av-head">
            {k !== 'mulher' && <Hair kind={k} />}
            <ellipse cx="32" cy="24" rx="10.2" ry="11.2" fill={SKIN} />
            {k === 'mulher' && <path d="M21.8 22 C24 12.5 40 12.5 42.2 22 C38 17.8 26 17.8 21.8 22 Z" fill={HAIR} />}
            <g className="av-eyes">
              <ellipse cx="27.8" cy="24.4" rx="1.3" ry="1.5" fill="#15171b" />
              <ellipse cx="36.2" cy="24.4" rx="1.3" ry="1.5" fill="#15171b" />
            </g>
            <path d="M25.6 21.2 Q27.8 20 30 21" stroke={HAIR} strokeWidth="1" fill="none" strokeLinecap="round" />
            <path d="M34 21 Q36.2 20 38.4 21.2" stroke={HAIR} strokeWidth="1" fill="none" strokeLinecap="round" />
            <path d={mouth} stroke={k === 'mulher' ? '#8c3f4a' : '#7a4f43'} strokeWidth={k === 'mulher' ? 1.7 : 1.3} fill="none" strokeLinecap="round" />
            {k === 'homem' && <path d="M24 28 C25 35 39 35 40 28 C38 31.5 26 31.5 24 28 Z" fill={HAIR} opacity=".28" />}
          </g>
        </g>
      </svg>
    </span>
  );
}
