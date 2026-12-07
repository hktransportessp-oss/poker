// Arena: página inicial pública. Mostra os torneios reais (só contagens) e leva ao login/cadastro existentes.
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { API_BASE } from './constants.js';
import { BRAND_NAME, SUPPORT_EMAIL, SUPPORT_URL } from './brand.js';
import HelpModal from './components/HelpModal.jsx';
import LegalModal from './components/LegalModal.jsx';
import RankingModal from './components/RankingModal.jsx';
import { Shield, ChipS, OvalTable, RankingIcon, CardsIcon, ProfileIcon, Badge18 } from './components/ArenaArt.jsx';
import './styles/arena.css';

const PENDING_KEY = 'pokerPendingTournament';
const PENDING_TABLE = 'pokerPendingTable';
const PENDING_OPEN = 'pokerPendingOpen';
const CONTACT_URL = SUPPORT_URL || (SUPPORT_EMAIL ? `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`[${BRAND_NAME}] Contato`)}` : 'https://github.com/hktransportessp-oss/poker/issues/new');
const FILTERS = [['all', 'Todos'], ['six', '6-max'], ['hu', 'Heads-up']];
const fmt = (n) => Number(n).toLocaleString('pt-BR');

// Formato pelo que o jogo realmente tem: heads-up = 2 lugares; 6-max = de 3 a 6 lugares.
const formatOf = (t) => (t.maxPlayers <= 2 ? 'hu' : t.maxPlayers <= 6 ? 'six' : 'full');
const feltOf = (chips) => (chips < 500 ? 'azul' : chips < 2000 ? 'verde' : 'dourado');
const startLabel = (t) => new Date(t.startAt).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function TourCard({ t, onJoin }) {
  const full = t.spotsLeft === 0;
  const running = t.status === 'running';
  const closed = full || running;
  const label = running ? 'Em andamento' : full ? 'Lotado' : 'Participar';
  const art = `/arena/mesa-${feltOf(t.startingChips)}-${t.maxPlayers <= 2 ? 'hu' : 'six'}.svg`;
  const chips = fmt(t.startingChips);
  return (
    <article className="arena-card" data-testid="arena-card" aria-label={`Torneio de ${chips} fichas, ${t.registered} de ${t.maxPlayers} inscritos, início ${startLabel(t)}`}>
      <div className="arena-thumb">
        <img src={art} alt="" width="152" height="92" loading="lazy" decoding="async" />
        <div className={`arena-chips ${chips.length > 6 ? 'is-long' : ''}`}><strong>{chips}</strong><span>fichas</span></div>
      </div>
      <p className="arena-occ">{t.registered}/{t.maxPlayers} inscritos</p>
      <button type="button" className="arena-join" disabled={closed} onClick={() => onJoin(t)} data-testid="arena-join">{label}</button>
    </article>
  );
}

function TableCard({ t, onJoin }) {
  const full = t.seated >= t.maxPlayers;
  const chips = fmt(t.minBuyIn);
  const art = `/arena/mesa-${feltOf(t.minBuyIn)}-${t.maxPlayers <= 2 ? 'hu' : 'six'}.svg`;
  return (
    <article className="arena-card" data-testid="arena-table" aria-label={`Mesa de ${chips} fichas, ${t.seated} de ${t.maxPlayers} lugares ocupados${t.training ? ', treino' : ''}${t.wallet === 'purchased' ? ', fichas compradas' : ''}`}>
      <div className="arena-thumb">
        <img src={art} alt="" width="152" height="92" loading="lazy" decoding="async" />
        <div className={`arena-chips ${chips.length > 6 ? 'is-long' : ''}`}><strong>{chips}</strong><span>fichas</span></div>
      </div>
      <p className="arena-occ">{t.seated}/{t.maxPlayers} lugares{t.training ? ' · treino' : ''}{t.wallet === 'purchased' ? ' · fichas compradas' : ''}</p>
      <button type="button" className="arena-join" disabled={full} onClick={() => onJoin(t)} data-testid="arena-table-join">{full ? 'Lotada' : 'Participar'}</button>
    </article>
  );
}

