// Ícones da página inicial (originais), em grafite e prata como o resto do Submundo.
// Os traços usam currentColor: a cor vem do CSS (prata em repouso, branco no item ativo).
import React from 'react';

const SPADE = 'M20 7c-3 5-9 8-9 13 0 3.4 2.6 5.4 5.4 5.4 1.6 0 2.8-.6 3.6-1.7-.2 2.4-1.1 4.2-2.6 5.5h5.2c-1.5-1.3-2.4-3.1-2.6-5.5.8 1.1 2 1.7 3.6 1.7 2.8 0 5.4-2 5.4-5.4C29 15 23 12 20 7z';

// Ficha prata com espada: botão central "Jogar".
export function ChipS({ size = 62 }) {
  const seg = Array.from({ length: 8 }, (_, i) => i * 45);
  return (
    <svg width={size} height={size} viewBox="0 0 80 80" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="chip-silver" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f4f6f8" /><stop offset=".5" stopColor="#a9b0b9" /><stop offset="1" stopColor="#dfe3e7" />
        </linearGradient>
      </defs>
      <circle cx="40" cy="40" r="38" fill="#17191d" stroke="url(#chip-silver)" strokeWidth="2" />
      {seg.map((a) => <rect key={a} x="35" y="3" width="10" height="11" rx="2" fill="url(#chip-silver)" transform={`rotate(${a} 40 40)`} />)}
      <circle cx="40" cy="40" r="24" fill="#0d0f12" stroke="url(#chip-silver)" strokeWidth="1.6" />
      <path d={SPADE} fill="url(#chip-silver)" transform="translate(16 15) scale(1.2)" />
    </svg>
  );
}

export function OvalTable({ size = 30 }) {
  return (
    <svg width={size * 1.6} height={size} viewBox="0 0 48 30" aria-hidden="true" focusable="false">
      <ellipse cx="24" cy="15" rx="22" ry="12" fill="#1d1f24" stroke="currentColor" strokeWidth="2.2" />
      <ellipse cx="24" cy="15" rx="15.5" ry="7" fill="none" stroke="currentColor" strokeOpacity=".35" strokeWidth="1" />
    </svg>
  );
}

export function RankingIcon({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false" fill="currentColor">
      <rect x="3" y="17" width="7" height="12" rx="1.5" /><rect x="12.5" y="8" width="7" height="21" rx="1.5" /><rect x="22" y="13" width="7" height="16" rx="1.5" />
    </svg>
  );
}

export function CardsIcon({ size = 28 }) {
  return (
    <svg width={size * 1.25} height={size} viewBox="0 0 40 32" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="4" y="5" width="17" height="23" rx="3" transform="rotate(-10 12.5 16.5)" />
      <rect x="18" y="4" width="17" height="23" rx="3" transform="rotate(9 26.5 15.5)" fill="#17191d" />
      <path d={SPADE} fill="currentColor" stroke="none" transform="translate(17.6 8.6) scale(.45)" />
    </svg>
  );
}

export function ProfileIcon({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
      <circle cx="16" cy="11" r="5.5" /><path d="M5 28c1-6 5.5-9 11-9s10 3 11 9" />
    </svg>
  );
}

export function Badge18({ size = 52 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 72 72" role="img" aria-label="Proibido para menores de 18 anos" focusable="false">
      <circle cx="36" cy="36" r="33" fill="#0d0f12" stroke="#c9ced6" strokeWidth="2.5" />
      <circle cx="36" cy="36" r="27" fill="none" stroke="#c9ced6" strokeOpacity=".35" strokeWidth="1" />
      <text x="36" y="44" textAnchor="middle" fontFamily="Outfit, 'Segoe UI', system-ui, sans-serif" fontWeight="700" fontSize="22" fill="#f1f2f4">18+</text>
    </svg>
  );
}
