import React, { useEffect, useRef } from 'react';

/** Lembrete de tempo de jogo (jogo responsável). Aparece a cada intervalo escolhido pelo jogador (padrão 60 min). */
export default function RealityCheck({ data, onClose, onLeave }) {
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); }, []);
  const h = Math.floor(data.minutes / 60); const m = data.minutes % 60;
  const time = h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
  return (
    <div className="exit-sheet-backdrop" style={{ zIndex: 3500 }} data-testid="reality-check">
      <div className="exit-sheet" role="alertdialog" aria-modal="true" aria-labelledby="reality-title" aria-describedby="reality-body">
        <h2 id="reality-title">{data.limitReached ? 'Seu limite de tempo chegou' : `Você está jogando há ${time}`}</h2>
        <p id="reality-body">
          {data.limitReached ? data.message : 'Um lembrete para você decidir se quer continuar.'}
          {data.lossToday > 0 && <> Hoje, nas mesas de fichas compradas, você perdeu {Number(data.lossToday).toLocaleString('pt-BR')} fichas.</>}
          {' '}Limites, pausa e autoexclusão ficam em ☰ → Jogo responsável.
        </p>
        <div className="exit-sheet-actions">
          <button type="button" ref={ref} className="exit-btn" onClick={onClose}>{data.limitReached ? 'Terminar esta mão' : 'Continuar'}</button>
          <button type="button" className="exit-btn exit-btn--leave" onClick={onLeave}>Encerrar e voltar</button>
        </div>
      </div>
    </div>
  );
}
