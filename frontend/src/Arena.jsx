// Página inicial pública: título, mesa ilustrativa (dados fictícios), aviso 18+ e menu inferior.
// Entrar, Criar conta e os itens do menu usam os fluxos de login que já existem.
import React, { useState, useEffect } from 'react';
import { BRAND_NAME, SUPPORT_EMAIL, SUPPORT_URL } from './brand.js';
import HelpModal from './components/HelpModal.jsx';
import LegalModal from './components/LegalModal.jsx';
import RankingModal from './components/RankingModal.jsx';
import HomeTable from './components/HomeTable.jsx';
import { Shield, ChipS, OvalTable, RankingIcon, CardsIcon, ProfileIcon, Badge18 } from './components/ArenaArt.jsx';
import './styles/arena.css';

const PENDING_OPEN = 'pokerPendingOpen';
const CONTACT_URL = SUPPORT_URL || (SUPPORT_EMAIL ? `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`[${BRAND_NAME}] Contato`)}` : 'https://github.com/hktransportessp-oss/poker/issues/new');

export default function Arena({ renderAuth }) {
  const [ranking, setRanking] = useState(false);
  const [legal, setLegal] = useState(null);
  const [auth, setAuth] = useState(null); // { mode, intro }
  const [help, setHelp] = useState(false);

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
        <div className="arena-brand"><Shield /><span className="arena-sep" aria-hidden="true" /><span className="arena-name">Submundo<br />Poker</span></div>
        <div className="arena-auth-btns">
          <button type="button" className="cap cap-ghost" onClick={() => openAuth('login')} data-testid="arena-login">Entrar</button>
          <button type="button" className="cap cap-cream" onClick={() => openAuth('register')} data-testid="arena-register">Criar conta</button>
        </div>
      </header>

      <main className="arena-main">
        <h1 className="arena-title"><span>Texas Hold’em</span></h1>
        <HomeTable />
      </main>

      <footer className="arena-foot">
        <div className="arena-18"><Badge18 /><span className="arena-sep" aria-hidden="true" /><p>Proibido para menores de 18 anos.<br />Jogue com responsabilidade.</p></div>
        <p className="arena-copy">© 2026 Submundo Poker</p>
        <nav className="arena-legal" aria-label="Informações">
          <button type="button" onClick={() => setHelp(true)}>Regras</button>
          <button type="button" onClick={() => setLegal('termos')}>Termos</button>
          <button type="button" onClick={() => setLegal('privacidade')}>Privacidade</button>
          <button type="button" onClick={() => setLegal('jogo')}>Jogo responsável</button>
          <a href={CONTACT_URL} target={CONTACT_URL.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer">Contato</a>
        </nav>
      </footer>

      <nav className="arena-nav" aria-label="Navegação principal">
        <button type="button" className="is-active" aria-current="page" onClick={toTop}><OvalTable /><span>Arena</span></button>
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
