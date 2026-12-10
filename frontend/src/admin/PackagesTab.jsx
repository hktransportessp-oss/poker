import React, { useState, useEffect, useCallback, useRef } from 'react';
import { LedgerList } from '../components/LedgerModal.jsx';
import { ERRORS, api, panel, input, btn, fmtDate, STATUS, VERIF, VerifBadge, IdentityLine, Badge, HINTS, useSection, SectionState, fmtTime, botLine, SummaryBar, parseReais, brl, centsToInput, num, WALLET_PT, FIELD_PT, fmtChange, ACTION_LABEL, auditText } from './shared.jsx';

/** Pacotes de fichas à venda: criar, editar, ativar e desativar. Preço em reais; a cobrança guarda o preço do momento. */
export function PackagesTab({ run }) {
  const sec = useSection('package-list', (r) => r.packages, 15000);
  const [f, setF] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const cents = f ? parseReais(f.price) : null;
  const valid = f && f.name.trim().length >= 2 && Number(f.chips) >= 1 && Number.isInteger(Number(f.chips)) && cents != null;
  const save = () => run(async () => {
    await api('package-save', { id: f.id || undefined, name: f.name, chips: Number(f.chips), priceCents: cents, sortOrder: Number(f.sortOrder || 0), active: !!f.active });
    setF(null); sec.reload();
  }, 'Pacote salvo.');
  const toggle = (p) => run(async () => { await api('package-toggle', { id: p.id, active: !p.active }); sec.reload(); }, p.active ? 'Pacote desativado: some da loja.' : 'Pacote ativado: já aparece na loja.');
  const list = sec.data || [];
  return (
    <SectionState sec={sec}>
      <div className="space-y-4">
        {!f && <button className="px-4 rounded-lg text-sm font-semibold" style={{ ...btn('primary'), minHeight: 44 }} data-testid="pkg-new"
          onClick={() => setF({ id: null, name: '', chips: '', price: '', sortOrder: (list.reduce((m, p) => Math.max(m, p.sortOrder), 0) + 1), active: true })}>Novo pacote</button>}
        {f && (
          <div className="rounded-xl p-4 grid gap-3 sm:grid-cols-2" style={panel}>
            <label className="text-xs">Nome do pacote
              <input className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} maxLength={40} data-testid="pkg-name" value={f.name} onChange={set('name')} placeholder="Ex.: Pacote de teste" /></label>
            <label className="text-xs">Quantidade de fichas
              <input type="number" min="1" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} data-testid="pkg-chips" value={f.chips} onChange={set('chips')} placeholder="Ex.: 10000" /></label>
            <label className="text-xs">Preço em reais
              <input inputMode="decimal" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} data-testid="pkg-price" value={f.price} onChange={set('price')} placeholder="Ex.: 10,00" />
              <span className="block mt-1" style={{ color: 'var(--text-muted)' }}>{f.price && cents == null ? 'Use o formato 10,00 (de R$ 0,01 até R$ 100.000,00).' : cents != null ? `Será cobrado ${brl(cents)}.` : ' '}</span></label>
            <label className="text-xs">Ordem de exibição (menor aparece primeiro)
              <input type="number" className="w-full rounded-lg px-3 py-2 text-sm mt-1" style={input} data-testid="pkg-order" value={f.sortOrder} onChange={set('sortOrder')} /></label>
            <label className="flex items-center gap-2 text-sm sm:col-span-2" style={{ minHeight: 44 }}>
              <input type="checkbox" data-testid="pkg-active" checked={!!f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Ativo (aparece em "Comprar fichas")</label>
            <div className="flex gap-2 sm:col-span-2">
              <button className="px-4 rounded-lg text-sm font-semibold" style={{ ...btn('primary'), minHeight: 44 }} disabled={!valid} data-testid="pkg-save" onClick={save}>Salvar pacote</button>
              <button className="px-4 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 44 }} onClick={() => setF(null)}>Cancelar</button>
            </div>
          </div>
        )}
        {list.length === 0 && !f && <p className="py-6 text-center" style={{ color: 'var(--text-muted)' }}>Nenhum pacote. Crie o primeiro (exemplo de teste: 10.000 fichas por R$ 10,00).</p>}
        {list.map((p) => (
          <div key={p.id} className="rounded-xl p-4 flex flex-wrap items-center justify-between gap-2" style={{ ...panel, opacity: p.active ? 1 : 0.65 }} data-testid={`pkg-row-${p.name}`}>
            <div>
              <span className="font-bold">{p.name}</span>
              <span className="text-xs ml-2 px-2 py-0.5 rounded-full" style={{ border: '1px solid var(--panel-border)', color: p.active ? '#5fd08a' : 'var(--text-muted)' }}>{p.active ? 'Ativo' : 'Desativado'}</span>
              <div className="text-sm" style={{ color: 'var(--text-muted)' }}>{num(p.chips)} fichas · {brl(p.priceCents)} · ordem {p.sortOrder}{p.updatedBy ? ` · alterado por ${p.updatedBy}` : ''}</div>
            </div>
            <div className="flex gap-2">
              <button className="px-3 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 44 }} data-testid={`pkg-edit-${p.name}`} onClick={() => setF({ id: p.id, name: p.name, chips: String(p.chips), price: centsToInput(p.priceCents), sortOrder: p.sortOrder, active: p.active })}>Editar</button>
              <button className="px-3 rounded-lg text-sm" style={{ ...btn(p.active ? 'danger' : 'ghost'), minHeight: 44 }} data-testid={`pkg-toggle-${p.name}`} onClick={() => toggle(p)}>{p.active ? 'Desativar' : 'Ativar'}</button>
            </div>
          </div>
        ))}
      </div>
    </SectionState>
  );
}
