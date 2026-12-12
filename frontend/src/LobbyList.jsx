import { roundNamePt } from './utils/ptbr.js';
import { API_BASE } from './constants.js';
import Logo from './components/Logo.jsx';
import TableArt from './components/TableArt.jsx';
import { BRAND_NAME } from './brand.js';
import Avatar, { normalizeAvatarId } from './components/Avatar.jsx';
import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { GAMES } from './cardgames/cardUtils.js';
import GamePicker from './cardgames/GamePicker.jsx';
import BlackjackLobby from './cardgames/BlackjackLobby.jsx';
import InstallApp from './components/InstallApp.jsx';
import './styles/cards.css';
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

import { lazyComponent } from './utils/lazyComponent.jsx';

// Telas abertas pelo menu: baixadas só quando o jogador abre
const AppearanceModal = lazyComponent(() => import('./components/AppearanceModal.jsx'));
const ResponsibleGamingModal = lazyComponent(() => import('./components/ResponsibleGamingModal.jsx'));
const StatsModal = lazyComponent(() => import('./components/StatsModal.jsx'));
const AccountModal = lazyComponent(() => import('./components/AccountModal.jsx'));
const AppNotificationsModal = lazyComponent(() => import('./components/AppNotificationsModal.jsx'));
const InboxModal = lazyComponent(() => import('./components/InboxModal.jsx'));
const SupportModal = lazyComponent(() => import('./components/SupportModal.jsx'));
const LedgerModal = lazyComponent(() => import('./components/LedgerModal.jsx'));
const HelpModal = lazyComponent(() => import('./components/HelpModal.jsx'));
const CreateLobbyModal = lazyComponent(() => import('./CreateLobbyModal.jsx'));
const CardLobby = lazyComponent(() => import('./cardgames/CardLobby.jsx'));

