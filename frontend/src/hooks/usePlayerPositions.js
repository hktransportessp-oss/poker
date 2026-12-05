import { useState, useEffect, useCallback, useRef } from 'react';

/* Seats sit outside the table ellipse. Offset = half the seat frame
   (~88px wide / ~76px tall) plus a clear gap so frames never overlap the felt. */
const SEAT_OFFSET_X = 122;
const SEAT_OFFSET_Y = 128;

export function usePlayerPositions(gameState, playerId, seatViewFixed, layout) {
  const [playerPositions, setPlayerPositions] = useState({});
  const [orderedPlayerIds, setOrderedPlayerIds] = useState([]);
  const tableRef = useRef(null);
  const containerRef = useRef(null);

  const setContainerRef = useCallback((el) => {
    containerRef.current = el;
  }, []);

  const updatePositions = useCallback(() => {
    if (!gameState) return;
    if (!layout?.mobile && !tableRef.current) return;
    const tableRect = layout?.mobile ? null : tableRef.current.getBoundingClientRect();
    const a = tableRect ? tableRect.width / 2 : 0;
    const b = tableRect ? tableRect.height / 2 : 0;
    const centerX_abs = tableRect ? tableRect.left + a : 0;
    const centerY_abs = tableRect ? tableRect.top + b : 0;

    let containerX = 0, containerY = 0;
    if (containerRef.current) {
      const cRect = containerRef.current.getBoundingClientRect();
      containerX = cRect.left;
      containerY = cRect.top;
    }

    const activePlayers = gameState.players.filter(p => !p.isSpectator);
    let orderedPlayers = activePlayers;
    if (seatViewFixed) {
      const selfIndex = orderedPlayers.findIndex(p => p.id === playerId);
      if (selfIndex >= 0) orderedPlayers = [...orderedPlayers.slice(selfIndex), ...orderedPlayers.slice(0, selfIndex)];
    }

    const total = orderedPlayers.length;
    const newPositions = {};
    const ids = [];
    orderedPlayers.forEach((p, idx) => {
      const angle = (idx / total) * 2 * Math.PI + Math.PI / 2;
      if (layout?.mobile) {
        // Celular: assentos numa elipse que cabe na área visível (coordenadas da tela).
        newPositions[p.id] = {
          x: layout.cx + layout.rx * Math.cos(angle),
          y: layout.cy + layout.ry * Math.sin(angle),
        };
        ids.push(p.id);
        return;
      }
      newPositions[p.id] = {
        x: centerX_abs - containerX + (a + SEAT_OFFSET_X) * Math.cos(angle),
        y: centerY_abs - containerY + (b + SEAT_OFFSET_Y) * Math.sin(angle)
      };
      ids.push(p.id);
    });
    setPlayerPositions(newPositions);
    setOrderedPlayerIds(ids);
  }, [gameState, playerId, seatViewFixed, layout]);

  useEffect(() => {
    updatePositions();
    window.addEventListener('resize', updatePositions);
    return () => window.removeEventListener('resize', updatePositions);
  }, [updatePositions]);

  return { playerPositions, tableRef, setContainerRef, orderedPlayerIds };
}