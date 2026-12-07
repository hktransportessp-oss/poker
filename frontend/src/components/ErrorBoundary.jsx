// Se uma tela quebrar, mostra um aviso com botão para recarregar em vez de deixar a página em branco.
import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error, info) { console.error('Falha na tela:', error, info?.componentStack); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" data-testid="error-boundary" style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24, textAlign: 'center', background: '#08090b', color: '#f3ead2', fontFamily: 'Georgia, serif' }}>
        <h1 style={{ fontSize: 24, margin: 0 }}>Algo deu errado nesta tela</h1>
        <p style={{ margin: 0, maxWidth: 360, lineHeight: 1.5 }}>Suas fichas estão seguras. Recarregue a página para voltar ao salão.</p>
        <button type="button" onClick={() => window.location.reload()} style={{ minHeight: 48, padding: '0 28px', borderRadius: 999, border: 0, background: '#f3e4c4', color: '#0a2a6b', fontWeight: 700, fontSize: 16, cursor: 'pointer' }}>Recarregar</button>
      </div>
    );
  }
}
