// backend/handlers/cardHandlers.js — mensagens "cg:*" do Truco e do Pife.
import * as cards from '../cardgames/manager.js';

const reply = (ws, obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
const ACTIONS = { 'cg:play': 'play', 'cg:truco': 'truco', 'cg:respond': 'respond', 'cg:decide': 'decide', 'cg:draw': 'draw', 'cg:discard': 'discard', 'cg:knock': 'knock', 'cg:suggest': 'suggest' };

export function handle(msg, ws, clientRegistry) {
  const client = clientRegistry.get(ws);
  if (!client?.userId) return;
  const actionId = typeof msg.actionId === 'string' ? msg.actionId.slice(0, 40) : undefined;
  const fail = (r) => reply(ws, { type: 'cg:error', code: r.error, message: r.message, need: r.need, have: r.have, wallet: r.wallet, matchId: r.matchId, actionId });
  switch (msg.type) {
    case 'cg:tables':
      return reply(ws, { type: 'cg:tables', tables: cards.listTables(), current: cards.currentMatchOf(client.userId) });
    case 'cg:join': {
      const wallet = msg.wallet === undefined ? undefined : String(msg.wallet);
      cards.join(client, String(msg.tableId || ''), wallet)
        .then((r) => (r.error ? fail(r) : reply(ws, { type: 'cg:joined', matchId: r.matchId, actionId })))
        .catch((e) => { console.error('[cartas] join:', e); fail({ error: 'wallet_error', message: 'Não foi possível entrar agora. Nenhuma ficha foi perdida.' }); });
      return;
    }
    case 'cg:leave': {
      const r = cards.leave(client.userId);
      return r.error ? fail(r) : reply(ws, { type: 'cg:left', refunded: !!r.refunded, forfeit: !!r.forfeit, actionId });
    }
    case 'cg:resync': {
      const r = cards.resync(client.userId, typeof msg.matchId === 'string' ? msg.matchId : null);
      if (r.error) fail(r);
      return;
    }
    default: {
      const action = ACTIONS[msg.type];
      if (!action) return;
      const r = cards.act(client.userId, action, msg);
      if (r.error) return fail(r);
      if (r.suggestion !== undefined) reply(ws, { type: 'cg:suggestion', suggestion: r.suggestion, actionId });
      else reply(ws, { type: 'cg:ack', actionId });
    }
  }
}
