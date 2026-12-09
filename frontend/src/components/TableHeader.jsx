import React from 'react';
import { BRAND_NAME } from '../brand.js';

/** Cabeçalho da partida no celular: marca em cima; voltar, nome da mesa e blinds embaixo. A seta abre "Encerrar partida"; o chat fica à direita (posicionado pela mesa). */
export default function TableHeader({ layout, safe, tableName, smallBlind, bigBlind, level, onBack }) {
  const top = safe?.top || 0;
  const landscape = !!layout?.landscape;
  return (
    <div className="table-header" style={{ top, left: 0, right: 0 }}>
      {!landscape && (
        <div className="table-brand" aria-label={BRAND_NAME}>
          <img src="/logo-submundo.svg" alt="" width="26" height="26" draggable="false" />
          <span>{BRAND_NAME}</span>
        </div>
      )}
      <div className="table-toolbar" style={{ left: 10 + (safe?.left || 0), right: 10 + 44 + 8 + (safe?.right || 0) }}>
        <button className="table-back" onClick={onBack} aria-label="Encerrar partida e voltar ao salão" data-testid="table-back">←</button>
        <div className="table-title" title={tableName || ''}>
          <span className="table-name">{tableName || 'Mesa'}</span>
          <span className="table-blinds" data-testid="blinds">Blinds {smallBlind}/{bigBlind}{level ? ` · N${level}` : ''}</span>
        </div>
      </div>
    </div>
  );
}
