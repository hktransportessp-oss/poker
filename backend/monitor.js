// backend/monitor.js — conferência automática do dinheiro e da operação.
//
// A cada 15 minutos (e quando o administrador pede no painel):
//  1. Fechamento das fichas compradas: tudo o que foi criado por compra (conta `world`) = soma das fichas que existem
//     (saldos dos jogadores + mesas + torneios + contas da casa). Diferença → alerta crítico.
//  2. Cada mesa paga: saldo da conta da mesa = soma das pilhas guardadas no fim da última mão (+ taxa ainda a lançar).
//  3. Operações paradas: pendentes há mais de 10 minutos, saídas de mesa recusadas.
//  4. Livro-razão fora do ar.
// Problemas viram alertas no painel (aba Segurança) e, se ALERT_WEBHOOK_URL estiver configurado, aviso no webhook.
import { db } from './db.js';
import * as purchased from './purchased/purchasedWallet.js';
import * as withdrawals from './purchased/withdrawals.js';
import { acct } from './purchased/ledgerDriver.js';
import { CHIP_ASSET } from './purchased/config.js';
import { raiseAlert } from './security.js';
import * as cardEscrow from './cardgames/escrow.js';

let last = null;
export const lastReport = () => last;

export async function runChecks({ driver = null } = {}) {
  const checks = [];
  const add = (name, ok, detail = '') => checks.push({ name, ok, detail });
  const d = driver || purchased.ledgerDriver?.();
  if (!d) {
    add('Carteira de fichas compradas', true, 'desligada neste servidor');
    last = { at: Date.now(), ok: true, checks };
    return last;
  }
  const reachable = await d.ping().catch(() => false);
  add('Livro-razão respondendo', reachable, reachable ? '' : 'sem resposta');
  if (!reachable) {
    raiseAlert({ kind: 'ledger_down', severity: 'critical', dedupe: 'ledger_down', title: 'O livro-razão das fichas compradas não responde. Compras e entradas em mesa paga estão paradas.' });
  }

  if (reachable) {
    try {
      // 1. fechamento geral
      const minted = Number(db.prepare("SELECT COALESCE(SUM(chips), 0) AS s FROM payments WHERE status = 'credited'").get().s) || 0;
      const world = -(await d.balance(acct.world, CHIP_ASSET));
      const users = db.prepare("SELECT DISTINCT user_id FROM purchased_ops WHERE user_id <> 'house'").all().map((r) => r.user_id);
      const lobbies = new Set(); const tours = new Set();
      for (const r of db.prepare("SELECT payload FROM purchased_ops WHERE kind IN ('buy_in','tournament_fee')").all()) {
        const m = JSON.parse(r.payload).metadata || {};
        if (m.lobbyId) lobbies.add(m.lobbyId);
        if (m.tournamentId) tours.add(m.tournamentId);
      }
      let held = 0;
      for (const u of users) held += await d.balance(acct.available(u), CHIP_ASSET);
      const pools = new Map();
      for (const l of lobbies) { const b = await d.balance(acct.pool(l), CHIP_ASSET); pools.set(l, b); held += b; }
      for (const t of tours) held += await d.balance(acct.tournamentEntries(t), CHIP_ASSET);
      for (const mid of cardEscrow.potMatchIds()) held += await d.balance(acct.cardPot(mid), CHIP_ASSET); // Truco e Pife
      held += await d.balance(acct.houseRake, CHIP_ASSET) + await d.balance(acct.houseFees, CHIP_ASSET);
      const wd = withdrawals.ledgerFigures();
      for (const id of wd.holdIds) held += await d.balance(acct.withdrawHold(id), CHIP_ASSET);
      const pendingMint = Number(db.prepare("SELECT COALESCE(SUM(p.chips), 0) AS s FROM payments p JOIN purchased_ops o ON o.ref = 'purchase:' || p.id WHERE o.status = 'pending'").get().s) || 0;
      const okWorld = world === held;
      // saque pago tira fichas de circulação: criadas = compras creditadas − saques liquidados
      const okMinted = world === minted - wd.burnt || world === minted - wd.burnt + pendingMint;
      add('Fichas criadas = fichas existentes', okWorld, `criadas ${world.toLocaleString('pt-BR')} · existentes ${held.toLocaleString('pt-BR')}`);
      add('Compras − saques = fichas criadas', okMinted, `compras ${minted.toLocaleString('pt-BR')} · saques ${wd.burnt.toLocaleString('pt-BR')} · livro-razão ${world.toLocaleString('pt-BR')}`);
      if (!okWorld || !okMinted) {
        raiseAlert({ kind: 'ledger_mismatch', severity: 'critical', dedupe: 'ledger_mismatch',
          title: `O fechamento das fichas compradas não bate (criadas ${world}, existentes ${held}, compras creditadas ${minted}). Pare as mesas pagas e confira.`,
          detail: { world, held, minted, burnt: wd.burnt, pendingMint } });
      }
      // 2. mesas pagas: conta da mesa × pilhas guardadas
      for (const [l, bal] of pools) {
        const stacks = Number(db.prepare("SELECT COALESCE(SUM(stack), 0) AS s FROM purchased_stakes WHERE lobby_id = ? AND status = 'active'").get(l).s) || 0;
        const pendingOut = db.prepare("SELECT payload FROM purchased_ops WHERE status = 'pending' AND kind IN ('rake','cash_out')").all()
          .map((r) => JSON.parse(r.payload)).filter((p) => p.postings?.[0]?.source === acct.pool(l)).reduce((s, p) => s + p.postings[0].amount, 0);
        const pendingIn = db.prepare("SELECT payload FROM purchased_ops WHERE status = 'pending' AND kind = 'buy_in'").all()
          .map((r) => JSON.parse(r.payload)).filter((p) => p.postings?.[0]?.destination === acct.pool(l)).reduce((s, p) => s + p.postings[0].amount, 0);
        const expected = stacks + pendingOut - pendingIn;
        // diferença durante uma mão é normal (fichas no pote ainda não voltaram para as pilhas); só alerta se persistir
        if (bal !== expected && stacks > 0) poolDiffs.set(l, (poolDiffs.get(l) || 0) + 1); else poolDiffs.delete(l);
        if ((poolDiffs.get(l) || 0) >= 3) {
          raiseAlert({ kind: 'pool_mismatch', severity: 'warning', dedupe: `pool_mismatch:${l}`,
            title: `A conta da mesa ${l.slice(0, 8)} tem ${bal} fichas, mas as pilhas somam ${stacks} (diferença em 3 conferências seguidas).`, detail: { lobbyId: l, balance: bal, stacks, pendingOut, pendingIn } });
        }
      }
    } catch (e) {
      add('Fechamento das fichas compradas', false, e.message.slice(0, 120));
    }
  }

  // 3. operações paradas ou recusadas
  const stuck = Number(db.prepare("SELECT COUNT(*) AS n FROM purchased_ops WHERE status = 'pending' AND created_at < ?").get(Date.now() - 10 * 60_000).n);
  add('Operações pendentes há mais de 10 min', stuck === 0, stuck ? `${stuck}` : '');
  if (stuck) raiseAlert({ kind: 'ops_stuck', severity: 'warning', dedupe: 'ops_stuck', title: `${stuck} operação(ões) de fichas compradas pendente(s) há mais de 10 minutos.` });
  const rejectedOut = Number(db.prepare("SELECT COUNT(*) AS n FROM purchased_ops WHERE status = 'rejected' AND kind IN ('cash_out','rake','tournament_prize','tournament_house','withdraw_settle','withdraw_release','cg_refund','cg_prize','cg_fee')").get().n);
  add('Saídas, taxas e prêmios recusados', rejectedOut === 0, rejectedOut ? `${rejectedOut}` : '');
  if (rejectedOut) raiseAlert({ kind: 'ops_rejected', severity: 'critical', dedupe: 'ops_rejected', title: `${rejectedOut} saída(s) de mesa, taxa(s) ou prêmio(s) recusado(s) pelo livro-razão. Conferir.` });

  last = { at: Date.now(), ok: checks.every((c) => c.ok), checks };
  return last;
}
const poolDiffs = new Map();

let timer = null;
export function start(intervalMs = Number(process.env.MONITOR_INTERVAL_MS) || 15 * 60_000) {
  if (timer) clearInterval(timer);
  timer = setInterval(() => { runChecks().catch((e) => console.error('[conferência]', e.message)); }, intervalMs);
  timer.unref?.();
  setTimeout(() => { runChecks().catch(() => {}); }, 30_000).unref?.();
}
export function stop() { if (timer) clearInterval(timer); timer = null; }
