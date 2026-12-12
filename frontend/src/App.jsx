import { loadTheme, saveTheme } from './utils/prefs.js';
import Avatar, { AVATAR_LABELS, AVATAR_IDS } from './components/Avatar.jsx';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { BrowserRouter, Routes, Route, useNavigate, useParams, useLocation, Navigate } from 'react-router-dom';
import GameTable from './GameTable.jsx';
import LobbyList from './LobbyList.jsx';
import Logo from './components/Logo.jsx';
import { WS_PORT, API_BASE, WS_URL } from './constants.js';
import { BRAND_NAME, SUPPORT_EMAIL, SUPPORT_URL } from './brand.js';
import Arena from './Arena.jsx';
import { deviceId } from './utils/device.js';
import UpdateBanner from './components/UpdateBanner.jsx';
import { reportStandaloneOpen } from './pwa/install.js';
import { relinkPush } from './pwa/push.js';
import { setSynced } from './pwa/sync.js';
import RealityCheck from './components/RealityCheck.jsx';
import { lazyComponent } from './utils/lazyComponent.jsx';
import { applyA11y } from './utils/a11y.js';
import LoginCode, { readTrust } from './components/LoginCode.jsx';

// Painel do administrador e cadastro completo ficam em arquivos separados: o jogador comum não baixa esse código.
const AdminPanel = lazyComponent(() => import('./AdminPanel.jsx'), <div className="min-h-screen flex items-center justify-center" style={{ color: 'var(--text-muted)' }}>Carregando o painel…</div>);
const RegisterWizard = lazyComponent(() => import('./components/RegisterWizard.jsx'));
const BlackjackPage = lazyComponent(() => import('./cardgames/BlackjackPage.jsx'), <div className="min-h-screen flex items-center justify-center" style={{ color: 'var(--text-muted)' }}>Carregando a mesa…</div>);
const CardMatchPage = lazyComponent(() => import('./cardgames/CardMatchPage.jsx'), <div className="min-h-screen flex items-center justify-center" style={{ color: 'var(--text-muted)' }}>Carregando a mesa…</div>);

const AUTH_ERRORS = {
  email_failed: 'Sua conta pede um código por e-mail, mas não foi possível mandar agora. Tente de novo em instantes.',
  email_quota: 'Sua conta pede um código por e-mail, mas o limite de e-mails do dia acabou. Tente mais tarde ou fale com o administrador.',
  invalid_username: 'Usuário inválido: use 3 a 15 letras, números ou _.',
  invalid_password: 'A senha deve ter entre 8 e 128 caracteres.',
  username_taken: 'Esse nome de usuário já está em uso.',
  invalid_credentials: 'Usuário ou senha incorretos.',
  too_many_requests: 'Muitas tentativas. Aguarde um minuto e tente de novo.',
  account_locked: 'Muitas senhas erradas. Por segurança, aguarde 15 minutos ou fale com o administrador.',
  pending_approval: 'Seu cadastro ainda aguarda a aprovação do administrador.',
  blocked: 'Esta conta está bloqueada. Fale com o administrador.',
  verification_pending: 'Seus dados cadastrais ainda não foram conferidos. Aguarde ou reenvie os dados corretos.',
  verification_divergent: 'Os dados informados não conferem com o cadastro oficial. Corrija-os para continuar.',
  too_many_attempts: 'Muitas tentativas de conferência. Fale com o administrador.',
  nothing_to_correct: 'Não há dados para corrigir nesta conta.',
};
const FIELD_ERRORS = {
  invalid_full_name: 'Informe nome e sobrenome, como no documento.',
  invalid_cpf: 'CPF inválido. Confira os 11 dígitos.',
  cpf_taken: 'Este CPF já está em uso em outra conta.',
  invalid_birth_date: 'Data de nascimento inválida.',
  future_birth_date: 'A data de nascimento não pode estar no futuro.',
  underage: 'É preciso ter 18 anos completos para se cadastrar.',
  invalid_username: 'Use 3 a 15 letras, números ou _.',
  invalid_password: 'A senha deve ter entre 8 e 128 caracteres.',
  username_taken: 'Esse nome de usuário já está em uso.',
};
const maskCpfInput = (v) => {
  const d = String(v).replace(/\D/g, '').slice(0, 11);
  return d.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1-$2');
};
// Data civil de hoje em São Paulo, só para limitar o seletor; a regra valendo é a do servidor.
const todaySP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

function FieldError({ id, msg }) {
  return msg ? <p id={id} role="alert" className="text-xs mt-1" style={{ color: '#ff8a8a' }}>{msg}</p> : null;
}

