// Artes vetoriais da Arena (originais): escudo, ficha S, mesa oval, cartas, selo 18+ e ícones de menu.
import React from 'react';

export function Shield({ size = 44 }) {
  return (
    <svg width={size} height={size * 1.08} viewBox="0 0 48 52" aria-hidden="true" focusable="false">
      <path d="M24 2.5 6 8v17c0 11.5 7.6 20 18 24.5C34.4 45 42 36.5 42 25V8z" fill="none" stroke="#F4E5C4" strokeWidth="2.6" strokeLinejoin="round" />
      <path d="M24 12c-3 5.5-10 9-10 14 0 3.8 3 6 6 6 1.8 0 3-.700 3.8-1.8-.2 2.6-1.2 4.6-2.8 6h6c-1.6-1.4-2.6-3.4-2.8-6 .8 1.1 2 1.8 3.8 1.8 3 0 6-2.2 6-6 0-5-7-8.5-10-14z" fill="#F4E5C4" />
    </svg>
  );
}

export function ChipS({ size = 66 }) {
  const seg = Array.from({ length: 8 }, (_, i) => i * 45);
  return (
    <svg width={size} height={size} viewBox="0 0 80 80" aria-hidden="true" focusable="false">
      <circle cx="40" cy="40" r="38" fill="#0b6b46" stroke="#052e1f" strokeWidth="1.5" />
      {seg.map((a) => <rect key={a} x="34" y="1.5" width="12" height="13" rx="2" fill="#F4E5C4" transform={`rotate(${a} 40 40)`} />)}
      <circle cx="40" cy="40" r="25" fill="#0e8a5b" stroke="#F4E5C4" strokeWidth="2" />
      <circle cx="40" cy="40" r="22" fill="none" stroke="#063d29" strokeWidth="1" />
      <text x="40" y="52" textAnchor="middle" fontFamily="'Source Serif 4', Georgia, serif" fontWeight="700" fontSize="34" fill="#F4E5C4">S</text>
    </svg>
  );
}

export function OvalTable({ size = 38 }) {
  return (
    <svg width={size * 1.7} height={size} viewBox="0 0 68 40" aria-hidden="true" focusable="false">
      <ellipse cx="34" cy="20" rx="32" ry="17" fill="#c9962f" stroke="#7a5516" strokeWidth="1.5" />
      <ellipse cx="34" cy="20" rx="27" ry="12.5" fill="#1f7a46" stroke="#0c3d22" strokeWidth="1" />
    </svg>
  );
}

export function RankingIcon({ size = 30 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false" fill="#F4E5C4">
      <rect x="3" y="17" width="7" height="12" rx="1.5" /><rect x="12.5" y="8" width="7" height="21" rx="1.5" /><rect x="22" y="13" width="7" height="16" rx="1.5" />
    </svg>
  );
}

export function CardsIcon({ size = 34 }) {
  return (
    <svg width={size * 1.3} height={size} viewBox="0 0 44 34" aria-hidden="true" focusable="false">
      <g transform="rotate(-12 16 20)"><rect x="5" y="4" width="20" height="27" rx="3" fill="#f6efe0" stroke="#7d8aa6" strokeWidth="1" />
        <path d="M15 12c-2.5 3-6 5-6 8 0 2 1.6 3 3.2 3 1 0 1.8-.4 2.3-1-.1 1.4-.7 2.4-1.6 3.200h4.200c-.9-.8-1.5-1.8-1.6-3.2.5.6 1.3 1 2.3 1 1.6 0 3.2-1 3.2-3 0-3-3.5-5-6-8z" fill="#1d4fd8" transform="translate(-2 -2) scale(.95)" /></g>
      <g transform="rotate(10 28 18)"><rect x="19" y="3" width="20" height="27" rx="3" fill="#fbf4e6" stroke="#9a8a6a" strokeWidth="1" />
        <path d="M29 24.500c-5-3.2-7.5-5.5-7.5-8.3 0-2 1.5-3.4 3.3-3.4 1.8 0 3.2 1 4.2 2.8 1-1.8 2.4-2.8 4.2-2.8 1.8 0 3.3 1.4 3.3 3.4 0 2.8-2.5 5.1-7.5 8.300z" fill="#d6212c" transform="translate(0 -1)" /></g>
    </svg>
  );
}

export function ProfileIcon({ size = 30 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false" fill="none" stroke="#F4E5C4" strokeWidth="2.4" strokeLinecap="round">
      <circle cx="16" cy="11" r="5.5" /><path d="M5 28c1-6 5.5-9 11-9s10 3 11 9" />
    </svg>
  );
}

export function Badge18({ size = 64 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 72 72" role="img" aria-label="Proibido para menores de 18 anos" focusable="false">
      <circle cx="36" cy="36" r="34" fill="#d9a63c" stroke="#8a6215" strokeWidth="1.5" />
      <circle cx="36" cy="36" r="28" fill="#0a2670" stroke="#F4E5C4" strokeWidth="1.2" />
      <path d="M36 12.500l2.2 4.6 5 .6-3.7 3.4 1 5L36 23.700l-4.5 2.4 1-5-3.7-3.4 5-.6z" fill="#e9bf55" transform="translate(0 -1)" />
      <text x="36" y="46" textAnchor="middle" fontFamily="'Source Serif 4', Georgia, serif" fontWeight="700" fontSize="21" fill="#F4E5C4">18+</text>
    </svg>
  );
}
