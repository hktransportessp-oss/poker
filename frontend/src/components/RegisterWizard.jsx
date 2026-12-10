import React, { useState } from 'react';
import { API_BASE } from '../constants.js';
import { deviceId } from '../utils/device.js';
import LegalModal from './LegalModal.jsx';

// Cadastro completo, como nas casas profissionais: conta, dados pessoais, endereço e declarações.
// Depois de criar, o jogador confirma e-mail e celular e envia documento com selfie em "Meu cadastro".

export const REG_ERRORS = {
  invalid_username: 'Use 3 a 15 letras, números ou _.', username_taken: 'Esse nome de usuário já está em uso.',
  invalid_password: 'A senha deve ter entre 8 e 128 caracteres.', password_mismatch: 'As senhas não são iguais.',
  invalid_email: 'Confira o e-mail.', email_taken: 'Este e-mail já tem conta. Entre com ela ou use outro.',
  invalid_phone: 'Informe um celular com DDD, por exemplo (11) 98765-4321.', phone_taken: 'Este celular já tem conta.',
  invalid_full_name: 'Informe nome e sobrenome, como no documento.', invalid_cpf: 'CPF inválido. Confira os 11 dígitos.',
  cpf_taken: 'Este CPF já tem conta. Cada pessoa pode ter uma só.',
  invalid_birth_date: 'Data de nascimento inválida.', future_birth_date: 'A data não pode estar no futuro.',
  underage: 'É preciso ter 18 anos completos.',
  invalid_cep: 'CEP inválido.', invalid_street: 'Informe a rua.', invalid_number: 'Informe o número (ou S/N).',
  invalid_district: 'Informe o bairro.', invalid_city: 'Informe a cidade.', invalid_uf: 'Escolha o estado.',
  must_be_adult: 'Confirme que tem 18 anos ou mais.', terms_required: 'É preciso aceitar os Termos de Uso.',
  privacy_required: 'É preciso aceitar a Política de Privacidade.', responsible_required: 'Confirme que leu as regras de jogo responsável.',
  pep_required: 'Responda se você é pessoa politicamente exposta.', pep_detail_required: 'Informe o cargo ou a relação.',
};
const FIELD_OF = {
  invalid_username: 'username', username_taken: 'username', invalid_password: 'password', password_mismatch: 'password2',
  invalid_email: 'email', email_taken: 'email', invalid_phone: 'phone', phone_taken: 'phone',
  invalid_full_name: 'fullName', invalid_cpf: 'cpf', cpf_taken: 'cpf', invalid_birth_date: 'birthDate', future_birth_date: 'birthDate', underage: 'birthDate',
  invalid_cep: 'cep', invalid_street: 'street', invalid_number: 'number', invalid_district: 'district', invalid_city: 'city', invalid_uf: 'uf',
  must_be_adult: 'adult', terms_required: 'terms', privacy_required: 'privacy', responsible_required: 'responsible', pep_required: 'pep', pep_detail_required: 'pepDetail',
};
const STEP_OF = { username: 0, password: 0, password2: 0, email: 0, phone: 0, fullName: 1, cpf: 1, birthDate: 1,
  cep: 2, street: 2, number: 2, district: 2, city: 2, uf: 2, adult: 3, terms: 3, privacy: 3, responsible: 3, pep: 3, pepDetail: 3 };
const UFS = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];
const STEPS = ['Conta', 'Dados pessoais', 'Endereço', 'Declarações'];

const maskCpf = (v) => v.replace(/\D/g, '').slice(0, 11).replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
const maskPhone = (v) => { const d = v.replace(/\D/g, '').slice(0, 11); return d.length <= 2 ? d : d.length <= 7 ? `(${d.slice(0, 2)}) ${d.slice(2)}` : `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`; };
const maskCep = (v) => v.replace(/\D/g, '').slice(0, 8).replace(/(\d{5})(\d)/, '$1-$2');
const inputStyle = { background: 'rgba(255,255,255,0.06)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' };

function Field({ id, label, error, hint, children }) {
  return (
    <div className="mb-3">
      <label htmlFor={id} className="block text-sm mb-1" style={{ color: 'var(--text-primary)' }}>{label}</label>
      {children}
      {hint && !error && <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{hint}</p>}
      {error && <p id={`${id}-err`} className="text-xs mt-1" style={{ color: '#ff8a8a' }} role="alert">{error}</p>}
    </div>
  );
}