function LoginPage({ onLogin, invite = false, initialMode = 'login', intro = '' }) {
  const [mode, setMode] = useState(initialMode);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [avatar, setAvatar] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(intro);
  const [loading, setLoading] = useState(false);
  const [slow, setSlow] = useState(false);
  const [fullName, setFullName] = useState('');
  const [cpf, setCpf] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  // Se não der para saber o modo, pede todos os campos: o servidor é quem decide o que vale.
  const [regMode, setRegMode] = useState('required');
  const [twoFa, setTwoFa] = useState(null); // { challenge, to, devCode } depois da senha certa numa conta com verificação por e-mail
  useEffect(() => {
    fetch(`${API_BASE}/api/registration-config`).then((r) => r.json()).then((d) => { if (['off', 'declared', 'required', 'complete'].includes(d.mode)) setRegMode(d.mode); }).catch(() => {});
  }, []);
  const askIdentity = (mode === 'register' || mode === 'correct') && (mode === 'correct' || regMode !== 'off');
  const askFull = mode === 'correct' || regMode === 'required';
  const nameInputRef = useRef(null);

  useEffect(() => { nameInputRef.current?.focus(); }, [mode]);

  const handleSubmit = async () => {
    if (loading) return;
    setError('');
    setNotice('');
    setFieldErrors({});
    setLoading(true);
    setSlow(false);
    const slowTimer = setTimeout(() => setSlow(true), 5000);
    try {
      const path = mode === 'login' ? 'login' : mode === 'correct' ? 'verification/correct' : 'register';
      const identity = askIdentity ? { birthDate, ...(askFull ? { fullName, cpf } : {}) } : {};
      const res = await fetch(`${API_BASE}/api/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password, device: deviceId(), ...(mode === 'login' ? { trustToken: readTrust(username) } : {}), ...(mode === 'register' ? { avatar: avatar || 'sombra' } : {}), ...identity }),
      });
      // Resposta que não é da API (página de erro do Nginx, servidor fora do ar): diz o que houve, com o código.
      let data;
      try { data = await res.json(); } catch { data = null; }
      if (!data) {
        setError(res.status === 429 ? 'Muitas tentativas seguidas. Aguarde um minuto e tente de novo.'
          : res.status >= 500 ? `O servidor do jogo não está respondendo (erro ${res.status}). Ele pode estar reiniciando; se continuar, o administrador precisa verificar o serviço.`
            : `O site não encontrou o servidor do jogo (erro ${res.status}). Avise o administrador.`);
        return;
      }
      if (data.twoFactor) { setTwoFa({ challenge: data.challenge, to: data.to, devCode: data.devCode }); setPassword(''); return; }
      if (data.error) {
        if (data.field && FIELD_ERRORS[data.error]) setFieldErrors({ [data.field]: FIELD_ERRORS[data.error] });
        else setError(AUTH_ERRORS[data.error] || 'Não foi possível entrar. Tente novamente.');
        if (mode === 'login' && (data.error === 'verification_divergent' || data.error === 'verification_pending')) setMode('correct');
      } else if (mode === 'correct') {
        setMode('login'); setPassword('');
        setNotice(data.verification === 'verified' ? 'Dados cadastrais conferidos! Falta apenas a aprovação do administrador, se ainda não tiver sido dada.' : data.verification === 'divergent' ? 'Os dados ainda não conferem com o cadastro oficial.' : 'Dados recebidos. A conferência ainda está pendente; tente novamente mais tarde.');
      } else if (data.pending) {
        setMode('login');
        setPassword('');
        const wait = data.approved ? '' : ' Assim que o administrador aprovar, você poderá entrar.';
        setNotice(data.verification === 'verified'
          ? (data.approved ? 'Cadastro concluído e dados cadastrais conferidos! Você já pode entrar.' : 'Cadastro enviado e dados cadastrais conferidos!' + wait)
          : data.verification === 'divergent'
            ? 'Cadastro enviado, mas os dados não conferem com o cadastro oficial. Entre com seu usuário e senha para corrigi-los.'
            : data.verification === 'pending'
              ? 'Cadastro enviado. A conferência dos dados está pendente e será refeita.' + (data.approved ? '' : ' Você também precisa da aprovação do administrador.')
              : data.approved ? 'Cadastro concluído! Você já pode entrar com este usuário e senha.' : 'Cadastro enviado! Assim que o administrador aprovar, você poderá entrar com este usuário e senha.');
      } else onLogin(data.username, data.token);
    } catch {
      setError(navigator.onLine === false
        ? 'Sem internet neste aparelho. Conecte e tente de novo.'
        : 'Não foi possível falar com o servidor do jogo. Se a internet está funcionando, o servidor pode estar fora do ar: tente de novo em instantes.');
    } finally {
      clearTimeout(slowTimer);
      setSlow(false);
      setLoading(false);
    }
  };

  const inputStyle = {
    background: 'rgba(255,255,255,0.05)',
    color: 'var(--text-primary)',
    border: '1px solid var(--panel-border)',
  };
  const tabStyle = (active) => ({
    color: active ? 'var(--accent)' : 'var(--text-muted)',
    borderBottom: `2px solid ${active ? 'var(--accent)' : 'transparent'}`,
  });

  return (
    <div className="min-h-screen flex items-center justify-center safe-screen" style={{ background: 'var(--bg-gradient)' }}>
      <div
        className="w-full max-w-md rounded-2xl shadow-2xl p-5 sm:p-8 animate-fadeIn"
        style={{
          background: 'var(--panel-bg)',
          border: '1px solid var(--panel-border)',
          backdropFilter: 'blur(14px)',
          WebkitBackdropFilter: 'blur(14px)',
        }}
      >
        <div className="flex flex-col items-center mb-6">
          <Logo size={72} className="mb-4" style={{ boxShadow: '0 0 40px rgba(200,205,212,0.18)' }} />
          <h1 className="text-2xl font-bold tracking-[0.12em] uppercase text-center leading-tight" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}>
            {BRAND_NAME}
          </h1>
          <p className="text-xs mt-2 tracking-[0.25em] uppercase" style={{ color: 'var(--text-muted)' }}>
            Texas Hold&rsquo;em
          </p>
        </div>

        {twoFa ? (
          <LoginCode username={username} challenge={twoFa.challenge} to={twoFa.to} devCode={twoFa.devCode}
            onDone={(d) => onLogin(d.username, d.token)} onBack={() => { setTwoFa(null); setError(''); }} />
        ) : (<>
        {invite && <p className="text-sm text-center mb-4" style={{ color: 'var(--accent)' }}>Você foi convidado para uma mesa. Entre (ou crie sua conta) para aceitar o convite.</p>}
        <div className="flex mb-5">
          <button className="flex-1 pb-2 text-sm font-semibold tracking-wide" style={tabStyle(mode === 'login')} onClick={() => { setMode('login'); setError(''); }}>
            Entrar
          </button>
          <button className="flex-1 pb-2 text-sm font-semibold tracking-wide" style={tabStyle(mode === 'register')} onClick={() => { setMode('register'); setError(''); }}>
            Criar conta
          </button>
        </div>

        {mode === 'login' && (
          // Arte original do Blefe, inteira e sem recorte (quadrada). A versão menor carrega primeiro no celular.
          <picture className="login-blefe" data-testid="login-blefe">
            <source type="image/webp" srcSet="/brand/blefe-480.webp 480w, /brand/blefe-800.webp 800w" sizes="(max-width: 480px) 86vw, 360px" />
            <img src="/brand/blefe.png" width="1254" height="1254" alt="Blefe, o mascote do Submundo Poker: um cão de óculos escuros com corrente prata e a ficha verde com S, numa mesa de poker" decoding="async" />
          </picture>
        )}
        {mode === 'register' && regMode === 'complete' ? (
          <RegisterWizard onDone={(msg, name) => { setMode('login'); setUsername(name || ''); setPassword(''); setError(''); setNotice(msg); }} />
        ) : (<>
        {mode === 'correct' && (
          <div className="mb-3 text-sm" role="status">
            <p style={{ color: 'var(--text-primary)' }}>Corrigir dados cadastrais</p>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Entre com seu usuário e senha e informe os dados como constam no documento.</p>
            <button type="button" className="text-xs underline mt-1" style={{ color: 'var(--accent)' }} onClick={() => { setMode('login'); setError(''); setFieldErrors({}); }}>Voltar</button>
          </div>
        )}
        <input
          ref={nameInputRef}
          type="text"
          autoComplete="username"
          placeholder="Nome de usuário"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          className="w-full px-4 py-3 rounded-xl outline-none mb-3 transition-colors focus:border-[var(--accent)]"
          style={inputStyle}
          maxLength={15}
        />
        <input
          type="password"
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          placeholder={mode === 'login' ? 'Senha' : 'Senha (mínimo 8 caracteres)'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') handleSubmit(); }}
          className="w-full px-4 py-3 rounded-xl outline-none mb-3 transition-colors focus:border-[var(--accent)]"
          style={inputStyle}
          maxLength={128}
        />
        {askIdentity && (
          <div className="mb-3" data-testid="identity-fields">
            {askFull && (
              <>
                <input type="text" autoComplete="name" placeholder="Nome completo (como no documento)" value={fullName}
                  onChange={(e) => setFullName(e.target.value)} className="w-full px-4 py-3 rounded-xl outline-none mt-0 transition-colors focus:border-[var(--accent)]"
                  style={inputStyle} maxLength={100} aria-invalid={!!fieldErrors.fullName} aria-describedby="err-fullName" data-testid="reg-fullname" />
                <FieldError id="err-fullName" msg={fieldErrors.fullName} />
                <input type="text" inputMode="numeric" autoComplete="off" placeholder="CPF (000.000.000-00)" value={cpf}
                  onChange={(e) => setCpf(maskCpfInput(e.target.value))} className="w-full px-4 py-3 rounded-xl outline-none mt-3 transition-colors focus:border-[var(--accent)]"
                  style={inputStyle} maxLength={14} aria-invalid={!!fieldErrors.cpf} aria-describedby="err-cpf" data-testid="reg-cpf" />
                <FieldError id="err-cpf" msg={fieldErrors.cpf} />
              </>
            )}
            <label className="block text-xs mt-3 mb-1" style={{ color: 'var(--text-muted)' }} htmlFor="reg-birth">Data de nascimento</label>
            <input id="reg-birth" type="date" autoComplete="bday" value={birthDate} max={todaySP()} onChange={(e) => setBirthDate(e.target.value)}
              className="w-full px-4 py-3 rounded-xl outline-none transition-colors focus:border-[var(--accent)]" style={inputStyle}
              aria-invalid={!!fieldErrors.birthDate} aria-describedby="err-birthDate" data-testid="reg-birth" />
            <FieldError id="err-birthDate" msg={fieldErrors.birthDate} />
            <p className="text-[11px] mt-2 leading-snug" style={{ color: 'var(--text-muted)' }}>
              {askFull
                ? 'Pedimos nome, CPF e nascimento só para confirmar que você tem 18 anos ou mais e conferir seus dados no cadastro oficial. Guardamos apenas o necessário, e essas informações nunca aparecem para outros jogadores.'
                : 'Pedimos a data de nascimento só para confirmar que você tem 18 anos ou mais. Ela não aparece para outros jogadores.'}
            </p>
          </div>
        )}
        {mode === 'register' && (
          <fieldset className="mb-3" style={{ border: 'none', padding: 0 }}>
            <legend className="text-sm mb-2" style={{ color: 'var(--text-muted)' }}>Seu retrato na mesa</legend>
            <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Retrato na mesa">
              {AVATAR_IDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={(avatar || 'sombra') === k}
                  data-testid={`avatar-${k}`}
                  onClick={() => setAvatar(k)}
                  className="flex flex-col items-center gap-1 py-2 rounded-xl text-[10px] font-semibold transition-colors"
                  style={{
                    minHeight: 44,
                    background: 'rgba(255,255,255,.04)',
                    color: 'var(--text-primary)',
                    border: `2px solid ${(avatar || 'sombra') === k ? 'var(--ds-silver-line, #c9ced6)' : 'var(--panel-border)'}`,
                    boxShadow: (avatar || 'sombra') === k ? '0 0 0 2px rgba(201,206,214,.25)' : 'none',
                  }}
                >
                  <Avatar kind={k} size={52} mood="idle" />
                  {AVATAR_LABELS[k]}
                </button>
              ))}
            </div>
          </fieldset>
        )}
        {slow && <p className="text-sm mb-3" style={{ color: 'var(--text-muted)' }} role="status">O servidor está iniciando. Isso pode levar até 1 minuto — aguarde, não feche a página.</p>}
        {notice && <p className="text-sm mb-3" style={{ color: '#5fd08a' }} role="status">{notice}</p>}
        {error && <p className="text-sm mb-3" style={{ color: '#ff6b6b' }} role="alert">{error}</p>}
        <button
          onClick={handleSubmit}
          disabled={loading || !username.trim() || !password || (askIdentity && (!birthDate || (askFull && (!fullName.trim() || cpf.replace(/\D/g, '').length !== 11))))}
          className="w-full font-bold py-3 rounded-xl transition-all hover:brightness-110 active:scale-[0.98] disabled:opacity-50"
          style={{ background: 'var(--button-primary)', color: '#10131c', boxShadow: '0 6px 20px var(--accent-soft)' }}
        >
          {loading ? 'Aguarde…' : mode === 'login' ? 'Entrar no salão' : mode === 'correct' ? 'Reenviar dados' : 'Enviar cadastro'}
        </button>
        {mode === 'register' && (
          <p className="text-xs mt-4 text-center" style={{ color: 'var(--text-muted)' }}>
            O cadastro precisa ser aprovado pelo administrador. Você começa com 10.000 fichas virtuais, que não têm valor em dinheiro.
          </p>
        )}
        </>)}
        </>)}
      </div>
    </div>
  );
}

function ConnectionScreen({ status, attempt, onLogout }) {
  const waking = attempt >= 3;
  return (
    <div className="min-h-screen flex items-center justify-center safe-screen" style={{ background: 'var(--bg-gradient)', color: 'var(--text-muted)' }}>
      <div className="flex flex-col items-center gap-3 text-center max-w-xs" role="status" aria-live="polite">
        <div className="animate-spin rounded-full h-8 w-8 border-2 border-t-transparent" style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} />
        <span className="text-sm tracking-widest uppercase" style={{ color: 'var(--accent)' }}>{status === 'reconnecting' ? 'Reconectando…' : 'Conectando…'}</span>
        <span className="text-xs">
          {status === 'reconnecting'
            ? waking
              ? 'O servidor pode estar reiniciando ou iniciando (até 1 minuto). Seu lugar na mesa continua guardado por um tempo.'
              : 'Sua conexão caiu. Seu lugar na mesa está guardado — tentando voltar.'
            : 'Se esta for a primeira conexão do dia, o servidor pode levar até 1 minuto para acordar.'}
        </span>
        {attempt > 0 && <span className="text-[11px] opacity-70">Tentativa {attempt}</span>}
        {onLogout && <button onClick={onLogout} className="mt-2 px-4 py-2 rounded-lg text-sm stage-btn" style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--panel-border)' }}>Sair</button>}
      </div>
    </div>
  );
}

function ProtectedRoute({ isConnected, isConnecting, playerName, reconnect, onLogout, children }) {
  if (reconnect?.status === 'reconnecting') {
    return <ConnectionScreen status="reconnecting" attempt={reconnect.attempt} onLogout={onLogout} />;
  }
  if (isConnecting && playerName) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--bg-gradient)', color: 'var(--text-muted)' }}>
        <div className="flex flex-col items-center gap-3">
          <div className="animate-spin rounded-full h-8 w-8 border-2 border-t-transparent" style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} />
          <span className="text-sm tracking-widest uppercase">Conectando</span>
        </div>
      </div>
    );
  }
  if (!isConnected || !playerName) {
    return <Navigate to="/" replace />;
  }
  return children;
}


function AppRoutes({ ws, playerId, playerName, setPlayerId, setPlayerName, setWs, theme, onThemeChange }) {
  const navigate = useNavigate();
  const location = useLocation();
  const reconnectAttempted = useRef(false);
  // Com sessão salva, começa "conectando" para não perder a rota ao recarregar (F5 ou aba recarregada pelo Safari).
  const [isConnecting, setIsConnecting] = useState(() => !!(localStorage.getItem('pokerToken') && localStorage.getItem('pokerPlayerName')));
  const [isSiteAdmin, setIsSiteAdmin] = useState(false);
  const [adminPerms, setAdminPerms] = useState([]); // permissões delegadas pelo proprietário (pacotes, mesas, torneios)
  const [reconnect, setReconnect] = useState({ status: 'online', attempt: 0 });
  const [banner, setBanner] = useState(null); // { text, kind }
  const [reality, setReality] = useState(null); // lembrete de tempo de jogo (jogo responsável)
  const bannerTimer = useRef(null);
  const retryTimer = useRef(null);
  const attemptRef = useRef(0);
  const manualClose = useRef(false);
  const currentSocket = useRef(null);
  const lastPong = useRef(Date.now());

  const notify = useCallback((text, kind = 'info') => {
    setBanner({ text, kind });
    clearTimeout(bannerTimer.current);
    bannerTimer.current = setTimeout(() => setBanner(null), 7000);
  }, []);

  const connectAndJoin = useCallback((name, token) => {
    manualClose.current = false;
    clearTimeout(retryTimer.current);
    setIsConnecting(true);
    setSynced(false); // jogadas travadas até o servidor mandar o estado atual da mesa
    const host = window.location.hostname;
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const socket = new WebSocket(WS_URL);
    socket.onopen = () => {
      socket.send(JSON.stringify({ type: 'join', token, device: deviceId() }));
    };
    socket.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.type === 'gameState' || data.type === 'lobbyList' || data.type === 'leftLobby') setSynced(true);
      if (data.type === 'joined') {
        if (!window.location.pathname.startsWith('/game/')) setSynced(true);
        setPlayerId(data.playerId);
        setIsSiteAdmin(!!data.isAdmin);
        setAdminPerms(Array.isArray(data.adminPermissions) ? data.adminPermissions : []);
        setPlayerName(data.username || name);
        localStorage.setItem('pokerPlayerName', data.username || name);
        localStorage.setItem('pokerToken', token);
        setIsConnecting(false);
        attemptRef.current = 0;
        setReconnect({ status: 'online', attempt: 0 });
        lastPong.current = Date.now();
        // app instalado e push ficam ligados à conta (sem pedir permissão de novo)
        reportStandaloneOpen({ force: true });
        relinkPush();

        const currentPath = window.location.pathname;
        if (currentPath.startsWith('/game/')) {
          const lobbyId = currentPath.split('/game/')[1];
          if (lobbyId) {
            socket.send(JSON.stringify({ type: 'joinLobby', lobbyId }));
          } else {
            navigate('/lobby');
          }
        } else if (currentPath !== '/admin' && !currentPath.startsWith('/convite/') && !currentPath.startsWith('/cartas/') && currentPath !== '/21') {
          navigate('/lobby');
        }
      } else if (data.type === 'cg:resume') {
        // partida de Truco/Pife em andamento: volta para a mesa ao reconectar
        const p = window.location.pathname;
        if (!p.startsWith('/cartas/') && !p.startsWith('/game/') && p !== '/admin') navigate(`/cartas/${data.matchId}`);
      } else if (data.type === 'bj:resume') {
        // mesa de 21 com lugar guardado: volta para ela ao reconectar
        const p = window.location.pathname;
        if (p !== '/21' && !p.startsWith('/cartas/') && !p.startsWith('/game/') && p !== '/admin') navigate('/21');
      } else if (data.type === 'pong') {
        lastPong.current = Date.now();
      } else if (data.type === 'realityCheck') {
        setReality(data);
      } else if (data.type === 'error') {
        if (data.code === 'auth_required') {
          localStorage.removeItem('pokerToken');
          localStorage.removeItem('pokerPlayerName');
          setPlayerName('');
          navigate('/');
        }
        if (data.code === 'lobby_not_found') {
          notify(data.message || 'Esta mesa foi encerrada. Você voltou para o salão.', 'error');
          navigate('/lobby');
        } else if (data.message) {
          notify(data.message, 'error');
        }
        setIsConnecting(false);
      }
    };
    socket.onclose = (ev) => {
      if (socket !== currentSocket.current) return; // conexão antiga, já substituída
      setIsSiteAdmin(false);
      setIsConnecting(false);
      const finalClose = manualClose.current || ev.code === 4001 || ev.code === 4000;
      if (ev.code === 4001) {
        localStorage.removeItem('pokerToken');
        localStorage.removeItem('pokerPlayerName');
        notify('Sua conta foi bloqueada pelo administrador.', 'error');
      } else if (ev.code === 4000) {
        notify('Sua conta foi aberta em outro lugar. Esta sessão foi encerrada.', 'error');
      }
      if (finalClose || !localStorage.getItem('pokerToken')) {
        setWs(null);
        setPlayerId(null);
        if (ev.code === 4001 || ev.code === 4000) navigate('/');
        return;
      }
      // Queda inesperada: tenta voltar com intervalos crescentes (1s, 2s, 4s, 8s… até 15s).
      attemptRef.current += 1;
      const n = attemptRef.current;
      setReconnect({ status: 'reconnecting', attempt: n });
      const delay = Math.min(15000, 1000 * 2 ** Math.min(n - 1, 4));
      clearTimeout(retryTimer.current);
      retryTimer.current = setTimeout(() => {
        const t = localStorage.getItem('pokerToken');
        if (t && !manualClose.current) connectAndJoin(name, t);
      }, ev.code === 4008 ? Math.max(delay, 10000) : delay);
    };
    socket.onerror = () => {
      setIsConnecting(false);
    };
    currentSocket.current = socket;
    setWs(socket);
  }, [navigate, setPlayerId, setPlayerName, setWs, notify]);

  const disconnect = useCallback(() => {
    manualClose.current = true;
    clearTimeout(retryTimer.current);
    attemptRef.current = 0;
    setReconnect({ status: 'online', attempt: 0 });
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.close();
    }
    setWs(null);
    setPlayerId(null);
    setPlayerName('');
    const token = localStorage.getItem('pokerToken');
    if (token) {
      fetch(`${API_BASE}/api/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) }).catch(() => {});
    }
    localStorage.removeItem('pokerPlayerName');
    localStorage.removeItem('pokerToken');
    localStorage.removeItem('pokerRoomId');
    setIsSiteAdmin(false);
    setIsConnecting(false);
  }, [ws, setWs, setPlayerId, setPlayerName]);

  // Acessibilidade: o tamanho do texto muda ao entrar e sair da mesa (na mesa fica no máximo 125%)
  useEffect(() => { applyA11y(location.pathname); }, [location.pathname]);

  // Celular: ao voltar do segundo plano, desbloquear a tela ou trocar Wi-Fi/rede móvel, a conexão pode ter morrido sem aviso.
  // Confere com um ping; sem resposta em 3 s (ou socket fechado), reconecta já e o servidor reenvia o estado da mesa.
  useEffect(() => {
    let probe = null;
    const check = (why) => {
      const token = localStorage.getItem('pokerToken');
      const name = localStorage.getItem('pokerPlayerName');
      if (!token || !name || manualClose.current) return;
      const sock = currentSocket.current;
      const restart = () => {
        if (currentSocket.current === sock && sock) { try { sock.close(4100, why); } catch { /* já fechado */ } }
        clearTimeout(retryTimer.current);
        attemptRef.current = 0;
        connectAndJoin(name, token);
      };
      if (!sock || sock.readyState === WebSocket.CLOSED || sock.readyState === WebSocket.CLOSING) { restart(); return; }
      if (sock.readyState !== WebSocket.OPEN) return;
      const sentAt = Date.now();
      try { sock.send(JSON.stringify({ type: 'ping', t: sentAt })); } catch { restart(); return; }
      clearTimeout(probe);
      probe = setTimeout(() => { if (lastPong.current < sentAt) restart(); }, 3000);
    };
    const onVisible = () => { if (document.visibilityState === 'visible') check('visible'); };
    const onOnline = () => check('online');
    const conn = navigator.connection;
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    window.addEventListener('pageshow', onVisible);
    conn?.addEventListener?.('change', onOnline);
    return () => {
      clearTimeout(probe);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pageshow', onVisible);
      conn?.removeEventListener?.('change', onOnline);
    };
  }, [connectAndJoin]);

  useEffect(() => {
    if (!ws && !playerId && !reconnectAttempted.current) {
      const savedName = localStorage.getItem('pokerPlayerName');
      const savedToken = localStorage.getItem('pokerToken');
      if (savedName && savedToken) {
        reconnectAttempted.current = true;
        setPlayerName(savedName);
        connectAndJoin(savedName, savedToken);
      }
    }
  }, [ws, playerId, connectAndJoin, setPlayerName]);

  const handleLogin = useCallback((name, token) => {
    if (!name || !token) return;
    setPlayerName(name);
    connectAndJoin(name, token);
  }, [connectAndJoin, setPlayerName]);

  const handleCreateLobby = useCallback((settings) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'createLobby', settings }));
    }
  }, [ws]);

  const handleJoinLobby = useCallback((lobbyId, password = '') => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'joinLobby', lobbyId, password }));
    }
  }, [ws]);

  const handleReturnToLobby = useCallback(() => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'returnToLobby' }));
    }
    navigate('/lobby');
  }, [ws, navigate]);

  const handleLeaveLobby = useCallback(() => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'leaveLobby' }));
    }
    navigate('/lobby');
  }, [ws, navigate]);

  const handleLogout = useCallback(() => {
    disconnect();
    navigate('/');
  }, [disconnect, navigate]);

  const onMessage = useCallback((event) => {
    const data = JSON.parse(event.data);
    if (data.type === 'lobbyCreated' || data.type === 'joinedLobby') {
      navigate(`/game/${data.lobbyId}`);
    } else if (data.type === 'leftLobby') {
      navigate('/lobby');
    } else if (data.type === 'error') {
      if (data.code === 'lobby_not_found') return; // tratado pelo handler da conexão
      if (data.message) notify(data.message, 'error');
    } else if (data.type === 'waitlisted') {
      notify('A mesa está cheia. Você entrou na lista de espera.');
    }
  }, [navigate, notify]);

  useEffect(() => {
    if (!ws) return;
    ws.addEventListener('message', onMessage);
    return () => ws.removeEventListener('message', onMessage);
  }, [ws, onMessage]);

  const isConnected = ws && ws.readyState === WebSocket.OPEN && playerId;

  return (
    <>
    {reality && <RealityCheck data={reality} onClose={() => setReality(null)} onLeave={() => { setReality(null); handleReturnToLobby(); }} />}
    {banner && (
      <div role="alert" className="fixed left-1/2 -translate-x-1/2 z-[3000] px-4 py-2 rounded-xl text-sm shadow-2xl max-w-[92vw] text-center"
        style={{ top: 'calc(env(safe-area-inset-top, 0px) + 8px)', background: banner.kind === 'error' ? '#7a2f2f' : 'var(--panel-bg)', color: '#fff', border: '1px solid var(--panel-border)' }}
        onClick={() => setBanner(null)}>
        {banner.text}
      </div>
    )}
    <UpdateBanner />
    <Routes>
      <Route path="/" element={
        isConnected ? <Navigate to="/lobby" replace />
          : isConnecting ? <ConnectionScreen status="connecting" attempt={0} onLogout={handleLogout} />
            : <Arena renderAuth={(mode, intro) => <LoginPage key={`${mode}|${intro}`} onLogin={handleLogin} initialMode={mode} intro={intro} />} />
      } />
      <Route path="/lobby" element={
        <ProtectedRoute isConnected={isConnected} isConnecting={isConnecting} playerName={playerName} reconnect={reconnect} onLogout={handleLogout}>
          <LobbyList
            ws={ws}
            playerName={playerName}
            isAdmin={isSiteAdmin || adminPerms.length > 0}
            theme={theme}
            onThemeChange={onThemeChange}
            onCreateLobby={handleCreateLobby}
            onJoinLobby={handleJoinLobby}
            onLogout={handleLogout}
          />
        </ProtectedRoute>
      } />
      <Route path="/convite/:lobbyId" element={
        reconnect.status === 'reconnecting'
          ? <ConnectionScreen status="reconnecting" attempt={reconnect.attempt} onLogout={handleLogout} />
          : isConnected
            ? <InvitePage ws={ws} onGoLobby={() => navigate('/lobby')} />
            : isConnecting && playerName
              ? <ConnectionScreen status="connecting" attempt={0} />
              : <LoginPage onLogin={handleLogin} invite />
      } />
      <Route path="/admin" element={
        <ProtectedRoute isConnected={isConnected} isConnecting={isConnecting} playerName={playerName} reconnect={reconnect} onLogout={handleLogout}>
          {isSiteAdmin || adminPerms.length > 0 ? <AdminPanel onLogout={handleLogout} /> : <Navigate to="/lobby" replace />}
        </ProtectedRoute>
      } />
      <Route path="/21" element={
        <ProtectedRoute isConnected={isConnected} isConnecting={isConnecting} playerName={playerName} reconnect={reconnect} onLogout={handleLogout}>
          <BlackjackPage ws={ws} />
        </ProtectedRoute>
      } />
      <Route path="/cartas/:matchId" element={
        <ProtectedRoute isConnected={isConnected} isConnecting={isConnecting} playerName={playerName} reconnect={reconnect} onLogout={handleLogout}>
          <CardMatchPage ws={ws} />
        </ProtectedRoute>
      } />
      <Route path="/game/:lobbyId" element={
        <ProtectedRoute isConnected={isConnected} isConnecting={isConnecting} playerName={playerName} reconnect={reconnect} onLogout={handleLogout}>
          <GamePage
            ws={ws}
            playerId={playerId}
            playerName={playerName}
            theme={theme}
            onThemeChange={onThemeChange}
            handleReturnToLobby={handleReturnToLobby}
            handleLeaveLobby={handleLeaveLobby}
            handleLogout={handleLogout}
          />
        </ProtectedRoute>
      } />
    </Routes>
    </>
  );
}

