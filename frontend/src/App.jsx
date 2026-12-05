import React, { useState, useEffect, useRef, useCallback } from 'react';
import { BrowserRouter, Routes, Route, useNavigate, useParams, useLocation, Navigate } from 'react-router-dom';
import GameTable from './GameTable.jsx';
import LobbyList from './LobbyList.jsx';
import AdminPanel from './AdminPanel.jsx';
import { SuitSpade } from './components/icons.jsx';
import { WS_PORT, API_BASE } from './constants.js';

const AUTH_ERRORS = {
  invalid_username: 'Usuário inválido: use 3 a 15 letras, números ou _.',
  invalid_password: 'A senha deve ter entre 8 e 128 caracteres.',
  username_taken: 'Esse nome de usuário já está em uso.',
  invalid_credentials: 'Usuário ou senha incorretos.',
  too_many_requests: 'Muitas tentativas. Aguarde um minuto e tente de novo.',
  pending_approval: 'Seu cadastro ainda aguarda a aprovação do administrador.',
  blocked: 'Esta conta está bloqueada. Fale com o administrador.',
};

function LoginPage({ onLogin }) {
  const [mode, setMode] = useState('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const nameInputRef = useRef(null);

  useEffect(() => { nameInputRef.current?.focus(); }, [mode]);

  const handleSubmit = async () => {
    if (loading) return;
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/${mode === 'login' ? 'login' : 'register'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = await res.json();
      if (data.error) setError(AUTH_ERRORS[data.error] || 'Não foi possível entrar. Tente novamente.');
      else if (data.pending) {
        setMode('login');
        setPassword('');
        setNotice('Cadastro enviado! Assim que o administrador aprovar, você poderá entrar com este usuário e senha.');
      } else onLogin(data.username, data.token);
    } catch {
      setError('Não foi possível conectar ao servidor.');
    } finally {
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
    <div className="min-h-screen flex items-center justify-center p-4" style={{ background: 'var(--bg-gradient)' }}>
      <div
        className="w-full max-w-md rounded-2xl shadow-2xl p-8 animate-fadeIn"
        style={{
          background: 'var(--panel-bg)',
          border: '1px solid var(--panel-border)',
          backdropFilter: 'blur(14px)',
          WebkitBackdropFilter: 'blur(14px)',
        }}
      >
        <div className="flex flex-col items-center mb-6">
          <div
            className="w-16 h-16 rounded-2xl flex items-center justify-center mb-4"
            style={{
              background: 'linear-gradient(150deg, rgba(212,175,55,0.28), rgba(212,175,55,0.06))',
              border: '1px solid var(--accent-soft)',
              color: 'var(--accent)',
              boxShadow: '0 0 40px var(--accent-soft)',
            }}
          >
            <SuitSpade size={34} />
          </div>
          <h1 className="text-2xl font-bold tracking-[0.12em] uppercase text-center leading-tight" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}>
            Strategy Poker Club
          </h1>
          <p className="text-xs mt-2 tracking-[0.25em] uppercase" style={{ color: 'var(--text-muted)' }}>
            Texas Hold&rsquo;em
          </p>
        </div>

        <div className="flex mb-5">
          <button className="flex-1 pb-2 text-sm font-semibold tracking-wide" style={tabStyle(mode === 'login')} onClick={() => { setMode('login'); setError(''); }}>
            Entrar
          </button>
          <button className="flex-1 pb-2 text-sm font-semibold tracking-wide" style={tabStyle(mode === 'register')} onClick={() => { setMode('register'); setError(''); }}>
            Criar conta
          </button>
        </div>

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
        {notice && <p className="text-sm mb-3" style={{ color: '#5fd08a' }} role="status">{notice}</p>}
        {error && <p className="text-sm mb-3" style={{ color: '#ff6b6b' }} role="alert">{error}</p>}
        <button
          onClick={handleSubmit}
          disabled={loading || !username.trim() || !password}
          className="w-full font-bold py-3 rounded-xl transition-all hover:brightness-110 active:scale-[0.98] disabled:opacity-50"
          style={{ background: 'var(--button-primary)', color: '#10131c', boxShadow: '0 6px 20px var(--accent-soft)' }}
        >
          {loading ? 'Aguarde…' : mode === 'login' ? 'Entrar no salão' : 'Enviar cadastro'}
        </button>
        {mode === 'register' && (
          <p className="text-xs mt-4 text-center" style={{ color: 'var(--text-muted)' }}>
            O cadastro precisa ser aprovado pelo administrador. Você começa com 10.000 fichas virtuais, que não têm valor em dinheiro.
          </p>
        )}
      </div>
    </div>
  );
}

function ProtectedRoute({ isConnected, isConnecting, playerName, children }) {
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

const THEMES = ['midnight', 'emerald', 'crimson', 'frost', 'neon', 'aurora'];

function AppRoutes({ ws, playerId, playerName, setPlayerId, setPlayerName, setWs, theme, onThemeChange }) {
  const navigate = useNavigate();
  const location = useLocation();
  const reconnectAttempted = useRef(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isSiteAdmin, setIsSiteAdmin] = useState(false);

  const connectAndJoin = useCallback((name, token) => {
    setIsConnecting(true);
    const host = window.location.hostname;
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const socket = new WebSocket(API_BASE.replace(/^http/, 'ws'));
    socket.onopen = () => {
      socket.send(JSON.stringify({ type: 'join', token }));
    };
    socket.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.type === 'joined') {
        setPlayerId(data.playerId);
        setIsSiteAdmin(!!data.isAdmin);
        setPlayerName(data.username || name);
        localStorage.setItem('pokerPlayerName', data.username || name);
        localStorage.setItem('pokerToken', token);
        setIsConnecting(false);

        const currentPath = location.pathname;
        if (currentPath.startsWith('/game/')) {
          const lobbyId = currentPath.split('/game/')[1];
          if (lobbyId) {
            socket.send(JSON.stringify({ type: 'joinLobby', lobbyId }));
          } else {
            navigate('/lobby');
          }
        } else if (currentPath !== '/admin') {
          navigate('/lobby');
        }
      } else if (data.type === 'error') {
        if (data.code === 'auth_required') {
          localStorage.removeItem('pokerToken');
          localStorage.removeItem('pokerPlayerName');
          setPlayerName('');
          navigate('/');
        }
        alert(data.message);
        setIsConnecting(false);
      }
    };
    socket.onclose = (ev) => {
      if (ev.code === 4001) {
        localStorage.removeItem('pokerToken');
        localStorage.removeItem('pokerPlayerName');
        alert('Sua conta foi bloqueada pelo administrador.');
      } else if (ev.code === 4000) {
        alert('Sua conta foi aberta em outro lugar. Esta sessão foi encerrada.');
      }
      setIsSiteAdmin(false);
      console.log('WebSocket disconnected');
      setWs(null);
      setPlayerId(null);
      setIsConnecting(false);
    };
    socket.onerror = (err) => {
      console.error('WebSocket error:', err);
      setIsConnecting(false);
    };
    setWs(socket);
  }, [navigate, setPlayerId, setPlayerName, setWs, location.pathname]);

  const disconnect = useCallback(() => {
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
      alert(data.message);
    } else if (data.type === 'waitlisted') {
      alert('A mesa está cheia. Você entrou na lista de espera.');
    }
  }, [navigate]);

  useEffect(() => {
    if (!ws) return;
    ws.addEventListener('message', onMessage);
    return () => ws.removeEventListener('message', onMessage);
  }, [ws, onMessage]);

  const isConnected = ws && ws.readyState === WebSocket.OPEN && playerId;

  return (
    <Routes>
      <Route path="/" element={<LoginPage onLogin={handleLogin} />} />
      <Route path="/lobby" element={
        <ProtectedRoute isConnected={isConnected} isConnecting={isConnecting} playerName={playerName}>
          <LobbyList
            ws={ws}
            playerName={playerName}
            isAdmin={isSiteAdmin}
            onCreateLobby={handleCreateLobby}
            onJoinLobby={handleJoinLobby}
            onLogout={handleLogout}
          />
        </ProtectedRoute>
      } />
      <Route path="/admin" element={
        <ProtectedRoute isConnected={isConnected} isConnecting={isConnecting} playerName={playerName}>
          {isSiteAdmin ? <AdminPanel onLogout={handleLogout} /> : <Navigate to="/lobby" replace />}
        </ProtectedRoute>
      } />
      <Route path="/game/:lobbyId" element={
        <ProtectedRoute isConnected={isConnected} isConnecting={isConnecting} playerName={playerName}>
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
  const [playerName, setPlayerName] = useState('');
  const [ws, setWs] = useState(null);
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem('pokerTheme');
    return THEMES.includes(saved) ? saved : 'midnight';
  });

  const onThemeChange = useCallback((t) => {
    setTheme(t);
    localStorage.setItem('pokerTheme', t);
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