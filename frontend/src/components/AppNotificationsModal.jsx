import React, { useEffect, useState } from 'react';
import { onInstallState, promptInstall } from '../pwa/install.js';
import { pushStatus, enablePush, disablePush, getPromo, setPromo } from '../pwa/push.js';

const shell = { background: 'linear-gradient(var(--panel-bg), var(--panel-bg)), var(--bg-solid, #0b0d10)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' };
const box = { background: 'rgba(255,255,255,0.04)', border: '1px solid var(--panel-border)' };
const primary = { minHeight: 44, background: 'var(--button-primary)', color: '#10131c', fontWeight: 700, borderRadius: 10, padding: '0 16px' };
const ghost = { minHeight: 44, border: '1px solid var(--panel-border)', borderRadius: 10, padding: '0 16px' };
const PUSH_TEXT = {
  on: ['Ativadas neste aparelho', '#5fd08a'],
  off: ['Desativadas neste aparelho', 'var(--text-muted)'],
  blocked: ['Bloqueadas nas configurações do aparelho', '#ff8a8a'],
  unsupported: ['Este navegador não recebe notificações', 'var(--text-muted)'],
  'needs-install': ['No iPhone, instale o app primeiro', '#e6b84a'],
  'server-off': ['Notificações ainda não estão ligadas na casa', 'var(--text-muted)'],
  loading: ['Verificando…', 'var(--text-muted)'],
};

/** App e notificações: instalar (Android: botão; iPhone: instruções), ativar push e escolher se quer promoções. */
export default function AppNotificationsModal({ onClose }) {
  const [inst, setInst] = useState(null);
  const [push, setPush] = useState('loading');
  const [promo, setPromoState] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => onInstallState(setInst), []);
  useEffect(() => { pushStatus().then(setPush).catch(() => setPush('unsupported')); getPromo().then(setPromoState); }, []);
  if (!inst) return null;
  const ios = inst.platform === 'ios';
  const toggle = async (on) => { setBusy(true); setPush(await (on ? enablePush() : disablePush()).catch(() => 'off')); setBusy(false); };
  const [label, color] = PUSH_TEXT[push] || PUSH_TEXT.off;

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3" style={{ background: 'rgba(0,0,0,0.7)' }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="App e notificações" data-testid="app-modal" className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl p-4" style={shell} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold text-lg">App e notificações</h2>
          <button onClick={onClose} className="px-3 rounded-lg" style={{ minHeight: 44, minWidth: 44 }} aria-label="Fechar">✕</button>
        </div>

        <section className="rounded-xl p-3 mb-3 flex gap-3" style={box} data-testid="app-install">
          <img src="/icons/icon-192.png" alt="" width="56" height="56" className="rounded-xl shrink-0" />
          <div className="min-w-0 flex-1">
            <h3 className="font-semibold text-sm">Aplicativo Submundo Poker</h3>
            {inst.standalone ? <p className="text-sm" style={{ color: '#5fd08a' }}>Você está usando o app instalado.</p>
              : inst.canPrompt ? (<>
                <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>Abre direto na Arena, em tela cheia, pelo ícone da ficha.</p>
                <button style={primary} onClick={() => promptInstall()} data-testid="install-button">Instalar aplicativo</button>
              </>) : ios ? (
                <ol className="text-sm list-decimal pl-5 space-y-1" data-testid="ios-steps">
                  <li>No Safari, toque em <b>Compartilhar</b> (o quadrado com a seta para cima).</li>
                  <li>Escolha <b>Adicionar à Tela de Início</b> e toque em <b>Adicionar</b>.</li>
                  <li>Abra o Submundo Poker pelo ícone novo e volte aqui para ativar as notificações.</li>
                </ol>
              ) : <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{inst.installed ? 'App instalado neste aparelho. Abra pelo ícone.' : 'No Android, use o Chrome: o botão de instalar aparece aqui quando o navegador permitir. Você também pode continuar pelo navegador normalmente.'}</p>}
          </div>
        </section>

        <section className="rounded-xl p-3 mb-3" style={box} data-testid="app-push">
          <div className="flex items-center justify-between gap-2 mb-1">
            <h3 className="font-semibold text-sm">Notificações</h3>
            <span className="text-xs font-semibold" style={{ color }} role="status" data-testid="push-state">{label}</span>
          </div>
          <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>Avisos de torneios, mesas e mensagens da casa. As mensagens também ficam na caixa de mensagens, mesmo sem notificação.</p>
          {push === 'off' && <button style={primary} className="w-full" disabled={busy} onClick={() => toggle(true)} data-testid="push-enable">Ativar notificações</button>}
          {push === 'on' && <button style={ghost} className="w-full" disabled={busy} onClick={() => toggle(false)} data-testid="push-disable">Desativar neste aparelho</button>}
          {push === 'blocked' && <p className="text-xs">Para liberar, abra os ajustes do {ios ? 'iPhone → Notificações → Submundo Poker' : 'navegador → Configurações do site → Notificações'} e permita.</p>}
        </section>

        {promo !== null && (
          <section className="rounded-xl p-3" style={box}>
            <label className="flex items-start gap-3 text-sm" style={{ minHeight: 44 }}>
              <input type="checkbox" className="w-5 h-5 mt-0.5 shrink-0" checked={promo} onChange={async (e) => { const v = e.target.checked; setPromoState(v); await setPromo(v).catch(() => setPromoState(!v)); }} data-testid="promo-toggle" />
              <span>Quero receber promoções e novidades<br /><span className="text-xs" style={{ color: 'var(--text-muted)' }}>Avisos de serviço (como manutenção) chegam mesmo sem esta opção.</span></span>
            </label>
          </section>
        )}
      </div>
    </div>
  );
}
