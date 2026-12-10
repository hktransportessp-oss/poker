// backend/official.js — definições das mesas oficiais do clube (criadas pelo administrador).
import crypto from 'node:crypto';
import { db } from './db.js';
import * as purchased from './purchased/purchasedWallet.js';

const clamp = (v, min, max, def) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

function row(r) {
  return r && {
    id: r.id, roomId: r.room_id, name: r.name, description: r.description, mode: r.mode,
    startingChips: r.starting_chips, smallBlind: r.small_blind, bigBlind: r.big_blind,
    hasPassword: !!r.password, startAt: r.start_at, levelMinutes: r.level_minutes,
    capacity: r.capacity, minBuy: r.min_buy ?? r.starting_chips, maxBuy: r.max_buy ?? r.starting_chips,
    isPrivate: !!r.is_private, enabled: !!r.enabled, allowBots: !!r.allow_bots,
    wallet: r.wallet === 'purchased' ? 'purchased' : 'training',
    rakePercent: r.rake_percent ?? null, rakeCapBB: r.rake_cap_bb ?? null,
  };
}

/** Taxa da mesa: '' / null = padrão da carteira; senão 0–20 % e teto 0–100 big blinds (0 = sem teto). */
const rakeField = (v, max) => {
  if (v === undefined || v === null || String(v).trim() === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : NaN;
};

export const listOfficial = () => db.prepare('SELECT * FROM official_tables ORDER BY created_at').all().map(row);
export const getOfficialRaw = (id) => db.prepare('SELECT * FROM official_tables WHERE id = ?').get(id);
export const officialForRoom = (roomId) => db.prepare('SELECT id FROM official_tables WHERE room_id = ?').all(roomId).map((r) => r.id);

/** Valida e normaliza o que o painel enviou. Retorna { error } ou { data }. */
export function normalize(b) {
  const name = String(b.name || '').trim();
  if (name.length < 2 || name.length > 30) return { error: 'invalid_name' };
  if (!db.prepare('SELECT 1 FROM rooms WHERE id = ?').get(String(b.roomId || ''))) return { error: 'not_found' };
  const mode = b.mode === 'tournament' ? 'tournament' : 'cash';
  const startingChips = clamp(b.startingChips, 100, 1_000_000, 1000);
  const smallBlind = clamp(b.smallBlind, 1, 100_000, 10);
  const bigBlind = Math.max(smallBlind, clamp(b.bigBlind, 1, 200_000, smallBlind * 2));
  let startAt = Number(b.startAt);
  startAt = mode === 'tournament' && Number.isFinite(startAt) && startAt > Date.now() ? Math.floor(startAt) : null;
  const capacity = clamp(b.capacity, 2, 10, 6);
  const minBuy = clamp(b.minBuy, 1, 1_000_000, startingChips);
  const maxBuy = Math.max(minBuy, clamp(b.maxBuy, 1, 1_000_000, minBuy));
  const isPrivate = !!b.isPrivate;
  const allowBots = !!b.allowBots;
  // Carteira da mesa: treino (padrão) ou fichas compradas. Só mesa livre (cash); nunca com bots.
  const wallet = b.wallet === 'purchased' ? 'purchased' : 'training';
  if (wallet === 'purchased') {
    if (!purchased.enabled()) return { error: 'purchased_wallet_off' };
    if (mode !== 'cash') return { error: 'purchased_needs_cash' };
    if (allowBots) return { error: 'purchased_no_bots' };
  }
  // Bots só em mesa livre (cash) de 2 lugares. Qualquer outra combinação é recusada, não ajustada em silêncio.
  if (allowBots && !(mode === 'cash' && capacity === 2)) return { error: 'bots_need_heads_up_cash' };
  if (isPrivate && b.password !== undefined && !String(b.password || '').trim()) return { error: 'password_required' };
  const rakePercent = rakeField(b.rakePercent, 20);
  const rakeCapBB = rakeField(b.rakeCapBB, 100);
  if (Number.isNaN(rakePercent) || Number.isNaN(rakeCapBB)) return { error: 'invalid_rake' };
  return {
    data: {
      rakePercent, rakeCapBB,
      capacity, minBuy, maxBuy, isPrivate, allowBots, wallet,
      roomId: String(b.roomId), name, description: String(b.description || '').trim().slice(0, 120), mode,
      startingChips, smallBlind, bigBlind, startAt, levelMinutes: clamp(b.levelMinutes, 1, 60, 5),
      password: b.password === undefined ? undefined : (String(b.password || '').slice(0, 40) || null),
    },
  };
}

export function saveOfficial(id, d) {
  if (id) {
    const cur = getOfficialRaw(id);
    if (!cur) return { error: 'not_found' };
    const password = d.password === undefined ? cur.password : d.password;
    if (d.isPrivate && !password) return { error: 'password_required' };
    db.prepare(`UPDATE official_tables SET room_id=?, name=?, description=?, mode=?, starting_chips=?, small_blind=?, big_blind=?, password=?, start_at=?, level_minutes=?, capacity=?, min_buy=?, max_buy=?, is_private=?, allow_bots=?, wallet=?, rake_percent=?, rake_cap_bb=? WHERE id=?`)
      .run(d.roomId, d.name, d.description, d.mode, d.startingChips, d.smallBlind, d.bigBlind, password, d.startAt, d.levelMinutes, d.capacity, d.minBuy, d.maxBuy, d.isPrivate ? 1 : 0, d.allowBots ? 1 : 0, d.wallet, d.rakePercent ?? null, d.rakeCapBB ?? null, id);
    return { id };
  }
  if (d.isPrivate && !d.password) return { error: 'password_required' };
  const nid = crypto.randomUUID();
  db.prepare(`INSERT INTO official_tables (id, room_id, name, description, mode, starting_chips, small_blind, big_blind, password, start_at, level_minutes, created_at, capacity, min_buy, max_buy, is_private, enabled, allow_bots, wallet, rake_percent, rake_cap_bb)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?)`)
    .run(nid, d.roomId, d.name, d.description, d.mode, d.startingChips, d.smallBlind, d.bigBlind, d.password ?? null, d.startAt, d.levelMinutes, Date.now(), d.capacity, d.minBuy, d.maxBuy, d.isPrivate ? 1 : 0, d.allowBots ? 1 : 0, d.wallet, d.rakePercent ?? null, d.rakeCapBB ?? null);
  return { id: nid };
}

export const deleteOfficial = (id) => Number(db.prepare('DELETE FROM official_tables WHERE id = ?').run(id).changes) === 1;

/** Configurações no formato que o LobbyManager espera. */
export function lobbySettings(id) {
  const r = getOfficialRaw(id);
  if (!r) return null;
  return {
    roomId: r.room_id, name: r.name, description: r.description, mode: r.mode, startingChips: r.starting_chips,
    smallBlind: r.small_blind, bigBlind: r.big_blind, password: r.password, startAt: r.start_at, levelMinutes: r.level_minutes,
    maxPlayers: r.capacity, minBuyIn: r.min_buy ?? r.starting_chips, maxBuyIn: r.max_buy ?? r.starting_chips, isPrivate: !!r.is_private,
    allowBots: !!r.allow_bots,
    wallet: r.wallet === 'purchased' ? 'purchased' : 'training',
    rakePercent: r.rake_percent ?? null, rakeCapBB: r.rake_cap_bb ?? null,
  };
}

export const setEnabled = (id, v) => Number(db.prepare('UPDATE official_tables SET enabled = ? WHERE id = ?').run(v ? 1 : 0, id).changes) === 1;

/** Liga/desliga só a permissão de bots (sem reiniciar a mesa). Valida a mesma regra do formulário. */
export function setAllowBots(id, allow) {
  const r = getOfficialRaw(id);
  if (!r) return { error: 'not_found' };
  if (allow && r.wallet === 'purchased') return { error: 'purchased_no_bots' };
  if (allow && !(r.mode === 'cash' && r.capacity === 2)) return { error: 'bots_need_heads_up_cash' };
  db.prepare('UPDATE official_tables SET allow_bots = ? WHERE id = ?').run(allow ? 1 : 0, id);
  return { ok: true, name: r.name };
}