function formatChips(amount) {
  if (amount >= 1_000_000) return (amount / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'M';
  if (amount >= 1_000) return (amount / 1_000).toFixed(1).replace(/\.0$/, '') + 'K';
  return amount.toString();
}

/** Filtro das mesas por carteira ou faixa de blinds (big blind). */
function stakeMatch(l, f) {
  const bb = Number(l.bigBlind) || 0;
  if (f === 'purchased') return l.wallet === 'purchased';
  if (f === 'training') return l.wallet !== 'purchased';
  if (f === 'micro') return bb <= 20;
  if (f === 'low') return bb > 20 && bb <= 100;
  if (f === 'high') return bb > 100;
  return true;
}

export default function LobbyList({ ws, playerName, isAdmin, theme, onThemeChange, onCreateLobby, onJoinLobby, onLogout }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [showLedger, setShowLedger] = useState(false);
  const [ledgerTab, setLedgerTab] = useState(null);
  const [afterLedger, setAfterLedger] = useState(null); // compra pedida por uma mesa de Truco/Pife: volta para a confirmação

  const [showAppearance, setShowAppearance] = useState(false);
  const [showRG, setShowRG] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [showApp, setShowApp] = useState(false);
  const [showInbox, setShowInbox] = useState(false);
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    const load = () => fetch(`${API_BASE}/api/inbox`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: localStorage.getItem('pokerToken'), countOnly: true }) })
      .then((r) => r.json()).then((d) => { if (typeof d.unread === 'number') setUnread(d.unread); }).catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    window.addEventListener('submundo:inbox', load);
    return () => { clearInterval(t); window.removeEventListener('submundo:inbox', load); };
  }, []);
  const [account, setAccount] = useState(null);
  useEffect(() => {
    if (showAccount) return;
    fetch(`${API_BASE}/api/account/status`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: localStorage.getItem('pokerToken') }) })
      .then((r) => r.json()).then((d) => { if (d && !d.error) setAccount(d); }).catch(() => {});
  }, [showAccount]);
  const [stakeFilter, setStakeFilter] = useState('all');
  const [showSupport, setShowSupport] = useState(false);
  const [myAvatar, setMyAvatar] = useState(null);
  // Retrato da conta no cabeçalho; relê ao fechar a Aparência (a escolha pode ter mudado).
  useEffect(() => {
    if (showAppearance) return;
    const token = localStorage.getItem('pokerToken');
    if (!token) return;
    fetch(`${API_BASE}/api/me`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) })
      .then((r) => r.json()).then((d) => setMyAvatar(normalizeAvatarId(d.avatar))).catch(() => {});
  }, [showAppearance]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pendingTour] = useState(() => { try { const v = JSON.parse(sessionStorage.getItem('pokerPendingTournament') || 'null'); sessionStorage.removeItem('pokerPendingTournament'); return v; } catch { return null; } });
  // Escolhas feitas na home (antes do login): mesa para entrar e tela para abrir.
  const readOnce = (key) => { try { const v = sessionStorage.getItem(key); sessionStorage.removeItem(key); return v; } catch { return null; } };
  const [pendingTable] = useState(() => { try { return JSON.parse(readOnce('pokerPendingTable') || 'null'); } catch { return null; } });
  const [pendingOpen] = useState(() => readOnce('pokerPendingOpen'));
  // Jogo escolhido: vem da Arena (antes do login), da volta de uma partida de cartas ou da última escolha.
  const [game, setGame] = useState(() => {
    const valid = (g) => GAMES.some((x) => x.id === g);
    const fromArena = pendingOpen && pendingOpen.startsWith('cartas:') ? pendingOpen.slice(7) : null;
    const fromMatch = location.state?.cardGame;
    let saved = null; try { saved = localStorage.getItem('submundoGame'); } catch { /* sem armazenamento */ }
    return [fromArena, fromMatch, saved].find(valid) || 'poker';
  });
  const chooseGame = (g) => { setGame(g); try { localStorage.setItem('submundoGame', g); } catch { /* sem armazenamento */ } };
  // Convite por link (antes ficava no menu da mesa; a mesa agora só tem chat e "Encerrar partida").
  const [invited, setInvited] = useState(null);
  const copyInvite = async (lobby) => {
    const url = `${window.location.origin}/convite/${lobby.id}`;
    try {
      if (navigator.share && /Mobi|Android|iPhone/i.test(navigator.userAgent)) await navigator.share({ title: `Convite: ${lobby.name}`, url });
      else { await navigator.clipboard.writeText(url); setInvited(lobby.id); setTimeout(() => setInvited(null), 2500); }
    } catch { window.prompt('Copie o link de convite:', url); }
  };
  const pendingTableRef = useRef(pendingTable);
  const pendingJoined = useRef(false);
  const [lobbyTab, setLobbyTab] = useState(pendingTour ? 'torneios' : 'mesas');
  const [chatOpen, setChatOpen] = useState(false);
  const [tours, setTours] = useState(null);
  const [confirmTour, setConfirmTour] = useState(null); // torneio com inscrição em fichas aguardando a confirmação do jogador
  const [tourErr, setTourErr] = useState(null);
  const [tourBusy, setTourBusy] = useState(null);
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
  // Aviso geral publicado pelo administrador (chega pelo WebSocket ao entrar e quando muda).
  const [notice, setNotice] = useState(null);
  const [noticeSeen, setNoticeSeen] = useState(() => { try { return sessionStorage.getItem('pokerNoticeSeen'); } catch { return null; } });
  const dismissNotice = () => { try { sessionStorage.setItem('pokerNoticeSeen', String(notice.publishedAt)); } catch {} setNoticeSeen(String(notice.publishedAt)); };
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
          const wanted = pendingTableRef.current?.roomId;
          const target = has(wanted) ? wanted : has(data.current) ? data.current : has(stored) ? stored : list.length === 1 ? list[0].id : null;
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
      } else if (data.type === 'notice') {
        setNotice(data.notice || null);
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

  // Depois do login, entra na mesa escolhida na home assim que ela aparecer na lista (uma única vez).
  useEffect(() => {
    if (!pendingTable || pendingJoined.current) return;
    const l = lobbies.find((x) => x.id === pendingTable.id);
    if (l) { pendingJoined.current = true; pendingTableRef.current = null; handleJoin(l); }
  }, [lobbies]);
  useEffect(() => {
    if (pendingOpen === 'profile' || pendingOpen === 'prefs') setShowAppearance(true);
    // destinos das notificações e da caixa de mensagens
    if (pendingOpen === 'mensagens') setShowInbox(true);
    if (pendingOpen === 'carteira') setShowLedger(true);
    if (pendingOpen === 'app') setShowApp(true);
    if (pendingOpen === 'torneios') setLobbyTab('torneios');
  }, []);

  const handleSendChat = () => {
    if (chatInput.trim() && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'lobbyChat', message: chatInput.trim() }));
      setChatInput('');
    }
  };

  const TOUR_ERR = {
    already_registered: 'Você já está inscrito neste torneio.',
    tournament_full: 'Torneio lotado.',
    registration_closed: 'As inscrições deste torneio já encerraram.',
    tournament_cancelled: 'Este torneio foi cancelado.',
    no_room_access: 'Você não tem acesso à sala deste torneio.',
    not_registered: 'Você não estava inscrito.',
    insufficient_funds: 'Saldo insuficiente na carteira usada por este torneio. Nada foi cobrado.',
    terms_changed: 'O valor ou a carteira da inscrição mudou. Confira os novos dados e confirme de novo.',
    refund_pending: 'A devolução da sua inscrição anterior ainda está sendo processada. Tente de novo em instantes.',
    entry_processing: 'A cobrança da sua inscrição ainda está sendo processada. Aguarde um instante.',
    purchased_wallet_off: 'A carteira de fichas compradas não está disponível agora.',
    invalid_session: 'Sua sessão expirou. Entre de novo.',
  };
  const callTours = async (path, body = {}) => {
    const r = await fetch(`${API_BASE}/api/tournaments${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: localStorage.getItem('pokerToken'), ...body }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.error) throw new Error(d.message || TOUR_ERR[d.error] || 'Não foi possível concluir. Tente de novo.');
    return d;
  };
  const loadTours = async () => {
    try { const d = await callTours(''); setTours(d.tournaments); setTourErr(null); }
    catch (e) { setTourErr(e.message); }
  };
  useEffect(() => {
    loadTours();
    const t = setInterval(() => { if (!document.hidden) loadTours(); }, 10000);
    return () => clearInterval(t);
  }, []);
  const tourAction = async (path, id, extra = {}) => {
    if (tourBusy) return;
    setTourBusy(id);
    try { const d = await callTours(path, { id, ...extra }); setTours(d.tournaments); setTourErr(null); setConfirmTour(null); }
    catch (e) { setTourErr(e.message); setConfirmTour(null); loadTours(); }
    finally { setTourBusy(null); }
  };
  const WALLET_NAME = { training: 'Fichas de treino', purchased: 'Fichas compradas' };

  return (
    <div className="min-h-screen safe-screen" style={{ background: 'var(--bg-gradient)' }}>
      {confirmTour && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3" style={{ background: 'rgba(0,0,0,0.7)' }} onClick={() => setConfirmTour(null)}>
          <div role="dialog" aria-modal="true" aria-label="Confirmar inscrição" data-testid="tour-confirm" className="w-full max-w-sm rounded-2xl p-4" style={{ background: 'var(--panel-bg)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)' }} onClick={(e) => e.stopPropagation()}>
            <h2 className="font-bold text-lg mb-2" style={{ fontFamily: 'var(--font-display)' }}>Confirmar inscrição</h2>
            <p className="font-semibold mb-2">🏆 {confirmTour.name}</p>
            <dl className="text-sm space-y-1.5 mb-3">
              <div className="flex justify-between gap-3"><dt style={{ color: 'var(--text-muted)' }}>Valor da inscrição</dt><dd className="font-bold" data-testid="tour-confirm-fee">{confirmTour.entryFee.toLocaleString('pt-BR')} fichas</dd></div>
              <div className="flex justify-between gap-3"><dt style={{ color: 'var(--text-muted)' }}>Carteira usada</dt><dd className="font-bold" data-testid="tour-confirm-wallet">{WALLET_NAME[confirmTour.entryWallet]}</dd></div>
              <div className="flex justify-between gap-3"><dt style={{ color: 'var(--text-muted)' }}>Pilha inicial no torneio</dt><dd>{confirmTour.startingChips.toLocaleString('pt-BR')} fichas de torneio</dd></div>
              <div className="flex justify-between gap-3"><dt style={{ color: 'var(--text-muted)' }}>Vai para o prêmio</dt><dd data-testid="tour-confirm-prize">{(100 - (confirmTour.housePct ?? 10)).toLocaleString('pt-BR')}% ({Math.floor(confirmTour.entryFee * (100 - (confirmTour.housePct ?? 10)) / 100).toLocaleString('pt-BR')} fichas)</dd></div>
              <div className="flex justify-between gap-3"><dt style={{ color: 'var(--text-muted)' }}>Taxa da casa</dt><dd>{(confirmTour.housePct ?? 10).toLocaleString('pt-BR')}%</dd></div>
            </dl>
            <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>A inscrição é cobrada uma única vez. Se o torneio for cancelado ou você desistir antes do início, ela volta para esta mesma carteira.</p>
            <div className="flex gap-2">
              <button className="flex-1 rounded-lg" style={{ minHeight: 44, background: 'rgba(255,255,255,0.06)', color: 'var(--text-primary)', border: '1px solid var(--panel-border)' }} onClick={() => setConfirmTour(null)} data-testid="tour-confirm-back">Voltar</button>
              <button className="flex-1 rounded-lg font-semibold" style={{ minHeight: 44, background: 'var(--button-primary)', color: '#10131c' }} disabled={!!tourBusy} data-testid="tour-confirm-ok"
                onClick={() => tourAction('/register', confirmTour.id, { expect: { fee: confirmTour.entryFee, wallet: confirmTour.entryWallet } })}>{tourBusy ? 'Inscrevendo…' : 'Confirmar inscrição'}</button>
            </div>
          </div>
        </div>
      )}
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <div className="flex items-center gap-2 mb-5 lobby-header">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <Logo size={40} />
            <div className="min-w-0">
              <h1 className="text-lg sm:text-2xl font-bold tracking-wide truncate" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}>
                {BRAND_NAME}
              </h1>
              <p className="sr-only" style={{ color: 'var(--text-muted)' }}>{playerName}</p>
            </div>
          </div>
            <button type="button" className="shrink-0 rounded-full" style={{ lineHeight: 0, border: '2px solid var(--ds-silver-line, #c9ced6)' }} onClick={() => setShowAppearance(true)} aria-label={`Seu retrato, ${playerName}. Abrir aparência`} data-testid="profile-avatar">
              <Avatar kind={myAvatar || 'sombra'} size={36} />
            </button>
            {chips != null && (
              <button type="button" onClick={() => setShowLedger(true)}
                className="text-sm px-3 rounded-lg flex items-center gap-1.5 font-semibold shrink-0"
                style={{ minHeight: 44, color: 'var(--accent)', background: 'var(--panel-bg)', border: '1px solid var(--panel-border)', cursor: 'pointer' }}
                aria-label={`Abrir carteira. Saldo disponível: ${chips.toLocaleString('pt-BR')} fichas`}
                title="Abrir carteira" data-testid="balance">
                <IconCoins size={14} /> {chips.toLocaleString('pt-BR')}
              </button>
            )}
          <button type="button" onClick={() => setShowInbox(true)} className="relative shrink-0 rounded-lg flex items-center justify-center" data-testid="inbox-button"
            style={{ minHeight: 44, minWidth: 44, background: 'var(--panel-bg)', color: 'var(--text-primary)', border: '1px solid var(--panel-border)' }}
            aria-label={unread ? `Mensagens: ${unread} não lida${unread > 1 ? 's' : ''}` : 'Mensagens'}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>
            {unread > 0 && <span className="absolute -top-1 -right-1 rounded-full text-[10px] font-bold px-1.5" style={{ background: '#e05555', color: '#fff', minWidth: 18, lineHeight: '18px' }} data-testid="inbox-badge">{unread > 9 ? '9+' : unread}</span>}
          </button>
          <div className="relative shrink-0">
              <button onClick={() => setMenuOpen((o) => !o)} aria-haspopup="menu" aria-expanded={menuOpen} aria-label="Menu"
                className="rounded-lg text-lg flex items-center justify-center" data-testid="menu-button"
                style={{ minHeight: 44, minWidth: 44, background: 'var(--panel-bg)', color: 'var(--text-primary)', border: '1px solid var(--panel-border)' }}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
              {menuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                  <div role="menu" className="absolute right-0 mt-2 z-50 rounded-xl p-1.5 flex flex-col"
                    style={{ minWidth: 220, maxWidth: 'calc(100vw - 24px)', background: 'rgba(12,14,18,0.98)', border: '1px solid var(--panel-border)', boxShadow: '0 12px 40px rgba(0,0,0,0.6)' }}>
                    {[
                      isAdmin && { label: '⚙ Painel admin', run: () => navigate('/admin'), strong: true },
                      { label: bonusMsg || (Date.now() < bonusReadyAt ? '🎁 Bônus já coletado' : '🎁 Bônus diário'), run: claimBonus, disabled: Date.now() < bonusReadyAt },
                      { label: 'Carteira e extrato', run: () => setShowLedger(true) },
                      { label: 'Mesa, baralho e jogo', run: () => setShowAppearance(true) },
                      { label: 'Meu cadastro', run: () => setShowAccount(true) },
                      { label: 'App e notificações', run: () => setShowApp(true) },
                      { label: 'Minhas estatísticas', run: () => setShowStats(true) },
                      { label: 'Falar com a casa', run: () => setShowSupport(true) },
                      { label: 'Jogo responsável', run: () => setShowRG(true) },
                      { label: 'Regras e ajuda', run: () => setShowHelp(true) },
                      { label: 'Sair', run: onLogout, danger: true },
                    ].filter(Boolean).map((it) => (
                      <button key={it.label} role="menuitem" disabled={it.disabled}
                        onClick={() => { setMenuOpen(false); it.run(); }}
                        className="text-left px-3 rounded-lg text-sm disabled:opacity-40"
                        style={{ minHeight: 44, color: it.danger ? '#e07a7a' : it.strong ? 'var(--accent)' : 'var(--text-primary)', fontWeight: it.strong ? 700 : 500 }}>
                        {it.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
          </div>
        </div>
        {isAdmin && (
          <button onClick={() => navigate('/admin')} className="w-full mb-4 rounded-lg text-sm font-semibold"
            style={{ minHeight: 44, background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--panel-border)' }}>
            ⚙ Painel admin: aprovar cadastros, salas e mesas oficiais
          </button>
        )}

        <InstallApp variant="banner" className="mb-4" />

        {notice && String(notice.publishedAt) !== noticeSeen && (
          <div role="status" data-testid="lobby-notice" className="mb-5 rounded-xl px-4 py-3 flex items-start gap-3"
            style={{ background: 'var(--accent-soft)', border: '1px solid var(--accent)', color: 'var(--text-primary)' }}>
            <span aria-hidden="true">📣</span>
            <p className="text-sm flex-1" style={{ overflowWrap: 'anywhere' }}>{notice.text}</p>
            <button type="button" onClick={dismissNotice} aria-label="Fechar aviso" className="px-2" style={{ minHeight: 44, minWidth: 44, color: 'var(--text-muted)' }}>✕</button>
          </div>
        )}

        {/* Jogo: Poker, Truco Paulista, Truco Mineiro ou Pife */}
        <div className="mb-6"><GamePicker game={game} onChoose={chooseGame} /></div>
        <div id="game-panel" aria-label={`Salas de ${GAMES.find((g) => g.id === game)?.name || 'Poker'}`} role="region">
        {game === 'blackjack' && <BlackjackLobby ws={ws} />}
        {game !== 'poker' && game !== 'blackjack' && <CardLobby ws={ws} game={game} onBuyChips={(after) => { setAfterLedger(() => after); setLedgerTab('purchased'); setShowLedger(true); }} />}
        {game === 'poker' && (<>
        {/* Salas */}
        {rooms.length > 0 && (
          <div className="mb-5">
            {rooms.length === 1 ? (
              <div className="lobby-select lobby-select--static" data-testid="room-current"><span>Sala</span>{rooms[0].name}</div>
            ) : (
              <select className="lobby-select" aria-label="Sala" data-testid="room-select" value={selectedRoom || ''} onChange={(e) => e.target.value && chooseRoom(e.target.value)}>
                {!selectedRoom && <option value="">Escolha uma sala</option>}
                {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            )}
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

        {/* Abas Mesas / Torneios */}
        <div className="lobby-seg mb-5" role="tablist" aria-label="Mesas e torneios">
          {[['mesas', 'Mesas'], ['torneios', `Torneios${tours && tours.length ? ` (${tours.length})` : ''}`]].map(([id, label]) => (
            <button key={id} role="tab" aria-selected={lobbyTab === id} onClick={() => setLobbyTab(id)} data-testid={`lobby-tab-${id}`}
              className={`lobby-seg-btn ${lobbyTab === id ? 'is-on' : ''}`}>{label}</button>
          ))}
        </div>

        {lobbyTab === 'torneios' && (
          <div className="mb-8" data-testid="tournament-list">
            {pendingTour && (
              <p className="mb-3 px-4 py-2 rounded-lg text-sm" role="status" data-testid="pending-tour" style={{ border: '1px solid var(--panel-border)', color: 'var(--text-primary)' }}>
                Você escolheu o torneio de {Number(pendingTour.chips).toLocaleString('pt-BR')} fichas na Arena. Toque em inscrever-se no torneio abaixo para entrar.
              </p>
            )}
            {tourErr && (
              <div role="alert" className="mb-3 rounded-lg p-3 text-sm flex items-center justify-between gap-2" style={{ border: '1px solid #7a2f2f', color: '#ff8a8a', background: 'rgba(0,0,0,0.25)' }}>
                <span>{tourErr}</span>
                <button className="px-3 rounded-lg" style={{ minHeight: 44, background: 'var(--accent-soft)', color: 'var(--accent)' }} onClick={loadTours}>Tentar de novo</button>
              </div>
            )}
            {tours && tours.length === 0 && !tourErr && <p className="text-center py-10" style={{ color: 'var(--text-muted)' }}>Nenhum torneio agendado no momento.</p>}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {(tours || []).filter((t) => !selectedRoom || t.roomId === selectedRoom).map((t) => {
                const ST = { scheduled: 'Inscrições abertas', open: 'Mesa aberta', running: 'Em andamento', finished: 'Encerrado', cancelled: 'Cancelado' }[t.status] || t.status;
                const canReg = ['scheduled', 'open'].includes(t.status) && Date.now() < t.startAt;
                return (
                  <div key={t.id} className="rounded-xl p-5" style={{ background: 'var(--panel-bg)', border: '1px solid var(--panel-border)', boxShadow: '0 8px 24px rgba(0,0,0,0.35)' }}>
                    <div className="flex justify-between items-start mb-2 gap-2">
                      <h3 className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>🏆 {t.name}</h3>
                      <span className="uppercase text-[10px] tracking-wider px-2 py-0.5 rounded-full shrink-0" style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--panel-border)' }}>{ST}</span>
                    </div>
                    <div className="text-xs space-y-1 mb-3" style={{ color: 'var(--text-muted)' }}>
                      <div>Início: <b style={{ color: 'var(--text-primary)' }}>{new Date(t.startAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</b></div>
                      <div>Inscritos: <b style={{ color: 'var(--text-primary)' }}>{t.registered}/{t.maxPlayers}</b> · mínimo {t.minPlayers} · {t.spotsLeft > 0 ? `${t.spotsLeft} ${t.spotsLeft === 1 ? 'vaga' : 'vagas'}` : 'sem vagas'}</div>
                      <div data-testid="tour-entry">Inscrição: <b style={{ color: 'var(--text-primary)' }}>{t.entryWallet === 'free' ? 'gratuita' : `${t.entryFee.toLocaleString('pt-BR')} fichas`}</b>{t.entryWallet !== 'free' && <> · carteira: <b style={{ color: 'var(--text-primary)' }}>{WALLET_NAME[t.entryWallet]}</b></>}</div>
                      {t.prize && (
                        <div data-testid="tour-prize">
                          {t.prize.settled
                            ? <>Prêmio pago: <b style={{ color: 'var(--text-primary)' }}>{t.prize.pool.toLocaleString('pt-BR')} fichas</b> (taxa da casa {t.prize.fee.toLocaleString('pt-BR')})</>
                            : <>Prêmio até agora: <b style={{ color: 'var(--text-primary)' }}>{t.prize.pool.toLocaleString('pt-BR')} fichas</b> ({100 - t.housePct}% das inscrições){t.prize.places?.length > 0 && <> · {t.prize.places.map((p) => `${p.place}º ${p.amount.toLocaleString('pt-BR')}`).join(', ')}</>}</>}
                        </div>
                      )}
                      <div>Pilha inicial: <b style={{ color: 'var(--text-primary)' }}>{t.startingChips.toLocaleString('pt-BR')}</b> fichas de torneio · blinds {t.smallBlind}/{t.bigBlind} · sobem a cada {t.levelMinutes} min</div>
                      {t.status === 'cancelled' && t.cancelReason && <div style={{ color: '#e6b84a' }}>Motivo: {t.cancelReason}</div>}
                      {t.registeredByMe && ['scheduled', 'open'].includes(t.status) && t.registered < t.minPlayers && <div style={{ color: '#e6b84a' }}>Faltam {t.minPlayers - t.registered} inscrito(s) para o torneio acontecer.</div>}
                    </div>
                    <div className="flex gap-2 flex-wrap">
                      {canReg && !t.registeredByMe && (
                        <button disabled={!!tourBusy || t.spotsLeft === 0} onClick={() => (t.entryWallet === 'free' ? tourAction('/register', t.id) : setConfirmTour(t))} className="flex-1 rounded-lg font-semibold disabled:opacity-40"
                          style={{ minHeight: 44, background: 'var(--button-primary)', color: '#10131c' }} data-testid="tour-register">{t.spotsLeft === 0 ? 'Lotado' : tourBusy === t.id ? 'Inscrevendo…' : t.entryWallet === 'free' ? 'Inscrever-se' : `Inscrever-se · ${t.entryFee.toLocaleString('pt-BR')} fichas`}</button>
                      )}
                      {canReg && t.registeredByMe && (
                        <button disabled={!!tourBusy} onClick={() => tourAction('/unregister', t.id)} className="flex-1 rounded-lg disabled:opacity-40"
                          style={{ minHeight: 44, background: 'rgba(220,70,70,0.12)', color: '#e07a7a', border: '1px solid rgba(220,70,70,0.35)' }} data-testid="tour-unregister">{tourBusy === t.id ? 'Cancelando…' : 'Cancelar inscrição'}</button>
                      )}
                      {t.lobbyId && ['open', 'running'].includes(t.status) && (t.registeredByMe || t.status === 'running') && (
                        <button onClick={() => onJoinLobby(t.lobbyId)} className="flex-1 rounded-lg font-semibold"
                          style={{ minHeight: 44, background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--panel-border)' }} data-testid="tour-enter">{t.registeredByMe && t.status === 'open' ? 'Entrar e sentar' : 'Entrar na mesa'}</button>
                      )}
                    </div>
                    {t.registeredByMe && t.myFeeStatus === 'charging' && <p className="text-xs mt-2" style={{ color: '#e6b84a' }} data-testid="tour-charging">Processando a cobrança da inscrição… Você só pode sentar depois que ela for confirmada.</p>}
                    {t.registeredByMe && t.myFeeStatus !== 'charging' && <p className="text-xs mt-2" style={{ color: 'var(--accent)' }}>✓ Você está inscrito{t.entryWallet !== 'free' ? ` (pagou ${t.entryFee.toLocaleString('pt-BR')} fichas)` : ''}. Entre na mesa e sente-se antes do horário.{t.entryWallet !== 'free' && ' Se o torneio for cancelado ou você desistir antes do início, a inscrição volta para a carteira de origem.'}</p>}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {account && account.moneyGate && !account.complete && (
          <div className="rounded-xl p-3 mb-4 flex items-center justify-between gap-3 flex-wrap" style={{ background: 'rgba(230,184,74,0.1)', border: '1px solid rgba(230,184,74,0.4)' }} data-testid="account-banner">
            <span className="text-sm">Complete seu cadastro para comprar fichas, jogar nas mesas pagas e sacar.</span>
            <button type="button" className="rounded-lg px-4 font-semibold" style={{ minHeight: 44, background: 'var(--button-primary)', color: '#10131c' }} onClick={() => setShowAccount(true)}>Completar cadastro</button>
          </div>
        )}
        {lobbyTab === 'mesas' && (
          <div className="flex items-center justify-between gap-3 mb-4 pb-3 flex-wrap" style={{ borderBottom: '1px solid var(--panel-border)' }}>
            <h2 className="lobby-h2">Mesas disponíveis</h2>
            <button onClick={() => setShowCreateModal(true)} disabled={!selectedRoom} title={selectedRoom ? undefined : 'Escolha uma sala primeiro'}
              className="lobby-outline-btn" data-testid="create-table"><IconPlus /> <span>Criar mesa</span></button>
          </div>
        )}
        {lobbyTab === 'mesas' && lobbies.filter((l) => !l.tournamentId).length > 3 && (
          <div className="flex gap-2 flex-wrap mb-4" role="group" aria-label="Filtrar mesas" data-testid="stake-filter">
            {[['all', 'Todas'], ['purchased', 'Fichas compradas'], ['training', 'Treino'], ['micro', 'Blinds até 20'], ['low', '21 a 100'], ['high', 'Acima de 100']].map(([k, l]) => (
              <button key={k} type="button" aria-pressed={stakeFilter === k} onClick={() => setStakeFilter(k)} className="rounded-full px-3 text-sm"
                style={{ minHeight: 36, border: '1px solid var(--panel-border)', background: stakeFilter === k ? 'var(--button-primary)' : 'transparent', color: stakeFilter === k ? '#10131c' : 'var(--text-primary)' }}>{l}</button>
            ))}
          </div>
        )}

        {/* Table cards */}
        <div className={`grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-8 ${lobbyTab === 'mesas' ? '' : 'hidden'}`}>
          {lobbies.filter((l) => !l.tournamentId && stakeMatch(l, stakeFilter)).map(lobby => (
            <div
              key={lobby.id}
              className="lobby-card"
              data-testid="lobby-card"
              onClick={() => handleJoin(lobby)}
            >
              <TableArt className="lobby-card-art" seats={lobby.maxPlayers} taken={lobby.seatedCount ?? lobby.playerCount} />
              <div className="lobby-card-body">
                <h3 className="lobby-card-title">{lobby.name}{lobby.hasPassword && <span title="Protegida por senha" className="ml-2 inline-block align-middle" style={{ color: 'var(--accent)' }}><IconLock size={15} /></span>}</h3>
                {lobby.official && <div className="lobby-card-official"><span aria-hidden="true">★</span> Oficial</div>}
                {lobby.wallet === 'purchased' && <div className="lobby-card-official" data-testid="lobby-purchased">Fichas compradas</div>}
                {lobby.allowBots && lobby.botsEligible && <div className="lobby-card-official" data-testid="lobby-training">Treino · fichas de demonstração{lobby.queueCount > 0 ? ` · fila ${lobby.queueCount}` : ''}</div>}
                {lobby.description && <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>{lobby.description}</p>}
                <ul className="lobby-card-rows">
                  <li><IconUsers size={20} /><span>{lobby.seatedCount ?? lobby.playerCount}/{lobby.maxPlayers} jogadores</span></li>
                  <li><IconCoins size={20} /><span>Blinds {lobby.smallBlind}/{lobby.bigBlind}</span></li>
                  <li><IconCards size={20} /><span>Entrada <b className="font-semibold">{lobby.mode === 'cash' && lobby.maxBuyIn > lobby.minBuyIn ? `${formatChips(lobby.minBuyIn)}–${formatChips(lobby.maxBuyIn)}` : formatChips(lobby.mode === 'cash' ? lobby.minBuyIn : lobby.startingChips)}</b>
                </span></li>
                  {lobby.rake && <li data-testid="lobby-rake"><IconCoins size={20} /><span>Taxa da casa {String(lobby.rake.percent).replace('.', ',')}%{lobby.rake.cap ? `, máx. ${formatChips(lobby.rake.cap)}` : ''}</span></li>}
                </ul>
                <div className="lobby-card-meta" data-testid="seats-free">
                  <span style={{ color: lobby.closing ? '#e6b84a' : lobby.freeSeats > 0 ? 'var(--text-primary)' : 'var(--text-muted)' }} className="font-semibold">
                    {lobby.closing ? 'Encerrando ao fim da mão' : lobby.freeSeats > 0 ? `${lobby.freeSeats} ${lobby.freeSeats === 1 ? 'vaga livre' : 'vagas livres'}` : 'Mesa cheia'}
                  </span>
                  {lobby.isPrivate && <span>🔒 privada</span>}
                  {lobby.waitingCount > 0 && <span style={{ color: 'var(--accent)' }}>Fila: {lobby.waitingCount}</span>}
                  <span
                  className="text-xs px-2.5 py-0.5 rounded-full"
                  style={{ background: 'var(--accent-soft)', color: 'var(--text-primary)', border: '1px solid var(--panel-border)' }}
                >
                  {lobby.mode === 'cash' ? 'Cash' : 'Torneio'}
                  {lobby.tournament ? ({ registration: lobby.tournament.startAt ? `, começa ${new Date(lobby.tournament.startAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}` : ', inscrições abertas', running: `, nível ${lobby.tournament.level}`, finished: ', encerrado' }[lobby.tournament.status] || '') : ''}
                </span>
                </div>
                {lobby.handInProgress && (
                  <div className="flex justify-between mt-2 px-2 py-1 rounded-md text-xs" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
                    <span>Pote: {formatChips(lobby.totalPot)}</span>
                    <span className="capitalize font-semibold">{roundNamePt(lobby.currentRound)}</span>
                  </div>
                )}
                {lobby.topScore && lobby.topScore.name && (
                  <div className="text-xs flex items-center gap-1.5 pt-2 mt-2" style={{ borderTop: '1px solid var(--panel-border)', color: 'var(--accent)' }}>
                    <IconCrown size={13} />
                    Top: {lobby.topScore.name} ({lobby.topScore.score} pts)
                  </div>
                )}
              </div>
              <div className="lobby-card-actions">
                <button type="button" className="lobby-silver-btn lobby-card-enter">{lobby.freeSeats === 0 && !lobby.closing ? 'Entrar na fila' : 'Entrar'}</button>
                <button type="button" className="lobby-outline-btn lobby-card-invite" data-testid="lobby-invite"
                  aria-label={`Convidar para ${lobby.name}`}
                  onClick={(e) => { e.stopPropagation(); copyInvite(lobby); }}>{invited === lobby.id ? 'Link copiado' : 'Convidar'}</button>
              </div>
            </div>
          ))}
          {lobbies.length === 0 && (
            <div className="col-span-full text-center py-12" style={{ color: 'var(--text-muted)' }}>
              {selectedRoom && lobbies.filter((l) => !l.tournamentId).length === 0 ? 'Nenhuma mesa disponível nesta sala. Crie uma!' : ''}
            </div>
          )}
        </div>

        </>)}
        </div>
        {/* Chat & players (recolhido por padrão) */}
        <button type="button" className="lobby-chat-toggle" aria-expanded={chatOpen} aria-controls="lobby-chat-panel" data-testid="chat-toggle" onClick={() => setChatOpen((o) => !o)}>
          <span className="lobby-h2">Chat geral</span>
          <span className="lobby-chat-sep" aria-hidden="true" />
          <span className="lobby-online"><i aria-hidden="true" /> {onlinePlayers.length} online</span>
          <svg className={`lobby-chev ${chatOpen ? 'is-open' : ''}`} width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        </button>
        {chatOpen && (
        <div id="lobby-chat-panel" className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-4">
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
                className="flex-1 min-w-0 rounded-lg px-3 outline-none text-base"
                style={{
                  minHeight: 44,
                  background: 'rgba(255,255,255,0.04)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--panel-border)',
                }}
              />
              <button
                onClick={handleSendChat}
                className="px-4 shrink-0 rounded-lg font-semibold transition-all hover:brightness-110"
                style={{ minHeight: 44, background: 'var(--button-primary)', color: '#10131c' }}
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
        )}
      </div>

      {showCreateModal && (
        <CreateLobbyModal
          onClose={() => setShowCreateModal(false)}
          onCreate={handleCreate}
        />
      )}
      {showLedger && <LedgerModal initialTab={ledgerTab || undefined} onClose={() => { setShowLedger(false); setLedgerTab(null); const next = afterLedger; setAfterLedger(null); next?.(); }} onBalance={setChips} />}
      {showRG && <ResponsibleGamingModal onClose={() => setShowRG(false)} />}
      {showStats && <StatsModal onClose={() => setShowStats(false)} />}
      {showAccount && <AccountModal onClose={() => setShowAccount(false)} />}
      {showApp && <AppNotificationsModal onClose={() => setShowApp(false)} />}
      {showInbox && <InboxModal onClose={() => setShowInbox(false)} onUnread={setUnread} />}
      {showSupport && <SupportModal onClose={() => setShowSupport(false)} />}
      {showAppearance && <AppearanceModal theme={theme} onThemeChange={onThemeChange} onClose={() => setShowAppearance(false)} />}
      {showHelp && <HelpModal onClose={() => setShowHelp(false)} />}
    </div>
  );
}
