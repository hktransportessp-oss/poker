// backend/db.js — SQLite persistence (node:sqlite, Node >= 22.5)
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = process.env.DB_PATH || path.join(__dirname, 'data', 'poker.db');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');
db.exec('PRAGMA synchronous = NORMAL;'); // seguro com WAL; evita perder o banco em queda de energia

export const DB_PATH = dbPath;

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    chips         INTEGER NOT NULL DEFAULT 10000,
    last_bonus_at INTEGER NOT NULL DEFAULT 0,
    created_at    INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS table_stakes (
    user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    lobby_id   TEXT NOT NULL,
    amount     INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS chip_ledger (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    delta      INTEGER NOT NULL,
    reason     TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
`);

// ---- Migrações (idempotentes) ----
const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
if (!userCols.includes('status')) {
  // Contas que já existiam antes desta versão continuam liberadas.
  db.exec("ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'approved'");
}

db.exec(`
  CREATE TABLE IF NOT EXISTS rooms (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
    description TEXT NOT NULL DEFAULT '',
    created_at  INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS room_members (
    room_id  TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    added_at INTEGER NOT NULL,
    PRIMARY KEY (room_id, user_id)
  );
`);

// ---- Migração 3: extrato consultável (referência da mesa e saldo após cada movimento) ----
const ledgerCols = db.prepare('PRAGMA table_info(chip_ledger)').all().map((c) => c.name);
if (!ledgerCols.includes('ref')) db.exec('ALTER TABLE chip_ledger ADD COLUMN ref TEXT');
if (!ledgerCols.includes('balance_after')) db.exec('ALTER TABLE chip_ledger ADD COLUMN balance_after INTEGER');
db.exec('CREATE INDEX IF NOT EXISTS idx_ledger_user ON chip_ledger(user_id, id)');
db.exec(`
  CREATE TABLE IF NOT EXISTS official_tables (
    id             TEXT PRIMARY KEY,
    room_id        TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    name           TEXT NOT NULL,
    description    TEXT NOT NULL DEFAULT '',
    mode           TEXT NOT NULL DEFAULT 'cash',
    starting_chips INTEGER NOT NULL DEFAULT 1000,
    small_blind    INTEGER NOT NULL DEFAULT 10,
    big_blind      INTEGER NOT NULL DEFAULT 20,
    password       TEXT,
    start_at       INTEGER,
    level_minutes  INTEGER NOT NULL DEFAULT 5,
    created_at     INTEGER NOT NULL
  );
`);
// ---- v5: capacidade/entrada/acesso das mesas oficiais, torneios agendados e histórico de mãos ----
function addColumn(table, col, ddl) {
  const has = db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
  if (!has) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${ddl}`);
}
addColumn('users', 'avatar', "TEXT NOT NULL DEFAULT 'sombra'");
// Migra os valores da versão anterior (idempotente).
db.exec("UPDATE users SET avatar='estrategista' WHERE avatar='homem'; UPDATE users SET avatar='dama' WHERE avatar='mulher'; UPDATE users SET avatar='sombra' WHERE avatar='neutro';");
// Cadastro verificado: 'legacy' identifica toda conta criada antes desta versão (acesso preservado).
addColumn('users', 'verification', "TEXT NOT NULL DEFAULT 'legacy'");
// Dados pessoais ficam numa tabela à parte: nunca entram em listas de jogadores, perfis públicos, estado da mesa nem logs.
db.exec(`
  CREATE TABLE IF NOT EXISTS user_identity (
    user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    full_name  TEXT,
    cpf        TEXT,
    cpf_hash   TEXT,
    birth_date TEXT NOT NULL,
    checked_at INTEGER,
    attempts   INTEGER NOT NULL DEFAULT 0,
    last_reason TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_identity_cpf_hash ON user_identity (cpf_hash);
`);
addColumn('official_tables', 'capacity', 'INTEGER NOT NULL DEFAULT 6');
addColumn('official_tables', 'min_buy', 'INTEGER');
addColumn('official_tables', 'max_buy', 'INTEGER');
addColumn('official_tables', 'is_private', 'INTEGER NOT NULL DEFAULT 0');
addColumn('official_tables', 'enabled', 'INTEGER NOT NULL DEFAULT 1');
db.exec(`
  CREATE TABLE IF NOT EXISTS tournaments (
    id             TEXT PRIMARY KEY,
    room_id        TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    name           TEXT NOT NULL,
    start_at       INTEGER NOT NULL,
    min_players    INTEGER NOT NULL DEFAULT 2,
    max_players    INTEGER NOT NULL DEFAULT 9,
    starting_chips INTEGER NOT NULL DEFAULT 1500,
    small_blind    INTEGER NOT NULL DEFAULT 10,
    level_minutes  INTEGER NOT NULL DEFAULT 5,
    status         TEXT NOT NULL DEFAULT 'scheduled',   -- scheduled | open | running | finished | cancelled
    cancel_reason  TEXT,
    lobby_id       TEXT,
    created_at     INTEGER NOT NULL,
    finished_at    INTEGER
  );
  CREATE TABLE IF NOT EXISTS tournament_entries (
    tournament_id  TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    user_id        TEXT NOT NULL,
    username       TEXT NOT NULL,
    registered_at  INTEGER NOT NULL,
    place          INTEGER,
    PRIMARY KEY (tournament_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS hands (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    lobby_id   TEXT NOT NULL,
    lobby_name TEXT NOT NULL,
    mode       TEXT NOT NULL,
    ended_at   INTEGER NOT NULL,
    pot        INTEGER NOT NULL DEFAULT 0,
    board      TEXT NOT NULL DEFAULT '[]',
    result     TEXT NOT NULL DEFAULT '{}',
    players    TEXT NOT NULL DEFAULT '[]'
  );
  CREATE INDEX IF NOT EXISTS idx_hands_ended ON hands(ended_at);
`);
// ---- v6: bots por mesa, configurações do painel, auditoria das ações do admin e mãos de treino ----
addColumn('official_tables', 'allow_bots', 'INTEGER NOT NULL DEFAULT 0');
addColumn('hands', 'training', 'INTEGER NOT NULL DEFAULT 0');
db.exec(`
  CREATE TABLE IF NOT EXISTS app_settings (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    updated_by TEXT
  );
  CREATE TABLE IF NOT EXISTS admin_audit (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    at          INTEGER NOT NULL,
    admin_id    TEXT,
    admin_name  TEXT NOT NULL,
    action      TEXT NOT NULL,
    target_type TEXT,
    target_id   TEXT,
    target_name TEXT,
    detail      TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_audit_at ON admin_audit(at);
`);
// ---- v7: carteira de fichas compradas (o saldo fica no Formance; aqui só o diário de operações e o extrato) ----
addColumn('official_tables', 'wallet', "TEXT NOT NULL DEFAULT 'training'"); // training | purchased
db.exec(`
  CREATE TABLE IF NOT EXISTS payments (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    package_id   TEXT NOT NULL,
    chips        INTEGER NOT NULL,
    amount_cents INTEGER NOT NULL,
    currency     TEXT NOT NULL DEFAULT 'BRL',
    provider     TEXT NOT NULL,
    provider_ref TEXT NOT NULL UNIQUE,
    status       TEXT NOT NULL,            -- pending | paid | credited | failed
    created_at   INTEGER NOT NULL,
    paid_at      INTEGER,
    credited_at  INTEGER,
    fail_reason  TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id, created_at);
  CREATE TABLE IF NOT EXISTS payment_events (
    event_id    TEXT PRIMARY KEY,
    provider    TEXT NOT NULL,
    payment_id  TEXT,
    received_at INTEGER NOT NULL,
    outcome     TEXT
  );
  CREATE TABLE IF NOT EXISTS purchased_ops (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    ref        TEXT NOT NULL UNIQUE,       -- referência única da operação no Formance
    kind       TEXT NOT NULL,              -- purchase | buy_in | cash_out
    user_id    TEXT NOT NULL,
    status     TEXT NOT NULL DEFAULT 'pending', -- pending | posted | rejected
    payload    TEXT NOT NULL,              -- corpo exato enviado ao Formance (o mesmo em toda repetição)
    created_at INTEGER NOT NULL,
    posted_at  INTEGER,
    attempts   INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    ledger_tx  TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_pops_status ON purchased_ops(status, id);
  CREATE TABLE IF NOT EXISTS purchased_stakes (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    lobby_id   TEXT NOT NULL,
    lobby_name TEXT NOT NULL DEFAULT '',
    seat       INTEGER,
    amount     INTEGER NOT NULL,           -- entrada
    stack      INTEGER NOT NULL,           -- pilha confirmada no fim da última mão (base da devolução após reinício)
    status     TEXT NOT NULL,              -- reserving | active
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS purchased_statement (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind         TEXT NOT NULL,            -- purchase | buy_in | cash_out
    chips        INTEGER NOT NULL,         -- efeito no saldo disponível (com sinal)
    status       TEXT NOT NULL,            -- pending | processing | completed | failed
    ref          TEXT UNIQUE,
    lobby_id     TEXT,
    lobby_name   TEXT,
    detail       TEXT,
    amount_cents INTEGER,
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_pstmt_user ON purchased_statement(user_id, id);
  CREATE TABLE IF NOT EXISTS local_ledger_balances (
    address TEXT NOT NULL,
    asset   TEXT NOT NULL,
    balance INTEGER NOT NULL,
    PRIMARY KEY (address, asset)
  );
  CREATE TABLE IF NOT EXISTS local_ledger_txs (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    reference  TEXT NOT NULL UNIQUE,
    body_hash  TEXT NOT NULL,
    postings   TEXT NOT NULL,
    metadata   TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
`);
// ---- v8: pacotes de fichas no painel, preços/entradas, inscrição paga em torneios, permissões, prêmios (Financeiro) ----
db.exec(`
  CREATE TABLE IF NOT EXISTS chip_packages (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    chips       INTEGER NOT NULL,
    price_cents INTEGER NOT NULL,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    active      INTEGER NOT NULL DEFAULT 1,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL,
    updated_by  TEXT
  );
  CREATE TABLE IF NOT EXISTS admin_permissions (
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    permission TEXT NOT NULL,                 -- packages_edit | tables_config | tournaments_config
    granted_by TEXT,
    granted_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, permission)
  );
  CREATE TABLE IF NOT EXISTS prizes (
    id            TEXT PRIMARY KEY,
    tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    user_id       TEXT NOT NULL,
    username      TEXT NOT NULL,
    place         INTEGER NOT NULL,
    description   TEXT NOT NULL DEFAULT '',
    amount_cents  INTEGER NOT NULL,           -- prêmio em reais (centavos). Pagamento simulado nesta etapa
    status        TEXT NOT NULL DEFAULT 'registered',  -- registered | paid_simulated | cancelled
    created_at    INTEGER NOT NULL,
    created_by    TEXT,
    paid_at       INTEGER,
    paid_by       TEXT,
    pay_ref       TEXT,
    UNIQUE (tournament_id, place)
  );
`);
addColumn('payments', 'package_name', "TEXT NOT NULL DEFAULT ''");
addColumn('tournaments', 'entry_wallet', "TEXT NOT NULL DEFAULT 'free'");   // free | training | purchased
addColumn('tournaments', 'entry_fee', 'INTEGER NOT NULL DEFAULT 0');
addColumn('tournament_entries', 'fee_wallet', 'TEXT');
addColumn('tournament_entries', 'fee_amount', 'INTEGER NOT NULL DEFAULT 0');           // valor cobrado NO MOMENTO da inscrição
addColumn('tournament_entries', 'fee_status', "TEXT NOT NULL DEFAULT 'none'");         // none | charging | charged | refunding | refunded
addColumn('tournament_entries', 'round', 'INTEGER NOT NULL DEFAULT 1');                // nova inscrição após devolução usa nova referência
// Pacote de exemplo para a sandbox (10.000 fichas por R$ 10,00). Só entra se ainda não existir nenhum pacote; o painel edita e desativa.
db.prepare(`INSERT INTO chip_packages (id, name, chips, price_cents, sort_order, active, created_at, updated_at, updated_by)
            SELECT 'pkg-exemplo', 'Pacote de teste', 10000, 1000, 1, 1, ?, ?, 'sistema'
            WHERE NOT EXISTS (SELECT 1 FROM chip_packages)`).run(Date.now(), Date.now());
db.exec('PRAGMA user_version = 8;');

// ---- v9: taxa da casa (rake nas mesas, taxa sobre inscrições) e prêmios automáticos de torneio ----
addColumn('official_tables', 'rake_percent', 'REAL');          // NULL = padrão (10% nas mesas de fichas compradas, 0 nas de treino)
addColumn('official_tables', 'rake_cap_bb', 'REAL');           // teto em big blinds; NULL = padrão (3); 0 = sem teto
addColumn('tournaments', 'house_pct', 'REAL NOT NULL DEFAULT 10');      // % das inscrições que fica com a casa
addColumn('tournaments', 'prize_status', "TEXT NOT NULL DEFAULT 'none'"); // none | settled
addColumn('tournaments', 'prize_pool', 'INTEGER NOT NULL DEFAULT 0');
addColumn('tournaments', 'house_fee', 'INTEGER NOT NULL DEFAULT 0');
addColumn('tournament_entries', 'prize_amount', 'INTEGER NOT NULL DEFAULT 0');
db.exec(`
  -- Receita da casa: uma linha por taxa (mão com rake ou torneio liquidado). ref é única: nunca conta duas vezes.
  CREATE TABLE IF NOT EXISTS house_revenue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL,            -- rake | tournament_fee | cardgame_fee
    wallet TEXT NOT NULL,          -- training | purchased
    amount INTEGER NOT NULL,
    lobby_id TEXT, lobby_name TEXT, tournament_id TEXT, hand_id TEXT,
    status TEXT NOT NULL DEFAULT 'recorded', -- recorded (treino ou aguardando o livro-razão) | posted | failed
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_house_revenue_at ON house_revenue(created_at);
  -- Quem pagou cada taxa (proporcional ao que pôs no pote): extrato do jogador e devolução de parte da taxa.
  CREATE TABLE IF NOT EXISTS rake_paid (
    revenue_ref TEXT NOT NULL,
    user_id TEXT NOT NULL,
    wallet TEXT NOT NULL,
    amount INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (revenue_ref, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_rake_paid_user ON rake_paid(user_id, created_at);
`);
db.exec('PRAGMA user_version = 9;');

// ---- v10: segurança do jogo (aparelhos e IPs, fluxo de fichas entre jogadores, tempo de decisão, alertas) e jogo responsável ----
db.exec(`
  -- Onde cada conta aparece: IP e aparelho (identificador aleatório guardado no navegador). Base contra várias contas e conluio.
  CREATE TABLE IF NOT EXISTS user_seen (
    user_id TEXT NOT NULL, ip TEXT NOT NULL DEFAULT '', device_id TEXT NOT NULL DEFAULT '',
    first_at INTEGER NOT NULL, last_at INTEGER NOT NULL, hits INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (user_id, ip, device_id)
  );
  CREATE INDEX IF NOT EXISTS idx_user_seen_device ON user_seen(device_id);
  -- Fichas que passaram de um jogador para outro nas mesas de fichas compradas (quem perdeu → quem ganhou).
  CREATE TABLE IF NOT EXISTS pair_flow (
    from_user TEXT NOT NULL, to_user TEXT NOT NULL, chips INTEGER NOT NULL DEFAULT 0, hands INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL, PRIMARY KEY (from_user, to_user)
  );
  -- Mãos jogadas juntas (par não ordenado: a < b) e perdas totais por jogador, para calcular proporções.
  CREATE TABLE IF NOT EXISTS pair_hands (a TEXT NOT NULL, b TEXT NOT NULL, hands INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (a, b));
  CREATE TABLE IF NOT EXISTS user_flow (user_id TEXT PRIMARY KEY, lost INTEGER NOT NULL DEFAULT 0, won INTEGER NOT NULL DEFAULT 0, hands INTEGER NOT NULL DEFAULT 0, big_folds INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL);
  -- Tempo de decisão por jogador (ms): contagem, soma, soma dos quadrados e decisões rápidas demais.
  CREATE TABLE IF NOT EXISTS action_timing (user_id TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0, sum REAL NOT NULL DEFAULT 0, sumsq REAL NOT NULL DEFAULT 0, fast INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL);
  -- Alertas para o painel. dedupe evita repetir o mesmo alerta enquanto ele está aberto.
  CREATE TABLE IF NOT EXISTS security_alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, severity TEXT NOT NULL, dedupe TEXT NOT NULL,
    users TEXT NOT NULL DEFAULT '[]', title TEXT NOT NULL, detail TEXT, status TEXT NOT NULL DEFAULT 'open',
    created_at INTEGER NOT NULL, reviewed_at INTEGER, reviewed_by TEXT, note TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_alerts_open ON security_alerts(status, created_at);
  -- Jogo responsável: limites escolhidos pelo jogador. Diminuir vale na hora; aumentar só depois de 24 h.
  CREATE TABLE IF NOT EXISTS rg_limits (
    user_id TEXT PRIMARY KEY, buy_day_cents INTEGER, buy_week_cents INTEGER, buy_month_cents INTEGER,
    loss_day_chips INTEGER, session_minutes INTEGER, reality_minutes INTEGER,
    pending TEXT, pending_at INTEGER, updated_at INTEGER NOT NULL
  );
  -- Pausa e autoexclusão. until NULL = permanente.
  CREATE TABLE IF NOT EXISTS rg_blocks (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, kind TEXT NOT NULL, until INTEGER, created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_rg_blocks_user ON rg_blocks(user_id);
`);
db.exec('PRAGMA user_version = 10;');

// v11: saque de fichas compradas por Pix (provedor em modo de teste até a casa escolher um).
db.exec(`
  CREATE TABLE IF NOT EXISTS withdrawals (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, chips INTEGER NOT NULL, cents INTEGER NOT NULL, chips_per_real INTEGER NOT NULL,
    pix_key_masked TEXT NOT NULL, holder_name TEXT,
    -- holding (fichas sendo separadas) → review (aguarda o dono) | approved → sending → sent → paid
    -- saídas sem pagamento: rejected (dono recusou), cancelled (jogador desistiu), failed (livro-razão ou provedor recusou)
    status TEXT NOT NULL, review_reasons TEXT NOT NULL DEFAULT '[]', decided_by TEXT, decided_at INTEGER, decision_note TEXT,
    provider TEXT, provider_ref TEXT, fail_reason TEXT, sent_at INTEGER, paid_at INTEGER,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_withdrawals_user ON withdrawals(user_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_withdrawals_status ON withdrawals(status);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_withdrawals_provider_ref ON withdrawals(provider_ref) WHERE provider_ref IS NOT NULL;
  CREATE TABLE IF NOT EXISTS payout_events (provider TEXT NOT NULL, event_id TEXT NOT NULL, withdrawal_id TEXT, status TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (provider, event_id));
`);
db.exec('PRAGMA user_version = 11;');

// v12: estatísticas do jogador, suporte e rakeback.
db.exec(`
  CREATE TABLE IF NOT EXISTS player_stats (
    user_id TEXT PRIMARY KEY, hands INTEGER NOT NULL DEFAULT 0, vpip INTEGER NOT NULL DEFAULT 0, pfr INTEGER NOT NULL DEFAULT 0,
    wins INTEGER NOT NULL DEFAULT 0, showdowns INTEGER NOT NULL DEFAULT 0, biggest_win INTEGER NOT NULL DEFAULT 0,
    net_training INTEGER NOT NULL DEFAULT 0, net_purchased INTEGER NOT NULL DEFAULT 0, hands_purchased INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS support_tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, topic TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open',
    lobby_id TEXT, hand_id TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, unread_user INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_tickets_user ON support_tickets(user_id, updated_at);
  CREATE INDEX IF NOT EXISTS idx_tickets_status ON support_tickets(status, updated_at);
  CREATE TABLE IF NOT EXISTS support_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id INTEGER NOT NULL, author TEXT NOT NULL, from_house INTEGER NOT NULL DEFAULT 0,
    text TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_support_msgs ON support_messages(ticket_id, id);
  CREATE TABLE IF NOT EXISTS rakeback_claims (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, wallet TEXT NOT NULL, rake INTEGER NOT NULL, percent INTEGER NOT NULL,
    amount INTEGER NOT NULL, since INTEGER NOT NULL, until INTEGER NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_rakeback_user ON rakeback_claims(user_id, wallet, until);
`);
db.exec('PRAGMA user_version = 12;');

// v13: cadastro completo (contato, endereço, declarações) e verificação de documentos com selfie.
addColumn('users', 'kyc_profile', 'TEXT');           // 'complete' = conta criada (ou completada) no cadastro completo
addColumn('users', 'email', 'TEXT');
addColumn('users', 'email_verified_at', 'INTEGER');
addColumn('users', 'phone', 'TEXT');
addColumn('users', 'phone_verified_at', 'INTEGER');
addColumn('users', 'terms_version', 'TEXT');
addColumn('users', 'terms_at', 'INTEGER');
addColumn('users', 'marketing_opt_in', 'INTEGER NOT NULL DEFAULT 0');
addColumn('users', 'kyc_status', "TEXT NOT NULL DEFAULT 'none'"); // none | submitted | approved | rejected
addColumn('users', 'kyc_reason', 'TEXT');
addColumn('users', 'kyc_submitted_at', 'INTEGER');
addColumn('users', 'kyc_reviewed_at', 'INTEGER');
addColumn('users', 'kyc_reviewed_by', 'TEXT');
db.exec(`
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email) WHERE email IS NOT NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone ON users(phone) WHERE phone IS NOT NULL;
  -- Endereço e declarações: dados pessoais, fora das listas e do estado da mesa (como user_identity).
  CREATE TABLE IF NOT EXISTS user_profile (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    cep TEXT NOT NULL, street TEXT NOT NULL, number TEXT NOT NULL, complement TEXT, district TEXT NOT NULL, city TEXT NOT NULL, uf TEXT NOT NULL,
    nationality TEXT NOT NULL DEFAULT 'BR', occupation TEXT, pep INTEGER NOT NULL DEFAULT 0, pep_detail TEXT,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS verification_codes (
    user_id TEXT NOT NULL, channel TEXT NOT NULL, target TEXT NOT NULL, code_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, sent_at INTEGER NOT NULL, sends_today INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (user_id, channel)
  );
  CREATE TABLE IF NOT EXISTS kyc_documents (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, doc_type TEXT,
    mime TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL, path TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_kyc_docs_user ON kyc_documents(user_id, kind, created_at);
`);
db.exec('PRAGMA user_version = 13;');

// v14: PWA (instalações detectadas), Web Push, caixa de mensagens e campanhas.
addColumn('users', 'last_active_at', 'INTEGER');
db.exec(`
  -- Uma linha por contexto instalado (id aleatório guardado no app). Não é o número exato de aparelhos físicos.
  CREATE TABLE IF NOT EXISTS pwa_installs (
    install_id TEXT PRIMARY KEY, platform TEXT NOT NULL, source TEXT NOT NULL,
    city TEXT, region TEXT, region_code TEXT, country TEXT,
    first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL, opens INTEGER NOT NULL DEFAULT 1, last_user_id TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_pwa_installs_seen ON pwa_installs(last_seen);
  CREATE TABLE IF NOT EXISTS pwa_install_users (
    install_id TEXT NOT NULL, user_id TEXT NOT NULL, first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL,
    PRIMARY KEY (install_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_pwa_install_users_user ON pwa_install_users(user_id);
  CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
    user_id TEXT, install_id TEXT, platform TEXT NOT NULL DEFAULT 'other', status TEXT NOT NULL DEFAULT 'active',
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, last_ok_at INTEGER, failures INTEGER NOT NULL DEFAULT 0, invalid_reason TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id, status);
  CREATE TABLE IF NOT EXISTS campaigns (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, body TEXT NOT NULL, route TEXT NOT NULL, kind TEXT NOT NULL,
    channels TEXT NOT NULL, segment TEXT NOT NULL, status TEXT NOT NULL, created_by TEXT NOT NULL, created_at INTEGER NOT NULL,
    started_at INTEGER, finished_at INTEGER, audience_users INTEGER NOT NULL DEFAULT 0, audience_subs INTEGER NOT NULL DEFAULT 0,
    is_test INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS push_deliveries (
    id INTEGER PRIMARY KEY AUTOINCREMENT, campaign_id INTEGER NOT NULL, subscription_id INTEGER NOT NULL, token TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, next_try_at INTEGER NOT NULL DEFAULT 0,
    last_error TEXT, accepted_at INTEGER, displayed_at INTEGER, clicked_at INTEGER,
    UNIQUE (campaign_id, subscription_id)
  );
  CREATE INDEX IF NOT EXISTS idx_push_deliveries_queue ON push_deliveries(status, next_try_at);
  CREATE TABLE IF NOT EXISTS inbox_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT, campaign_id INTEGER NOT NULL, user_id TEXT NOT NULL, created_at INTEGER NOT NULL,
    read_at INTEGER, clicked_at INTEGER, UNIQUE (campaign_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_inbox_user ON inbox_messages(user_id, created_at);
`);
db.exec('PRAGMA user_version = 14;');

// v15: Truco Paulista 2×2, Truco Mineiro 2×2 e Pife 1×1 (mesas por modalidade e carteira, partidas e inscrições).
db.exec(`
  CREATE TABLE IF NOT EXISTS card_tables (
    id TEXT PRIMARY KEY, game TEXT NOT NULL, wallet TEXT NOT NULL, name TEXT NOT NULL,
    entry INTEGER NOT NULL DEFAULT 0, fee_pct INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT
  );
  CREATE TABLE IF NOT EXISTS card_matches (
    id TEXT PRIMARY KEY, table_id TEXT NOT NULL, game TEXT NOT NULL, wallet TEXT NOT NULL, entry INTEGER NOT NULL, fee_pct INTEGER NOT NULL,
    seats INTEGER NOT NULL,
    -- waiting → running → settling → settled | cancelled (entradas devolvidas)
    status TEXT NOT NULL, result TEXT, cancel_reason TEXT,
    created_at INTEGER NOT NULL, started_at INTEGER, ended_at INTEGER, settled_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_card_matches_status ON card_matches(status, created_at);
  CREATE TABLE IF NOT EXISTS card_match_entries (
    match_id TEXT NOT NULL, user_id TEXT NOT NULL, seat INTEGER NOT NULL,
    -- reserving (livro-razão) → paid → won | lost | refunding → refunded ; failed (sem saldo) ; abandoned (saiu antes de confirmar)
    status TEXT NOT NULL, amount INTEGER NOT NULL, prize INTEGER NOT NULL DEFAULT 0,
    attempt INTEGER NOT NULL DEFAULT 1, -- entrou de novo na mesma partida depois de sair: nova referência no livro-razão
    joined_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    PRIMARY KEY (match_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_card_entries_user ON card_match_entries(user_id, joined_at);
`);
{
  const t = Date.now();
  const seed = db.prepare(`INSERT OR IGNORE INTO card_tables (id, game, wallet, name, entry, fee_pct, active, sort, created_at, updated_at, updated_by)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sistema')`);
  // Grátis: fichas de treino, sem taxa. Fichas compradas: começam pausadas até o dono ativar no painel.
  seed.run('ct-paulista-gratis', 'truco_paulista', 'training', 'Paulista grátis', 1000, 0, 1, 1, t, t);
  seed.run('ct-paulista-paga', 'truco_paulista', 'purchased', 'Paulista R$ 5', 5000, 5, 0, 2, t, t);
  seed.run('ct-mineiro-gratis', 'truco_mineiro', 'training', 'Mineiro grátis', 1000, 0, 1, 1, t, t);
  seed.run('ct-mineiro-paga', 'truco_mineiro', 'purchased', 'Mineiro R$ 5', 5000, 5, 0, 2, t, t);
  seed.run('ct-pife-gratis', 'pife', 'training', 'Pife grátis', 1000, 0, 1, 1, t, t);
  seed.run('ct-pife-paga', 'pife', 'purchased', 'Pife R$ 5', 5000, 5, 0, 2, t, t);
}
db.exec('PRAGMA user_version = 15;');

// v17 (a v16 fica com a integração Asaas): Blackjack 21 com fichas de treino. Mesas (individual e compartilhada),
// rodadas e apostas de cada jogador por rodada. Cada aposta é cobrada e paga uma única vez:
//   bj_bets.status placed → settled (pagamento) | refunded (devolução); a troca de estado e o movimento no saldo
//   acontecem na mesma transação. bj_rounds.status open → settling (resultado gravado) → settled | cancelled.
db.exec(`
  CREATE TABLE IF NOT EXISTS bj_tables (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, mode TEXT NOT NULL, seats INTEGER NOT NULL,
    min_bet INTEGER NOT NULL, max_bet INTEGER NOT NULL, wallet TEXT NOT NULL DEFAULT 'training',
    active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS bj_rounds (
    id TEXT PRIMARY KEY, table_id TEXT NOT NULL, instance_id TEXT NOT NULL, status TEXT NOT NULL,
    result TEXT, cancel_reason TEXT, created_at INTEGER NOT NULL, dealt_at INTEGER, settled_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_bj_rounds_status ON bj_rounds(status, created_at);
  CREATE TABLE IF NOT EXISTS bj_bets (
    round_id TEXT NOT NULL, user_id TEXT NOT NULL, seat INTEGER NOT NULL,
    wagered INTEGER NOT NULL, returned INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    PRIMARY KEY (round_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_bj_bets_user ON bj_bets(user_id, created_at);
`);
{
  const t = Date.now();
  const seed = db.prepare(`INSERT OR IGNORE INTO bj_tables (id, name, mode, seats, min_bet, max_bet, wallet, active, sort, created_at, updated_at)
                           VALUES (?, ?, ?, ?, ?, ?, 'training', 1, ?, ?, ?)`);
  seed.run('bj-individual', 'Individual', 'solo', 1, 10, 1000, 1, t, t);
  seed.run('bj-compartilhada', 'Compartilhada', 'shared', 5, 10, 1000, 2, t, t);
}
db.exec('PRAGMA user_version = 17;');

// v18: verificação em duas etapas por e-mail. Conta com two_factor = 1 pede, depois da senha, um código de 6 dígitos
// mandado ao e-mail confirmado. Aparelho lembrado (trusted_devices) pula o código por 30 dias. Os códigos e os tokens
// ficam só como hash. (A versão só sobe: se outra migração já marcou um número maior, ele fica.)
addColumn('users', 'two_factor', 'INTEGER NOT NULL DEFAULT 0');
addColumn('users', 'two_factor_at', 'INTEGER');
db.exec(`
  CREATE TABLE IF NOT EXISTS login_challenges (
    id_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, sends INTEGER NOT NULL DEFAULT 1, sent_at INTEGER NOT NULL, ip TEXT, created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_login_challenges_user ON login_challenges(user_id, created_at);
  CREATE TABLE IF NOT EXISTS trusted_devices (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, last_used_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_trusted_devices_user ON trusted_devices(user_id);
  CREATE TABLE IF NOT EXISTS two_factor_codes (
    user_id TEXT NOT NULL, purpose TEXT NOT NULL, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, sent_at INTEGER NOT NULL, PRIMARY KEY (user_id, purpose)
  );
`);
if (db.prepare('PRAGMA user_version').get().user_version < 18) db.exec('PRAGMA user_version = 18;');
