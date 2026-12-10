import React, { useEffect, useState } from 'react';
import { API_BASE } from '../constants.js';

const post = async (path, body = {}) => {
  const res = await fetch(`${API_BASE}/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: localStorage.getItem('pokerToken'), ...body }) });
  return res.json();
};
const brl = (cents) => (Number(cents || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const when = (t) => new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

// Campos de limite: valor em reais (compras), fichas (perda) ou minutos (tempo).
const FIELDS = [
  { id: 'buyDayCents', label: 'Compras por dia', unit: 'R$', money: true, used: 'buyDayCents' },
  { id: 'buyWeekCents', label: 'Compras por semana', unit: 'R$', money: true, used: 'buyWeekCents' },
  { id: 'buyMonthCents', label: 'Compras por mês', unit: 'R$', money: true, used: 'buyMonthCents' },
  { id: 'lossDayChips', label: 'Perda por dia nas mesas pagas', unit: 'fichas', used: 'lossDayChips' },
  { id: 'sessionMinutes', label: 'Tempo máximo por sessão', unit: 'min' },
];
const PAUSES = [['1d', '24 horas'], ['7d', '7 dias'], ['30d', '30 dias']];
const EXCL = [['6m', '6 meses'], ['1y', '1 ano'], ['permanent', 'Para sempre']];

/** Jogo responsável: limites do próprio jogador, pausa e autoexclusão. */
export default function ResponsibleGamingModal({ onClose }) {
  const [st, setSt] = useState(null);
  const [form, setForm] = useState({});
  const [msg, setMsg] = useState('');
  const [confirm, setConfirm] = useState(null); // { kind, period, label }
  const [typed, setTyped] = useState('');

  const load = async () => {
    const d = await post('rg/status').catch(() => null);
    if (!d || d.error) { setMsg('Não foi possível carregar agora.'); return; }
    setSt(d);
    const f = {};
    for (const x of FIELDS) { const v = d.limits[x.id]; f[x.id] = v == null ? '' : String(x.money ? v / 100 : v); }
    f.realityMinutes = String(d.realityMinutes || 60);
    setForm(f);
  };
  useEffect(() => { load(); }, []);

  const save = async () => {
    setMsg('');
    const limits = {};
    for (const x of FIELDS) {
      const raw = String(form[x.id] ?? '').replace(',', '.').trim();
      limits[x.id] = raw === '' ? null : x.money ? Math.round(Number(raw) * 100) : Math.floor(Number(raw));
    }
    limits.realityMinutes = Math.floor(Number(form.realityMinutes)) || 60;
    const r = await post('rg/limits', { limits });
    if (r.error) { setMsg('Confira os valores: use números maiores que zero, ou deixe em branco para não ter limite.'); return; }
    setSt(r.status);
    setMsg(r.status.pending ? 'Salvo. Limites menores já valem; aumentos e retiradas valem daqui a 24 horas.' : 'Limites salvos. Já estão valendo.');
  };
  const doBlock = async () => {
    const r = await post('rg/block', { kind: confirm.kind, period: confirm.period, confirm: true });
    setConfirm(null); setTyped('');
    if (r.ok) { setMsg(''); load(); } else setMsg(r.error === 'already_blocked' ? 'Você já tem uma pausa ou autoexclusão igual ou mais longa.' : 'Não foi possível agora.');
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3" style={{ background: 'rgba(0,0,0,0.7)' }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Jogo responsável" data-testid="rg-modal" className="w-full max-w-md max-h-[88vh] overflow-y-auto rounded-2xl p-4"
        style={{ background: 'linear-gradient(var(--panel-bg), var(--panel-bg)), var(--bg-solid, #0b0d10)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-2">
          <h2 className="font-semibold text-lg">Jogo responsável</h2>
          <button onClick={onClose} className="px-3 rounded-lg" style={{ minHeight: 44, minWidth: 44 }} aria-label="Fechar">✕</button>
        </div>
        {!st && <p style={{ color: 'var(--text-muted)' }}>{msg || 'Carregando…'}</p>}
        {st && (<>
          {st.block && (
            <p className="text-sm mb-3 rounded-lg p-3" role="status" data-testid="rg-blocked" style={{ background: 'rgba(230,184,74,0.12)', border: '1px solid rgba(230,184,74,0.4)' }}>
              {st.block.kind === 'exclusion' ? 'Autoexclusão ativa' : 'Pausa ativa'} {st.block.until ? `até ${when(st.block.until)}` : 'sem data para acabar'}. Durante esse tempo você não joga nem compra fichas; a carteira continua visível.
            </p>
          )}
          <h3 className="text-sm font-semibold mb-1">Seus limites</h3>
          <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>Deixe em branco para não ter limite. Diminuir vale na hora; aumentar ou tirar só vale 24 horas depois.</p>
          <div className="space-y-2 mb-3">
            {FIELDS.map((x) => (
              <label key={x.id} className="block text-sm">
                <span className="flex justify-between gap-2"><span>{x.label}</span>
                  {x.used && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>usado: {x.money ? brl(st.usage[x.used]) : Number(st.usage[x.used] || 0).toLocaleString('pt-BR')}</span>}</span>
                <span className="flex items-center gap-2 mt-1">
                  <input inputMode="decimal" className="flex-1 rounded-lg px-3 py-2" style={{ minHeight: 44, background: 'rgba(255,255,255,0.06)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' }}
                    value={form[x.id] ?? ''} onChange={(e) => setForm({ ...form, [x.id]: e.target.value })} placeholder="sem limite" data-testid={`rg-${x.id}`} />
                  <span className="text-xs w-12" style={{ color: 'var(--text-muted)' }}>{x.unit}</span>
                </span>
                {st.pending && st.pending[x.id] !== undefined && <span className="text-xs" style={{ color: '#e6b84a' }}>Muda para {st.pending[x.id] == null ? 'sem limite' : x.money ? brl(st.pending[x.id]) : Number(st.pending[x.id]).toLocaleString('pt-BR')} em {when(st.pendingAppliesAt)}</span>}
              </label>
            ))}
            <label className="block text-sm">Lembrete de tempo de jogo a cada
              <span className="flex items-center gap-2 mt-1">
                <select className="flex-1 rounded-lg px-3 py-2" style={{ minHeight: 44, background: 'rgba(255,255,255,0.06)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' }}
                  value={form.realityMinutes || '60'} onChange={(e) => setForm({ ...form, realityMinutes: e.target.value })} data-testid="rg-reality">
                  {[15, 30, 60, 90, 120].map((n) => <option key={n} value={n} style={{ color: '#111' }}>{n} minutos</option>)}
                </select>
              </span>
            </label>
          </div>
          <button className="w-full rounded-lg font-semibold mb-2" style={{ minHeight: 48, background: 'var(--button-primary)', color: '#10131c' }} onClick={save} data-testid="rg-save">Salvar limites</button>
          {msg && <p className="text-sm mb-2" role="status" style={{ color: 'var(--accent)' }} data-testid="rg-msg">{msg}</p>}

          <h3 className="text-sm font-semibold mt-4 mb-1">Fazer uma pausa</h3>
          <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>Durante a pausa você não joga nem compra fichas. Ela não pode ser encurtada.</p>
          <div className="grid grid-cols-3 gap-2 mb-4">
            {PAUSES.map(([p, label]) => <button key={p} className="rounded-lg text-sm" style={{ minHeight: 44, border: '1px solid var(--panel-border)' }} onClick={() => setConfirm({ kind: 'pause', period: p, label: `pausa de ${label}` })} data-testid={`rg-pause-${p}`}>{label}</button>)}
          </div>
          <h3 className="text-sm font-semibold mb-1">Autoexclusão</h3>
          <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>Para quem quer parar de jogar. Não pode ser desfeita antes do prazo, nem por você nem pela casa.</p>
          <div className="grid grid-cols-3 gap-2 mb-2">
            {EXCL.map(([p, label]) => <button key={p} className="rounded-lg text-sm" style={{ minHeight: 44, border: '1px solid rgba(220,70,70,0.45)', color: '#f0a3a3' }} onClick={() => setConfirm({ kind: 'exclusion', period: p, label: `autoexclusão ${p === 'permanent' ? 'para sempre' : `de ${label}`}` })} data-testid={`rg-excl-${p}`}>{label}</button>)}
          </div>
          <p className="text-xs mt-3" style={{ color: 'var(--text-muted)' }}>Se o jogo deixou de ser diversão, procure ajuda. O CVV atende de graça pelo telefone 188 e pelo site cvv.org.br.</p>
        </>)}

        {confirm && (
          <div className="mt-3 rounded-xl p-3" style={{ border: '1px solid rgba(220,70,70,0.45)', background: 'rgba(0,0,0,0.25)' }} data-testid="rg-confirm">
            <p className="text-sm mb-2">Confirmar {confirm.label}? Digite <b>CONFIRMAR</b> para continuar.</p>
            <input className="w-full rounded-lg px-3 py-2 mb-2" style={{ minHeight: 44, background: 'rgba(255,255,255,0.06)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' }}
              value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Digite CONFIRMAR" data-testid="rg-confirm-input" />
            <div className="grid grid-cols-2 gap-2">
              <button className="rounded-lg" style={{ minHeight: 44, border: '1px solid var(--panel-border)' }} onClick={() => { setConfirm(null); setTyped(''); }}>Cancelar</button>
              <button className="rounded-lg font-semibold disabled:opacity-40" style={{ minHeight: 44, background: '#7a2f2f', color: '#fff' }} disabled={typed.trim().toUpperCase() !== 'CONFIRMAR'} onClick={doBlock} data-testid="rg-confirm-go">Confirmar</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
