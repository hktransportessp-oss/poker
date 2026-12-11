// Botão "Instalar app" visível na Arena e no salão. No Android/Chrome abre o convite de instalação do navegador
// (guardado em pwa/install.js); no iPhone e quando o navegador ainda não ofereceu, mostra o passo a passo.
import React, { useEffect, useState } from 'react';
import { onInstallState, promptInstall } from '../pwa/install.js';

const HIDE_KEY = 'pokerInstallHideUntil';
const hiddenNow = () => { try { return Number(localStorage.getItem(HIDE_KEY) || 0) > Date.now(); } catch { return false; } };

export default function InstallApp({ variant = 'button', className = '' }) {
  const [inst, setInst] = useState(null);
  const [help, setHelp] = useState(false);
  const [hidden, setHidden] = useState(hiddenNow);
  useEffect(() => onInstallState(setInst), []);
  if (!inst || inst.standalone) return null;
  if (variant === 'banner' && (hidden || inst.installed)) return null;

  const open = async () => {
    if (inst.canPrompt) {
      const r = await promptInstall();
      if (r === 'accepted') return;
    }
    if (!inst.canPrompt) setHelp(true);
  };
  const dismiss = () => { try { localStorage.setItem(HIDE_KEY, String(Date.now() + 7 * 86_400_000)); } catch { /* sem armazenamento */ } setHidden(true); };

  const steps = inst.platform === 'ios'
    ? ['No Safari, toque em Compartilhar (o quadrado com a seta para cima).', 'Escolha "Adicionar à Tela de Início" e toque em Adicionar.', 'Abra o Submundo Poker pelo ícone novo.']
    : inst.platform === 'android'
      ? ['Abra este site no Chrome.', 'Toque no menu ⋮ (três pontos, no canto de cima).', 'Escolha "Instalar app" ou "Adicionar à tela inicial".']
      : ['No Chrome ou no Edge, clique no ícone de instalar na barra de endereço (o monitor com a seta).', 'Ou abra o menu ⋮ e escolha "Instalar Submundo Poker".'];

  const sheet = help && (
    <div role="dialog" aria-modal="true" aria-labelledby="install-help-t" data-testid="install-help"
      style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(0,0,0,.72)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', padding: 12 }}
      onClick={() => setHelp(false)}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: 420, background: '#111317', color: '#eef0f3', border: '1px solid rgba(201,206,214,.3)', borderRadius: 18, padding: 18 }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 10 }}>
          <img src="/icons/icon-192.png" alt="" width="48" height="48" style={{ borderRadius: 12 }} />
          <h2 id="install-help-t" style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Instalar o Submundo Poker</h2>
        </div>
        <ol style={{ margin: '0 0 14px', paddingLeft: 20, lineHeight: 1.5, fontSize: 15 }}>{steps.map((s) => <li key={s}>{s}</li>)}</ol>
        <button type="button" onClick={() => setHelp(false)} style={{ width: '100%', minHeight: 48, borderRadius: 12, fontWeight: 700, background: '#e9ecef', color: '#101216', border: 0 }}>Entendi</button>
      </div>
    </div>
  );

  if (variant === 'banner') {
    return (
      <div className={className} data-testid="install-banner" role="region" aria-label="Instalar o app"
        style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 14, border: '1px solid var(--panel-border, rgba(201,206,214,.3))', background: 'var(--panel-bg, rgba(10,11,14,.8))', color: 'var(--text-primary, #eef0f3)' }}>
        <img src="/icons/icon-192.png" alt="" width="40" height="40" style={{ borderRadius: 10, flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0, fontSize: 14 }}><b>Instale o app</b><br /><span style={{ opacity: .75 }}>Abre em tela cheia e recebe avisos de mesas e torneios.</span></div>
        <button type="button" onClick={open} data-testid="install-banner-btn" style={{ minHeight: 44, padding: '0 14px', borderRadius: 10, fontWeight: 700, background: '#e9ecef', color: '#101216', border: 0, whiteSpace: 'nowrap' }}>Instalar</button>
        <button type="button" onClick={dismiss} aria-label="Agora não" style={{ minHeight: 44, minWidth: 36, background: 'none', border: 0, color: 'inherit', opacity: .7, fontSize: 18 }}>✕</button>
        {sheet}
      </div>
    );
  }
  return (
    <>
      <button type="button" className={className} onClick={open} data-testid="install-app" aria-label="Instalar o app">Instalar</button>
      {sheet}
    </>
  );
}
