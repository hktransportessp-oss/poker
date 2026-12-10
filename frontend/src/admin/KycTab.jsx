import React, { useState, useEffect, useCallback, useRef } from 'react';
import { LedgerList } from '../components/LedgerModal.jsx';
import { ERRORS, api, panel, input, btn, fmtDate, STATUS, VERIF, VerifBadge, IdentityLine, Badge, HINTS, useSection, SectionState, fmtTime, botLine, SummaryBar, parseReais, brl, centsToInput, num, WALLET_PT, FIELD_PT, fmtChange, ACTION_LABEL, auditText } from './shared.jsx';

/** Cadastros: documento (frente e verso) e selfie para aprovar ou recusar com motivo. As imagens só abrem quando você pede. */
const DOC_PT = { doc_front: 'Frente', doc_back: 'Verso', selfie: 'Selfie' };
export function KycTab({ run }) {
  const [status, setStatus] = useState('submitted');
  const sec = useSection('kyc-queue', (r) => r, 20000, true, { status });
  const [imgs, setImgs] = useState({});
  const [reason, setReason] = useState({});
  const d = sec.data;
  const show = (doc) => run(async () => { const r = await api('kyc-document', { id: doc.id }); setImgs((m) => ({ ...m, [doc.id]: `data:${r.mime};base64,${r.data}` })); });
  const decide = (u, decision) => run(async () => {
    await api('kyc-review', { userId: u.userId, decision, reason: reason[u.userId] || '' });
    setImgs({}); sec.reload();
  }, decision === 'approved' ? `Cadastro de ${u.username} aprovado.` : `Cadastro de ${u.username} recusado.`);
  const row = (label, value, ok) => <div className="flex justify-between gap-3 text-sm py-0.5"><span style={{ color: 'var(--text-muted)' }}>{label}</span><span className="text-right">{value || '—'}{ok !== undefined && <b style={{ color: ok ? '#5fd08a' : '#e6b84a' }}> {ok ? '✓' : '·'}</b>}</span></div>;
  return (
    <SectionState sec={sec}>
      {d && (
        <div className="space-y-3">
          <div className="flex gap-2 flex-wrap">
            {[['submitted', 'Aguardando você'], ['approved', 'Aprovados'], ['rejected', 'Recusados']].map(([k, l]) => (
              <button key={k} className="px-3 rounded-lg text-sm" style={{ ...btn(status === k ? 'primary' : 'ghost'), minHeight: 40 }} onClick={() => setStatus(k)}>{l}</button>
            ))}
          </div>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Confira se o rosto da selfie é o mesmo do documento, se nome e nascimento batem com o cadastro e se o documento é legível e válido. Cada imagem aberta fica registrada na auditoria. Se o CPF ainda não foi conferido automaticamente, aprovar confirma nome, CPF e nascimento pelo documento.</p>
          {d.users.length === 0 && <p className="text-sm" style={{ color: 'var(--text-muted)' }} data-testid="kyc-empty">Nenhum cadastro aqui.</p>}
          {d.users.map((u) => (
            <div key={u.userId} className="rounded-xl p-4" style={panel} data-testid="kyc-row">
              <div className="flex justify-between gap-2 mb-2 flex-wrap"><b>{u.username}</b><span className="text-xs" style={{ color: 'var(--text-muted)' }}>enviado em {u.submittedAt ? fmtDate(u.submittedAt) : '—'}</span></div>
              <div className="grid sm:grid-cols-2 gap-x-6 mb-3">
                <div>
                  {row('Nome', u.fullName)}{row('CPF', u.cpf, u.verification === 'verified')}{row('Nascimento', u.birthDate ? u.birthDate.split('-').reverse().join('/') : null)}
                  {row('Profissão', u.occupation)}
                </div>
                <div>
                  {row('E-mail', u.email, u.emailOk)}{row('Celular', u.phone, u.phoneOk)}{row('Endereço', u.address)}
                  {row('PEP', u.pep === null ? null : u.pep ? `Sim — ${u.pepDetail}` : 'Não')}
                </div>
              </div>
              {u.pep && <p className="text-xs mb-2" style={{ color: '#e6b84a' }}>Pessoa politicamente exposta: redobre a atenção e guarde o motivo da decisão.</p>}
              <div className="grid grid-cols-3 gap-2 mb-3">
                {u.docs.map((doc) => (
                  <div key={doc.id} className="rounded-lg p-2 text-center" style={{ border: '1px solid var(--panel-border)' }}>
                    <div className="text-xs mb-1">{DOC_PT[doc.kind]}{doc.docType ? ` · ${doc.docType.toUpperCase()}` : ''}</div>
                    {imgs[doc.id]
                      ? <a href={imgs[doc.id]} target="_blank" rel="noreferrer"><img src={imgs[doc.id]} alt={`${DOC_PT[doc.kind]} de ${u.username}`} className="w-full rounded" style={{ maxHeight: 220, objectFit: 'contain' }} /></a>
                      : <button className="px-3 rounded-lg text-xs w-full" style={{ ...btn('ghost'), minHeight: 36 }} onClick={() => show(doc)}>Ver imagem</button>}
                  </div>
                ))}
              </div>
              {u.status === 'submitted' ? (<>
                <input className="w-full rounded-lg px-3 mb-2" style={{ minHeight: 40, background: 'rgba(255,255,255,0.06)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' }}
                  placeholder="Motivo da recusa (o jogador vê)" value={reason[u.userId] || ''} onChange={(e) => setReason({ ...reason, [u.userId]: e.target.value })} aria-label={`Motivo da recusa para ${u.username}`} />
                <div className="flex gap-2">
                  <button className="px-4 rounded-lg text-sm" style={{ ...btn('primary'), minHeight: 40 }} onClick={() => decide(u, 'approved')} data-testid="kyc-approve">Aprovar</button>
                  <button className="px-4 rounded-lg text-sm" style={{ ...btn('danger'), minHeight: 40 }} disabled={(reason[u.userId] || '').trim().length < 3} onClick={() => decide(u, 'rejected')}>Recusar</button>
                </div>
              </>) : <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{u.status === 'approved' ? 'Aprovado' : `Recusado: ${u.reason}`} por {u.reviewedBy} em {u.reviewedAt ? fmtDate(u.reviewedAt) : '—'}</p>}
            </div>
          ))}
        </div>
      )}
    </SectionState>
  );
}
