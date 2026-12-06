import React, { useEffect, useState } from 'react';

const fmtClock = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h > 0 ? `${h}h${String(m).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
};
const ORD = (n) => `${n}º`;

/** Faixa do torneio: inscrição/horário, nível de blinds e classificação final. */
export default function TournamentPanel({ tournament: t, isOwner, onStart, safeTop = 0, safeRight = 0, topOffset }) {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  const status = t?.status;
  useEffect(() => { if (status === 'finished') setOpen(true); }, [status]);
  if (!t) return null;

  let line;
  if (t.status === 'registration') {
    line = t.startAt
      ? (t.startAt > now ? `Inscrições abertas · começa em ${fmtClock(t.startAt - now)}` : 'Começando…')
      : 'Inscrições abertas · começa quando todos estiverem prontos';
  } else if (t.status === 'running') {
    line = `Nível ${t.level} · blinds ${t.smallBlind}/${t.bigBlind}${t.nextLevelAt ? ` · próximo em ${fmtClock(t.nextLevelAt - now)}` : ''}`;
  } else {
    line = `Torneio encerrado${t.standings[0] ? ` · campeão: ${t.standings[0].name}` : ''}`;
  }

  const short = t.status === 'registration'
    ? (t.startAt && t.startAt > now ? fmtClock(t.startAt - now) : 'Aberto')
    : t.status === 'running'
      ? `N${t.level}${t.nextLevelAt ? ` ${fmtClock(t.nextLevelAt - now)}` : ''}`
      : 'Fim';

  return (
    <div className="absolute z-30" style={{ top: topOffset ?? safeTop + 8, right: topOffset != null ? 8 + safeRight : safeRight + 58, maxWidth: 'calc(50% - 20px)' }}>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open}
        title={line} aria-label={line} data-testid="tournament-pill"
        className="px-2.5 rounded-full text-[11px] font-semibold whitespace-nowrap"
        style={{ minHeight: 44, background: 'rgba(0,0,0,0.6)', border: '1px solid var(--accent-soft)', color: 'var(--accent)' }}>
        🏆 {short}
      </button>
      <div className="sr-only" role="status">{line}</div>
      {open && (
        <div className="mt-2 rounded-xl p-3 text-xs ml-auto" style={{ background: 'rgba(8,10,14,0.92)', border: '1px solid var(--panel-border)', color: 'var(--text-primary)', maxHeight: '45vh', overflowY: 'auto', width: 'min(280px, calc(100vw - 24px))', position: 'absolute', right: 0 }}>
          {t.status === 'registration' && (
            <>
              <div className="font-bold mb-1">Inscritos ({t.registered.length})</div>
              <div style={{ color: 'var(--text-muted)' }}>{t.registered.join(', ') || 'Ninguém ainda. Toque em “Sentar” para se inscrever.'}</div>
              {t.startAt && <div className="mt-2">Início: {new Date(t.startAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</div>}
              <div className="mt-1" style={{ color: 'var(--text-muted)' }}>Blinds sobem a cada {t.levelMinutes} min. Depois do início, não há novas inscrições.</div>
              {isOwner && t.registered.length >= 2 && (
                <button onClick={onStart} className="mt-3 w-full rounded-lg font-semibold" style={{ minHeight: 44, background: 'var(--accent)', color: '#111' }}>Iniciar torneio agora</button>
              )}
            </>
          )}
          {t.status === 'running' && (
            <>
              <div>Nível {t.level} de {t.levels}: blinds {t.smallBlind}/{t.bigBlind}</div>
              {t.next && <div style={{ color: 'var(--text-muted)' }}>Próximo: {t.next.smallBlind}/{t.next.bigBlind}, vale a partir da mão seguinte.</div>}
              {t.standings.length > 0 && (
                <div className="mt-2"><div className="font-bold">Eliminados</div>
                  {t.standings.map((s) => <div key={s.id}>{ORD(s.place)} {s.name}</div>)}
                </div>
              )}
            </>
          )}
          {t.status === 'finished' && (
            <>
              <div className="font-bold mb-1">Classificação final</div>
              {t.standings.map((s) => <div key={s.id}>{ORD(s.place)} {s.name}</div>)}
            </>
          )}
        </div>
      )}
    </div>
  );
}
