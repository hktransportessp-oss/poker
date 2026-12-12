import { BRAND_NAME } from './brand.js';
import { LedgerList } from './components/LedgerModal.jsx';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_BASE } from './constants.js';
import { SuitSpade, IconLogout } from './components/icons.jsx';
import { ERRORS, api, panel, input, btn, fmtDate, STATUS, VERIF, VerifBadge, IdentityLine, Badge, HINTS, useSection, SectionState, fmtTime, botLine, SummaryBar, parseReais, brl, centsToInput, num, WALLET_PT, FIELD_PT, fmtChange, ACTION_LABEL, auditText } from './admin/shared.jsx';
import { SettingsTab } from './admin/SettingsTab.jsx';
import { PendingTab } from './admin/PendingTab.jsx';
import { PlayersTab } from './admin/PlayersTab.jsx';
import { RoomsTab } from './admin/RoomsTab.jsx';
import { OfficialTab } from './admin/OfficialTab.jsx';
import { TournamentsTab } from './admin/TournamentsTab.jsx';
import { PackagesTab } from './admin/PackagesTab.jsx';
import { WithdrawalsTab } from './admin/WithdrawalsTab.jsx';
import { SecurityTab } from './admin/SecurityTab.jsx';
import { HouseTab } from './admin/HouseTab.jsx';
import { PwaTab } from './admin/PwaTab.jsx';
import { KycTab } from './admin/KycTab.jsx';
import { SupportTab } from './admin/SupportTab.jsx';
import { FinanceTab } from './admin/FinanceTab.jsx';
import { AccessTab } from './admin/AccessTab.jsx';
import { HandsTab } from './admin/HandsTab.jsx';
import { CardGamesTab } from './admin/CardGamesTab.jsx';

