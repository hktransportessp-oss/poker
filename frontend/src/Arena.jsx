// Arena: página inicial pública. Mostra os torneios reais (só contagens) e leva ao login/cadastro existentes.
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { API_BASE } from './constants.js';
import { BRAND_NAME, SUPPORT_EMAIL, SUPPORT_URL } from './brand.js';
import HelpModal from './components/HelpModal.jsx';
import { Shield, ChipS, OvalTable, RankingIcon, CardsIcon, ProfileIcon, Badge18 } from './components/ArenaArt.jsx';
import './styles/arena.css';

const PENDING_KEY = 'pokerPendingTournament';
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

export default function Arena({ renderAuth }) {
  const [filter, setFilter] = useState('all');
  const [data, setData] = useState({ status: 'loading', list: [] });
  const [auth, setAuth] = useState(null); // { mode, intro }
  const [help, setHelp] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`${API_BASE}/api/arena`);
      const d = await r.json();
      if (!r.ok || !Array.isArray(d.tournaments)) throw new Error('bad');
      setData({ status: 'ok', list: d.tournaments });
    } catch { setData((p) => (p.status === 'ok' ? p : { status: 'error', list: [] })); }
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
  const toTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });
  const needLogin = (txt) => () => openAuth('login', txt);

  const shown = useMemo(() => data.list.filter((t) => filter === 'all' || formatOf(t) === filter), [data.list, filter]);

  const FootLink = ({ onClick, children, href }) => (href
    ? <a href={href} target={href.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer">{children}</a>
    : <button type="button" onClick={onClick}>{children}</button>);
  // Destinos que ainda não existem aparecem como texto simples, sem fingir que levam a algum lugar.
  const Soon = ({ children }) => <span className="arena-soon" title="Em breve">{children}</span>;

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
          <div className="arena-grid" aria-busy="true" aria-label="Carregando torneios" data-testid="arena-loading">
            {[0, 1, 2].map((i) => <div key={i} className="arena-card arena-skel" />)}
          </div>
        )}
        {data.status === 'error' && (
          <div className="arena-msg" role="alert" data-testid="arena-error">
            <p>Não foi possível carregar os torneios agora.</p>
            <button type="button" className="cap cap-cream" onClick={() => { setData({ status: 'loading', list: [] }); load(); }}>Tentar de novo</button>
          </div>
        )}
        {data.status === 'ok' && data.list.length === 0 && (
          <div className="arena-msg" data-testid="arena-empty"><p>Nenhum torneio aberto no momento. Crie sua conta e volte em breve: novos torneios aparecem aqui.</p></div>
        )}
        {data.status === 'ok' && data.list.length > 0 && shown.length === 0 && (
          <div className="arena-msg" data-testid="arena-empty-filter"><p>Nenhum torneio neste formato agora. Veja todos os torneios abertos.</p><button type="button" className="cap cap-cream" onClick={() => setFilter('all')}>Ver todos</button></div>
        )}
        {shown.length > 0 && <div className="arena-grid" data-testid="arena-grid">{shown.map((t) => <TourCard key={t.id} t={t} onJoin={join} />)}</div>}
      </main>

      <footer className="arena-foot">
        <nav className="arena-foot-grid" aria-label="Rodapé">
          <div><h4>Clube</h4>
            <FootLink onClick={needLogin('Entre para ver as mesas abertas.')}>Mesas abertas</FootLink>
            <FootLink onClick={toTop}>Arena</FootLink>
            <Soon>Ranking</Soon></div>
          <div><h4>Minha conta</h4>
            <FootLink onClick={needLogin('Entre para ver seu perfil.')}>Perfil</FootLink>
            <FootLink onClick={needLogin('Entre para ver suas partidas.')}>Partidas</FootLink>
            <FootLink onClick={needLogin('Entre para ajustar suas preferências.')}>Preferências</FootLink></div>
          <div><h4>Ajuda</h4>
            <FootLink onClick={() => setHelp(true)}>Regras do poker</FootLink>
            <FootLink href={CONTACT_URL}>Contato</FootLink></div>
          <div><h4>Informações</h4>
            <Soon>Termos de uso</Soon><Soon>Política de privacidade</Soon><Soon>Jogo responsável</Soon></div>
        </nav>
        <div className="arena-18"><Badge18 /><span className="arena-sep" aria-hidden="true" /><p>Proibido para menores de 18 anos.<br />Jogue com responsabilidade.</p></div>
        <p className="arena-copy">© 2026 Submundo Poker</p>
      </footer>

      <nav className="arena-nav" aria-label="Navegação principal">
        <button type="button" className="is-active" aria-current="page" onClick={toTop}><OvalTable /><span>Arena</span></button>
        <button type="button" aria-disabled="true" className="is-soon" title="Em breve"><RankingIcon /><span>Ranking</span></button>
        <button type="button" className="nav-play" onClick={needLogin('Entre para jogar.')} data-testid="nav-play"><ChipS /><span>Jogar</span></button>
        <button type="button" onClick={needLogin('Entre para ver suas partidas.')}><CardsIcon /><span>Partidas</span></button>
        <button type="button" onClick={needLogin('Entre para ver seu perfil.')}><ProfileIcon /><span>Perfil</span></button>
      </nav>

      {help && <HelpModal onClose={() => setHelp(false)} />}
      {auth && (
        <div className="arena-auth" role="dialog" aria-modal="true" aria-label="Entrar ou criar conta" data-testid="arena-auth">
          <button type="button" className="arena-auth-close" onClick={() => setAuth(null)} aria-label="Fechar">×</button>
          {renderAuth(auth.mode, auth.intro)}
        </div>
      )}
    </div>
  );
}
