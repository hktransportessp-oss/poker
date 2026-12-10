import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import './styles/globals.css';
import './styles/themes.css';
import { initServiceWorker } from './pwa/update.js';
import { initInstall } from './pwa/install.js';
import { applyA11y } from './utils/a11y.js';

// Destino vindo de notificação ou da caixa de mensagens (?abrir=mensagens, ?aba=torneios): o salão abre na tela certa,
// mesmo que o jogador precise entrar antes.
try {
  const q = new URLSearchParams(window.location.search);
  const open = q.get('abrir') || (q.get('aba') === 'torneios' ? 'torneios' : null);
  if (open && /^[a-z]{3,20}$/.test(open)) sessionStorage.setItem('pokerPendingOpen', open);
} catch { /* sem sessionStorage: abre o salão normal */ }

applyA11y();
initServiceWorker();
initInstall();

ReactDOM.createRoot(document.getElementById('root')).render(<ErrorBoundary><App /></ErrorBoundary>);