export default function Arena({ renderAuth }) {
  const [filter, setFilter] = useState('all');
  const [data, setData] = useState({ status: 'loading', list: [], tables: [] });
  const [ranking, setRanking] = useState(false);
  const [legal, setLegal] = useState(null);
  const [auth, setAuth] = useState(null); // { mode, intro }
  const [help, setHelp] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`${API_BASE}/api/arena`);
      const d = await r.json();
      if (!r.ok || !Array.isArray(d.tournaments)) throw new Error('bad');
      setData({ status: 'ok', list: d.tournaments, tables: Array.isArray(d.tables) ? d.tables : [] });
    } catch { setData((p) => (p.status === 'ok' ? p : { status: 'error', list: [], tables: [] })); }
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 10000);
    return () => clearInterval(t);
  }, [load]);

  // Trava a rolagem do fundo e fecha com Esc enquanto o login está aberto.
  useEffect(() => {
    if (!auth) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => { if (e.key === 'Escape') setAuth(null); };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey); };
  }, [auth]);

  const openAuth = (mode, intro = '') => setAuth({ mode, intro });
  const join = (t) => {
    // Guarda a escolha para o salão destacar o torneio depois do login.
    try { sessionStorage.setItem(PENDING_KEY, JSON.stringify({ id: t.id, chips: t.startingChips })); } catch { /* sem armazenamento: segue sem destacar */ }
    openAuth('login', `Entre para participar do torneio de ${fmt(t.startingChips)} fichas.`);
  };
  const joinTable = (t) => {
    // Guarda a mesa para entrar nela logo depois do login.
    try { sessionStorage.setItem(PENDING_TABLE, JSON.stringify({ id: t.id, roomId: t.roomId })); } catch { /* sem armazenamento: o jogador escolhe a mesa no salão */ }
    openAuth('login', `Entre para jogar na mesa de ${fmt(t.minBuyIn)} fichas.`);
  };
  const toTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });
  // Telas que só existem depois do login: guarda qual abrir e leva ao login.
  const needLogin = (txt, open) => () => {
    if (open) { try { sessionStorage.setItem(PENDING_OPEN, open); } catch { /* segue sem abrir direto */ } }
    openAuth('login', txt);
  };
  const toTables = () => { const el = document.getElementById('arena-tables'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); else toTop(); };

  const shown = useMemo(() => data.list.filter((t) => filter === 'all' || formatOf(t) === filter), [data.list, filter]);
  const shownTables = useMemo(() => data.tables.filter((t) => filter === 'all' || formatOf(t) === filter), [data.tables, filter]);
  const nothingOpen = data.list.length === 0 && data.tables.length === 0;

  const FootLink = ({ onClick, children, href }) => (href
    ? <a href={href} target={href.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer">{children}</a>
    : <button type="button" onClick={onClick}>{children}</button>);
  return (
    <div className="arena" data-testid="arena">
      <header className="arena-head">
        <div className="arena-brand"><Shield /><span className="arena-sep" aria-hidden="true" /><h1>Submundo<br />Poker</h1></div>
        <div className="arena-auth-btns">
          <button type="button" className="cap cap-ghost" onClick={() => openAuth('login')} data-testid="arena-login">Entrar</button>
          <button type="button" className="cap cap-cream" onClick={() => openAuth('register')} data-testid="arena-register">Criar conta</button>
        </div>
      </header>

      <main className="arena-main">
        <h2 className="arena-title"><span>Arena de Texas Hold’em</span></h2>
        <div className="arena-filters" role="group" aria-label="Formato da mesa">
          {FILTERS.map(([id, label]) => (
            <button key={id} type="button" className={`pill ${filter === id ? 'is-on' : ''}`} aria-pressed={filter === id} onClick={() => setFilter(id)} data-testid={`filter-${id}`}>{label}</button>
          ))}
        </div>
        <h3 className="arena-sub"><span>Fichas de demonstração</span></h3>

        {data.status === 'loading' && (
          <div className="arena-grid" aria-busy="true" aria-label="Carregando mesas" data-testid="arena-loading">
            {[0, 1, 2].map((i) => <div key={i} className="arena-card arena-skel" />)}
          </div>
        )}
        {data.status === 'error' && (
          <div className="arena-msg" role="alert" data-testid="arena-error">
            <p>Não foi possível carregar as mesas agora.</p>
            <button type="button" className="cap cap-cream" onClick={() => { setData({ status: 'loading', list: [], tables: [] }); load(); }}>Tentar de novo</button>
          </div>
        )}
        {data.status === 'ok' && nothingOpen && (
          <div className="arena-msg" data-testid="arena-empty"><p>Nenhuma mesa aberta no momento. Crie sua conta e volte em breve: mesas e torneios aparecem aqui.</p></div>
        )}
        {data.status === 'ok' && !nothingOpen && shown.length === 0 && shownTables.length === 0 && (
          <div className="arena-msg" data-testid="arena-empty-filter"><p>Nada aberto neste formato agora. Veja tudo o que está aberto.</p><button type="button" className="cap cap-cream" onClick={() => setFilter('all')}>Ver todos</button></div>
        )}
        {shownTables.length > 0 && (
          <section id="arena-tables" className="arena-sub-tables" aria-label="Mesas abertas">
            {shown.length > 0 && <h3 className="arena-sub"><span>Mesas abertas</span></h3>}
            <div className="arena-grid" data-testid="arena-table-grid">{shownTables.map((t) => <TableCard key={t.id} t={t} onJoin={joinTable} />)}</div>
          </section>
        )}
        {shown.length > 0 && (
          <section aria-label="Torneios">
            {shownTables.length > 0 && <h3 className="arena-sub"><span>Torneios</span></h3>}
            <div className="arena-grid" data-testid="arena-grid">{shown.map((t) => <TourCard key={t.id} t={t} onJoin={join} />)}</div>
          </section>
        )}
      </main>

      <footer className="arena-foot">
        <nav className="arena-foot-grid" aria-label="Rodapé">
          <div><h4>Clube</h4>
            <FootLink onClick={toTables}>Mesas abertas</FootLink>
            <FootLink onClick={toTop}>Arena</FootLink>
            <FootLink onClick={() => setRanking(true)}>Ranking</FootLink></div>
          <div><h4>Minha conta</h4>
            <FootLink onClick={needLogin('Entre para ver seu perfil.', 'profile')}>Perfil</FootLink>
            <FootLink onClick={needLogin('Entre para ver suas partidas.', 'partidas')}>Partidas</FootLink>
            <FootLink onClick={needLogin('Entre para ajustar suas preferências.', 'prefs')}>Preferências</FootLink></div>
          <div><h4>Ajuda</h4>
            <FootLink onClick={() => setHelp(true)}>Regras do poker</FootLink>
            <FootLink href={CONTACT_URL}>Contato</FootLink></div>
          <div><h4>Informações</h4>
            <FootLink onClick={() => setLegal('termos')}>Termos de uso</FootLink>
            <FootLink onClick={() => setLegal('privacidade')}>Política de privacidade</FootLink>
            <FootLink onClick={() => setLegal('jogo')}>Jogo responsável</FootLink></div>
        </nav>
        <div className="arena-18"><Badge18 /><span className="arena-sep" aria-hidden="true" /><p>Proibido para menores de 18 anos.<br />Jogue com responsabilidade.</p></div>
        <p className="arena-copy">© 2026 Submundo Poker</p>
      </footer>

      <nav className="arena-nav" aria-label="Navegação principal">
        <button type="button" className="is-active" aria-current="page" onClick={toTop}><OvalTable /><span>Arena</span></button>
        <button type="button" onClick={() => setRanking(true)}><RankingIcon /><span>Ranking</span></button>
        <button type="button" className="nav-play" onClick={() => { if (data.tables.length > 0) toTables(); else openAuth('login', 'Entre para jogar.'); }} data-testid="nav-play"><ChipS /><span>Jogar</span></button>
        <button type="button" onClick={needLogin('Entre para ver suas partidas.', 'partidas')}><CardsIcon /><span>Partidas</span></button>
        <button type="button" onClick={needLogin('Entre para ver seu perfil.', 'profile')}><ProfileIcon /><span>Perfil</span></button>
      </nav>

      {help && <HelpModal onClose={() => setHelp(false)} />}
      {ranking && <RankingModal onClose={() => setRanking(false)} />}
      {legal && <LegalModal page={legal} onClose={() => setLegal(null)} />}
      {auth && (
        <div className="arena-auth" role="dialog" aria-modal="true" aria-label="Entrar ou criar conta" data-testid="arena-auth">
          <button type="button" className="arena-auth-close" onClick={() => setAuth(null)} aria-label="Fechar">×</button>
          {renderAuth(auth.mode, auth.intro)}
        </div>
      )}
    </div>
  );
}
