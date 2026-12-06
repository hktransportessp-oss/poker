import { roundNamePt } from './utils/ptbr.js';
import { API_BASE } from './constants.js';
import { BRAND_NAME } from './brand.js';
import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import LedgerModal from './components/LedgerModal.jsx';
import HelpModal from './components/HelpModal.jsx';
import CreateLobbyModal from './CreateLobbyModal.jsx';
import {
  IconUsers,
  IconCards,
  IconCoins,
  IconLock,
  IconCrown,
  IconPlus,
  IconLogout,
  SuitSpade,
} from './components/icons.jsx';

function formatChips(amount) {
  if (amount >= 1_000_000) return (amount / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'M';
  if (amount >= 1_000) return (amount / 1_000).toFixed(1).replace(/\.0$/, '') + 'K';
  return amount.toString();
}

export default function LobbyList({ ws, playerName, isAdmin, onCreateLobby, onJoinLobby, onLogout }) {
  const navigate = useNavigate();
  const [showLedger, setShowLedger] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [rooms, setRooms] = useState([]);
  const [roomsLoaded, setRoomsLoaded] = useState(false);
  const [selectedRoom, setSelectedRoom] = useState(null);
  const selectedRef = useRef(null);
  useEffect(() => { selectedRef.current = selectedRoom; }, [selectedRoom]);

  const chooseRoom = (roomId) => {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'selectRoom', roomId }));
  };
  const [lobbies, setLobbies] = useState([]);
  const [onlinePlayers, setOnlinePlayers] = useState([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const chatContainerRef = useRef(null);
  const [chips, setChips] = useState(null);
  const [bonusReadyAt, setBonusReadyAt] = useState(0);
  const [bonusMsg, setBonusMsg] = useState('');
  const lastFetchRef = useRef(0);

  const refreshWallet = async (force = false) => {
    const token = localStorage.getItem('pokerToken');
    if (!token) return;
    if (!force && Date.now() - lastFetchRef.current < 1500) return;
    lastFetchRef.current = Date.now();
    try {
      const r = await fetch(`${API_BASE}/api/me`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
      if (!r.ok) return;
      const d = await r.json();
      setChips(d.chips);
      setBonusReadyAt(d.bonusReadyAt || 0);
    } catch { /* offline: keep the last known balance */ }
  };

  const claimBonus = async () => {
    const token = localStorage.getItem('pokerToken');
    setBonusMsg('');
    try {
      const r = await fetch(`${API_BASE}/api/bonus`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
      const d = await r.json();
      if (d.error === 'cooldown') {
        const h = Math.max(1, Math.ceil((d.readyAt - Date.now()) / 3600000));
        setBonusMsg(`Volte em ${h}h`);
        setBonusReadyAt(d.readyAt);
      } else if (d.chips != null) {
        setChips(d.chips);
        setBonusReadyAt(d.readyAt);
        setBonusMsg(`+${d.amount.toLocaleString('pt-BR')} fichas!`);
      }
    } catch { setBonusMsg('Sem conexão'); }
    setTimeout(() => setBonusMsg(''), 4000);
  };

  useEffect(() => { refreshWallet(true); }, []);

  useEffect(() => {
    if (!ws) return;

    const handleMessages = (event) => {
      const data = JSON.parse(event.data);
      if (data.type === 'rooms') {
        const list = data.rooms || [];
        setRooms(list);
        setRoomsLoaded(true);
        const has = (id) => id && list.some((r) => r.id === id);
        if (data.current !== undefined) {
          // Resposta ao pedido feito ao abrir o salão: volta para a última sala usada.
          const stored = localStorage.getItem('pokerRoomId');
          const target = has(data.current) ? data.current : has(stored) ? stored : list.length === 1 ? list[0].id : null;
          if (target) chooseRoom(target); else setSelectedRoom(null);
        } else if (selectedRef.current && !has(selectedRef.current)) {
          setSelectedRoom(null);
        } else if (!selectedRef.current && list.length === 1) {
          chooseRoom(list[0].id);
        }
      } else if (data.type === 'roomSelected') {
        setSelectedRoom(data.roomId);
        if (data.roomId) localStorage.setItem('pokerRoomId', data.roomId); else localStorage.removeItem('pokerRoomId');
        setChatMessages([]);
        if (!data.roomId) { setLobbies([]); setOnlinePlayers([]); }
      } else if (data.type === 'lobbyList') {
        setLobbies(data.lobbies || []);
        refreshWallet();
      } else if (data.type === 'onlinePlayers') {
        setOnlinePlayers(data.players || []);
      } else if (data.type === 'chat' && data.sender !== 'SYSTEM') {
        setChatMessages(prev => [...prev, { sender: data.sender, text: data.message, isSystem: false }]);
        setTimeout(() => {
          chatContainerRef.current?.scrollTo(0, chatContainerRef.current.scrollHeight);
        }, 10);
      } else if (data.type === 'generalChatHistory') {
        setChatMessages((data.messages || []).map(m => ({ ...m, isSystem: false })));
      }
    };

    const requestLobbyList = () => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'getRooms' }));
        ws.send(JSON.stringify({ type: 'listLobbies' }));
      }
    };

    ws.addEventListener('message', handleMessages);

    if (ws.readyState === WebSocket.OPEN) {
      requestLobbyList();
    } else {
      ws.addEventListener('open', requestLobbyList, { once: true });
    }

    return () => {
      ws.removeEventListener('message', handleMessages);
      ws.removeEventListener('open', requestLobbyList);
    };
  }, [ws]);

  const handleCreate = (settings) => {
    onCreateLobby(settings);
    setShowCreateModal(false);
  };

  const handleJoin = (lobby) => {
    if (lobby.hasPassword) {
      const password = prompt('Esta mesa tem senha. Digite a senha:');
      if (password === null) return;
      onJoinLobby(lobby.id, password);
    } else {
      onJoinLobby(lobby.id);
    }
  };

  const handleSendChat = () => {
    if (chatInput.trim() && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'lobbyChat', message: chatInput.trim() }));
      setChatInput('');
    }
  };

  return (
    <div className="min-h-screen p-4 md:p-6" style={{ background: 'var(--bg-gradient)' }}>
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <div className="flex flex-wrap justify-between items-center gap-3 mb-8">
          <div className="flex items-center gap-3">
            <div
              className="w-11 h-11 rounded-xl flex items-center justify-center shadow-lg"
              style={{
                background: 'linear-gradient(150deg, rgba(212,175,55,0.25), rgba(212,175,55,0.05))',
                border: '1px solid var(--accent-soft)',
                color: 'var(--accent)',
              }}
            >
              <SuitSpade size={24} />
            </div>
            <div>
              <h1
                className="text-2xl font-bold tracking-wide"
                style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}
              >
                {BRAND_NAME}
              </h1>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Salão de mesas</p>
            </div>
          </div>
          <div className="flex gap-2 items-center">
            <span
              className="text-sm px-3 py-2 rounded-lg"
              style={{ color: 'var(--text-muted)', background: 'var(--panel-bg)', border: '1px solid var(--panel-border)' }}
            >
              <span style={{ color: 'var(--text-primary)' }} className="font-semibold">{playerName}</span>
            </span>
            {chips != null && (
              <span
                className="text-sm px-3 py-2 rounded-lg flex items-center gap-1.5 font-semibold"
                style={{ color: 'var(--accent)', background: 'var(--panel-bg)', border: '1px solid var(--panel-border)' }}
                title="Seu saldo de fichas virtuais"
              >
                <IconCoins size={14} /> {chips.toLocaleString('pt-BR')}
              </span>
            )}
            <button
              onClick={claimBonus}
              disabled={Date.now() < bonusReadyAt}
              className="px-3 py-2 rounded-lg text-sm font-medium transition-all hover:brightness-125 disabled:opacity-40"
              style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--panel-border)' }}
              title="Receba fichas grátis uma vez por dia"
            >
              {bonusMsg || (Date.now() < bonusReadyAt ? 'Bônus coletado' : '🎁 Bônus diário')}
            </button>
            <button
              onClick={() => setShowHelp(true)}
              className="px-3 py-2 rounded-lg text-sm font-medium transition-all hover:brightness-125"
              style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--panel-border)' }}
            >
              Regras e ajuda
            </button>
            <button
              onClick={() => setShowLedger(true)}
              className="px-3 py-2 rounded-lg text-sm font-medium transition-all hover:brightness-125"
              style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--panel-border)' }}
              title="Histórico das suas fichas"
            >
              Extrato
            </button>
            {isAdmin && (
              <button
                onClick={() => navigate('/admin')}
                className="px-3 py-2 rounded-lg text-sm font-semibold transition-all hover:brightness-125"
                style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--panel-border)' }}
              >
                ⚙ Painel admin
              </button>
            )}
            <button
              onClick={onLogout}
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all hover:brightness-125"
              style={{
                background: 'rgba(220, 70, 70, 0.12)',
                color: '#e07a7a',
                border: '1px solid rgba(220, 70, 70, 0.35)',
              }}
            >
              <IconLogout /> Sair
            </button>
            <button
              onClick={() => setShowCreateModal(true)}
              disabled={!selectedRoom}
              title={selectedRoom ? undefined : 'Escolha uma sala primeiro'}
              className="flex items-center gap-2 px-4 py-2 rounded-lg font-semibold transition-all hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed"
              style={{
                background: 'var(--button-primary)',
                color: '#10131c',
                boxShadow: '0 4px 14px var(--accent-soft)',
              }}
            >
              <IconPlus /> Criar mesa
            </button>
          </div>
        </div>

        {/* Salas */}
        {rooms.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-6" role="tablist" aria-label="Salas">
            {rooms.map((r) => (
              <button
                key={r.id}
                role="tab"
                aria-selected={selectedRoom === r.id}
                onClick={() => chooseRoom(r.id)}
                title={r.description || undefined}
                className="px-4 py-2 rounded-lg text-sm font-semibold transition-all"
                style={selectedRoom === r.id
                  ? { background: 'var(--button-primary)', color: '#10131c', boxShadow: '0 4px 14px var(--accent-soft)' }
                  : { background: 'var(--panel-bg)', color: 'var(--text-primary)', border: '1px solid var(--panel-border)' }}
              >
                {r.name}
              </button>
            ))}
          </div>
        )}
        {roomsLoaded && rooms.length === 0 && (
          <div className="rounded-xl p-6 mb-8 text-center" style={{ background: 'var(--panel-bg)', border: '1px solid var(--panel-border)', color: 'var(--text-muted)' }}>
            <p className="font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>Você ainda não foi liberado para nenhuma sala.</p>
            <p className="text-sm">{isAdmin ? 'Crie uma sala no Painel admin.' : 'Peça ao administrador para liberar o seu acesso.'}</p>
          </div>
        )}
        {rooms.length > 0 && !selectedRoom && (
          <p className="text-center mb-8" style={{ color: 'var(--text-muted)' }}>Escolha uma sala acima para ver as mesas.</p>
        )}

        {/* Table cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
          {lobbies.map(lobby => (
            <div
              key={lobby.id}
              className="rounded-xl p-5 transition-all duration-200 cursor-pointer hover:-translate-y-0.5"
              style={{
                background: 'var(--panel-bg)',
                border: '1px solid var(--panel-border)',
                boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
              }}
              onClick={() => handleJoin(lobby)}
            >
              <div className="flex justify-between items-start mb-3">
                <div>
                  <h3 className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>{lobby.name}{lobby.official ? <span title="Mesa oficial do clube" className="ml-2 text-xs" style={{ color: 'var(--accent)' }}>★ oficial</span> : null}</h3>
                  {lobby.description && (
                    <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>{lobby.description}</p>
                  )}
                </div>
                {lobby.hasPassword && (
                  <span title="Protegida por senha" style={{ color: 'var(--accent)' }}>
                    <IconLock size={16} />
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs mb-3" style={{ color: 'var(--text-muted)' }}>
                <div className="flex items-center gap-1.5">
                  <IconUsers size={13} />
                  <span>Jogadores:</span>
                  <span style={{ color: 'var(--text-primary)' }} className="font-semibold">{lobby.playerCount}/{lobby.maxPlayers}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <IconCards size={13} />
                  <span>Ativos:</span>
                  <span style={{ color: 'var(--text-primary)' }} className="font-semibold">{lobby.activePlayerCount}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <IconCoins size={13} />
                  <span>Blinds:</span>
                  <span style={{ color: 'var(--text-primary)' }} className="font-semibold">{lobby.smallBlind}/{lobby.bigBlind}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <IconCoins size={13} />
                  <span>Fichas:</span>
                  <span style={{ color: 'var(--text-primary)' }} className="font-semibold">{formatChips(lobby.startingChips)}</span>
                </div>
                {lobby.handInProgress && (
                  <div className="col-span-2 flex justify-between mt-1 px-2 py-1 rounded-md" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
                    <span>Pote: {formatChips(lobby.totalPot)}</span>
                    <span className="capitalize font-semibold">{roundNamePt(lobby.currentRound)}</span>
                  </div>
                )}
              </div>

              <div className="flex justify-between items-center text-xs mb-2" style={{ color: 'var(--text-muted)' }}>
                {lobby.waitingCount > 0 && <span style={{ color: 'var(--accent)' }}>Fila: {lobby.waitingCount}</span>}
                <span
                  className="uppercase text-[10px] tracking-wider px-2 py-0.5 rounded-full"
                  style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--panel-border)' }}
                >
                  {lobby.mode === 'cash' ? 'Cash' : 'Torneio'}
                  {lobby.tournament ? ({ registration: lobby.tournament.startAt ? ` · ${new Date(lobby.tournament.startAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}` : ' · inscrições', running: ` · nível ${lobby.tournament.level}`, finished: ' · encerrado' }[lobby.tournament.status] || '') : ''}
                </span>
              </div>

              {lobby.topScore && lobby.topScore.name && (
                <div className="text-xs flex items-center gap-1.5 pt-2" style={{ borderTop: '1px solid var(--panel-border)', color: 'var(--accent)' }}>
                  <IconCrown size={13} />
                  Top: {lobby.topScore.name} ({lobby.topScore.score} pts)
                </div>
              )}
            </div>
          ))}
          {lobbies.length === 0 && (
            <div className="col-span-full text-center py-12" style={{ color: 'var(--text-muted)' }}>
              {selectedRoom ? 'Nenhuma mesa disponível nesta sala. Crie uma!' : ''}
            </div>
          )}
        </div>

        {/* Chat & players */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 rounded-xl p-4" style={{ background: 'var(--panel-bg)', border: '1px solid var(--panel-border)' }}>
            <h3 className="text-sm font-bold mb-3 tracking-wide uppercase" style={{ color: 'var(--accent)' }}>Chat geral</h3>
            <div
              ref={chatContainerRef}
              className="h-32 overflow-y-auto mb-3 text-sm space-y-1 pr-2"
            >
              {chatMessages.map((m, i) => (
                <div key={i} style={{ color: 'var(--text-muted)' }}>
                  <span style={{ color: 'var(--accent)' }} className="font-bold">{m.sender}: </span>
                  <span style={{ color: 'var(--text-primary)' }}>{m.text || m.message}</span>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Digite uma mensagem..."
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSendChat()}
                className="flex-1 rounded-lg px-4 py-2 outline-none"
                style={{
                  background: 'rgba(255,255,255,0.04)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--panel-border)',
                }}
              />
              <button
                onClick={handleSendChat}
                className="px-4 py-2 rounded-lg font-semibold transition-all hover:brightness-110"
                style={{ background: 'var(--button-primary)', color: '#10131c' }}
              >
                Enviar
              </button>
            </div>
          </div>

          <div className="rounded-xl p-4" style={{ background: 'var(--panel-bg)', border: '1px solid var(--panel-border)' }}>
            <h3 className="text-sm font-bold mb-3 tracking-wide uppercase" style={{ color: 'var(--accent)' }}>
              Jogadores online ({onlinePlayers.length})
            </h3>
            <div className="max-h-48 overflow-y-auto text-sm space-y-1.5">
              {onlinePlayers.map((name, i) => (
                <div key={i} className="flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                  <span className="w-2 h-2 rounded-full bg-green-400 shadow shadow-green-400/60"></span>
                  {name}
                </div>
              ))}
              {onlinePlayers.length === 0 && (
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>Nenhum jogador online</div>
              )}
            </div>
          </div>
        </div>
      </div>

      {showCreateModal && (
        <CreateLobbyModal
          onClose={() => setShowCreateModal(false)}
          onCreate={handleCreate}
        />
      )}
      {showLedger && <LedgerModal onClose={() => setShowLedger(false)} />}
      {showHelp && <HelpModal onClose={() => setShowHelp(false)} />}
    </div>
  );
}
