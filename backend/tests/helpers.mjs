// Utilidades dos testes de integração: sobe o servidor de verdade e conecta clientes WebSocket.
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const here = path.dirname(fileURLToPath(import.meta.url));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function freePort() {
  return new Promise((res) => { const s = net.createServer(); s.listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });
}

export async function startServer({ dbFile, env = {} } = {}) {
  const port = await freePort();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spc-it-'));
  const db = dbFile || path.join(dir, 'poker.db');
  const proc = spawn(process.execPath, [path.join(here, '..', 'server.js')], {
    env: { ...process.env, PORT: String(port), DB_PATH: db, ADMIN_USERNAME: 'Dono', ADMIN_PASSWORD: 'senhaAdmin1',
      POKER_FAST_TEST: '1', RATE_LIMIT_MULTIPLIER: '1000', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  proc.stdout.on('data', (d) => { log += d; });
  proc.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 100 && !log.includes('running on'); i++) await sleep(50);
  if (!log.includes('running on')) throw new Error('servidor não subiu: ' + log);
  const api = (p, body) => fetch(`http://localhost:${port}/api${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) }));
  return {
    port, db, api, log: () => log,
    alive: () => proc.exitCode === null && proc.signalCode === null,
    kill: () => new Promise((r) => { if (proc.exitCode !== null || proc.signalCode !== null) return r(); proc.once('exit', r); proc.kill('SIGKILL'); }),
    stop: () => new Promise((r) => { if (proc.exitCode !== null || proc.signalCode !== null) return r(); proc.once('exit', r); proc.kill('SIGTERM'); }),
  };
}

export class Client {
  constructor(port, token) {
    this.msgs = []; this.closed = null;
    this.ws = new WebSocket(`ws://localhost:${port}`);
    this.ws.on('message', (d) => this.msgs.push({ raw: d.toString(), ...JSON.parse(d) }));
    this.ws.on('close', (code) => { this.closed = code; });
    this.ready = new Promise((r) => this.ws.on('open', () => { if (token) this.send({ type: 'join', token }); r(); }));
  }
  send(o) { this.ws.send(JSON.stringify(o)); }
  last(t) { return [...this.msgs].reverse().find((m) => m.type === t); }
  async wait(t, ms = 3000, from = this.msgs.length) {
    const s = Date.now();
    while (Date.now() - s < ms) { const m = this.msgs.slice(from).find((x) => x.type === t); if (m) return m; await sleep(25); }
    return null;
  }
  async waitFor(pred, ms = 5000) {
    const s = Date.now();
    while (Date.now() - s < ms) { if (pred(this)) return true; await sleep(25); }
    return false;
  }
  drop() { this.ws.terminate(); }
  close() { try { this.ws.close(); } catch {} }
}

/** Cria sala, aprova usuários e devolve tokens. */
export async function setupUsers(srv, names) {
  const adm = (await srv.api('/login', { username: 'Dono', password: 'senhaAdmin1' })).token;
  const room = (await srv.api('/admin/room-create', { token: adm, name: 'Sala IT' })).room;
  const out = { adm, room, tokens: {} };
  for (const n of names) {
    await srv.api('/register', { username: n, password: 'senha12345' });
    const u = (await srv.api('/admin/users', { token: adm })).users.find((x) => x.username === n);
    await srv.api('/admin/approve', { token: adm, userId: u.id, roomIds: [room.id] });
    out.tokens[n] = (await srv.api('/login', { username: n, password: 'senha12345' })).token;
  }
  return out;
}
export const balance = async (srv, token) => (await srv.api('/me', { token })).chips;
