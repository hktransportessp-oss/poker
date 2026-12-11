// Página inicial pública: uma mão em andamento vista do seu lugar, o que é o Submundo, aviso 18+ e menu inferior.
// Entrar, Criar conta e os itens do menu usam os fluxos de login que já existem.
import React, { useState, useEffect } from 'react';
import { BRAND_NAME, SUPPORT_EMAIL, SUPPORT_URL } from './brand.js';
import { API_BASE } from './constants.js';
import HelpModal from './components/HelpModal.jsx';
import LegalModal from './components/LegalModal.jsx';
import RankingModal from './components/RankingModal.jsx';
import HomeTable from './components/HomeTable.jsx';
import Logo from './components/Logo.jsx';
import InstallApp from './components/InstallApp.jsx';
import { ChipS, OvalTable, RankingIcon, CardsIcon, ProfileIcon, Badge18 } from './components/ArenaArt.jsx';
import './styles/arena.css';

const PENDING_OPEN = 'pokerPendingOpen';
const CONTACT_URL = SUPPORT_URL || (SUPPORT_EMAIL ? `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`[${BRAND_NAME}] Contato`)}` : 'https://github.com/hktransportessp-oss/poker/issues/new');

// Naipes desenhados (o caractere ♥ vira emoji colorido em alguns celulares).
const SUITS = {
  spade: 'M20 5c-4 6.5-12 10-12 16.5 0 4.2 3.2 6.6 6.6 6.6 2 0 3.4-.8 4.4-2-.2 3-1.4 5.2-3.2 6.9h8.4c-1.8-1.7-3-3.9-3.2-6.9 1 1.2 2.4 2 4.4 2 3.4 0 6.6-2.4 6.6-6.6C32 15 24 11.5 20 5z',
  heart: 'M20 34C9 26.5 5 21.5 5 15.6 5 11.2 8.3 8 12.4 8c3.3 0 5.9 1.9 7.6 4.9C21.7 9.9 24.3 8 27.6 8 31.7 8 35 11.2 35 15.6 35 21.5 31 26.5 20 34z',
  club: 'M20 5a6.6 6.6 0 0 0-5.6 10.1A6.6 6.6 0 1 0 17.7 26c-.3 2.6-1.4 4.6-3.1 6.2h10.8c-1.7-1.6-2.8-3.6-3.1-6.2a6.6 6.6 0 1 0 3.3-10.9A6.6 6.6 0 0 0 20 5z',
};

const FACTS = [
  { suit: 'spade', title: 'Fichas de treino', text: 'Você começa com 10.000 fichas e pode pegar mais 2.000 por dia no bônus diário.' },
  { suit: 'heart', title: 'Mesas e torneios', text: 'Mesas livres para sentar quando quiser e torneios com hora marcada e blinds que sobem por nível.' },
  { suit: 'club', title: 'Salas do seu grupo', text: 'Cada sala tem mesas, chat e jogadores próprios. O administrador decide quem entra em cada uma.' },
];

// Modalidades da Arena: cada uma com mesas grátis (fichas de treino) e de fichas compradas.
const GAMES_ARENA = [
  { id: 'poker', name: 'Poker', text: 'Texas Hold’em em mesas e torneios.' },
  { id: 'truco_paulista', name: 'Truco Paulista', text: 'Duplas, vira e manilhas. Partida até 12.' },
  { id: 'truco_mineiro', name: 'Truco Mineiro', text: 'Duplas com manilhas fixas: 4♣, 7♥, A♠ e 7♦.' },
  { id: 'pife', name: 'Pife', text: 'Um contra um. Feche trincas e sequências e bata.' },
];

const plural = (n, um, varios) => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
const when = (ts) => new Date(ts).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

// Mesas abertas e próximo torneio, da vitrine pública (só contagens; sem nomes). Some quando não há nada.
function useArenaData() {
  const [live, setLive] = useState(null);
  useEffect(() => {
    let off = false;
    fetch(`${API_BASE}/api/arena`).then((r) => (r.ok ? r.json() : null)).then((d) => { if (!off && d) setLive(d); }).catch(() => {});
    return () => { off = true; };
  }, []);
  return live;
}

function liveLines(live) {
  if (!live) return [];
  const lines = [];
  const tables = Array.isArray(live.tables) ? live.tables : [];
  if (tables.length) lines.push(`${plural(tables.length, 'mesa aberta', 'mesas abertas')} agora`);
  const next = (Array.isArray(live.tournaments) ? live.tournaments : [])
    .filter((t) => t.startAt && t.status === 'scheduled').sort((a, b) => a.startAt - b.startAt)[0];
  if (next) lines.push(`Próximo torneio: ${when(next.startAt)}, ${next.spotsLeft > 0 ? plural(next.spotsLeft, 'vaga', 'vagas') : 'sem vagas'}`);
  return lines;
}

