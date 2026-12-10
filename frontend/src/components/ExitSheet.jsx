import React, { useEffect, useRef } from 'react';

/**
 * Encerrar partida e voltar ao salão. É a única opção de menu dentro da mesa (além do chat):
 * aparência, som e demais preferências ficam na área do cliente.
 * Dono da mesa e administrador também veem aqui pausar/retomar e reiniciar a mesa.
 */
export default function ExitSheet({ open, onClose, onConfirm, seated, inTournament, isAdmin, isPaused, togglePause, onReset, canSitOut = false, sitOutRequested = false, onSitOut }) {
  const stayRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    stayRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;

  const detail = !seated
    ? 'Você está assistindo esta mesa.'
    : inTournament
      ? 'Se sair agora, você deixa o torneio e fica com a pior posição livre.'
      : 'As fichas que estão na sua frente voltam para a sua carteira.';

  return (
    <div className="exit-sheet-backdrop" onClick={onClose} data-testid="exit-sheet">
      <div className="exit-sheet" role="dialog" aria-modal="true" aria-labelledby="exit-sheet-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="exit-sheet-title">Encerrar partida e voltar ao salão?</h2>
        <p>{detail}</p>
        <div className="exit-sheet-actions">
          <button type="button" ref={stayRef} className="exit-btn exit-btn--stay" onClick={onClose}>Ficar na mesa</button>
          <button type="button" className="exit-btn exit-btn--leave" onClick={onConfirm} data-testid="exit-confirm">Encerrar e voltar</button>
        </div>
        {canSitOut && !sitOutRequested && (
          <button type="button" className="exit-btn" style={{ width: '100%', marginTop: 10 }} onClick={() => { onSitOut(true); onClose(); }} data-testid="sitout-button">
            Ficar ausente (guardar o lugar por 10 min)
          </button>
        )}
        {isAdmin && (
          <div className="exit-sheet-admin">
            <span>Controles da mesa</span>
            <div>
              <button type="button" className="exit-btn" onClick={() => { togglePause(); onClose(); }}>{isPaused ? 'Retomar jogo' : 'Pausar jogo'}</button>
              <button type="button" className="exit-btn exit-btn--danger" onClick={() => { onReset(); onClose(); }}>Reiniciar mesa</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
