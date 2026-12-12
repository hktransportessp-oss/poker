import React, { useEffect, useState } from 'react';
import { API_BASE } from '../constants.js';
import WithdrawPanel, { WITHDRAW_STAGE_PT } from './WithdrawPanel.jsx';

export const REASON_PT = {
  welcome_bonus: 'Bônus de boas-vindas',
  daily_bonus: 'Bônus diário',
  cash_buy_in: 'Entrada na mesa Cash',
  cash_out: 'Saída da mesa / prêmio',
  cash_buy_in_refund: 'Entrada devolvida',
  refund_server_restart: 'Devolução (servidor reiniciou)',
  admin_adjust: 'Ajuste do administrador',
  tournament_entry: 'Inscrição em torneio',
  tournament_refund: 'Inscrição devolvida (torneio)',
  tournament_prize: 'Prêmio de torneio',
  cardgame_entry: 'Entrada no Truco/Pife',
  cardgame_refund: 'Entrada devolvida (Truco/Pife)',
  cardgame_prize: 'Prêmio no Truco/Pife',
};
const fmt = (t) => new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

function LedgerRows({ rows, showUser = false }) {
  if (rows.length === 0) return <p style={{ color: 'var(--text-muted)' }}>Nenhuma movimentação ainda.</p>;
  return (
    <div className="space-y-1.5">
      {rows.map((r) => (
        <div key={r.id} className="flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm" style={{ background: 'rgba(255,255,255,0.04)' }}>
          <div className="min-w-0">
            <div className="truncate">{showUser && <b>{r.username} · </b>}{REASON_PT[r.reason] || r.reason}</div>
            <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{fmt(r.at)}{r.balance != null ? ` · saldo ${r.balance.toLocaleString('pt-BR')}` : ''}</div>
          </div>
          <b style={{ color: r.delta >= 0 ? '#5fd08a' : '#e07a7a' }}>{r.delta >= 0 ? '+' : ''}{r.delta.toLocaleString('pt-BR')}</b>
        </div>
      ))}
    </div>
  );
}

/** Extrato de movimentações. `endpoint`/`body` permitem usar o mesmo componente no painel do admin. */
export function LedgerList({ endpoint = 'ledger', body = {}, showUser = false }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    const token = localStorage.getItem('pokerToken');
    fetch(`${API_BASE}/api/${endpoint}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, limit: 100, ...body }) })
      .then((r) => r.json())
      .then((d) => (d.entries ? setRows(d.entries) : setErr('Não foi possível carregar o extrato.')))
      .catch(() => setErr('Não foi possível carregar o extrato.'));
  }, [endpoint]);
  if (err) return <p style={{ color: '#ff8a8a' }}>{err}</p>;
  if (!rows) return <p style={{ color: 'var(--text-muted)' }}>Carregando…</p>;
  return <LedgerRows rows={rows} showUser={showUser} />;
}

const num = (n) => (Number(n) || 0).toLocaleString('pt-BR');
const brl = (cents) => (Number(cents || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const post = async (path, body = {}) => {
  const token = localStorage.getItem('pokerToken');
  const r = await fetch(`${API_BASE}/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, ...body }) });
  const d = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, ...d };
};

// ---- Extrato da carteira de fichas compradas: data, quantidade, tipo e status ----
const STATUS_PT = { pending: 'Aguardando pagamento', processing: 'Processando', completed: 'Concluída', failed: 'Não concluída' };
const STATUS_COLOR = { pending: '#e6b84a', processing: '#e6b84a', completed: '#5fd08a', failed: '#e07a7a' };
const FAIL_PT = { insufficient_funds: 'Saldo insuficiente', expired: 'Cobrança expirada', amount_mismatch: 'Valor diferente do cobrado' };

