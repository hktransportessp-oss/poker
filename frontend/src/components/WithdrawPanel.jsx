import React, { useEffect, useState } from 'react';
import { API_BASE } from '../constants.js';

const post = async (path, body = {}) => {
  const r = await fetch(`${API_BASE}/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: localStorage.getItem('pokerToken'), ...body }) });
  return r.json().catch(() => ({ error: 'network' }));
};
const brl = (c) => (Number(c || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = (n) => Number(n || 0).toLocaleString('pt-BR');
const when = (t) => new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export const WITHDRAW_STAGE_PT = {
  holding: 'Separando as fichas', review: 'Em análise pela casa', approved: 'Aprovado, enviando o Pix', sending: 'Enviando o Pix',
  sent: 'Pix enviado, aguardando o banco', paid: 'Pago', rejected: 'Recusado pela casa', cancelled: 'Cancelado', failed: 'Não concluído',
};
const btn = (primary, disabled) => ({
  minHeight: 44, borderRadius: 10, padding: '0 14px', fontWeight: 600, opacity: disabled ? 0.45 : 1,
  background: primary ? 'var(--button-primary)' : 'rgba(255,255,255,0.06)', color: primary ? '#10131c' : 'var(--text-primary)', border: '1px solid var(--panel-border)',
});

/** Saque por Pix da carteira de fichas compradas. O Pix vai só para a chave CPF do titular. */
export default function WithdrawPanel({ onChanged }) {
  const [d, setD] = useState(null);
  const [value, setValue] = useState('');
  const [step, setStep] = useState('form'); // form | confirm
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => { const r = await post('withdrawals/info'); setD(r.error ? { error: r.error } : r); };
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!d?.open) return undefined;
    // em análise a decisão pode levar horas: confere com menos frequência
    const t = setInterval(() => { load(); onChanged?.(); }, d.open.status === 'review' ? 10000 : 3000);
    return () => clearInterval(t);
  }, [d?.open?.id, d?.open?.status]);

  if (!d) return <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Carregando…</p>;
  if (d.error) return <p className="text-sm" style={{ color: '#ff8a8a' }}>Não foi possível carregar o saque.</p>;

  const cents = Math.round(Number(String(value).replace(/\./g, '').replace(',', '.')) * 100) || 0;
  const chips = Math.ceil((cents * d.chipsPerReal) / 100);
  const dayLeft = Math.max(0, d.dayMaxCents - d.dayUsedCents);
  const maxCents = Math.min(d.availableCents ?? 0, dayLeft, Math.max(0, d.monthMaxCents - d.monthUsedCents));
  const problem = !cents ? '' : cents < d.minCents ? `O mínimo é ${brl(d.minCents)}.` : cents > (d.availableCents ?? 0) ? 'Você não tem fichas disponíveis para esse valor.'
    : cents > dayLeft ? `Hoje você ainda pode sacar ${brl(dayLeft)}.` : cents > d.monthMaxCents - d.monthUsedCents ? 'Esse valor passa do limite do mês.' : '';

  const submit = async () => {
    setBusy(true); setMsg('');
    const r = await post('withdrawals/request', { cents });
    setBusy(false); setStep('form');
    if (r.error) { setMsg(r.message || 'Não foi possível pedir o saque.'); return; }
    setValue(''); await load(); onChanged?.();
  };
  const cancel = async () => {
    setBusy(true);
    const r = await post('withdrawals/cancel', { id: d.open.id });
    setBusy(false);
    setMsg(r.error ? (r.message || 'Não foi possível cancelar.') : 'Saque cancelado. As fichas voltaram para a carteira.');
    await load(); onChanged?.();
  };

  return (
    <div className="rounded-xl p-3 mb-3" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid var(--panel-border)' }} data-testid="withdraw-panel">
      <div className="font-semibold mb-1">Sacar por Pix</div>
      {!d.enabled && <p className="text-sm" style={{ color: 'var(--text-muted)' }} data-testid="withdraw-off">O saque ainda não está disponível.</p>}
      {d.enabled && d.mode === 'sandbox' && <p className="text-xs mb-2" style={{ color: '#e6b84a' }}>Ambiente de teste: nenhum Pix real é enviado.</p>}

      {d.enabled && !d.identity.ok && (
        <p className="text-sm" data-testid="withdraw-identity">Para sacar, seu cadastro precisa estar conferido, com nome completo e CPF. O Pix vai só para a chave CPF do titular da conta.</p>
      )}

      {d.enabled && d.identity.ok && d.open && (
        <div data-testid="withdraw-open">
          <div className="flex justify-between text-sm"><span>Valor</span><b>{brl(d.open.cents)}</b></div>
          <div className="flex justify-between text-sm"><span>Fichas</span><span>{num(d.open.chips)}</span></div>
          <div className="flex justify-between text-sm"><span>Chave Pix (CPF)</span><span>{d.open.pixKey}</span></div>
          <p className="text-sm font-semibold mt-2" style={{ color: '#e6b84a' }} role="status" data-testid="withdraw-stage">{WITHDRAW_STAGE_PT[d.open.status] || d.open.status}</p>
          {d.open.status === 'review' && <>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>A casa confere saques novos ou de valor alto. As fichas ficam separadas até a decisão.</p>
            <button className="w-full mt-2" style={btn(false, busy)} disabled={busy} onClick={cancel} data-testid="withdraw-cancel">Cancelar saque</button>
          </>}
        </div>
      )}

      {d.enabled && d.identity.ok && !d.open && step === 'form' && (
        <>
          <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>
            {num(d.chipsPerReal)} fichas = R$ 1,00. Disponível para saque: <b>{d.availableCents == null ? '—' : brl(d.availableCents)}</b>. Mínimo {brl(d.minCents)}; hoje você ainda pode sacar {brl(dayLeft)}.
          </p>
          <label className="block text-sm mb-1" htmlFor="wd-value">Valor do saque (R$)</label>
          <div className="flex gap-2">
            <input id="wd-value" inputMode="decimal" className="flex-1 rounded-lg px-3" style={{ minHeight: 44, background: 'rgba(255,255,255,0.06)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' }}
              value={value} onChange={(e) => { setValue(e.target.value); setMsg(''); }} placeholder="0,00" data-testid="withdraw-value" />
            <button style={btn(false, maxCents < d.minCents)} disabled={maxCents < d.minCents} onClick={() => setValue((maxCents / 100).toFixed(2).replace('.', ','))}>Tudo</button>
          </div>
          {cents > 0 && <p className="text-xs mt-1" style={{ color: problem ? '#ff8a8a' : 'var(--text-muted)' }}>{problem || `Saem ${num(chips)} fichas da carteira.`}</p>}
          <button className="w-full mt-2" style={btn(true, !cents || !!problem)} disabled={!cents || !!problem} onClick={() => setStep('confirm')} data-testid="withdraw-continue">Continuar</button>
        </>
      )}

      {d.enabled && d.identity.ok && !d.open && step === 'confirm' && (
        <div data-testid="withdraw-confirm">
          <dl className="text-sm space-y-1.5 mb-3">
            <div className="flex justify-between gap-3"><dt style={{ color: 'var(--text-muted)' }}>Valor do Pix</dt><dd className="font-bold">{brl(cents)}</dd></div>
            <div className="flex justify-between gap-3"><dt style={{ color: 'var(--text-muted)' }}>Fichas que saem</dt><dd>{num(chips)}</dd></div>
            <div className="flex justify-between gap-3"><dt style={{ color: 'var(--text-muted)' }}>Titular</dt><dd>{d.identity.name}</dd></div>
            <div className="flex justify-between gap-3"><dt style={{ color: 'var(--text-muted)' }}>Chave Pix (CPF)</dt><dd>{d.identity.pixKey}</dd></div>
          </dl>
          <div className="flex gap-2">
            <button className="flex-1" style={btn(false)} onClick={() => setStep('form')}>Voltar</button>
            <button className="flex-1" style={btn(true, busy)} disabled={busy} onClick={submit} data-testid="withdraw-submit">Confirmar saque</button>
          </div>
        </div>
      )}

      {msg && <p className="text-sm mt-2" role="status" style={{ color: 'var(--accent)' }} data-testid="withdraw-msg">{msg}</p>}

      {d.recent.filter((w) => !d.open || w.id !== d.open.id).length > 0 && (
        <details className="mt-3">
          <summary className="text-sm cursor-pointer" style={{ minHeight: 32 }}>Saques anteriores</summary>
          <ul className="text-xs space-y-1 mt-1">
            {d.recent.filter((w) => !d.open || w.id !== d.open.id).map((w) => (
              <li key={w.id} className="flex justify-between gap-2">
                <span>{when(w.createdAt)} · {WITHDRAW_STAGE_PT[w.status]}{w.failReason && w.status !== 'paid' ? ` (${w.failReason})` : ''}</span><b>{brl(w.cents)}</b>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
