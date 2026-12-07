import React, { useState } from 'react';

const fmt = (n) => Number(n || 0).toLocaleString('pt-BR');

/** Escolha do valor de entrada numa mesa livre (entre o mínimo e o máximo), mostrando o saldo da carteira. */
export default function BuyInModal({ min, max, wallet, walletKind = 'training', training = false, onConfirm, onClose }) {
  const walletName = walletKind === 'purchased' ? 'Fichas compradas' : 'Fichas de treino';
  if (training) wallet = null; // fichas de demonstração: a carteira não é usada
  const cap = wallet != null ? Math.min(max, wallet) : max;
  const [value, setValue] = useState(String(Math.min(max, Math.max(min, Math.min(cap, min * 2)))));
  const n = Math.floor(Number(value));
  const err = !Number.isFinite(n) ? 'Digite um valor.'
    : n < min ? `O mínimo é ${fmt(min)}.`
    : n > max ? `O máximo é ${fmt(max)}.`
    : wallet != null && n > wallet ? `Saldo insuficiente em ${walletName.toLowerCase()}.` : null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.7)' }} onClick={onClose} role="dialog" aria-modal="true" aria-label="Entrar na mesa">
      <div className="rounded-xl p-5 w-full" style={{ maxWidth: 360, background: 'var(--panel-bg)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' }} onClick={(e) => e.stopPropagation()}>
        <h3 className="font-bold text-lg mb-1" style={{ fontFamily: 'var(--font-display)' }}>Entrar na mesa</h3>
        <p className="text-xs mb-4" style={{ color: 'var(--text-muted)' }}>{training ? `Mesa de treino: entrada de ${fmt(min)} a ${fmt(max)} fichas de demonstração. Sua carteira não é usada e as mãos não contam no ranking.` : `Entrada de ${fmt(min)} a ${fmt(max)} ${walletKind === 'purchased' ? 'fichas compradas' : 'fichas de treino'}. Ao sair, as fichas da mesa voltam para a carteira de ${walletKind === 'purchased' ? 'fichas compradas' : 'treino'}.`}</p>
        {!training && <div className="text-sm mb-3 flex justify-between"><span style={{ color: 'var(--text-muted)' }}>{walletName}</span><span className="font-semibold" data-testid="buyin-wallet" style={{ color: 'var(--accent)' }}>{wallet == null ? '—' : fmt(wallet)}</span></div>}
        <input type="number" inputMode="numeric" min={min} max={max} value={value} onChange={(e) => setValue(e.target.value)} autoFocus
          className="w-full rounded-lg px-3 mb-2" data-testid="buyin-input"
          style={{ minHeight: 44, fontSize: 16, background: 'rgba(255,255,255,0.05)', color: 'var(--text-primary)', border: '1px solid var(--panel-border)' }} />
        <div className="flex gap-2 mb-2">
          <button className="flex-1 rounded-lg text-sm" style={{ minHeight: 44, background: 'rgba(255,255,255,0.06)', border: '1px solid var(--panel-border)' }} onClick={() => setValue(String(min))}>Mínimo</button>
          <button className="flex-1 rounded-lg text-sm" style={{ minHeight: 44, background: 'rgba(255,255,255,0.06)', border: '1px solid var(--panel-border)' }} onClick={() => setValue(String(cap))}>Máximo</button>
        </div>
        {!training && !err && <p className="text-sm mb-1" data-testid="buyin-summary">Entrada: <b>{fmt(n)} fichas</b> · Carteira: <b>{walletName}</b></p>}
        <p role="alert" className="text-xs mb-3" style={{ color: '#ff8a8a', minHeight: 16 }}>{err || ''}</p>
        <div className="flex gap-2">
          <button className="flex-1 rounded-lg" style={{ minHeight: 44, background: 'rgba(255,255,255,0.06)', border: '1px solid var(--panel-border)' }} onClick={onClose}>Cancelar</button>
          <button className="flex-1 rounded-lg font-semibold" disabled={!!err} data-testid="buyin-confirm" style={{ minHeight: 44, background: 'var(--button-primary)', color: '#10131c', opacity: err ? 0.4 : 1 }} onClick={() => onConfirm(n)}>Sentar</button>
        </div>
      </div>
    </div>
  );
}