function purchasedLine(e) {
  const mesa = e.lobbyName ? ` “${e.lobbyName}”` : '';
  if (e.kind === 'withdrawal') return { title: 'Saque por Pix', sub: `${brl(e.cents)} · ${WITHDRAW_STAGE_PT[e.detail?.stage] || ''}` };
  if (e.kind === 'purchase') return { title: 'Compra de fichas', sub: e.cents ? `Cobrança de ${brl(e.cents)}` : '' };
  if (e.kind === 'tournament_fee') return { title: `Inscrição no torneio${mesa}`, sub: `Cobrado: ${num(e.detail?.fee ?? Math.abs(e.chips))} fichas` };
  if (e.kind === 'tournament_prize') return { title: `Prêmio do torneio${mesa}`, sub: e.detail?.place ? `${e.detail.place}º lugar` : '' };
  if (e.kind === 'tournament_refund') return { title: `Inscrição devolvida${mesa}`, sub: `Voltou para a carteira: ${num(e.chips)} fichas${e.detail?.reason === 'unregistered' ? ' (desistência)' : ' (torneio cancelado)'}` };
  if (e.kind === 'cardgame_entry') return { title: `Entrada${mesa}`, sub: `Reservado: ${num(Math.abs(e.chips))} fichas` };
  if (e.kind === 'cardgame_prize') return { title: `Prêmio${mesa}`, sub: `Recebido: ${num(e.chips)} fichas` };
  if (e.kind === 'cardgame_refund') return { title: `Entrada devolvida${mesa}`, sub: `Voltou para a carteira: ${num(e.chips)} fichas` };
  if (e.kind === 'buy_in') return { title: `Entrada na mesa${mesa}`, sub: `Reservado: ${num(e.detail?.reserved ?? Math.abs(e.chips))} fichas` };
  const net = e.detail?.net;
  const sub = `Voltou para a carteira: ${num(e.chips)} fichas${net ? ` (${net > 0 ? 'ganho' : 'perda'} de ${num(Math.abs(net))})` : ''}`;
  return { title: `Saída da mesa${mesa}`, sub };
}

function PurchasedRows({ rows }) {
  if (rows.length === 0) return <p style={{ color: 'var(--text-muted)' }}>Nenhuma movimentação ainda.</p>;
  return (
    <div className="space-y-1.5" data-testid="purchased-statement">
      {rows.map((e) => {
        const { title, sub } = purchasedLine(e);
        const reason = e.status === 'failed' && e.detail?.reason ? ` · ${FAIL_PT[e.detail.reason] || e.detail.reason}` : '';
        return (
          <div key={e.id} data-testid="purchased-row" className="flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm" style={{ background: 'rgba(255,255,255,0.04)' }}>
            <div className="min-w-0">
              <div className="truncate">{title}</div>
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{fmt(e.at)}{sub ? ` · ${sub}` : ''}</div>
              <div className="text-xs font-semibold" style={{ color: STATUS_COLOR[e.status] || 'var(--text-muted)' }} data-testid="purchased-status">{STATUS_PT[e.status] || e.status}{reason}</div>
            </div>
            <b style={{ color: e.chips >= 0 ? '#5fd08a' : '#e07a7a' }}>{e.chips > 0 ? '+' : ''}{num(e.chips)}</b>
          </div>
        );
      })}
    </div>
  );
}

function Balance({ label, available, inPlay, total, testPrefix, unavailable }) {
  return (
    <div className="rounded-xl p-4 mb-3" style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid var(--panel-border)' }}>
      <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Saldo disponível</div>
      <div className="text-3xl font-bold" style={{ color: 'var(--accent)' }} data-testid={`${testPrefix}-available`}>
        {unavailable ? '—' : num(available)} <span className="text-base font-semibold">fichas</span>
      </div>
      <div className="mt-2 flex justify-between text-sm" style={{ color: 'var(--text-muted)' }}>
        <span>Em jogo</span><b data-testid={`${testPrefix}-inplay`} style={{ color: 'var(--text-primary)' }}>{num(inPlay)}</b>
      </div>
      <div className="flex justify-between text-sm" style={{ color: 'var(--text-muted)' }}>
        <span>Total</span><b style={{ color: 'var(--text-primary)' }}>{unavailable ? '—' : num(total)}</b>
      </div>
      <p className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>{label}</p>
    </div>
  );
}

const btnStyle = (primary, disabled) => ({
  minHeight: 44, borderRadius: 10, fontWeight: 600, padding: '0 14px', opacity: disabled ? 0.45 : 1,
  background: primary ? 'var(--button-primary)' : 'rgba(255,255,255,0.06)', color: primary ? '#10131c' : 'var(--text-primary)',
  border: primary ? 'none' : '1px solid var(--panel-border)',
});

