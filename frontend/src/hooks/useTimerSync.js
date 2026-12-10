import { useState, useEffect, useRef } from 'react';
import { timerBeep } from './useSound';

export function useTimerSync(ws, soundEnabledRef, gameState) {
  const [turnRemainingSec, setTurnRemainingSec] = useState(0);
  const [turnCurrentPlayerId, setTurnCurrentPlayerId] = useState(null);
  const [turnTotal, setTurnTotal] = useState(20);
  const [turnBank, setTurnBank] = useState(false);
  const lastBeepSecond = useRef(0);

  useEffect(() => {
    if (!ws) return;

    const handleMessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.type === 'turnTimer') {
        setTurnRemainingSec(data.remaining);
        setTurnCurrentPlayerId(data.currentPlayerId);
        setTurnTotal(data.total || 20);
        setTurnBank(!!data.bank);
      }
    };

    ws.addEventListener('message', handleMessage);
    return () => ws.removeEventListener('message', handleMessage);
  }, [ws]);

  useEffect(() => {
    if (gameState && (!gameState.handInProgress || gameState.winner || !gameState.waitingForAction)) {
      setTurnRemainingSec(0);
      setTurnCurrentPlayerId(null);
    }
  }, [gameState?.handInProgress, gameState?.winner, gameState?.waitingForAction]);

  useEffect(() => {
    if (turnRemainingSec > 0 && soundEnabledRef.current) {
      const currentSec = Math.ceil(turnRemainingSec);
      if (currentSec <= 5 && currentSec !== lastBeepSecond.current) {
        timerBeep();
        lastBeepSecond.current = currentSec;
      }
    } else {
      lastBeepSecond.current = 0;
    }
  }, [turnRemainingSec, soundEnabledRef]);

  return { turnRemainingSec, turnCurrentPlayerId, turnTotal, turnBank };
}