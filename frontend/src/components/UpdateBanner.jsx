import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { onUpdateReady, applyUpdateIfSafe } from '../pwa/update.js';

/** Versão nova do app: aparece só fora da mesa. Na mesa espera a mão (e a partida) acabar; nunca recarrega no meio. */
export default function UpdateBanner() {
  const [ready, setReady] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => onUpdateReady(setReady), []);
  if (!ready || pathname.startsWith('/game/')) return null;
  return (
    <div className="fixed left-1/2 -translate-x-1/2 z-[90] flex items-center gap-3 rounded-xl px-4 py-2 text-sm" role="status" data-testid="update-banner"
      style={{ bottom: 'calc(16px + env(safe-area-inset-bottom, 0px))', background: 'linear-gradient(var(--panel-bg), var(--panel-bg)), var(--bg-solid, #0b0d10)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)', maxWidth: 'calc(100vw - 24px)' }}>
      <span>Nova versão do app pronta.</span>
      <button type="button" className="rounded-lg px-3 font-semibold" style={{ minHeight: 40, background: 'var(--button-primary)', color: '#10131c' }} onClick={applyUpdateIfSafe}>Atualizar</button>
    </div>
  );
}
