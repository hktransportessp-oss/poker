import React from 'react';

/** Logo preta e prata. Para trocar pela arte oficial, substitua frontend/public/logo-submundo.svg (ou .png e ajuste o src). */
export default function Logo({ size = 64, className = '', style }) {
  return (
    <img src="/logo-submundo.svg" width={size} height={size} alt="Submundo Poker" draggable="false"
      className={className} style={{ borderRadius: size * 0.22, ...style }} />
  );
}
