import React, { useState, useEffect, useCallback, useRef } from 'react';
import { LedgerList } from '../components/LedgerModal.jsx';
import { ERRORS, api, panel, input, btn, fmtDate, STATUS, VERIF, VerifBadge, IdentityLine, Badge, HINTS, useSection, SectionState, fmtTime, botLine, SummaryBar, parseReais, brl, centsToInput, num, WALLET_PT, FIELD_PT, fmtChange, ACTION_LABEL, auditText } from './shared.jsx';

/** PWA e notificações: instalações detectadas, público e campanhas (caixa de mensagens e push). */
const PLAT_PT = { android: 'Android', ios: 'iPhone/iPad', other: 'Outros' };
const CAMP_STATUS = { sending: 'Enviando', done: 'Concluída', cancelled: 'Cancelada', failed: 'Falhou' };
const CHANNEL_PT = { inbox: 'Caixa de mensagens', push: 'Notificação push', both: 'Caixa + push' };
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
export function PwaTab({ run, canSend }) {
  const ov = useSection('pwa-overview', (r) => r, 30000);
  const [filter, setFilter] = useState({ platform: 'all', region: 'all', activeDays: 0 });
  const inst = useSection('pwa-installs', (r) => r.installs, 30000, true, filter);
  const camps = useSection('campaigns', (r) => r.campaigns, 10000);
  const blank = { title: 'Jogue agora', body: 'O Submundo Poker te espera na Arena.', route: 'arena', channels: 'both', kind: 'promo', segment: { platform: 'all', region: 'all', activeDays: 0 } };
  const [form, setForm] = useState(blank);
  const [est, setEst] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const o = ov.data;
  const field = { minHeight: 40, background: 'rgba(255,255,255,0.06)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' };
  const set = (patch) => { setForm((f) => ({ ...f, ...patch })); setEst(null); setConfirming(false); };
  const setSeg = (patch) => set({ segment: { ...form.segment, ...patch } });
  const regions = o ? [['all', 'Todas as regiões'], ...[...new Set(o.regions.map((r) => r.country))].map((c) => [c, `País: ${c}`]),
    ...o.regions.filter((r) => r.regionCode).map((r) => [`${r.country}:${r.regionCode}`, `${r.region || r.regionCode} (${r.country})`])] : [['all', 'Todas as regiões']];
  const estimate = () => run(async () => { setEst(await api('campaign-estimate', { campaign: form })); });
  const test = () => run(async () => { const r = await api('campaign-test', { campaign: form }); camps.reload(); return r; }, 'Teste enviado para a sua conta (caixa de mensagens e seus aparelhos com notificação ativa).');
  const send = () => run(async () => { await api('campaign-send', { campaign: form, confirm: true }); setConfirming(false); setEst(null); camps.reload(); }, 'Campanha enviada.');
  const cancel = (c) => run(async () => { await api('campaign-cancel', { id: c.id }); camps.reload(); }, 'Envio cancelado.');
  const card = (label, value, hint, id) => (
    <div className="rounded-xl p-3" style={panel}><div className="text-xs" style={{ color: 'var(--text-muted)' }}>{label}</div><div className="text-xl font-bold" data-testid={id}>{value}</div>{hint && <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{hint}</div>}</div>
  );
  return (
    <div className="space-y-4">
      <SectionState sec={ov}>
        {o && (<>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {card('Instalações detectadas', num(o.installs), 'contextos instalados, não aparelhos físicos', 'pwa-installs')}
            {card('Ativas em 7 dias', num(o.active7))}
            {card('Ativas em 30 dias', num(o.active30))}
            {card('Push válido', num(o.pushActive), `${num(o.pushInvalid)} vencidas ou desativadas`, 'pwa-push')}
            {card('Contas vinculadas', num(o.linkedAccounts), 'com login no app')}
            {card('Aceitam promoções', num(o.promoOptIn))}
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="rounded-xl p-4" style={panel}>
              <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Plataformas</h3>
              {Object.entries(o.platforms).map(([k, v]) => (
                <div key={k} className="mb-2"><div className="flex justify-between text-sm"><span>{PLAT_PT[k]}</span><span>{num(v)} · {pct(v, o.installs)}</span></div>
                  <div style={{ height: 6, borderRadius: 3, background: 'rgba(255,255,255,0.08)' }}><div style={{ height: 6, borderRadius: 3, width: pct(v, o.installs) === '—' ? 0 : pct(v, o.installs), background: 'var(--accent)' }} /></div></div>
              ))}
              <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>Última atividade: {o.lastActivity ? fmtDate(o.lastActivity) : '—'}</p>
            </div>
            <div className="rounded-xl p-4" style={panel}>
              <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Regiões (aproximadas)</h3>
              {o.regions.length === 0 ? <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Localização indisponível.</p> : (
                <ul className="text-sm space-y-1">{o.regions.slice(0, 8).map((r) => <li key={`${r.country}${r.regionCode}`} className="flex justify-between"><span>{r.region || r.regionCode || '—'} ({r.country})</span><span>{num(r.n)}</span></li>)}</ul>
              )}
              {o.unknownLocation > 0 && <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>{num(o.unknownLocation)} sem localização disponível.</p>}
            </div>
          </div>
        </>)}
      </SectionState>

      <div className="rounded-xl p-4" style={panel}>
        <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
          <h3 className="font-bold text-sm" style={{ color: 'var(--accent)' }}>Instalações</h3>
          <div className="flex gap-2 flex-wrap">
            <select style={field} className="rounded-lg px-2 text-sm" value={filter.platform} onChange={(e) => setFilter({ ...filter, platform: e.target.value })} aria-label="Plataforma">
              {[['all', 'Todas as plataformas'], ...Object.entries(PLAT_PT)].map(([v, l]) => <option key={v} value={v} style={{ color: '#111' }}>{l}</option>)}
            </select>
            <select style={field} className="rounded-lg px-2 text-sm" value={filter.region} onChange={(e) => setFilter({ ...filter, region: e.target.value })} aria-label="Região">
              {regions.map(([v, l]) => <option key={v} value={v} style={{ color: '#111' }}>{l}</option>)}
            </select>
            <select style={field} className="rounded-lg px-2 text-sm" value={filter.activeDays} onChange={(e) => setFilter({ ...filter, activeDays: Number(e.target.value) })} aria-label="Atividade">
              {[[0, 'Qualquer atividade'], [7, 'Ativas em 7 dias'], [30, 'Ativas em 30 dias']].map(([v, l]) => <option key={v} value={v} style={{ color: '#111' }}>{l}</option>)}
            </select>
          </div>
        </div>
        <SectionState sec={inst}>
          {inst.data && (inst.data.length === 0 ? <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Nenhuma instalação com estes filtros.</p> : (
            <div className="overflow-x-auto"><table className="w-full text-sm" data-testid="pwa-table">
              <thead><tr style={{ color: 'var(--text-muted)' }} className="text-left text-xs"><th className="py-1 pr-3">Instalação</th><th className="pr-3">Plataforma</th><th className="pr-3">Localização</th><th className="pr-3">Contas</th><th className="pr-3">Push</th><th className="pr-3">Última atividade</th></tr></thead>
              <tbody>{inst.data.map((i) => (
                <tr key={i.installId + i.firstSeen} style={{ borderTop: '1px solid var(--panel-border)' }}>
                  <td className="py-1.5 pr-3">{i.installId}<br /><span className="text-xs" style={{ color: 'var(--text-muted)' }}>{i.source === 'appinstalled' ? 'evento de instalação' : 'aberto instalado'} · {fmtDate(i.firstSeen)}</span></td>
                  <td className="pr-3">{PLAT_PT[i.platform]}</td><td className="pr-3">{i.location || 'Localização indisponível'}</td>
                  <td className="pr-3">{i.accounts.join(', ') || '—'}</td><td className="pr-3">{i.push ? 'Ativo' : '—'}</td><td className="pr-3">{fmtDate(i.lastSeen)}</td>
                </tr>))}</tbody>
            </table></div>
          ))}
        </SectionState>
      </div>

      {canSend && (
        <div className="rounded-xl p-4" style={panel} data-testid="campaign-form">
          <h3 className="font-bold text-sm mb-3" style={{ color: 'var(--accent)' }}>Nova campanha</h3>
          <div className="grid lg:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="block text-sm">Título <span className="text-xs" style={{ color: 'var(--text-muted)' }}>({form.title.length}/60)</span>
                <input className="w-full rounded-lg px-3 mt-1" style={field} maxLength={60} value={form.title} onChange={(e) => set({ title: e.target.value })} data-testid="camp-title" /></label>
              <label className="block text-sm">Mensagem <span className="text-xs" style={{ color: 'var(--text-muted)' }}>({form.body.length}/180)</span>
                <textarea rows={3} className="w-full rounded-lg px-3 py-2 mt-1" style={field} maxLength={180} value={form.body} onChange={(e) => set({ body: e.target.value })} data-testid="camp-body" /></label>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-sm">Abre em<select className="w-full rounded-lg px-2 mt-1" style={field} value={form.route} onChange={(e) => set({ route: e.target.value })}>{o && Object.entries(o.routes).map(([k, l]) => <option key={k} value={k} style={{ color: '#111' }}>{l}</option>)}</select></label>
                <label className="text-sm">Canal<select className="w-full rounded-lg px-2 mt-1" style={field} value={form.channels} onChange={(e) => set({ channels: e.target.value })}>{Object.entries(CHANNEL_PT).map(([k, l]) => <option key={k} value={k} style={{ color: '#111' }}>{l}</option>)}</select></label>
                <label className="text-sm">Tipo<select className="w-full rounded-lg px-2 mt-1" style={field} value={form.kind} onChange={(e) => set({ kind: e.target.value })}><option value="promo" style={{ color: '#111' }}>Promoção (só quem aceitou)</option><option value="service" style={{ color: '#111' }}>Aviso de serviço</option></select></label>
                <label className="text-sm">Plataforma<select className="w-full rounded-lg px-2 mt-1" style={field} value={form.segment.platform} onChange={(e) => setSeg({ platform: e.target.value })}>{[['all', 'Todas'], ...Object.entries(PLAT_PT)].map(([v, l]) => <option key={v} value={v} style={{ color: '#111' }}>{l}</option>)}</select></label>
                <label className="text-sm">Região<select className="w-full rounded-lg px-2 mt-1" style={field} value={form.segment.region} onChange={(e) => setSeg({ region: e.target.value })}>{regions.map(([v, l]) => <option key={v} value={v} style={{ color: '#111' }}>{l}</option>)}</select></label>
                <label className="text-sm">Atividade<select className="w-full rounded-lg px-2 mt-1" style={field} value={form.segment.activeDays} onChange={(e) => setSeg({ activeDays: Number(e.target.value) })}>{[[0, 'Todos'], [7, 'Ativos em 7 dias'], [30, 'Ativos em 30 dias']].map(([v, l]) => <option key={v} value={v} style={{ color: '#111' }}>{l}</option>)}</select></label>
              </div>
            </div>
            <div>
              <div className="text-xs mb-1" style={{ color: 'var(--text-muted)' }}>Prévia da notificação</div>
              <div className="rounded-2xl p-3 flex gap-3 mb-3" style={{ background: 'rgba(240,240,245,0.95)', color: '#111' }} data-testid="camp-preview">
                <img src="/icons/icon-192.png" alt="" width="40" height="40" className="rounded-lg shrink-0" />
                <div className="min-w-0"><div className="text-xs" style={{ color: '#555' }}>Submundo Poker · agora</div><b className="text-sm block truncate">{form.title || 'Título'}</b><div className="text-sm">{form.body || 'Mensagem'}</div></div>
              </div>
              <div className="flex gap-2 flex-wrap mb-2">
                <button className="px-3 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 40 }} onClick={test} data-testid="camp-test">Enviar teste para mim</button>
                <button className="px-3 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 40 }} onClick={estimate} data-testid="camp-estimate">Calcular público</button>
              </div>
              {est && (
                <div className="rounded-lg p-3 text-sm mb-2" style={{ border: '1px solid var(--panel-border)' }} data-testid="camp-audience">
                  {form.channels !== 'push' && <div>Caixa de mensagens: <b>{num(est.users)}</b> conta(s)</div>}
                  {form.channels !== 'inbox' && <div>Notificação push: <b>{num(est.subs)}</b> aparelho(s) com permissão</div>}
                  {!confirming
                    ? <button className="mt-2 px-4 rounded-lg text-sm" style={{ ...btn('primary'), minHeight: 40 }} disabled={!est.users && !est.subs} onClick={() => setConfirming(true)}>Revisar e enviar</button>
                    : (<div className="mt-2"><p className="text-xs mb-2" style={{ color: '#e6b84a' }}>Confirma o envio de “{form.title}” para este público? Não dá para desfazer as mensagens já entregues.</p>
                      <div className="flex gap-2"><button className="px-4 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 40 }} onClick={() => setConfirming(false)}>Voltar</button>
                        <button className="px-4 rounded-lg text-sm" style={{ ...btn('primary'), minHeight: 40 }} onClick={send} data-testid="camp-send">Confirmar envio</button></div></div>)}
                </div>
              )}
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>“Aceito” = o serviço de push recebeu. “Exibida” = o app confirmou na tela. Algumas confirmações não voltam (aparelho desligado, economia de bateria).</p>
            </div>
          </div>
        </div>
      )}

      <div className="rounded-xl p-4" style={panel}>
        <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Campanhas</h3>
        <SectionState sec={camps}>
          {camps.data && (camps.data.length === 0 ? <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Nenhuma campanha ainda.</p> : (
            <div className="overflow-x-auto"><table className="w-full text-sm" data-testid="camp-table">
              <thead><tr className="text-left text-xs" style={{ color: 'var(--text-muted)' }}><th className="py-1 pr-3">Campanha</th><th className="pr-3">Público</th><th className="pr-3">Caixa</th><th className="pr-3">Push</th><th className="pr-3">Situação</th></tr></thead>
              <tbody>{camps.data.map((c) => (
                <tr key={c.id} style={{ borderTop: '1px solid var(--panel-border)' }} className="align-top">
                  <td className="py-1.5 pr-3"><b>{c.title}</b>{c.test && <span className="text-xs" style={{ color: '#e6b84a' }}> · teste</span>}<br /><span className="text-xs" style={{ color: 'var(--text-muted)' }}>{fmtDate(c.createdAt)} · {c.createdBy} · {CHANNEL_PT[c.channels]} · abre {c.routeLabel}</span></td>
                  <td className="pr-3 text-xs">{c.kind === 'promo' ? 'Promoção' : 'Serviço'}<br />{c.segment.platform === 'all' ? 'todas plataformas' : PLAT_PT[c.segment.platform]}{c.segment.region !== 'all' ? ` · ${c.segment.region}` : ''}{c.segment.activeDays ? ` · ativos ${c.segment.activeDays}d` : ''}</td>
                  <td className="pr-3 text-xs">{c.inbox.total ? <>{num(c.inbox.total)} enviadas<br />{num(c.inbox.read)} lidas · {num(c.inbox.clicked)} abertas</> : '—'}</td>
                  <td className="pr-3 text-xs">{c.push.total ? <>{num(c.push.accepted)} aceitas · {num(c.push.failed + c.push.invalid)} falhas{c.push.pending ? ` · ${num(c.push.pending)} na fila` : ''}<br />{num(c.push.displayed)} exibidas · {num(c.push.clicked)} cliques</> : '—'}</td>
                  <td className="pr-3 text-xs">{CAMP_STATUS[c.status] || c.status}{c.status === 'sending' && canSend && <><br /><button className="underline" onClick={() => cancel(c)}>Cancelar</button></>}</td>
                </tr>))}</tbody>
            </table></div>
          ))}
        </SectionState>
      </div>
    </div>
  );
}
