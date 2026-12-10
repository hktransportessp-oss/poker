import { handNamePt } from '../utils/ptbr.js';
import React, { useState, useEffect, useRef } from 'react';
import Chat from './Chat.jsx';
import HandRankings from './HandRankings.jsx';
import { useTableAnnouncer } from '../hooks/useTableAnnouncer.js';
import BettingPanel from './BettingPanel.jsx';
import { IconTrophy } from './icons.jsx';
import BuyInModal from './BuyInModal.jsx';

function formatChips(amount) {
  if (amount >= 1000000) return (amount / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
  if (amount >= 1000) return (amount / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
  return amount.toString();
}

const GameOverlays = React.memo(function GameOverlays({
  gameState,
  closeChat,
  currentPlayer,
  isPaused,
  winningHandName,
  systemMessage,
  sideBetWin,
  achievementToast,
  showChat,
  chatMessages,
  handleSendChat,
  showHistory,
  setShowHistory,
  handHistory,
  requestHandHistory,
  resetConfirm,
  setResetConfirm,
  resetLobby,
  ws,
  playerId,
  sitIn,
  dealerMessage,
  wallet,
  walletKind = 'training',
}) {
  const [showBuyIn, setShowBuyIn] = useState(false);
  const [displayedDealerMsg, setDisplayedDealerMsg] = useState(null);
  const dealerTimerRef = useRef(null);
  const lastMessageRef = useRef(null);

  useEffect(() => {
    if (dealerMessage && dealerMessage !== lastMessageRef.current) {
      lastMessageRef.current = dealerMessage;
      if (dealerTimerRef.current) clearTimeout(dealerTimerRef.current);
      setDisplayedDealerMsg(dealerMessage);
    } else if (!dealerMessage) {
      lastMessageRef.current = null;
    }
  }, [dealerMessage]);

  useEffect(() => {
    if (displayedDealerMsg) {
      if (dealerTimerRef.current) clearTimeout(dealerTimerRef.current);
      dealerTimerRef.current = setTimeout(() => {
        setDisplayedDealerMsg(null);
        lastMessageRef.current = null;
      }, 2000);
    }
    return () => {
      if (dealerTimerRef.current) clearTimeout(dealerTimerRef.current);
    };
  }, [displayedDealerMsg]);

  const [showRankings, setShowRankings] = useState(false);
  const announcement = useTableAnnouncer(gameState, playerId);

  return (
    <>
      {showChat && (
        <Chat
          messages={chatMessages}
          playerName={currentPlayer?.name || '?'}
          onSendMessage={handleSendChat}
          onOpenHistory={requestHandHistory}
          onOpenRankings={() => { closeChat?.(); setShowRankings(true); }}
        />
      )}
      {showRankings && <HandRankings onClose={() => setShowRankings(false)} />}
      {/* Avisos para leitor de tela: sua vez, cartas da mesa e vencedor */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="table-announcer">{announcement}</div>

      {isPaused && (
        <div className="fixed inset-0 bg-black/60 z-40 flex items-center justify-center pointer-events-none">
          <div className="text-white text-4xl font-black drop-shadow-lg animate-pulse">
            JOGO PAUSADO
          </div>
        </div>
      )}

      {winningHandName && (
        <div className="winner-overlay fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 pointer-events-none">
          <div className="winner-themed text-xl sm:text-3xl md:text-4xl lg:text-5xl font-extrabold tracking-wider whitespace-nowrap">
            {handNamePt(winningHandName)}
          </div>
          {gameState?.winner && (
            <div className="text-center mt-2 px-4 py-2 rounded-xl font-bold" data-testid="winner-banner"
              style={{ background: 'rgba(0,0,0,.65)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)', fontSize: 15 }}>
              🏆 {gameState.winner.names}
              {gameState.winner.winnings != null && <span style={{ color: 'var(--accent)' }}> · +{Number(gameState.winner.winnings).toLocaleString('pt-BR')} fichas</span>}
              {gameState.winner.rake > 0 && <span className="block text-xs font-medium mt-0.5" style={{ color: 'var(--text-muted)' }} data-testid="winner-rake">Taxa da casa: {Number(gameState.winner.rake).toLocaleString('pt-BR')} fichas</span>}
            </div>
          )}
        </div>
      )}

      {(systemMessage || displayedDealerMsg) && (
        <div className="table-notice" role="status" data-testid="table-notice">{systemMessage || displayedDealerMsg}</div>
      )}


      {sideBetWin && !sideBetWin.refunded && (
        <div className="ov-top ov-top2 fixed top-20 left-1/2 -translate-x-1/2 z-50 bg-purple-800 text-white font-bold px-6 py-2 rounded-full shadow-lg animate-pulse">
          {sideBetWin.bettorName} ganhou {sideBetWin.total} fichas na aposta paralela em {sideBetWin.targetName}!
        </div>
      )}

      {sideBetWin && sideBetWin.refunded && (
        <div className="ov-top ov-top2 fixed top-20 left-1/2 -translate-x-1/2 z-50 bg-gray-700 text-white font-bold px-6 py-2 rounded-full shadow-lg animate-pulse">
          {sideBetWin.targetName} desistiu – sua aposta paralela de {formatChips(sideBetWin.amount)} foi devolvida.
        </div>
      )}

      {achievementToast && (
        <div
          className="ov-toast fixed bottom-24 left-1/2 -translate-x-1/2 z-50 px-6 py-3 rounded-full shadow-2xl animate-fadeInSlideDown flex items-center gap-3"
          style={{
            background: 'linear-gradient(90deg, #e8c96a 0%, #c9962e 100%)',
            color: '#171204',
          }}
        >
          <IconTrophy size={26} />
          <div>
            <div className="text-sm font-bold">{achievementToast.player}</div>
            <div className="text-xs">
              {achievementToast.name}: {achievementToast.desc}
            </div>
          </div>
        </div>
      )}

      {currentPlayer && currentPlayer.folded && !gameState?.winner && !currentPlayer.isSpectator && (
        <BettingPanel
          ws={ws}
          playerId={playerId}
          players={gameState.players}
          currentRound={gameState.currentRound}
          chipAmount={currentPlayer.chips}
        />
      )}

      {currentPlayer && currentPlayer.isSpectator && !gameState?.winner && (
        <div
          className="ov-spectator fixed bottom-4 right-4 z-30 backdrop-blur-md rounded-xl p-4 text-center"
          style={{ background: 'var(--seat-bg)', border: '1px solid var(--panel-border)' }}
        >
          <div className="font-bold mb-2 text-sm" style={{ color: 'var(--accent)' }}>Modo espectador</div>
 {gameState.training && <div className="text-xs mb-2" data-testid="training-note" style={{ color: 'var(--text-muted)' }}>Mesa de treino · fichas de demonstração</div>}
          {gameState.mode === 'cash' && !gameState.training && wallet != null && (
            <div className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>{walletKind === 'purchased' ? 'Fichas compradas' : 'Fichas de treino'}: <b style={{ color: 'var(--accent)' }} data-testid="seat-wallet">{formatChips(wallet)}</b></div>
          )}
          <button className="action-btn action-btn--call" disabled={gameState.closing} onClick={() => {
            if (gameState.mode === 'cash' && gameState.maxBuyIn > gameState.minBuyIn) setShowBuyIn(true); else sitIn();
          }}>
            {gameState.training && gameState.players.some((p) => p.isBot && !p.isSpectator) && gameState.players.filter((p) => !p.isSpectator).length >= (gameState.maxSeats || 2)
              ? 'Entrar na fila'
              : gameState.mode === 'cash' && gameState.maxBuyIn > gameState.minBuyIn
              ? `Sentar · ${formatChips(gameState.minBuyIn)}–${formatChips(gameState.maxBuyIn)}`
              : `Sentar · ${formatChips(gameState.mode === 'cash' ? gameState.minBuyIn : gameState.startingChips || 1000)}`}
          </button>
          {gameState.closing && <div className="text-xs mt-2" style={{ color: '#e6b84a' }}>Mesa em encerramento</div>}
          <div className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>{gameState.training && gameState.players.some((p) => p.isBot && !p.isSpectator) ? 'O jogador da vaga sai ao fim da mão e você assume o lugar' : 'Aguarde a mão atual terminar'}</div>
        </div>
      )}

      {showBuyIn && (
        <BuyInModal min={gameState.minBuyIn} max={gameState.maxBuyIn} wallet={wallet} walletKind={walletKind} training={!!gameState.training}
          onClose={() => setShowBuyIn(false)} onConfirm={(n) => { setShowBuyIn(false); sitIn(n); }} />
      )}

      {resetConfirm && (
        <div
          className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 animate-fadeIn"
          onClick={() => setResetConfirm(false)}
        >
          <div
            className="glass-panel p-6 rounded-xl text-center shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="mb-4" style={{ color: 'var(--text-primary)' }}>
              Reiniciar todas as pontuações e fichas? Isso não pode ser desfeito.
            </p>
            <button
              onClick={resetLobby}
              className="px-4 py-2 rounded-lg mr-2 font-semibold transition-all hover:brightness-110"
              style={{ background: 'var(--btn-fold-bg)', color: '#fff' }}
            >
              Sim, reiniciar
            </button>
            <button
              onClick={() => setResetConfirm(false)}
              className="px-4 py-2 rounded-lg font-medium transition-all hover:brightness-125"
              style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid var(--panel-border)', color: 'var(--text-muted)' }}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {showHistory && (
        <div
          className="fixed inset-0 bg-black/70 flex items-center justify-center z-50"
          onClick={() => setShowHistory(false)}
        >
          <div
            className="glass-panel p-6 rounded-xl max-w-md w-full max-h-[70vh] overflow-y-auto settings-scroll shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center mb-4">
              <h3 className="font-bold text-lg" style={{ fontFamily: 'var(--font-display)', color: 'var(--accent)' }}>
                Histórico de mãos
              </h3>
              <button
                onClick={() => setShowHistory(false)}
                className="text-2xl leading-none transition-opacity hover:opacity-70"
                style={{ color: 'var(--text-muted)' }}
              >
                &times;
              </button>
            </div>
            {handHistory.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Nenhuma mão jogada ainda.</p>
            ) : (
              <ul className="text-sm space-y-2" style={{ color: 'var(--text-muted)' }}>
                {handHistory.map((entry, i) => (
                  <li key={i} className="pb-1" style={{ borderBottom: '1px solid var(--panel-border)' }}>
                    {entry}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </>
  );
});

export default GameOverlays;