/** Carteira do jogador: duas carteiras (treino e fichas compradas), cada uma com saldo, fichas em jogo e extrato próprios. */
// Taxa da casa paga pelo jogador nos últimos 30 dias (mesas com taxa e inscrições de torneio).
function RakePanel() {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(false);
  useEffect(() => { post('rake', { days: 30 }).then((r) => (r.totals ? setD(r) : setErr(true))).catch(() => setErr(true)); }, []);
  if (err) return <p style={{ color: '#ff8a8a' }} data-testid="rake-error">Não foi possível carregar a taxa paga.</p>;
  if (!d) return <p style={{ color: 'var(--text-muted)' }}>Carregando…</p>;
  return (
    <div role="tabpanel" id="panel-rake" aria-labelledby="tab-rake" data-testid="wallet-panel-rake">
      <p className="text-sm mb-3" style={{ color: 'var(--text-muted)' }}>A casa fica com uma parte de cada pote que vê o flop nas mesas com taxa, e com uma parte de cada inscrição de torneio. Aqui está o que você pagou nos últimos 30 dias.</p>
      <dl className="grid grid-cols-2 gap-2 mb-3">
        <div className="rounded-lg p-3" style={{ background: 'rgba(255,255,255,0.05)' }}><dt className="text-xs" style={{ color: 'var(--text-muted)' }}>Fichas compradas</dt><dd className="text-lg font-bold" data-testid="rake-total-purchased">{num(d.totals.purchased)}</dd></div>
        <div className="rounded-lg p-3" style={{ background: 'rgba(255,255,255,0.05)' }}><dt className="text-xs" style={{ color: 'var(--text-muted)' }}>Fichas de treino</dt><dd className="text-lg font-bold" data-testid="rake-total-training">{num(d.totals.training)}</dd></div>
      </dl>
      {d.byDay.length === 0 ? <p style={{ color: 'var(--text-muted)' }}>Nenhuma taxa paga neste período.</p> : (
        <div className="space-y-1.5">
          {d.byDay.map((r) => (
            <div key={`${r.day}-${r.wallet}`} className="flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm" style={{ background: 'rgba(255,255,255,0.04)' }}>
              <div><div>{r.day.split('-').reverse().join('/')} · {r.wallet === 'purchased' ? 'compradas' : 'treino'}</div>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{r.hands > 0 ? `${r.hands} ${r.hands === 1 ? 'mão' : 'mãos'} com taxa` : ''}{r.hands > 0 && r.tournaments > 0 ? ' · ' : ''}{r.tournaments > 0 ? `torneios ${num(r.tournaments)}` : ''}</div></div>
              <b>{num(r.tables + r.tournaments)}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Pix do Asaas: QR Code, copia e cola e acompanhamento até o pagamento chegar. */
function PixPayment({ payment, post, onDone }) {
  const [pix, setPix] = useState(payment.pix || null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let off = false; let first = !payment.pix?.image;
    const tick = async () => {
      const d = await post('purchases/status', { paymentId: payment.id, withQr: first }).catch(() => null);
      first = false;
      if (off || !d?.payment) return;
      if (d.payment.pix) setPix((cur) => ({ ...d.payment.pix, image: d.payment.pix.image || cur?.image || null }));
      if (d.payment.status === 'credited' || d.payment.status === 'paid') onDone('Pix recebido. Suas fichas foram creditadas.');
      else if (d.payment.status === 'failed') onDone(d.payment.failReason === 'expired' ? 'Este Pix venceu sem pagamento. Gere outro quando quiser.' : 'Este Pix não foi concluído. Nada foi cobrado.');
    };
    const t = setInterval(tick, 4000);
    if (first) tick();
    return () => { off = true; clearInterval(t); };
  }, [payment.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const copy = async () => {
    try { await navigator.clipboard.writeText(pix.payload); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { setCopied(false); }
  };
  if (!pix?.payload) return <p className="text-sm mt-2" role="status">Gerando o QR Code do Pix…</p>;
  return (
    <div className="mt-2 space-y-2" data-testid="pix-payment">
      {pix.image && <img src={`data:image/png;base64,${pix.image}`} alt="QR Code do Pix" width="200" height="200" className="mx-auto rounded-lg" style={{ background: '#fff', padding: 6 }} data-testid="pix-qr" />}
      <label className="block text-xs" style={{ color: 'var(--text-muted)' }} htmlFor="pix-code">Pix copia e cola</label>
      <textarea id="pix-code" readOnly value={pix.payload} rows={3} className="w-full rounded-lg p-2 text-xs" style={{ background: 'rgba(0,0,0,0.3)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)', wordBreak: 'break-all' }} onFocus={(e) => e.target.select()} data-testid="pix-code" />
      <button className="w-full" style={btnStyle(true)} onClick={copy} data-testid="pix-copy">{copied ? 'Código copiado' : 'Copiar código Pix'}</button>
      <p className="text-xs" style={{ color: 'var(--text-muted)' }} role="status">Pague no app do seu banco. Esta tela confirma sozinha quando o Pix chegar{pix.expiresAt ? ` (vale até ${String(pix.expiresAt).slice(8, 10)}/${String(pix.expiresAt).slice(5, 7)} às ${String(pix.expiresAt).slice(11, 16)})` : ''}.</p>
    </div>
  );
}

export default function LedgerModal({ onClose, onBalance, initialTab }) {
  const [tab, setTab] = useState(initialTab === 'purchased' ? 'purchased' : 'training');
  const [wallets, setWallets] = useState(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState({ training: false, purchased: false });
  const [rows, setRows] = useState({ training: null, purchased: null });
  const [bonusMsg, setBonusMsg] = useState('');
  const [buying, setBuying] = useState(false);
  const [payment, setPayment] = useState(null);
  const [picked, setPicked] = useState(null); // pacote escolhido, aguardando a confirmação do preço
  const [msg, setMsg] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);

  const loadWallets = async () => {
    try {
      const d = await post('wallets');
      if (!d.training) { setErr('Não foi possível carregar a carteira.'); return; }
      setErr(''); setWallets(d);
      if (onBalance && d.training.available != null) onBalance(d.training.available);
    } catch { setErr('Não foi possível carregar a carteira.'); }
  };
  const loadRows = async (which) => {
    try {
      const d = which === 'training' ? await post('ledger', { limit: 100 }) : await post('wallet/purchased', { limit: 100 });
      if (d.entries) setRows((r) => ({ ...r, [which]: d.entries }));
    } catch { /* mantém o que já está na tela */ }
  };
  useEffect(() => { loadWallets(); }, []);
  useEffect(() => { if (open[tab]) loadRows(tab); }, [open[tab], tab]);
  // compras e saídas em processamento: confere de novo até concluir
  const processing = (rows.purchased || []).some((e) => e.status === 'processing');
  useEffect(() => {
    if (!processing) return undefined;
    const t = setInterval(() => { loadRows('purchased'); loadWallets(); }, 3000);
    return () => clearInterval(t);
  }, [processing]);

  const tr = wallets?.training; const pu = wallets?.purchased;
  const readyAt = tr?.bonusReadyAt || 0;
  const bonusWait = readyAt > Date.now() ? Math.max(1, Math.ceil((readyAt - Date.now()) / 3600000)) : 0;

  const claimBonus = async () => {
    setBonusMsg('');
    const d = await post('bonus');
    if (d.error === 'cooldown') setBonusMsg(`Volte em ${Math.max(1, Math.ceil((d.readyAt - Date.now()) / 3600000))}h`);
    else if (d.chips != null) setBonusMsg(`+${num(d.amount)} fichas de treino!`);
    else setBonusMsg('Não foi possível resgatar agora.');
    await loadWallets(); if (open.training) loadRows('training');
  };
  const startPurchase = async (p) => {
    setMsg('');
    const d = await post('purchases/create', { packageId: p.id, expect: { chips: p.chips, cents: p.cents } });
    setPicked(null);
    if (d.payment) { setPayment(d.payment); setBuying(false); if (open.purchased) loadRows('purchased'); }
    else if (d.error === 'package_changed') { setMsg('O preço ou a quantidade deste pacote mudou. Confira os valores atualizados e escolha de novo.'); await loadWallets(); }
    else if (d.message) setMsg(d.message);
    else if (d.error === 'invalid_package') { setMsg('Este pacote não está mais à venda. Escolha outro.'); await loadWallets(); }
    else setMsg(d.error === 'purchases_disabled' ? 'A compra de fichas ainda não está disponível.' : d.error === 'too_many_pending' ? 'Você já tem cobranças aguardando pagamento.' : 'Não foi possível criar a cobrança.');
  };
  const confirmSandbox = async () => {
    const d = await post('purchases/sandbox-confirm', { paymentId: payment.id });
    if (d.ok) { setMsg(d.credited ? 'Pagamento de teste confirmado. Fichas creditadas.' : 'Pagamento de teste confirmado. Creditando as fichas…'); setPayment(null); }
    else setMsg('Não foi possível confirmar o pagamento de teste.');
    await loadWallets(); await loadRows('purchased');
  };

  const tabBtn = (id, label) => (
    <button role="tab" aria-selected={tab === id} id={`tab-${id}`} aria-controls={`panel-${id}`} data-testid={`wallet-tab-${id}`} onClick={() => setTab(id)}
      className="flex-1 rounded-lg text-sm font-semibold" style={{ minHeight: 44, background: tab === id ? 'var(--button-primary)' : 'rgba(255,255,255,0.06)', color: tab === id ? '#10131c' : 'var(--text-primary)', border: '1px solid var(--panel-border)' }}>{label}</button>
  );

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3" style={{ background: 'rgba(0,0,0,0.7)' }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Carteira" data-testid="wallet-modal" className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-2xl p-4" style={{ background: 'linear-gradient(var(--panel-bg), var(--panel-bg)), var(--bg-solid, #0b0d10)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-bold text-lg" style={{ fontFamily: 'var(--font-display)' }}>Minha carteira</h2>
          <button onClick={onClose} className="stage-btn px-3 rounded-lg" style={{ color: 'var(--accent)', minHeight: 44, minWidth: 44 }} aria-label="Fechar">✕</button>
        </div>
        {err && <p style={{ color: '#ff8a8a' }}>{err} <button className="underline" onClick={loadWallets}>Tentar de novo</button></p>}
        {!wallets && !err && <p style={{ color: 'var(--text-muted)' }}>Carregando…</p>}
        {wallets && (
          <>
            <div role="tablist" aria-label="Carteiras" className="flex gap-2 mb-3">
              {tabBtn('training', 'Fichas de treino')}
              {tabBtn('purchased', 'Fichas compradas')}
              {tabBtn('rake', 'Taxa paga')}
            </div>
            {tab === 'rake' && <RakePanel />}

            {tab === 'training' && (
              <div role="tabpanel" id="panel-training" aria-labelledby="tab-training" data-testid="wallet-panel-training">
                <Balance testPrefix="wallet" available={tr.available} inPlay={tr.inPlay} total={tr.total}
                  label="Fichas virtuais, sem valor em dinheiro. Só entram em mesas de treino." />
                <div className="flex gap-2 mb-3">
                  <button className="flex-1" style={btnStyle(true, bonusWait > 0)} disabled={bonusWait > 0} onClick={claimBonus} data-testid="wallet-bonus">
                    {bonusWait > 0 ? `Bônus em ${bonusWait}h` : 'Resgatar bônus'}
                  </button>
                  <button className="flex-1" style={btnStyle(false)} onClick={() => setOpen((o) => ({ ...o, training: !o.training }))} aria-expanded={open.training} data-testid="wallet-extrato-training">
                    {open.training ? 'Ocultar extrato' : 'Ver extrato'}
                  </button>
                </div>
                {bonusMsg && <p role="status" className="text-sm mb-2" style={{ color: 'var(--accent)' }}>{bonusMsg}</p>}
                {open.training && (<>
                  <h3 className="font-semibold mb-2">Extrato de treino</h3>
                  {rows.training ? <LedgerRows rows={rows.training} /> : <p style={{ color: 'var(--text-muted)' }}>Carregando…</p>}
                </>)}
              </div>
            )}

            {tab === 'purchased' && (
              <div role="tabpanel" id="panel-purchased" aria-labelledby="tab-purchased" data-testid="wallet-panel-purchased">
                <Balance testPrefix="wallet-purchased" available={pu.available} inPlay={pu.inPlay} total={pu.total} unavailable={pu.unavailable}
                  label="Fichas compradas só entram em mesas de fichas compradas, sem adversários automáticos." />
                {!pu.enabled && <p className="text-sm mb-3" style={{ color: 'var(--text-muted)' }} data-testid="purchased-off">A carteira de fichas compradas ainda não está ativa neste servidor.</p>}
                {pu.enabled && pu.unavailable && (
                  <p className="text-sm mb-3" style={{ color: '#e6b84a' }} role="alert">Não foi possível consultar o saldo agora. Suas fichas estão guardadas; tente de novo em instantes. <button className="underline" onClick={loadWallets}>Tentar de novo</button></p>
                )}
                {pu.enabled && !pu.purchasesOpen && <p className="text-sm mb-3" style={{ color: 'var(--text-muted)' }} data-testid="purchases-closed">A compra de fichas ainda não está disponível.</p>}
                {pu.enabled && pu.purchasesOpen && pu.paymentsTest && <p className="text-xs mb-3" style={{ color: '#e6b84a' }} data-testid="purchases-sandbox">Ambiente de teste: nenhuma cobrança real é feita.</p>}
                <div className="flex gap-2 mb-3">
                  <button className="flex-1" style={btnStyle(true, !pu.purchasesOpen)} disabled={!pu.purchasesOpen} onClick={() => { if (!buying) loadWallets(); setBuying((b) => !b); setPicked(null); setMsg(''); }} aria-expanded={buying} data-testid="wallet-buy">Comprar fichas</button>
                  <button className="flex-1" style={btnStyle(false, !pu.enabled)} disabled={!pu.enabled} onClick={() => setWithdrawing((w) => !w)} aria-expanded={withdrawing} data-testid="wallet-withdraw">Sacar</button>
                  <button className="flex-1" style={btnStyle(false, !pu.enabled)} disabled={!pu.enabled} onClick={() => setOpen((o) => ({ ...o, purchased: !o.purchased }))} aria-expanded={open.purchased} data-testid="wallet-extrato-purchased">
                    {open.purchased ? 'Ocultar extrato' : 'Extrato'}
                  </button>
                </div>
                {withdrawing && pu.enabled && <WithdrawPanel onChanged={() => { loadWallets(); if (open.purchased) loadRows('purchased'); }} />}
                {buying && pu.purchasesOpen && (
                  <div className="space-y-2 mb-3" data-testid="purchase-packages">
                    {(pu.packages || []).length === 0 && <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Nenhum pacote à venda no momento.</p>}
                    {!picked && (pu.packages || []).map((p) => (
                      <button key={p.id} className="w-full flex justify-between gap-3" style={btnStyle(false)} onClick={() => setPicked(p)} data-testid={`package-${p.id}`}>
                        <span className="text-left">{p.name && <b className="block">{p.name}</b>}{num(p.chips)} fichas</span><span className="self-center">{brl(p.cents)}</span>
                      </button>
                    ))}
                    {picked && (
                      <div className="rounded-xl p-3" style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid var(--panel-border)' }} data-testid="purchase-confirm">
                        <div className="font-semibold mb-2">Confirmar compra</div>
                        <dl className="text-sm space-y-1.5 mb-3">
                          {picked.name && <div className="flex justify-between gap-3"><dt style={{ color: 'var(--text-muted)' }}>Pacote</dt><dd>{picked.name}</dd></div>}
                          <div className="flex justify-between gap-3"><dt style={{ color: 'var(--text-muted)' }}>Fichas</dt><dd className="font-bold">{num(picked.chips)}</dd></div>
                          <div className="flex justify-between gap-3"><dt style={{ color: 'var(--text-muted)' }}>Preço a pagar</dt><dd className="font-bold" data-testid="purchase-confirm-price">{brl(picked.cents)}</dd></div>
                          <div className="flex justify-between gap-3"><dt style={{ color: 'var(--text-muted)' }}>Carteira que recebe</dt><dd className="font-bold" data-testid="purchase-confirm-wallet">Fichas compradas</dd></div>
                        </dl>
                        {pu.paymentsTest
                          ? <p className="text-xs mb-3" style={{ color: '#e6b84a' }}>Ambiente de teste: nenhuma cobrança real é feita.</p>
                          : <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>Pagamento por Pix. As fichas entram assim que o banco confirmar.</p>}
                        <div className="flex gap-2">
                          <button className="flex-1" style={btnStyle(false)} onClick={() => setPicked(null)} data-testid="purchase-confirm-back">Voltar</button>
                          <button className="flex-1" style={btnStyle(true)} onClick={() => startPurchase(picked)} data-testid="purchase-confirm-ok">Confirmar compra</button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
                {payment && (
                  <div className="rounded-xl p-3 mb-3" style={{ background: 'rgba(230,184,74,0.1)', border: '1px solid #e6b84a' }} data-testid="payment-pending">
                    <div className="font-semibold">Aguardando pagamento</div>
                    <div className="text-sm" style={{ color: 'var(--text-muted)' }}>{num(payment.chips)} fichas · {brl(payment.amountCents)}</div>
                    {payment.provider === 'asaas'
                      ? <PixPayment payment={payment} post={post} onDone={(text) => { setMsg(text); setPayment(null); loadWallets(); loadRows('purchased'); }} />
                      : <button className="w-full mt-2" style={btnStyle(true)} onClick={confirmSandbox} data-testid="payment-sandbox-confirm">Simular pagamento (teste)</button>}
                  </div>
                )}
                {msg && <p role="status" className="text-sm mb-2" style={{ color: 'var(--accent)' }}>{msg}</p>}
                {open.purchased && (<>
                  <h3 className="font-semibold mb-2">Extrato de fichas compradas</h3>
                  {rows.purchased ? <PurchasedRows rows={rows.purchased} /> : <p style={{ color: 'var(--text-muted)' }}>Carregando…</p>}
                </>)}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