/** Entrada por link de convite: leva à mesa certa, pedindo a senha quando a mesa for protegida. */
function InvitePage({ ws, onGoLobby }) {
  const { lobbyId } = useParams();
  const [state, setState] = useState({ phase: 'joining', message: '' });
  const [password, setPassword] = useState('');
  const sent = useRef(false);

  const tryJoin = useCallback((pw = '') => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      setState({ phase: 'joining', message: '' });
      ws.send(JSON.stringify({ type: 'joinLobby', lobbyId, password: pw }));
    }
  }, [ws, lobbyId]);

  useEffect(() => {
    if (!ws) return;
    const onMsg = (event) => {
      const d = JSON.parse(event.data);
      if (d.type !== 'error') return;
      if (d.code === 'password_required') setState({ phase: 'password', message: '' });
      else if (d.code === 'wrong_password') setState({ phase: 'password', message: 'Senha incorreta. Tente de novo.' });
      else if (d.code === 'lobby_not_found') setState({ phase: 'ended', message: 'Esta mesa foi encerrada ou o link não é mais válido.' });
      else if (d.code === 'no_room_access') setState({ phase: 'denied', message: d.message });
      else if (d.message) setState({ phase: 'denied', message: d.message });
    };
    ws.addEventListener('message', onMsg);
    if (!sent.current) { sent.current = true; tryJoin(''); }
    return () => ws.removeEventListener('message', onMsg);
  }, [ws, tryJoin]);

  const box = { background: 'var(--panel-bg)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' };
  return (
    <div className="min-h-screen flex items-center justify-center safe-screen" style={{ background: 'var(--bg-gradient)' }}>
      <div className="w-full max-w-sm rounded-2xl p-6 text-center" style={box}>
        <h1 className="text-xl font-bold mb-2" style={{ fontFamily: 'var(--font-display)' }}>Convite para a mesa</h1>
        {state.phase === 'joining' && <p style={{ color: 'var(--text-muted)' }}>Entrando na mesa…</p>}
        {state.phase === 'password' && (
          <form onSubmit={(e) => { e.preventDefault(); tryJoin(password); }} className="space-y-3">
            <p style={{ color: 'var(--text-muted)' }}>Esta mesa tem senha. Digite a senha que o anfitrião passou.</p>
            {state.message && <p role="alert" style={{ color: '#ff8a8a' }}>{state.message}</p>}
            <input type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Senha da mesa"
              className="w-full px-4 py-3 rounded-xl outline-none" style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)', fontSize: 16 }} />
            <button type="submit" disabled={!password} className="w-full stage-btn font-bold rounded-xl disabled:opacity-50" style={{ background: 'var(--button-primary)', color: '#10131c' }}>Entrar</button>
          </form>
        )}
        {(state.phase === 'ended' || state.phase === 'denied') && (
          <div className="space-y-3">
            <p role="alert" style={{ color: '#ff8a8a' }}>{state.message}</p>
            <button onClick={onGoLobby} className="w-full stage-btn font-bold rounded-xl" style={{ background: 'var(--button-primary)', color: '#10131c' }}>Ir para o salão</button>
          </div>
        )}
      </div>
    </div>
  );
}

