// backend/handlers/blackjackHandlers.js — mensagens "bj:*" do Blackjack 21.
import * as bj from '../blackjack/manager.js';

const reply = (ws, obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
const ACTIONS = new Set(['hit', 'stand', 'double', 'split', 'insurance', 'no_insurance']);

export function handle(msg, ws, clientRegistry) {
  const client = clientRegistry.get(ws);
  if (!client?.userId) return;
  const actionId = typeof msg.actionId === 'string' ? msg.actionId.slice(0, 40) : undefined;
  const fail = (r) => reply(ws, { type: 'bj:error', code: r.error, message: r.message, need: r.need, have: r.have, actionId });
  switch (msg.type) {
    case 'bj:tables':
      return reply(ws, { type: 'bj:tables', tables: bj.listTables(), current: bj.currentTableOf(client.userId) });
    case 'bj:sit': {
      const r = bj.sit(client, String(msg.tableId || ''));
      if (r.error) return fail(r);
      reply(ws, { type: 'bj:seated', instanceId: r.instanceId, already: !!r.already, actionId });
      return bj.resync(client.userId);
    }
    case 'bj:bet': {
      const r = bj.bet(client.userId, Number(msg.amount));
      return r.error ? fail(r) : reply(ws, { type: 'bj:ack', actionId });
    }
    case 'bj:act': {
      const action = String(msg.action || '');
      if (!ACTIONS.has(action)) return fail({ error: 'invalid_action', message: 'Ação inválida.' });
      const r = bj.act(client.userId, action, {
        handId: typeof msg.handId === 'string' ? msg.handId.slice(0, 8) : undefined,
        cards: msg.cards === undefined ? undefined : Number(msg.cards),
        actionId,
      });
      return r.error ? fail(r) : reply(ws, { type: 'bj:ack', actionId });
    }
    case 'bj:leave': {
      const r = bj.leave(client.userId);
      return r.error ? fail(r) : reply(ws, { type: 'bj:left', refunded: !!r.refunded, actionId });
    }
    case 'bj:resync': {
      const r = bj.resync(client.userId);
      if (r.error) fail(r);
      return undefined;
    }
    default:
      return undefined;
  }
}