export default function AdminPanel({ onLogout }) {
  const navigate = useNavigate();
  const [tab, setTab] = useState(null);
  const [msg, setMsg] = useState(null); // { ok, text }
  const [busy, setBusy] = useState(false);
  // Quem é o proprietário e quem só tem permissões delegadas (pacotes, mesas, torneios): cada um vê só o que pode usar.
  const meSec = useSection('my-permissions', (r) => r, 60000);
  const owner = !!meSec.data?.owner;
  const has = (p) => owner || !!meSec.data?.permissions?.includes(p);
  const ready = meSec.data != null;
  const usersSec = useSection('users', (r) => r.users, 10000, owner);
  const roomsSec = useSection('rooms', (r) => r.rooms, 10000, ready);
  const officialSec = useSection('official-list', (r) => r.tables, 10000, has('tables_config'));
  const tournamentsSec = useSection('tournament-list', (r) => r.tournaments, 10000, has('tournaments_config'));
  const summarySec = useSection('summary', (r) => r.summary, 5000, owner);
  const users = usersSec.data || [];
  const rooms = roomsSec.data || [];
  const officialTables = officialSec.data || [];

  const flashTimer = useRef(null);
  const flash = useCallback((text, ok = true, sticky = false) => {
    clearTimeout(flashTimer.current);
    setMsg({ ok, text });
    if (!sticky) flashTimer.current = setTimeout(() => setMsg(null), 5000);
  }, []);

  const reloadAll = () => { usersSec.reload(); roomsSec.reload(); officialSec.reload(); summarySec.reload(); tournamentsSec.reload(); };

  /** Executa uma ação: mostra "Processando…", trava os botões (sem duplo envio) e informa sucesso ou o motivo da falha. */
  const run = async (fn, okText) => {
    if (busy) return;
    setBusy(true);
    flash('Processando…', true, true);
    try { await fn(); flash(okText || 'Pronto.'); }
    catch (e) { flash(e.message, false); }
    finally { setBusy(false); reloadAll(); }
  };

  const downloadBackup = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/admin/backup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: localStorage.getItem('pokerToken') }) });
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `submundo-poker-backup-${new Date().toISOString().slice(0, 10)}.db`;
      a.click();
      URL.revokeObjectURL(a.href);
      flash('Backup baixado. Guarde o arquivo em local seguro.');
    } catch { flash('Não foi possível gerar o backup.', false); }
  };

  const pending = users.filter((u) => u.status === 'pending');
  const players = users.filter((u) => u.status !== 'pending');

  return (
    <div className="min-h-screen safe-screen admin-root" style={{ background: 'var(--bg-gradient)', color: 'var(--text-primary)' }}>
      <div className="max-w-5xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl flex items-center justify-center" style={{ background: 'var(--accent-soft)', border: '1px solid var(--accent-soft)', color: 'var(--accent)' }}><SuitSpade size={24} /></div>
            <div>
              <h1 className="text-2xl font-bold" style={{ fontFamily: 'var(--font-display)' }}>Painel do administrador</h1>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{BRAND_NAME}</p>
            </div>
          </div>
          <div className="flex gap-2">
            {owner && <button onClick={downloadBackup} className="px-4 py-2 rounded-lg text-sm" style={btn('ghost')} title="Baixa uma cópia de todas as contas e fichas">Baixar backup</button>}
            <button onClick={() => navigate('/lobby')} className="px-4 py-2 rounded-lg text-sm font-semibold" style={btn('primary')}>Ir para o salão</button>
            <button onClick={onLogout} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm" style={btn('danger')}><IconLogout /> Sair</button>
          </div>
        </div>

        {msg && (
          <div role="status" className="mb-4 px-4 py-2 rounded-lg text-sm" style={{ color: msg.ok ? '#5fd08a' : '#ff8a8a', border: `1px solid ${msg.ok ? '#2f7a4d' : '#7a2f2f'}`, background: 'rgba(0,0,0,0.25)' }}>{msg.text}</div>
        )}

        {owner && <SummaryBar sec={summarySec} />}

        {(() => {
          const tabs = [
            owner && ['pending', `Pendentes (${pending.length})`], owner && ['players', `Jogadores (${players.length})`], owner && ['rooms', `Salas (${rooms.length})`],
            has('tables_config') && ['official', `Mesas oficiais (${officialTables.length})`],
            has('tables_config') && ['cards', 'Truco e Pife'],
            has('tournaments_config') && ['tournaments', `Torneios (${tournamentsSec.data ? tournamentsSec.data.filter((t) => ['scheduled', 'open', 'running'].includes(t.status)).length : 0})`],
            has('packages_edit') && ['packages', 'Pacotes'],
            has('notifications') && ['pwa', 'PWA e notificações'],
            owner && ['kyc', 'Cadastros'], owner && ['support', 'Suporte'], owner && ['withdrawals', 'Saques'], owner && ['security', 'Segurança'], owner && ['house', 'Receita da casa'], owner && ['finance', 'Financeiro'], owner && ['access', 'Acessos'], owner && ['hands', 'Mãos'], owner && ['ledger', 'Movimentações'], owner && ['settings', 'Configurações'],
          ].filter(Boolean);
          if (!ready) return meSec.error ? <SectionState sec={meSec}><span /></SectionState> : <p style={{ color: 'var(--text-muted)' }}>Carregando…</p>;
          if (tab == null || !tabs.some(([id]) => id === tab)) queueMicrotask(() => setTab(tabs[0]?.[0] || 'none'));
          return (
            <div className="flex gap-1 mb-3 border-b overflow-x-auto whitespace-nowrap" role="tablist" style={{ borderColor: 'var(--panel-border)' }}>
              {tabs.map(([id, label]) => (
                <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className="px-4 text-sm font-semibold shrink-0" data-testid={`tab-${id}`}
                  style={{ minHeight: 44, color: tab === id ? 'var(--accent)' : 'var(--text-muted)', borderBottom: `2px solid ${tab === id ? 'var(--accent)' : 'transparent'}` }}>{label}</button>
              ))}
            </div>
          );
        })()}

        <p className="text-xs mb-4" style={{ color: 'var(--text-muted)' }}>{HINTS[tab]}</p>
        <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          {tab === 'pending' && <SectionState sec={usersSec}><PendingTab pending={pending} rooms={rooms} run={run} /></SectionState>}
          {tab === 'players' && <SectionState sec={usersSec}><PlayersTab players={players} rooms={rooms} run={run} /></SectionState>}
          {tab === 'rooms' && <SectionState sec={roomsSec}><RoomsTab rooms={rooms} users={users} tables={officialTables} run={run} flash={flash} /></SectionState>}
          {tab === 'official' && <SectionState sec={officialSec}><OfficialTab tables={officialTables} rooms={rooms} run={run} /></SectionState>}
          {tab === 'tournaments' && <SectionState sec={tournamentsSec}><TournamentsTab list={tournamentsSec.data || []} rooms={rooms} run={run} /></SectionState>}
          {tab === 'cards' && <CardGamesTab run={run} owner={owner} />}
          {tab === 'hands' && <HandsTab />}
          {tab === 'ledger' && <LedgerList endpoint="admin/ledger" showUser />}
          {tab === 'settings' && <SettingsTab run={run} />}
          {tab === 'packages' && <PackagesTab run={run} />}
          {tab === 'pwa' && <PwaTab run={run} canSend={has('notifications_send')} />}
          {tab === 'kyc' && <KycTab run={run} />}
          {tab === 'support' && <SupportTab run={run} />}
          {tab === 'withdrawals' && <WithdrawalsTab run={run} />}
          {tab === 'security' && <SecurityTab run={run} />}
          {tab === 'house' && <HouseTab />}
          {tab === 'finance' && <FinanceTab run={run} />}
          {tab === 'access' && <SectionState sec={usersSec}><AccessTab players={players} run={run} /></SectionState>}
        </fieldset>
      </div>
    </div>
  );
}
