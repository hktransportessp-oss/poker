// backend/packages.js — pacotes de fichas à venda (configurados no painel). O preço e a quantidade de cada cobrança
// ficam gravados na própria cobrança (payments) no momento da compra: mudar o pacote depois não altera cobranças anteriores.
import crypto from 'node:crypto';
import { db } from './db.js';

export const MAX_CHIPS = 1_000_000_000;
export const MAX_PRICE_CENTS = 10_000_000; // R$ 100.000,00

const view = (r) => r && { id: r.id, name: r.name, chips: r.chips, priceCents: r.price_cents, sortOrder: r.sort_order, active: !!r.active, updatedAt: r.updated_at, updatedBy: r.updated_by };

export const listAll = () => db.prepare('SELECT * FROM chip_packages ORDER BY sort_order, created_at').all().map(view);
export const listActive = () => db.prepare('SELECT * FROM chip_packages WHERE active = 1 ORDER BY sort_order, created_at').all().map(view);
export const getById = (id) => view(db.prepare('SELECT * FROM chip_packages WHERE id = ?').get(String(id ?? '')));

const int = (v) => (typeof v === 'number' || (typeof v === 'string' && /^\d+$/.test(v.trim()))) ? Number(v) : NaN;

/** Valida o que veio do painel. Preço sempre em centavos inteiros (nunca decimal de ponto flutuante). */
export function normalize(b) {
  const name = String(b.name ?? '').replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 40) return { error: 'invalid_name' };
  const chips = int(b.chips);
  if (!Number.isSafeInteger(chips) || chips < 1 || chips > MAX_CHIPS) return { error: 'invalid_chips' };
  const priceCents = int(b.priceCents);
  if (!Number.isSafeInteger(priceCents) || priceCents < 1 || priceCents > MAX_PRICE_CENTS) return { error: 'invalid_price' };
  const so = Number(b.sortOrder ?? 0);
  if (!Number.isSafeInteger(so) || so < -9999 || so > 9999) return { error: 'invalid_order' };
  return { data: { name, chips, priceCents, sortOrder: so, active: b.active === undefined ? true : !!b.active } };
}

export function create(d, byName) {
  const id = crypto.randomUUID();
  db.prepare('INSERT INTO chip_packages (id, name, chips, price_cents, sort_order, active, created_at, updated_at, updated_by) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(id, d.name, d.chips, d.priceCents, d.sortOrder, d.active ? 1 : 0, Date.now(), Date.now(), byName || null);
  return getById(id);
}

export function update(id, d, byName) {
  const cur = getById(id);
  if (!cur) return { error: 'not_found' };
  db.prepare('UPDATE chip_packages SET name=?, chips=?, price_cents=?, sort_order=?, active=?, updated_at=?, updated_by=? WHERE id=?')
    .run(d.name, d.chips, d.priceCents, d.sortOrder, d.active ? 1 : 0, Date.now(), byName || null, id);
  return { before: cur, after: getById(id) };
}

export function setActive(id, active, byName) {
  const cur = getById(id);
  if (!cur) return { error: 'not_found' };
  db.prepare('UPDATE chip_packages SET active=?, updated_at=?, updated_by=? WHERE id=?').run(active ? 1 : 0, Date.now(), byName || null, id);
  return { before: cur, after: getById(id) };
}

export const AUDIT_FIELDS = ['name', 'chips', 'priceCents', 'sortOrder', 'active'];
