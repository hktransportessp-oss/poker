// Segunda etapa do login: código de 6 dígitos mandado ao e-mail da conta.
import React, { useEffect, useRef, useState } from 'react';
import { API_BASE } from '../constants.js';

const ERR = {
  wrong_code: 'Código errado.',
  too_many_attempts: 'Muitas tentativas erradas. Volte e entre de novo para receber outro código.',
  challenge_expired: 'Este código expirou. Volte e entre de novo para receber outro.',
  wait: 'Espere um minuto para pedir outro código.',
  too_many_codes: 'Muitos códigos pedidos. Volte e entre de novo daqui a pouco.',
  email_failed: 'Não foi possível mandar o e-mail agora. Tente de novo em instantes.',
  email_quota: 'O limite de e-mails do dia acabou. Tente mais tarde ou fale com o administrador.',
  too_many_requests: 'Muitas tentativas seguidas. Aguarde um minuto.',
};

/** Guarda o token do aparelho lembrado por usuário (o login manda de volta para pular o código). */
export const trustKey = (username) => `submundoTrust:${String(username || '').trim().toLowerCase()}`;
export const readTrust = (username) => { try { return localStorage.getItem(trustKey(username)) || undefined; } catch { return undefined; } };

export default function LoginCode({ username, challenge, to, devCode, onDone, onBack }) {
  const [code, setCode] = useState('');
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [current, setCurrent] = useState({ to, devCode });
  const input = useRef(null);
  useEffect(() => { input.current?.focus(); }, []);

  const post = async (path, body) => {
    const r = await fetch(`${API_BASE}/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    try { return await r.json(); } catch { return { error: r.status === 429 ? 'too_many_requests' : 'email_failed' }; }
  };

  const submit = async () => {
    if (busy || code.length !== 6) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const d = await post('login/code', { challenge, code, remember });
      if (d.error) {
        setError(d.error === 'wrong_code' && d.attemptsLeft ? `Código errado. Restam ${d.attemptsLeft} tentativa${d.attemptsLeft > 1 ? 's' : ''}.` : ERR[d.error] || 'Não foi possível conferir o código.');
        setCode('');
        input.current?.focus();
        return;
      }
      try { if (d.trustToken) localStorage.setItem(trustKey(username), d.trustToken); } catch { /* sem armazenamento: pede o código da próxima vez */ }
      onDone(d);
    } catch { setError('Sem conexão com o servidor. Tente de novo.'); } finally { setBusy(false); }
  };

  const resend = async () => {
    setError(''); setNotice('');
    const d = await post('login/code/resend', { challenge }).catch(() => ({ error: 'email_failed' }));
    if (d.error) setError(ERR[d.error] || 'Não foi possível mandar outro código.');
    else { setCurrent({ to: d.to, devCode: d.devCode }); setNotice(`Novo código enviado para ${d.to}.`); }
  };

  const field = { background: 'rgba(255,255,255,0.05)', color: 'var(--text-primary)', border: '1px solid var(--panel-border)' };
  return (
    <form data-testid="login-code" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <h2 className="text-lg font-bold mb-1" style={{ color: 'var(--text-primary)' }}>Confirme que é você</h2>
      <p className="text-sm mb-4" style={{ color: 'var(--text-muted)' }}>
        Mandamos um código de 6 dígitos para <b style={{ color: 'var(--text-primary)' }}>{current.to}</b>. Ele vale por 10 minutos. Confira também a caixa de spam.
      </p>
      <label htmlFor="login-code-input" className="block text-xs mb-1" style={{ color: 'var(--text-muted)' }}>Código do e-mail</label>
      <input id="login-code-input" ref={input} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6}
        value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
        className="w-full px-4 py-3 rounded-xl outline-none mb-3 text-center text-2xl tracking-[0.5em] font-bold focus:border-[var(--accent)]"
        style={{ ...field, fontVariantNumeric: 'tabular-nums' }} aria-invalid={!!error} aria-describedby={error ? 'login-code-err' : undefined} data-testid="login-code-input" />
      {current.devCode && <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }} data-testid="login-code-dev">Teste local: o código é {current.devCode}.</p>}
      <label className="flex items-center gap-3 mb-3 text-sm" style={{ color: 'var(--text-primary)', minHeight: 44 }}>
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} style={{ width: 20, height: 20 }} data-testid="login-code-remember" />
        Lembrar este aparelho por 30 dias
      </label>
      {notice && <p className="text-sm mb-3" style={{ color: '#5fd08a' }} role="status">{notice}</p>}
      {error && <p id="login-code-err" className="text-sm mb-3" style={{ color: '#ff6b6b' }} role="alert">{error}</p>}
      <button type="submit" disabled={busy || code.length !== 6} data-testid="login-code-ok"
        className="w-full font-bold py-3 rounded-xl transition-all hover:brightness-110 active:scale-[0.98] disabled:opacity-50"
        style={{ background: 'var(--button-primary)', color: '#10131c', minHeight: 48 }}>
        {busy ? 'Conferindo…' : 'Entrar no salão'}
      </button>
      <div className="flex justify-between mt-3">
        <button type="button" onClick={onBack} className="text-sm underline" style={{ color: 'var(--text-muted)', minHeight: 44 }}>Voltar</button>
        <button type="button" onClick={resend} className="text-sm underline" style={{ color: 'var(--accent)', minHeight: 44 }} data-testid="login-code-resend">Mandar outro código</button>
      </div>
    </form>
  );
}
