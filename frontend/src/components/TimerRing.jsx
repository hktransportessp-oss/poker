import React, { useMemo, useId } from 'react';

const TOTAL_SECONDS = 20;

export default function TimerRing({ remainingSec, totalSec = TOTAL_SECONDS, bank = false, width, height }) {
  const filterId = `timer-glow-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  if (!width || !height || remainingSec <= 0) return null;

  const progress = Math.max(0, Math.min(remainingSec / (totalSec || TOTAL_SECONDS), 1));
  const rx = 14;
  const ry = 14;

  const perimeter =
    2 * (width - 2 * rx) +
    2 * (height - 2 * ry) +
    2 * Math.PI * rx;

  const dashOffset = perimeter * (1 - progress);

  const color = useMemo(() => {
    // Verde discreto enquanto há tempo (token --ds-turn), âmbar no aviso, vermelho no fim.
    if (bank) return '#7fb4ff'; // banco de tempo: azul, para ficar claro que é o tempo extra
    if (remainingSec > 10) return '#7ee2a8';
    if (remainingSec > 5) return '#f7b731';
    return '#dc2626';
  }, [remainingSec, bank]);

  return (
    <svg
      width={width}
      height={height}
      className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
      style={{ zIndex: 25 }}
    >
      <defs>
        <filter id={filterId} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="3" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <rect
        x={2}
        y={2}
        width={width - 4}
        height={height - 4}
        rx={rx}
        ry={ry}
        fill="none"
        stroke={color}
        strokeWidth={4}
        strokeLinecap="round"
        strokeDasharray={perimeter}
        strokeDashoffset={dashOffset}
        filter={`url(#${filterId})`}
        style={{ transition: 'stroke-dashoffset 0.5s linear, stroke 0.5s linear' }}
      />
    </svg>
  );
}