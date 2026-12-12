import React, { useEffect, useState } from 'react';
import { API_BASE } from '../constants.js';
import { REG_ERRORS } from './registrationErrors.js';

const post = async (path, body = {}) => {
  const r = await fetch(`${API_BASE}/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: localStorage.getItem('pokerToken'), ...body }) });
  return r.json().catch(() => ({ error: 'network' }));
};
const shell = { background: 'linear-gradient(var(--panel-bg), var(--panel-bg)), var(--bg-solid, #0b0d10)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' };
const box = { background: 'rgba(255,255,255,0.04)', border: '1px solid var(--panel-border)' };
const field = { minHeight: 44, background: 'rgba(255,255,255,0.06)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' };
const primary = { minHeight: 44, background: 'var(--button-primary)', color: '#10131c', fontWeight: 700, borderRadius: 10, padding: '0 14px' };
const ghost = { minHeight: 44, border: '1px solid var(--panel-border)', borderRadius: 10, padding: '0 14px' };
const UFS = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];
const ERR = {
  ...REG_ERRORS, wrong_code: 'Código errado.', code_expired: 'O código venceu. Peça outro.', no_code: 'Peça um código primeiro.',
  too_many_attempts: 'Muitas tentativas. Peça um novo código.', wait: 'Aguarde um minuto para pedir outro código.', too_many_codes: 'Limite de códigos de hoje atingido. Tente amanhã.',
  messaging_off: 'O envio de códigos ainda não está ligado. Fale com a casa.', messaging_failed: 'Não conseguimos enviar agora. Tente de novo em instantes.',
  invalid_image: 'Envie uma foto em JPG, PNG ou WEBP.', image_too_small: 'A foto ficou pequena demais. Tire outra mais próxima.', image_too_large: 'A foto passou de 5 MB.',
  two_factor_email_locked: 'Com a verificação em duas etapas ligada, desligue-a antes de trocar o e-mail.',
  email_not_confirmed: 'Confirme seu e-mail acima antes de ligar a verificação.', email_unavailable: 'O envio de e-mails ainda não está ligado no servidor. Fale com a casa.',
  email_failed: 'Não conseguimos mandar o e-mail agora. Tente de novo em instantes.', email_quota: 'O limite de e-mails do dia acabou. Tente amanhã.',
  already_enabled: 'A verificação já está ligada.', already_disabled: 'A verificação já está desligada.',
  missing_document: 'Falta enviar uma das fotos.', under_review: 'Seus documentos estão em análise.', already_verified: 'Já confirmado.',
};
const errText = (r) => ERR[r?.error] || 'Não foi possível concluir. Tente de novo.';
const STATE = { on: ['Ligada', '#5fd08a'], off: ['Desligada', 'var(--text-muted)'], done: ['Concluído', '#5fd08a'], waiting: ['Em andamento', '#e6b84a'], todo: ['Falta fazer', 'var(--text-muted)'], problem: ['Precisa corrigir', '#ff8a8a'] };

/** Reduz a foto no aparelho (até 1600 px, JPEG) antes de enviar: mais rápido no 4G e dentro do limite do servidor. */
function shrink(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => reject(new Error('invalid_image'));
    img.src = URL.createObjectURL(file);
  });
}

function Section({ title, state, children, testid }) {
  const [label, color] = STATE[state] || STATE.todo;
  return (
    <section className="rounded-xl p-3 mb-3" style={box} data-testid={testid}>
      <div className="flex items-center justify-between gap-2 mb-2">
        <h3 className="font-semibold text-sm">{title}</h3>
        <span className="text-xs font-semibold" style={{ color }}>{label}</span>
      </div>
      {children}
    </section>
  );
}

/** Verificação em duas etapas por e-mail: ligar e desligar com um código mandado ao e-mail confirmado. */
function TwoFactorBox({ onChange }) {
  const [st, setSt] = useState(null);
  const [step, setStep] = useState(null); // { purpose, to, devCode }
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => post('account/2fa/status').then((d) => { if (!d.error) { setSt(d); onChange?.(d.enabled); } });
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!st) return <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Carregando…</p>;
  const start = async (purpose) => {
    setBusy(true); setMsg('');
    const r = await post('account/2fa/start', { purpose });
    setBusy(false);
    if (r.error) return setMsg(r.error === 'wait' ? ERR.wait : errText(r));
    setStep({ purpose, to: r.to, devCode: r.devCode }); setCode('');
  };
  const confirm = async () => {
    setBusy(true); setMsg('');
    const r = await post('account/2fa/confirm', { purpose: step.purpose, code });
    setBusy(false);
    if (r.error) return setMsg(r.error === 'wrong_code' && r.attemptsLeft ? `Código errado. Restam ${r.attemptsLeft}.` : errText(r));
    setStep(null); setCode('');
    if (!r.enabled) try { Object.keys(localStorage).filter((k) => k.startsWith('submundoTrust:')).forEach((k) => localStorage.removeItem(k)); } catch { /* sem armazenamento */ }
    setMsg(r.enabled ? 'Ligada. Nos próximos logins vamos pedir o código do e-mail.' : 'Desligada. O login volta a pedir só a senha.');
    load();
  };
  const forget = async () => { await post('account/2fa/forget-devices'); setMsg('Pronto: todos os aparelhos vão pedir o código no próximo login.'); load(); };
  return (
    <div data-testid="acc-2fa">
      <p className="text-sm mb-2" style={{ color: 'var(--text-muted)' }}>
        {st.enabled
          ? `Depois da senha, pedimos um código mandado para ${st.email}. Aparelhos lembrados: ${st.trustedDevices}.`
          : 'Depois da senha, o login pede um código de 6 dígitos mandado para o seu e-mail. Assim, só a senha não basta para entrar na sua conta.'}
      </p>
      {!st.enabled && !st.emailConfirmed && <p className="text-xs mb-2" style={{ color: '#e6b84a' }}>Confirme seu e-mail acima para poder ligar.</p>}
      {!st.available && <p className="text-xs mb-2" style={{ color: '#e6b84a' }}>O envio de e-mails ainda não está ligado no servidor.</p>}
      {step ? (<>
        <p className="text-sm mb-2">Mandamos um código para <b>{step.to}</b>.{step.devCode ? ` (teste local: ${step.devCode})` : ''}</p>
        <div className="flex gap-2">
          <input className="flex-1 rounded-lg px-3 text-center text-lg tracking-[0.3em]" style={field} inputMode="numeric" autoComplete="one-time-code" maxLength={6}
            value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} aria-label="Código do e-mail" data-testid="acc-2fa-code" />
          <button style={primary} disabled={busy || code.length !== 6} onClick={confirm} data-testid="acc-2fa-confirm">{step.purpose === 'enable' ? 'Ligar' : 'Desligar'}</button>
        </div>
        <button className="text-xs underline mt-2" style={{ color: 'var(--text-muted)', minHeight: 36 }} onClick={() => { setStep(null); setMsg(''); }}>Cancelar</button>
      </>) : st.enabled ? (
        <div className="flex gap-2 flex-wrap">
          <button style={ghost} className="flex-1" disabled={busy} onClick={() => start('disable')} data-testid="acc-2fa-disable">Desligar</button>
          {st.trustedDevices > 0 && <button style={ghost} className="flex-1" onClick={forget} data-testid="acc-2fa-forget">Esquecer aparelhos</button>}
        </div>
      ) : (
        <button style={primary} className="w-full" disabled={busy || !st.emailConfirmed || !st.available} onClick={() => start('enable')} data-testid="acc-2fa-enable">Ligar verificação por e-mail</button>
      )}
      {msg && <p className="text-sm mt-2" role="status" style={{ color: 'var(--accent)' }}>{msg}</p>}
    </div>
  );
}

function CodeBox({ channel, current, state, devCodes, reload }) {
  const [value, setValue] = useState('');
  const [editing, setEditing] = useState(!current);
  const [sent, setSent] = useState(null);
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  const isEmail = channel === 'email';
  const save = async () => {
    const r = await post('account/contact', isEmail ? { email: value } : { phone: value });
    if (r.error) { setMsg(errText(r)); return; }
    setEditing(false); setMsg(''); setValue(''); await reload();
  };
  const send = async () => {
    const r = await post('account/send-code', { channel });
    if (r.error) { setMsg(errText(r)); return; }
    setSent(r); setMsg(`Código enviado para ${r.to}.${r.devCode ? ` (teste: ${r.devCode})` : ''}`);
  };
  const confirm = async () => {
    const r = await post('account/confirm-code', { channel, code });
    if (r.error) { setMsg(errText(r) + (r.attemptsLeft !== undefined ? ` Restam ${r.attemptsLeft} tentativas.` : '')); return; }
    setMsg(''); setSent(null); setCode(''); await reload();
  };
  if (editing) return (
    <div>
      <div className="flex gap-2">
        <input className="flex-1 rounded-lg px-3" style={field} value={value} onChange={(e) => setValue(e.target.value)} aria-label={isEmail ? 'Novo e-mail' : 'Novo celular com DDD'}
          type={isEmail ? 'email' : 'tel'} inputMode={isEmail ? 'email' : 'numeric'} placeholder={isEmail ? 'seu@email.com' : '(11) 98765-4321'} data-testid={`acc-${channel}-input`} />
        <button style={primary} onClick={save} disabled={!value.trim()}>Salvar</button>
      </div>
      {current && <button className="text-xs underline mt-1" onClick={() => setEditing(false)}>Cancelar</button>}
      {msg && <p className="text-xs mt-1" style={{ color: '#ff8a8a' }} role="alert">{msg}</p>}
    </div>
  );
  return (
    <div>
      <div className="flex items-center justify-between gap-2 text-sm">
        <span>{current}</span>
        <button className="text-xs underline" style={{ minHeight: 32 }} onClick={() => setEditing(true)}>Trocar</button>
      </div>
      {state !== 'done' && (
        <div className="mt-2">
          {!sent ? <button style={primary} className="w-full" onClick={send} data-testid={`acc-${channel}-send`}>Enviar código</button> : (
            <div className="flex gap-2">
              <input className="flex-1 rounded-lg px-3 tracking-[0.3em]" style={field} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                inputMode="numeric" autoComplete="one-time-code" placeholder="000000" aria-label="Código de 6 dígitos" data-testid={`acc-${channel}-code`} />
              <button style={primary} onClick={confirm} disabled={code.length !== 6} data-testid={`acc-${channel}-confirm`}>Confirmar</button>
            </div>
          )}
          {sent && <button className="text-xs underline mt-1" onClick={send}>Reenviar código</button>}
        </div>
      )}
      {msg && <p className="text-xs mt-1" style={{ color: sent && !msg.startsWith('Código errado') ? 'var(--text-muted)' : '#ff8a8a' }} role="status">{msg}</p>}
      {devCodes && state !== 'done' && !sent && <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>Ambiente de teste: o código aparece na tela.</p>}
    </div>
  );
}

export default function AccountModal({ onClose }) {
  const [s, setS] = useState(null);
  const [twoFaOn, setTwoFaOn] = useState(false);
  const [msg, setMsg] = useState('');
  const [idf, setIdf] = useState({ fullName: '', cpf: '', birthDate: '' });
  const [addr, setAddr] = useState(null);
  const [decl, setDecl] = useState({ adult: false, terms: false, privacy: false, responsible: false, pep: null, pepDetail: '', marketing: false });
  const [docType, setDocType] = useState('cnh');
  const [up, setUp] = useState({});
  const [busy, setBusy] = useState(false);

  const reload = async () => { const r = await post('account/status'); setS(r); if (r && !r.error && !addr) setAddr(r.address || { cep: '', street: '', number: '', complement: '', district: '', city: '', uf: '' }); };
  useEffect(() => { reload(); }, []);
  if (!s) return null;

  const saveIdentity = async () => {
    setBusy(true); const r = await post('account/identity', idf); setBusy(false);
    setMsg(r.error ? errText(r) : r.verification === 'verified' ? 'Dados conferidos.' : 'Dados enviados. A conferência pode levar alguns minutos.');
    reload();
  };
  const saveProfile = async () => {
    setBusy(true); const r = await post('account/profile', { address: addr, declarations: decl }); setBusy(false);
    setMsg(r.error ? errText(r) : 'Endereço e declarações salvos.');
    reload();
  };
  const pick = (kind) => async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUp((u) => ({ ...u, [kind]: 'Enviando…' }));
    try {
      const data = await shrink(file);
      const r = await post('account/documents/upload', { kind, docType, data });
      setUp((u) => ({ ...u, [kind]: r.error ? errText(r) : 'Enviada ✓' }));
    } catch { setUp((u) => ({ ...u, [kind]: ERR.invalid_image })); }
  };
  const submitDocs = async () => {
    const r = await post('account/documents/submit');
    setMsg(r.error ? errText(r) : 'Documentos enviados para análise. Avisamos aqui quando terminar.');
    reload();
  };
  const st = s.steps;
  const needsProfile = st.address !== 'done' || st.terms !== 'done';

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3" style={{ background: 'rgba(0,0,0,0.7)' }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Meu cadastro" data-testid="account-modal" className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl p-4" style={shell} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-1">
          <h2 className="font-semibold text-lg">Meu cadastro</h2>
          <button onClick={onClose} className="px-3 rounded-lg" style={{ minHeight: 44, minWidth: 44 }} aria-label="Fechar">✕</button>
        </div>
        <p className="text-sm mb-3" style={{ color: s.complete ? '#5fd08a' : 'var(--text-muted)' }} role="status" data-testid="account-summary">
          {s.complete ? 'Cadastro completo. Você pode usar fichas compradas e sacar.' : s.moneyGate ? 'Complete as etapas abaixo para comprar fichas, jogar nas mesas pagas e sacar.' : 'Mantenha seus dados em dia.'}
        </p>
        {msg && <p className="text-sm mb-3" role="status" style={{ color: 'var(--accent)' }}>{msg}</p>}

        <Section title="Dados pessoais" state={st.identity} testid="acc-identity">
          {s.identity && st.identity !== 'problem' ? (
            <p className="text-sm">{s.identity.fullName} · CPF {s.identity.cpf}<br /><span className="text-xs" style={{ color: 'var(--text-muted)' }}>{st.identity === 'done' ? 'Conferido na Receita Federal.' : 'Conferência na Receita Federal em andamento.'}</span></p>
          ) : (<>
            {st.identity === 'problem' && <p className="text-xs mb-2" style={{ color: '#ff8a8a' }}>Os dados não conferem com a Receita Federal. Corrija como está no documento.</p>}
            <input className="w-full rounded-lg px-3 mb-2" style={field} placeholder="Nome completo" value={idf.fullName} onChange={(e) => setIdf({ ...idf, fullName: e.target.value })} aria-label="Nome completo" autoComplete="name" />
            <input className="w-full rounded-lg px-3 mb-2" style={field} placeholder="CPF" inputMode="numeric" value={idf.cpf} onChange={(e) => setIdf({ ...idf, cpf: e.target.value })} aria-label="CPF" />
            <label className="text-xs block mb-1" htmlFor="acc-birth">Data de nascimento</label>
            <input id="acc-birth" type="date" className="w-full rounded-lg px-3 mb-2" style={field} value={idf.birthDate} onChange={(e) => setIdf({ ...idf, birthDate: e.target.value })} />
            <button style={primary} className="w-full" disabled={busy} onClick={saveIdentity}>Enviar dados</button>
          </>)}
        </Section>

        <Section title="E-mail" state={st.email} testid="acc-email"><CodeBox channel="email" current={s.email} state={st.email} devCodes={s.devCodes} reload={reload} /></Section>
        <Section title="Verificação em duas etapas" state={twoFaOn ? 'on' : 'off'} testid="acc-2fa-section"><TwoFactorBox key={st.email} onChange={setTwoFaOn} /></Section>
        <Section title="Celular" state={st.phone} testid="acc-phone"><CodeBox channel="phone" current={s.phone} state={st.phone} devCodes={s.devCodes} reload={reload} /></Section>

        <Section title="Endereço e declarações" state={needsProfile ? 'todo' : 'done'} testid="acc-profile">
          {!needsProfile ? (
            <p className="text-sm">{s.address.street}, {s.address.number}{s.address.complement ? ` (${s.address.complement})` : ''} · {s.address.district} · {s.address.city}/{s.address.uf}</p>
          ) : addr && (<>
            <div className="grid grid-cols-2 gap-2 mb-2">
              {[['cep', 'CEP'], ['number', 'Número'], ['street', 'Rua'], ['complement', 'Complemento'], ['district', 'Bairro'], ['city', 'Cidade']].map(([k, l]) => (
                <input key={k} className={`rounded-lg px-3 ${k === 'street' ? 'col-span-2' : ''}`} style={field} placeholder={l} aria-label={l} value={addr[k] || ''} onChange={(e) => setAddr({ ...addr, [k]: e.target.value })} />
              ))}
              <select className="rounded-lg px-2" style={field} value={addr.uf} onChange={(e) => setAddr({ ...addr, uf: e.target.value })} aria-label="Estado">
                <option value="" style={{ color: '#111' }}>UF</option>{UFS.map((u) => <option key={u} style={{ color: '#111' }}>{u}</option>)}
              </select>
            </div>
            <p className="text-sm mb-1">Você é pessoa politicamente exposta (PEP)?</p>
            <div className="flex gap-2 mb-2">
              {[[false, 'Não'], [true, 'Sim']].map(([v, l]) => <button key={l} style={{ ...ghost, flex: 1, background: decl.pep === v ? 'var(--button-primary)' : 'transparent', color: decl.pep === v ? '#10131c' : 'var(--text-primary)' }} aria-pressed={decl.pep === v} onClick={() => setDecl({ ...decl, pep: v })}>{l}</button>)}
            </div>
            {decl.pep && <input className="w-full rounded-lg px-3 mb-2" style={field} placeholder="Cargo ou relação" value={decl.pepDetail} onChange={(e) => setDecl({ ...decl, pepDetail: e.target.value })} aria-label="Cargo ou relação" />}
            {[['adult', 'Tenho 18 anos ou mais.'], ['terms', 'Aceito os Termos de Uso.'], ['privacy', 'Aceito a Política de Privacidade.'], ['responsible', 'Li as regras de jogo responsável.'], ['marketing', 'Quero receber promoções (opcional).']].map(([k, l]) => (
              <label key={k} className="flex items-center gap-3 text-sm" style={{ minHeight: 40 }}><input type="checkbox" className="w-5 h-5" checked={decl[k]} onChange={(e) => setDecl({ ...decl, [k]: e.target.checked })} />{l}</label>
            ))}
            <button style={primary} className="w-full mt-2" disabled={busy} onClick={saveProfile}>Salvar</button>
          </>)}
        </Section>

        <Section title="Documento com selfie" state={st.documents} testid="acc-docs">
          {st.documents === 'done' && <p className="text-sm">Documentos aprovados.</p>}
          {st.documents === 'waiting' && <p className="text-sm">Em análise pela casa. Costuma levar até 1 dia útil.</p>}
          {(st.documents === 'todo' || st.documents === 'problem') && (<>
            {st.documents === 'problem' && <p className="text-xs mb-2" style={{ color: '#ff8a8a' }}>Recusado: {s.kyc.reason}. Envie as três fotos de novo.</p>}
            <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>Fotos nítidas, sem reflexo, com o documento inteiro. Na selfie, segure o documento perto do rosto.</p>
            <label className="text-sm block mb-1" htmlFor="acc-doctype">Documento</label>
            <select id="acc-doctype" className="w-full rounded-lg px-2 mb-2" style={field} value={docType} onChange={(e) => setDocType(e.target.value)}>
              {[['cnh', 'CNH'], ['rg', 'RG'], ['passaporte', 'Passaporte'], ['rne', 'RNE / CRNM']].map(([v, l]) => <option key={v} value={v} style={{ color: '#111' }}>{l}</option>)}
            </select>
            {[['doc_front', 'Frente do documento', 'environment'], ['doc_back', 'Verso do documento', 'environment'], ['selfie', 'Selfie segurando o documento', 'user']].map(([k, l, cap]) => (
              <label key={k} className="flex items-center justify-between gap-2 rounded-lg px-3 mb-2 cursor-pointer" style={{ ...field, display: 'flex' }}>
                <span className="text-sm">{l}</span>
                <span className="text-xs" style={{ color: up[k]?.includes('✓') ? '#5fd08a' : 'var(--text-muted)' }}>{up[k] || 'Tirar foto'}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" capture={cap} className="sr-only" onChange={pick(k)} data-testid={`acc-file-${k}`} />
              </label>
            ))}
            <button style={primary} className="w-full" onClick={submitDocs} data-testid="acc-docs-submit">Enviar para análise</button>
          </>)}
        </Section>
        <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Seus dados e fotos ficam protegidos e não aparecem para outros jogadores. Para pedir correção ou exclusão, use "Falar com a casa".</p>
      </div>
    </div>
  );
}