export default function Arena({ renderAuth }) {
  const [ranking, setRanking] = useState(false);
  const [legal, setLegal] = useState(null);
  const [auth, setAuth] = useState(null); // { mode, intro }
  const [help, setHelp] = useState(false);
  const arenaData = useArenaData();
  const live = liveLines(arenaData);
  const cardTables = Array.isArray(arenaData?.cardTables) ? arenaData.cardTables : [];
  // Fichas compradas de uma modalidade de cartas: aberta se alguma mesa paga dela estiver ativa
  const paidOpen = (game) => game === 'poker' || cardTables.some((t) => t.game === game && t.wallet === 'purchased');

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
  const toTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });
  // Telas que só existem depois do login: guarda qual abrir e leva ao login.
  const needLogin = (txt, open) => () => {
    if (open) { try { sessionStorage.setItem(PENDING_OPEN, open); } catch { /* segue sem abrir direto */ } }
    openAuth('login', txt);
  };

  return (
    <div className="arena" data-testid="arena">
      <header className="arena-head">
        <div className="arena-brand"><Logo size={36} /><span className="arena-name">{BRAND_NAME}</span></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <InstallApp className="ab ab-ghost ab-sm" />
          <button type="button" className="ab ab-ghost ab-sm" onClick={() => openAuth('login')} data-testid="arena-login">Entrar</button>
        </div>
      </header>

      <main className="arena-hero">
        <div className="arena-intro">
          <h1 className="arena-title">Poker, truco e pife entre amigos</h1>
          <p className="arena-lede">Texas Hold’em, Truco Paulista, Truco Mineiro e Pife. Jogue grátis com fichas de treino ou com fichas compradas.</p>
        </div>
        <HomeTable />
        <div className="arena-actions">
          <button type="button" className="ab ab-ghost" onClick={() => setHelp(true)}>Ver as regras</button>
          <button type="button" className="ab ab-silver" onClick={() => openAuth('register')} data-testid="arena-register">Criar conta</button>
        </div>
      </main>

      <section className="arena-games" aria-labelledby="arena-games-t" data-testid="arena-games">
        <h2 id="arena-games-t">Jogos</h2>
        <ul className="arena-game-list">
          {GAMES_ARENA.map((g) => (
            <li key={g.id} className="arena-game" data-testid={`arena-game-${g.id}`}>
              <div className="arena-game-t"><h3>{g.name}</h3><p>{g.text}</p></div>
              <div className="arena-game-modes">
                <button type="button" className="ab ab-ghost ab-sm" onClick={needLogin(`Entre para jogar ${g.name}.`, `cartas:${g.id}`)} data-testid={`arena-${g.id}-gratis`}>Grátis</button>
                <button type="button" className="ab ab-silver ab-sm" onClick={needLogin(`Entre para jogar ${g.name} com fichas compradas.`, `cartas:${g.id}`)} data-testid={`arena-${g.id}-paga`}
                  aria-describedby={paidOpen(g.id) ? undefined : `arena-${g.id}-paused`}>Fichas compradas</button>
                {!paidOpen(g.id) && <span id={`arena-${g.id}-paused`} className="arena-game-note">mesas pagas pausadas agora</span>}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="arena-how" aria-labelledby="arena-how-t">
        <h2 id="arena-how-t">Como funciona</h2>
        <ul className="arena-facts">
          {FACTS.map((f) => (
            <li key={f.title}><span className={`arena-suit ${f.suit === 'heart' ? 'is-red' : ''}`} aria-hidden="true"><svg viewBox="0 0 40 40" focusable="false"><path d={SUITS[f.suit]} fill="currentColor" /></svg></span>
              <div><h3>{f.title}</h3><p>{f.text}</p></div></li>
          ))}
        </ul>
        {live.length > 0 && <div className="arena-live" data-testid="arena-live" role="status">{live.map((l) => <p key={l}><i aria-hidden="true" />{l}</p>)}</div>}
      </section>

      <footer className="arena-foot">
        <div className="arena-18"><Badge18 /><p>Proibido para menores de 18 anos. Jogue com responsabilidade.</p></div>
        <nav className="arena-legal" aria-label="Informações">
          <button type="button" onClick={() => setHelp(true)}>Regras</button>
          <button type="button" onClick={() => setLegal('termos')}>Termos</button>
          <button type="button" onClick={() => setLegal('privacidade')}>Privacidade</button>
          <button type="button" onClick={() => setLegal('jogo')}>Jogo responsável</button>
          <a href={CONTACT_URL} target={CONTACT_URL.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer">Contato</a>
        </nav>
        <p className="arena-copy">© 2026 {BRAND_NAME}</p>
      </footer>

      <nav className="arena-nav" aria-label="Navegação principal">
        <button type="button" className="is-active" aria-current="page" onClick={toTop}><OvalTable /><span>Início</span></button>
        <button type="button" onClick={() => setRanking(true)}><RankingIcon /><span>Ranking</span></button>
        <button type="button" className="nav-play" onClick={() => openAuth('login', 'Entre para jogar.')} data-testid="nav-play"><ChipS /><span>Jogar</span></button>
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
