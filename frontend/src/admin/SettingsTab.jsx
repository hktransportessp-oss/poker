import React, { useState, useEffect, useCallback, useRef } from 'react';
import { LedgerList } from '../components/LedgerModal.jsx';
import { ERRORS, api, panel, input, btn, fmtDate, STATUS, VERIF, VerifBadge, IdentityLine, Badge, HINTS, useSection, SectionState, fmtTime, botLine, SummaryBar, parseReais, brl, centsToInput, num, WALLET_PT, FIELD_PT, fmtChange, ACTION_LABEL, auditText } from './shared.jsx';

/** Envio de e-mail: o dono cola a chave do Resend ou do Brevo. A chave nunca volta para a tela. */
function MailSettings({ run }) {
  const [cfg, setCfg] = useState(null);
  const [provider, setProvider] = useState('resend');
  const [from, setFrom] = useState('Submundo Poker <nao-responda@mail.submundopoker.tech>');
  const [key, setKey] = useState('');
  const [to, setTo] = useState('');
  const load = useCallback(() => api('mail-config').then((d) => { setCfg(d); if (d.provider) setProvider(d.provider); if (d.from) setFrom(d.from); }).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  if (!cfg) return null;
  const save = () => run(async () => { await api('mail-config-save', { provider, from, apiKey: key }); setKey(''); await load(); }, 'Envio de e-mail salvo.');
  const test = () => run(() => api('mail-test', { to }), `E-mail de teste enviado para ${to}. Confira a caixa de entrada e o spam.`);
  const clear = () => window.confirm('Apagar a chave salva? Os códigos por e-mail param de sair até você colar outra.') && run(async () => { await api('mail-config-clear'); await load(); }, 'Chave apagada.');
  const field = { ...input, minHeight: 44 };
  return (
    <div className="rounded-xl p-4" style={panel} data-testid="mail-settings">
      <h3 className="font-bold text-sm mb-1" style={{ color: 'var(--accent)' }}>Envio de e-mail</h3>
      <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>
        Usado nos códigos de confirmação do cadastro e da verificação em duas etapas.{' '}
        {cfg.source === 'env' ? <strong>Definido no arquivo de configuração do servidor ({cfg.envMode}); o que for salvo aqui só vale se ele for removido.</strong>
          : cfg.source === 'panel' ? <>Em uso: <strong>{cfg.provider === 'brevo' ? 'Brevo' : 'Resend'}</strong>, chave terminada em <strong>{cfg.keyEnding}</strong>.</>
            : <strong>Ainda não configurado.</strong>}
      </p>
      <label className="block text-xs mb-1" htmlFor="mail-provider">Serviço</label>
      <select id="mail-provider" className="w-full rounded-lg px-3 text-sm mb-2" style={field} value={provider} onChange={(e) => setProvider(e.target.value)} data-testid="mail-provider">
        <option value="resend">Resend (grátis: 100 por dia)</option>
        <option value="brevo">Brevo (grátis: 300 por dia)</option>
      </select>
      <label className="block text-xs mb-1" htmlFor="mail-from">Remetente</label>
      <input id="mail-from" className="w-full rounded-lg px-3 text-sm mb-2" style={field} value={from} onChange={(e) => setFrom(e.target.value)} autoComplete="off" data-testid="mail-from" />
      <label className="block text-xs mb-1" htmlFor="mail-key">Chave de API {cfg.keyEnding && cfg.provider === provider ? '(deixe vazio para manter a atual)' : ''}</label>
      <input id="mail-key" type="password" className="w-full rounded-lg px-3 text-sm mb-1" style={field} value={key} onChange={(e) => setKey(e.target.value.trim())}
        placeholder={provider === 'brevo' ? 'xkeysib-…' : 're_…'} autoComplete="off" spellCheck={false} data-testid="mail-key" />
      <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>Fica guardada cifrada no servidor e nunca aparece de novo aqui.</p>
      <div className="flex gap-2 flex-wrap">
        <button className="px-4 rounded-lg text-sm font-semibold flex-1" style={{ ...btn('primary'), minHeight: 44 }} onClick={save} data-testid="mail-save">Salvar</button>
        {cfg.source === 'panel' && <button className="px-4 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 44 }} onClick={clear}>Apagar chave</button>}
      </div>
      {cfg.available && (
        <div className="flex gap-2 mt-3">
          <input type="email" className="flex-1 min-w-0 rounded-lg px-3 text-sm" style={field} value={to} onChange={(e) => setTo(e.target.value)} placeholder="seu@email.com" aria-label="E-mail para o teste" data-testid="mail-test-to" />
          <button className="px-4 rounded-lg text-sm font-semibold shrink-0 whitespace-nowrap" style={{ ...btn("ghost"), minHeight: 44 }} disabled={!to} onClick={test} data-testid="mail-test">Testar envio</button>
        </div>
      )}
    </div>
  );
}

export function SettingsTab({ run }) {
  const cfg = useSection('settings', (r) => r, 15000);
  const audit = useSection('audit', (r) => r.entries, 15000);
  const [text, setText] = useState('');
  const c = cfg.data;
  const refresh = () => { cfg.reload(); audit.reload(); };
  return (
    <SectionState sec={cfg}>
      <div className="space-y-4">
        <div className="rounded-xl p-4" style={panel}>
          <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Cadastros novos</h3>
          <label className="flex items-start gap-3 cursor-pointer" style={{ minHeight: 44 }}>
            <input type="checkbox" className="mt-1" data-testid="manual-approval" checked={!!c?.manualApproval}
              onChange={(e) => run(async () => { await api('settings-set', { manualApproval: e.target.checked }); refresh(); }, e.target.checked ? 'Aprovação manual ligada.' : 'Aprovação manual desligada.')} />
            <span className="text-sm">
              <strong>Exigir aprovação manual de novos cadastros</strong>
              <span className="block text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                Desligada (padrão): a conta é liberada assim que cumpre as verificações do cadastro (idade e, se configurado, conferência cadastral). Ligada: todo cadastro novo espera na aba Pendentes. Contas atuais e pendências que já existem não mudam.
              </span>
            </span>
          </label>
          <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
            Verificação de maioridade em uso: <strong>{{ off: 'sem pergunta de idade', declared: 'data de nascimento (18+)', required: 'dados cadastrais completos' }[c?.registrationMode] || '—'}</strong>. Esta opção é definida no servidor e não muda ao alternar a aprovação manual.
          </p>
        </div>

        <MailSettings run={run} />

        <div className="rounded-xl p-4" style={panel}>
          <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Sala pública</h3>
          <select className="w-full rounded-lg px-3 text-sm" style={{ ...input, minHeight: 44 }} data-testid="public-room" aria-label="Sala pública"
            value={c?.publicRoomId || ''}
            onChange={(e) => run(async () => { await api('settings-set', { publicRoomId: e.target.value || null }); refresh(); }, e.target.value ? 'Sala pública definida.' : 'Sala pública removida.')}>
            <option value="">Nenhuma (a home não mostra mesas)</option>
            {(c?.rooms || []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
            Todo jogador aprovado entra nesta sala ao fazer login, e as mesas livres dela aparecem na página inicial (só fichas, vagas e botão Participar, sem nomes). Ao escolher, os jogadores aprovados de hoje também são liberados nela.
          </p>
        </div>

        <div className="rounded-xl p-4" style={panel}>
          <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Aviso geral do lobby</h3>
          {c?.notice
            ? <p className="text-sm mb-3 px-3 py-2 rounded-lg" data-testid="notice-current" style={{ border: '1px solid var(--panel-border)' }}>No ar desde {fmtTime(c.notice.publishedAt)}: “{c.notice.text}”</p>
            : <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>Nenhum aviso no ar.</p>}
          <textarea className="w-full rounded-lg px-3 py-2 text-sm" style={input} rows={2} maxLength={280} placeholder="Ex.: Manutenção hoje às 23h. As mesas fecham ao fim da mão."
            value={text} onChange={(e) => setText(e.target.value)} data-testid="notice-text" />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button className="px-4 rounded-lg text-sm font-semibold" style={{ ...btn('primary'), minHeight: 44 }} disabled={!text.trim()} data-testid="notice-publish"
              onClick={() => run(async () => { await api('notice-publish', { text }); setText(''); refresh(); }, 'Aviso publicado no lobby.')}>Publicar aviso</button>
            <button className="px-4 rounded-lg text-sm" style={{ ...btn('ghost'), minHeight: 44 }} disabled={!c?.notice} data-testid="notice-clear"
              onClick={() => run(async () => { await api('notice-clear'); refresh(); }, 'Aviso retirado.')}>Retirar aviso</button>
            <span className="text-xs ml-auto" style={{ color: 'var(--text-muted)' }}>{text.length}/280</span>
          </div>
        </div>

        <div className="rounded-xl p-4" style={panel}>
          <h3 className="font-bold text-sm mb-2" style={{ color: 'var(--accent)' }}>Alterações recentes</h3>
          {audit.data && audit.data.length === 0 && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Nenhuma alteração registrada ainda.</p>}
          <ul className="space-y-1.5" data-testid="audit-list">
            {(audit.data || []).slice(0, 40).map((e) => (
              <li key={e.id} className="text-xs" style={{ color: 'var(--text-muted)' }} data-testid="audit-item">
                <div className="flex flex-wrap gap-x-2"><span>{fmtTime(e.at)}</span><strong style={{ color: 'var(--text-primary)' }}>{e.adminName}</strong><span>{auditText(e)}</span></div>
                {e.detail?.changes && (
                  <ul className="ml-3 mt-0.5">
                    {Object.entries(e.detail.changes).map(([k, c]) => (
                      <li key={k}>{FIELD_PT[k] || k}: <span>{fmtChange(k, c.from)}</span> → <strong style={{ color: 'var(--text-primary)' }}>{fmtChange(k, c.to)}</strong></li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </SectionState>
  );
}
