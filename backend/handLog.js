// backend/handLog.js — histórico persistente de mãos (consulta por ID no painel; cartas reais só para o administrador).
import { db } from './db.js';

export function recordHand(lobby, state) {
  try {
    const w = state.winner || {};
    const players = state.players.filter((p) => !p.isSpectator || p.folded !== undefined).map((p) => ({
      name: p.name, chips: p.chips, folded: !!p.folded, allIn: !!p.isAllIn, bet: p.totalBet || 0,
      cards: (p.holeCards || []).map((c) => `${c.rank}${c.suit}`),
    }));
    const r = db.prepare('INSERT INTO hands (lobby_id, lobby_name, mode, ended_at, pot, board, result, players, training) VALUES (?,?,?,?,?,?,?,?,?)').run(
      lobby.id, lobby.settings.name, lobby.settings.mode, Date.now(), Math.floor(Number(w.winnings) || state.pot || 0),
      JSON.stringify((state.communityCards || []).map((c) => `${c.rank}${c.suit}`)),
      JSON.stringify({ winners: w.names || '', handName: w.handName || '', winnings: w.winnings || 0, pots: w.pots || undefined }),
      JSON.stringify(players), state.training ? 1 : 0,
    );
    return Number(r.lastInsertRowid);
  } catch (e) { console.error('[maos] falha ao gravar:', e.message); return null; }
}

const row = (r) => r && { id: r.id, lobbyId: r.lobby_id, lobbyName: r.lobby_name, mode: r.mode, endedAt: r.ended_at, pot: r.pot, board: JSON.parse(r.board), result: JSON.parse(r.result), players: JSON.parse(r.players), training: !!r.training };
export const getHand = (id) => row(db.prepare('SELECT * FROM hands WHERE id = ?').get(Math.floor(Number(id)) || 0));
/** Mãos que contam para o ranking competitivo: tudo que NÃO é treino (com bot). Qualquer ranking futuro deve usar esta consulta. */
export const competitiveHandCount = () => Number(db.prepare('SELECT COUNT(*) AS n FROM hands WHERE training = 0').get().n);
export function listHands({ q = '', limit = 30 } = {}) {
  const lim = Math.min(100, Math.max(1, Math.floor(limit) || 30));
  const text = String(q || '').trim();
  const rows = text
    ? db.prepare("SELECT * FROM hands WHERE lobby_name LIKE ? OR players LIKE ? ORDER BY id DESC LIMIT ?").all(`%${text}%`, `%${text}%`, lim)
    : db.prepare('SELECT * FROM hands ORDER BY id DESC LIMIT ?').all(lim);
  return rows.map(row);
}