function GamePage({ ws, playerId, playerName, theme, onThemeChange, handleReturnToLobby, handleLeaveLobby, handleLogout }) {
  const { lobbyId } = useParams();
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    if (!ws) return;
    const checkAdmin = (event) => {
      const data = JSON.parse(event.data);
      if (data.type === 'gameState' && data.state?.adminId === playerId) {
        setIsAdmin(true);
      }
    };
    ws.addEventListener('message', checkAdmin);
    return () => ws.removeEventListener('message', checkAdmin);
  }, [ws, playerId]);

  if (!ws || !playerId) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--bg-gradient)', color: 'var(--text-muted)' }}>
        <div className="flex flex-col items-center gap-3">
          <div className="animate-spin rounded-full h-8 w-8 border-2 border-t-transparent" style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} />
          <span className="text-sm tracking-widest uppercase">Carregando mesa</span>
        </div>
      </div>
    );
  }

  return (
    <GameTable
      ws={ws}
      playerId={playerId}
      lobbyId={lobbyId}
      isAdmin={isAdmin}
      theme={theme}
      onThemeChange={onThemeChange}
      onReturnToLobby={handleReturnToLobby}
      onLeaveLobby={handleLeaveLobby}
    />
  );
}

export default function App() {
  const [playerId, setPlayerId] = useState(null);
  const [playerName, setPlayerName] = useState(() => (localStorage.getItem('pokerToken') && localStorage.getItem('pokerPlayerName')) || '');
  const [ws, setWs] = useState(null);
  const [theme, setTheme] = useState(() => loadTheme());

  const onThemeChange = useCallback((t) => {
    setTheme(t);
    saveTheme(t);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.className = root.className.replace(/theme-\w+/g, '').trim();
    root.classList.add(`theme-${theme}`);
  }, [theme]);

  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AppRoutes
        ws={ws}
        playerId={playerId}
        playerName={playerName}
        setPlayerId={setPlayerId}
        setPlayerName={setPlayerName}
        setWs={setWs}
        theme={theme}
        onThemeChange={onThemeChange}
      />
    </BrowserRouter>
  );
}