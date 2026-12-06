import React from 'react';

// Ilustração da mesa para os cartões do salão: oval grafite com aro prateado e cadeiras ao redor.
export default function TableArt({ seats = 6, taken = 0, className = '' }) {
  const n = Math.max(2, Math.min(10, seats));
  const chairs = Array.from({ length: n }, (_, i) => {
    const a = (Math.PI * 2 * i) / n - Math.PI / 2 + Math.PI / n;
    return { x: 80 + Math.cos(a) * 62, y: 50 + Math.sin(a) * 36, r: (a * 180) / Math.PI + 90, on: i < taken };
  });
  return (
    <svg className={className} viewBox="0 0 160 100" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="ta-rim" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f2f4f6" /><stop offset=".45" stopColor="#8d939b" /><stop offset="1" stopColor="#d9dde2" />
        </linearGradient>
        <radialGradient id="ta-felt" cx=".5" cy=".4" r=".7">
          <stop offset="0" stopColor="#2a2d33" /><stop offset="1" stopColor="#101216" />
        </radialGradient>
      </defs>
      {chairs.map((c, i) => (
        <rect key={i} x={c.x - 7} y={c.y - 5.5} width="14" height="11" rx="4" fill={c.on ? '#3a3f47' : '#1b1e23'} stroke={c.on ? '#c9ced6' : '#3b4048'} strokeWidth="1" transform={`rotate(${c.r} ${c.x} ${c.y})`} />
      ))}
      <ellipse cx="80" cy="50" rx="52" ry="29" fill="url(#ta-rim)" />
      <ellipse cx="80" cy="50" rx="48" ry="25.5" fill="url(#ta-felt)" />
      <path d="M80 38.5 C84 43 88.5 45.5 88.5 49 C88.5 52 86 53.4 84 53.4 C82.7 53.4 81.5 52.8 80.8 51.8 L81.8 57 L78.2 57 L79.2 51.8 C78.5 52.8 77.3 53.4 76 53.4 C74 53.4 71.5 52 71.5 49 C71.5 45.5 76 43 80 38.5 Z" fill="#8f959d" opacity=".85" />
    </svg>
  );
}