export default function RegisterWizard({ onDone }) {
  const [step, setStep] = useState(0);
  const [f, setF] = useState({ username: '', password: '', password2: '', email: '', phone: '', fullName: '', cpf: '', birthDate: '',
    cep: '', street: '', number: '', complement: '', district: '', city: '', uf: '', occupation: '',
    adult: false, terms: false, privacy: false, responsible: false, pep: null, pepDetail: '', marketing: false });
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const [general, setGeneral] = useState('');
  const [legal, setLegal] = useState(null);
  const set = (k) => (e) => { const v = e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e; setF((o) => ({ ...o, [k]: v })); setErrs((o) => ({ ...o, [k]: undefined })); };
  const input = (k, props = {}) => (
    <input id={`rw-${k}`} value={f[k]} onChange={set(k)} className="w-full px-4 py-3 rounded-xl outline-none" style={inputStyle}
      aria-invalid={!!errs[k]} aria-describedby={errs[k] ? `rw-${k}-err` : undefined} data-testid={`rw-${k}`} {...props} />
  );

  // Checagens rápidas no aparelho; o servidor confere tudo de novo.
  const localCheck = (s) => {
    const e = {};
    if (s === 0) {
      if (!/^[A-Za-z0-9_]{3,15}$/.test(f.username)) e.username = REG_ERRORS.invalid_username;
      if (f.password.length < 8) e.password = REG_ERRORS.invalid_password;
      if (f.password2 !== f.password) e.password2 = REG_ERRORS.password_mismatch;
      if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(f.email.trim())) e.email = REG_ERRORS.invalid_email;
      if (f.phone.replace(/\D/g, '').length !== 11) e.phone = REG_ERRORS.invalid_phone;
    } else if (s === 1) {
      if (f.fullName.trim().split(/\s+/).length < 2) e.fullName = REG_ERRORS.invalid_full_name;
      if (f.cpf.replace(/\D/g, '').length !== 11) e.cpf = REG_ERRORS.invalid_cpf;
      if (!f.birthDate) e.birthDate = REG_ERRORS.invalid_birth_date;
    } else if (s === 2) {
      if (f.cep.replace(/\D/g, '').length !== 8) e.cep = REG_ERRORS.invalid_cep;
      for (const k of ['street', 'number', 'district', 'city']) if (!f[k].trim()) e[k] = REG_ERRORS[`invalid_${k}`];
      if (!f.uf) e.uf = REG_ERRORS.invalid_uf;
    } else {
      for (const k of ['adult', 'terms', 'privacy', 'responsible']) if (!f[k]) e[k] = REG_ERRORS[{ adult: 'must_be_adult', terms: 'terms_required', privacy: 'privacy_required', responsible: 'responsible_required' }[k]];
      if (f.pep === null) e.pep = REG_ERRORS.pep_required;
      if (f.pep && f.pepDetail.trim().length < 3) e.pepDetail = REG_ERRORS.pep_detail_required;
    }
    setErrs(e);
    return Object.keys(e).length === 0;
  };

  const lookupCep = async (v) => {
    const d = v.replace(/\D/g, '');
    if (d.length !== 8) return;
    try {
      const r = await fetch(`https://viacep.com.br/ws/${d}/json/`, { signal: AbortSignal.timeout(4000) });
      const j = await r.json();
      if (j && !j.erro) setF((o) => ({ ...o, street: o.street || j.logradouro || '', district: o.district || j.bairro || '', city: j.localidade || o.city, uf: j.uf || o.uf }));
    } catch { /* sem preenchimento automático: o jogador digita */ }
  };

  const next = () => { if (localCheck(step)) setStep(step + 1); };
  const submit = async () => {
    if (!localCheck(3)) return;
    setBusy(true); setGeneral('');
    try {
      const res = await fetch(`${API_BASE}/api/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        username: f.username.trim(), password: f.password, device: deviceId(), email: f.email.trim(), phone: f.phone,
        fullName: f.fullName, cpf: f.cpf, birthDate: f.birthDate,
        address: { cep: f.cep, street: f.street, number: f.number, complement: f.complement, district: f.district, city: f.city, uf: f.uf },
        declarations: { adult: f.adult, terms: f.terms, privacy: f.privacy, responsible: f.responsible, pep: f.pep, pepDetail: f.pepDetail, marketing: f.marketing, occupation: f.occupation },
      }) });
      const d = await res.json().catch(() => ({}));
      if (d.error) {
        const field = FIELD_OF[d.error] || d.field;
        if (field && STEP_OF[field] !== undefined) { setErrs({ [field]: REG_ERRORS[d.error] || 'Confira este campo.' }); setStep(STEP_OF[field]); }
        else setGeneral(d.error === 'too_many_requests' ? 'Muitas tentativas. Aguarde um minuto.' : 'Não foi possível criar a conta agora. Tente de novo.');
        return;
      }
      const wait = d.approved ? '' : ' Depois que a casa aprovar, você poderá entrar.';
      onDone(`Conta criada!${wait} Ao entrar, abra "Meu cadastro" para confirmar e-mail e celular e enviar seu documento com selfie.`, f.username.trim());
    } catch { setGeneral('Sem conexão com o servidor. Tente de novo.'); }
    finally { setBusy(false); }
  };

  const check = (k, label) => (
    <label className="flex items-start gap-3 py-2 text-sm" style={{ minHeight: 44 }}>
      <input type="checkbox" checked={f[k]} onChange={set(k)} className="mt-1 w-5 h-5 shrink-0" data-testid={`rw-${k}`} aria-invalid={!!errs[k]} />
      <span>{label}{errs[k] && <span className="block text-xs mt-0.5" style={{ color: '#ff8a8a' }} role="alert">{errs[k]}</span>}</span>
    </label>
  );

  return (
    <div data-testid="register-wizard">
      {legal && <LegalModal page={legal} onClose={() => setLegal(null)} />}
      <ol className="flex gap-1 mb-4" aria-label="Etapas do cadastro">
        {STEPS.map((s, i) => (
          <li key={s} className="flex-1" aria-current={i === step ? 'step' : undefined}>
            <div style={{ height: 4, borderRadius: 2, background: i <= step ? 'var(--accent)' : 'rgba(255,255,255,0.12)' }} />
            <span className="block text-[11px] mt-1" style={{ color: i === step ? 'var(--text-primary)' : 'var(--text-muted)' }}>{s}</span>
          </li>
        ))}
      </ol>

      {step === 0 && (<>
        <Field id="rw-username" label="Nome de usuário" error={errs.username} hint="É o nome que aparece na mesa.">{input('username', { autoComplete: 'username', maxLength: 15 })}</Field>
        <Field id="rw-password" label="Senha" error={errs.password} hint="Mínimo de 8 caracteres.">{input('password', { type: 'password', autoComplete: 'new-password', maxLength: 128 })}</Field>
        <Field id="rw-password2" label="Repita a senha" error={errs.password2}>{input('password2', { type: 'password', autoComplete: 'new-password', maxLength: 128 })}</Field>
        <Field id="rw-email" label="E-mail" error={errs.email} hint="Você vai receber um código para confirmar.">{input('email', { type: 'email', autoComplete: 'email', inputMode: 'email', maxLength: 254 })}</Field>
        <Field id="rw-phone" label="Celular com DDD" error={errs.phone} hint="Você vai receber um código por SMS.">{input('phone', { type: 'tel', autoComplete: 'tel-national', inputMode: 'numeric', value: f.phone, onChange: (e) => set('phone')(maskPhone(e.target.value)), placeholder: '(11) 98765-4321' })}</Field>
      </>)}

      {step === 1 && (<>
        <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>Use os dados exatamente como no seu documento. Eles são conferidos na Receita Federal e não aparecem para outros jogadores.</p>
        <Field id="rw-fullName" label="Nome completo" error={errs.fullName}>{input('fullName', { autoComplete: 'name', maxLength: 100 })}</Field>
        <Field id="rw-cpf" label="CPF" error={errs.cpf}>{input('cpf', { inputMode: 'numeric', autoComplete: 'off', value: f.cpf, onChange: (e) => set('cpf')(maskCpf(e.target.value)), placeholder: '000.000.000-00' })}</Field>
        <Field id="rw-birthDate" label="Data de nascimento" error={errs.birthDate} hint="É preciso ter 18 anos ou mais.">{input('birthDate', { type: 'date', autoComplete: 'bday' })}</Field>
        <Field id="rw-occupation" label="Profissão (opcional)">{input('occupation', { maxLength: 80, autoComplete: 'organization-title' })}</Field>
      </>)}

      {step === 2 && (<>
        <Field id="rw-cep" label="CEP" error={errs.cep} hint="Preenchemos a rua e a cidade pelo CEP quando possível.">{input('cep', { inputMode: 'numeric', autoComplete: 'postal-code', value: f.cep, onChange: (e) => { const v = maskCep(e.target.value); set('cep')(v); lookupCep(v); }, placeholder: '00000-000' })}</Field>
        <Field id="rw-street" label="Rua" error={errs.street}>{input('street', { autoComplete: 'address-line1', maxLength: 120 })}</Field>
        <div className="grid grid-cols-2 gap-2">
          <Field id="rw-number" label="Número" error={errs.number}>{input('number', { maxLength: 12 })}</Field>
          <Field id="rw-complement" label="Complemento">{input('complement', { autoComplete: 'address-line2', maxLength: 60 })}</Field>
        </div>
        <Field id="rw-district" label="Bairro" error={errs.district}>{input('district', { maxLength: 80 })}</Field>
        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-2"><Field id="rw-city" label="Cidade" error={errs.city}>{input('city', { autoComplete: 'address-level2', maxLength: 80 })}</Field></div>
          <Field id="rw-uf" label="Estado" error={errs.uf}>
            <select id="rw-uf" value={f.uf} onChange={set('uf')} className="w-full px-2 py-3 rounded-xl" style={inputStyle} data-testid="rw-uf" aria-invalid={!!errs.uf}>
              <option value="" style={{ color: '#111' }}>UF</option>{UFS.map((u) => <option key={u} value={u} style={{ color: '#111' }}>{u}</option>)}
            </select>
          </Field>
        </div>
      </>)}

      {step === 3 && (<>
        <fieldset className="mb-3">
          <legend className="text-sm mb-1">Você é pessoa politicamente exposta (PEP)?</legend>
          <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>Quem tem ou teve, nos últimos 5 anos, cargo público relevante, ou é parente próximo ou colaborador de alguém assim.</p>
          <div className="flex gap-2">
            {[[false, 'Não'], [true, 'Sim']].map(([v, l]) => (
              <button key={l} type="button" aria-pressed={f.pep === v} onClick={() => set('pep')(v)} className="flex-1 rounded-xl" data-testid={`rw-pep-${v ? 'sim' : 'nao'}`}
                style={{ minHeight: 44, ...inputStyle, background: f.pep === v ? 'var(--button-primary)' : inputStyle.background, color: f.pep === v ? '#10131c' : 'var(--text-primary)' }}>{l}</button>
            ))}
          </div>
          {errs.pep && <p className="text-xs mt-1" style={{ color: '#ff8a8a' }} role="alert">{errs.pep}</p>}
          {f.pep && <div className="mt-2"><Field id="rw-pepDetail" label="Cargo ou relação" error={errs.pepDetail}>{input('pepDetail', { maxLength: 200 })}</Field></div>}
        </fieldset>
        {check('adult', 'Tenho 18 anos ou mais.')}
        {check('terms', <>Li e aceito os <button type="button" className="underline" onClick={(e) => { e.preventDefault(); setLegal('termos'); }}>Termos de Uso</button>.</>)}
        {check('privacy', <>Li e aceito a <button type="button" className="underline" onClick={(e) => { e.preventDefault(); setLegal('privacidade'); }}>Política de Privacidade</button> e autorizo o uso dos meus dados para conferir minha identidade.</>)}
        {check('responsible', <>Li as <button type="button" className="underline" onClick={(e) => { e.preventDefault(); setLegal('jogo'); }}>regras de jogo responsável</button> e sei que posso definir limites, pausar ou me autoexcluir.</>)}
        {check('marketing', 'Quero receber novidades e promoções (opcional).')}
      </>)}

      {general && <p className="text-sm mb-3" style={{ color: '#ff6b6b' }} role="alert">{general}</p>}
      <div className="flex gap-2 mt-2">
        {step > 0 && <button type="button" onClick={() => setStep(step - 1)} className="flex-1 py-3 rounded-xl font-semibold" style={inputStyle}>Voltar</button>}
        {step < 3
          ? <button type="button" onClick={next} className="flex-1 py-3 rounded-xl font-bold" style={{ background: 'var(--button-primary)', color: '#10131c' }} data-testid="rw-next">Continuar</button>
          : <button type="button" onClick={submit} disabled={busy} className="flex-1 py-3 rounded-xl font-bold disabled:opacity-50" style={{ background: 'var(--button-primary)', color: '#10131c' }} data-testid="rw-submit">{busy ? 'Aguarde…' : 'Criar conta'}</button>}
      </div>
      <p className="text-xs mt-4 text-center" style={{ color: 'var(--text-muted)' }}>Você começa com 10.000 fichas de treino, sem valor em dinheiro. Para fichas compradas, o cadastro precisa estar completo.</p>
    </div>
  );
}
