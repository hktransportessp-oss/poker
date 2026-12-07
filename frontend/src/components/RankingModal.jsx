// Ranking público de fichas virtuais: só posição, nome de usuário e total.
import React, { useEffect, useState } from 'react';
import { API_BASE } from '../constants.js';

const fmt = (n) => Number(n).toLocaleString('pt-BR');

export default function RankingModal({ onClose }) {
  const [state, setState] = useState({ status: 'loading', list: [] });
  const load = () => {
    setState({ status: 'loading', list: [] });
    fetch(`${API_BASE}/api/ranking`).then((r) => r.json())
      .then((d) => (Array.isArray(d.ranking) ? setState({ status: 'ok', list: d.ranking }) : setState({ status: 'error', list: [] })))
      .catch(() => setState({ status: 'error', list: [] }));
  };
  useEffect(() => {
    load();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="arena-auth" role="dialog" aria-modal="true" aria-label="Ranking" data-testid="ranking-modal">
      <button type="button" className="arena-auth-close" onClick={onClose} aria-label="Fechar">×</button>
      <div className="arena-page">
        <h2>Ranking</h2>
        <p className="arena-page-note">Total de fichas virtuais (carteira mais as fichas na mesa). Mãos de treino com bot não contam.</p>
        {state.status === 'loading' && <p>Carregando…</p>}
        {state.status === 'error' && (<><p role="alert">Não foi possível carregar o ranking agora.</p><button type="button" className="cap cap-cream" onClick={load}>Tentar de novo</button></>)}
        {state.status === 'ok' && state.list.length === 0 && <p data-testid="ranking-empty">Ainda não há jogadores no ranking.</p>}
        {state.status === 'ok' && state.list.length > 0 && (
          <ol className="arena-rank" data-testid="ranking-list">
            {state.list.map((r) => (
              <li key={r.rank}><span className="pos">{r.rank}</span><span className="who">{r.username}</span><b>{fmt(r.total)}</b></li>
            ))}
          </ol>
        )}
        <button type="button" className="cap cap-cream" onClick={onClose}>Fechar</button>
      </div>
    </div>
  );
}
