import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DAILY_LIMIT, checkTransfer, dayOf, strongPassword } from '../../public/nakhla-bank/rules.mjs';
import { hashPassword, matchTotp, open, safeEqual, sha256, token, verifyPassword } from './security.mjs';

const PUBLIC = fileURLToPath(new URL('../../public/nakhla-bank', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

const IDLE = 5 * 60_000;
const ABSOLUTE = 30 * 60_000;
const TICKET = 2 * 60_000;
const WINDOW = 15 * 60_000;

class Fail extends Error {
  constructor(status, code, retryAfter) { super(code); this.status = status; this.code = code; this.retryAfter = retryAfter; }
}

export async function createApp({ db, key, origin, secure = false, trustProxy = false, clock = Date.now }) {
  // Checked when the username is unknown, so both answers cost the same time.
  const dummy = await hashPassword(token());
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const all = (sql, ...a) => db.prepare(sql).all(...a);
  const run = (sql, ...a) => db.prepare(sql).run(...a);
  const audit = (userId, event, ip) => run('INSERT INTO audit (user_id, at, event, ip) VALUES (?,?,?,?)', userId, clock(), event, ip);
  const cookieName = secure ? '__Host-sid' : 'sid';
  const cookie = (value, maxAge) => `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;

  /* ----- attempt limits ----- */
  function guard(name, max) {
    const row = one('SELECT * FROM throttle WHERE key = ?', name);
    if (!row) return;
    const wait = row.since + WINDOW - clock();
    if (wait <= 0) return void run('DELETE FROM throttle WHERE key = ?', name);
    if (row.fails >= max) throw new Fail(429, 'locked', Math.ceil(wait / 1000));
  }
  const failed = (name) => run('INSERT INTO throttle (key, fails, since) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET fails = fails + 1', name, clock());
  const clear = (name) => run('DELETE FROM throttle WHERE key = ?', name);

  /** One-time code check, limited per customer so it cannot be guessed. */
  function requireCode(userId, code, ip) {
    guard('code:' + userId, 5);
    const user = one('SELECT totp, last_step FROM users WHERE id = ?', userId);
    const step = matchTotp(open(user.totp, key), code, user.last_step, clock());
    if (step === null) {
      failed('code:' + userId);
      audit(userId, 'code_failed', ip);
      throw new Fail(403, 'code');
    }
    run('UPDATE users SET last_step = ? WHERE id = ?', step, userId);
    clear('code:' + userId);
  }

  const accountsOf = (userId) => all('SELECT slug AS id, id AS dbId, kind, currency, rib, balance FROM accounts WHERE user_id = ? ORDER BY accounts.id', userId);

  function spentToday(userId) {
    const rows = all('SELECT o.at, o.amount FROM operations o JOIN accounts a ON a.id = o.account_id WHERE a.user_id = ? AND o.external = 1 AND o.at > ?', userId, clock() - 2 * 86_400_000);
    return rows.filter((r) => dayOf(r.at) === dayOf(clock())).reduce((s, r) => s - r.amount, 0);
  }

  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try { const result = work(); db.exec('COMMIT'); return result; }
    catch (e) { db.exec('ROLLBACK'); throw e; }
  }

  function book(accountDbId, amount, keyName, text, external = 0) {
    run('UPDATE accounts SET balance = balance + ? WHERE id = ?', amount, accountDbId);
    const { balance } = one('SELECT balance FROM accounts WHERE id = ?', accountDbId);
    run('INSERT INTO operations (account_id, at, key, text, amount, balance, external) VALUES (?,?,?,?,?,?,?)', accountDbId, clock(), keyName, text, amount, balance, external);
  }

  /* ----- routes ----- */
  const open_ = {
    'POST /api/login': async ({ body, ip }) => {
      const { username, password } = body;
      if (typeof username !== 'string' || typeof password !== 'string' || username.length > 60 || password.length > 128) throw new Fail(400, 'credentials');
      const name = username.trim().toLowerCase();
      const perIp = `login:${name}:${ip}`;
      guard(perIp, 5); guard('user:' + name, 20); guard('ip:' + ip, 30);
      // Count the attempt before the slow hash, so parallel guesses cannot slip past.
      failed(perIp); failed('user:' + name); failed('ip:' + ip);
      const user = one('SELECT id, password FROM users WHERE username = ?', name);
      const ok = await verifyPassword(password, user?.password ?? dummy);
      if (!user || !ok) {
        if (user) audit(user.id, 'login_failed', ip);
        throw new Fail(401, 'credentials');
      }
      clear(perIp); clear('user:' + name);
      run('UPDATE throttle SET fails = fails - 1 WHERE key = ?', 'ip:' + ip); // only failures count against an address
      const ticket = token();
      run('DELETE FROM tickets WHERE expires < ? OR user_id = ?', clock(), user.id);
      run('INSERT INTO tickets (hash, user_id, expires) VALUES (?,?,?)', sha256(ticket), user.id, clock() + TICKET);
      return { body: { ticket } };
    },

    'POST /api/login/verify': async ({ body, ip, agent }) => {
      const row = one('SELECT * FROM tickets WHERE hash = ? AND expires > ?', sha256(String(body.ticket)), clock());
      if (!row) throw new Fail(401, 'session');
      requireCode(row.user_id, body.code, ip);
      run('DELETE FROM tickets WHERE hash = ?', row.hash);
      const sid = token();
      const csrf = token();
      run('INSERT INTO sessions (hash, user_id, csrf, created, seen, agent, ip) VALUES (?,?,?,?,?,?,?)', sha256(sid), row.user_id, csrf, clock(), clock(), agent, ip);
      audit(row.user_id, 'login', ip);
      return { body: { csrf }, cookie: cookie(sid, ABSOLUTE / 1000) };
    },
  };

  const private_ = {
    'GET /api/me': ({ session }) => {
      const user = one('SELECT name, card_last4, card_status FROM users WHERE id = ?', session.user_id);
      return { body: {
        csrf: session.csrf, name: user.name, card: { last4: user.card_last4, status: user.card_status },
        accounts: accountsOf(session.user_id).map(({ dbId, ...a }) => a),
        limit: DAILY_LIMIT, spentToday: spentToday(session.user_id),
      } };
    },

    'GET /api/operations': ({ session }) => ({ body: { operations: all(
      `SELECT o.id, a.slug AS account, o.at, o.key, o.text, o.amount, o.balance FROM operations o
       JOIN accounts a ON a.id = o.account_id WHERE a.user_id = ? ORDER BY o.at DESC, o.id DESC LIMIT 200`, session.user_id) } }),

    'POST /api/transfers': ({ session, body, ip }) => {
      const userId = session.user_id;
      const { idempotencyKey, code, ...input } = body;
      if (typeof idempotencyKey !== 'string' || !/^[\w-]{16,64}$/.test(idempotencyKey)) throw new Fail(400, 'server');
      const fingerprint = sha256(JSON.stringify([input.from, input.toAccount, input.beneficiary?.rib, input.amount]));
      const seen = one('SELECT request FROM idempotency WHERE user_id = ? AND key = ?', userId, idempotencyKey);
      if (seen) {
        if (seen.request !== fingerprint) throw new Fail(409, 'server');
        return { body: { ok: true, repeated: true } };
      }
      const check = () => {
        const problem = checkTransfer({ accounts: accountsOf(userId), input, spentToday: spentToday(userId) });
        if (problem) throw new Fail(422, problem);
      };
      check();
      if (!input.toAccount) requireCode(userId, code, ip);
      transaction(() => {
        check(); // balances re-read inside the write lock
        const accounts = accountsOf(userId);
        const from = accounts.find((a) => a.id === input.from);
        if (input.toAccount) {
          const to = accounts.find((a) => a.id === input.toAccount);
          book(from.dbId, -input.amount, 'op.own', input.label);
          book(to.dbId, input.amount, 'op.own', input.label);
        } else {
          book(from.dbId, -input.amount, 'op.sent', input.label || input.beneficiary.name, 1);
          const inside = one('SELECT id, currency FROM accounts WHERE rib = ?', input.beneficiary.rib);
          if (inside?.currency === from.currency) book(inside.id, input.amount, 'op.sent', input.label);
        }
        run('INSERT INTO idempotency (user_id, key, request) VALUES (?,?,?)', userId, idempotencyKey, fingerprint);
        audit(userId, 'transfer', ip);
      });
      return { body: { ok: true } };
    },

    'POST /api/card': ({ session, body, ip }) => {
      const next = { lock: 'locked', unlock: 'active', oppose: 'opposed' };
      if (!Object.hasOwn(next, body.action)) throw new Fail(400, 'server');
      const { card_status } = one('SELECT card_status FROM users WHERE id = ?', session.user_id);
      if (card_status === 'opposed') throw new Fail(409, 'opposed');
      if (body.action !== 'lock') requireCode(session.user_id, body.code, ip);
      run('UPDATE users SET card_status = ? WHERE id = ?', next[body.action], session.user_id);
      audit(session.user_id, 'card_' + body.action, ip);
      return { body: { ok: true } };
    },

    'GET /api/security': ({ session }) => ({ body: {
      sessions: all('SELECT hash, seen, agent, ip FROM sessions WHERE user_id = ? AND seen > ? AND created > ? ORDER BY seen DESC', session.user_id, clock() - IDLE, clock() - ABSOLUTE)
        .map(({ hash, ...s }) => ({ ...s, current: hash === session.hash })),
      log: all('SELECT at, event, ip FROM audit WHERE user_id = ? ORDER BY id DESC LIMIT 20', session.user_id),
    } }),

    'POST /api/security/revoke-others': ({ session, ip }) => {
      run('DELETE FROM sessions WHERE user_id = ? AND hash <> ?', session.user_id, session.hash);
      audit(session.user_id, 'revoke', ip);
      return { body: { ok: true } };
    },

    'POST /api/password': async ({ session, body, ip }) => {
      if (!strongPassword(body.next)) throw new Fail(422, 'weak');
      const name = 'pw:' + session.user_id;
      guard(name, 5);
      failed(name);
      const { password } = one('SELECT password FROM users WHERE id = ?', session.user_id);
      if (typeof body.current !== 'string' || body.current.length > 128 || !(await verifyPassword(body.current, password))) throw new Fail(403, 'credentials');
      requireCode(session.user_id, body.code, ip);
      clear(name);
      run('UPDATE users SET password = ? WHERE id = ?', await hashPassword(body.next), session.user_id);
      run('DELETE FROM sessions WHERE user_id = ? AND hash <> ?', session.user_id, session.hash);
      run('DELETE FROM tickets WHERE user_id = ?', session.user_id);
      audit(session.user_id, 'password', ip);
      return { body: { ok: true } };
    },

    'POST /api/logout': ({ session, ip }) => {
      run('DELETE FROM sessions WHERE hash = ?', session.hash);
      audit(session.user_id, 'logout', ip);
      return { body: { ok: true }, cookie: cookie('', 0) };
    },
  };

  /* ----- plumbing ----- */
  function currentSession(req) {
    const match = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(cookieName + '='));
    const session = match && one('SELECT * FROM sessions WHERE hash = ?', sha256(match.slice(cookieName.length + 1)));
    if (!session || clock() - session.seen > IDLE || clock() - session.created > ABSOLUTE) {
      if (session) run('DELETE FROM sessions WHERE hash = ?', session.hash);
      throw new Fail(401, 'session');
    }
    run('UPDATE sessions SET seen = ? WHERE hash = ?', clock(), session.hash);
    return session;
  }

  async function readJson(req) {
    if (!(req.headers['content-type'] || '').startsWith('application/json')) throw new Fail(415, 'server');
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 4096) throw new Fail(413, 'server');
      chunks.push(chunk);
    }
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new Fail(400, 'server'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Fail(400, 'server');
    return body;
  }

  const hits = new Map();
  function rateLimit(ip) {
    const minute = Math.floor(clock() / 60_000);
    let entry = hits.get(ip);
    if (!entry || entry.minute !== minute) {
      if (hits.size > 10_000) hits.clear();
      hits.set(ip, (entry = { minute, n: 0 }));
    }
    if (++entry.n > 240) throw new Fail(429, 'locked', 60);
  }

  function headers(res) {
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    if (secure) res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
  }

  async function serveFile(res, pathname) {
    if (pathname === '/mode.mjs') {
      res.writeHead(200, { 'content-type': TYPES['.mjs'], 'cache-control': 'no-store' });
      return res.end("export default 'server';\n");
    }
    const file = normalize(join(PUBLIC, pathname === '/' ? 'index.html' : pathname));
    const type = TYPES[extname(file)];
    if (!file.startsWith(PUBLIC + sep) || !type || file.endsWith(sep + 'demo.mjs')) throw new Fail(404, 'server');
    const content = await readFile(file).catch(() => { throw new Fail(404, 'server'); });
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache' });
    res.end(content);
  }

  async function handle(req, res) {
    headers(res);
    const ip = (trustProxy && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress;
    const { pathname } = new URL(req.url, 'http://internal');
    rateLimit(ip);
    if (!pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new Fail(405, 'server');
      return serveFile(res, pathname);
    }
    const route = `${req.method} ${pathname}`;
    const handler = Object.hasOwn(open_, route) ? open_[route] : Object.hasOwn(private_, route) ? private_[route] : null;
    if (!handler) throw new Fail(404, 'server');
    const context = { ip, agent: String(req.headers['user-agent'] || '').slice(0, 160) };
    if (req.method === 'POST') {
      // Browsers always send Origin on cross-site POSTs; anything else is refused.
      if (req.headers.origin !== origin) throw new Fail(403, 'server');
    }
    if (Object.hasOwn(private_, route)) {
      context.session = currentSession(req);
      if (req.method === 'POST' && !safeEqual(req.headers['x-csrf-token'] || '', context.session.csrf)) throw new Fail(403, 'session');
    }
    if (req.method === 'POST') context.body = await readJson(req);
    const result = await handler(context);
    if (result.cookie) res.setHeader('Set-Cookie', result.cookie);
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(result.body));
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((e) => {
      const known = e instanceof Fail;
      if (!known) console.error(e); // details stay in the server log
      if (res.headersSent) return res.end();
      if (e.retryAfter) res.setHeader('Retry-After', e.retryAfter);
      res.writeHead(known ? e.status : 500, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ error: known ? e.code : 'server', retryAfter: e.retryAfter }));
    });
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  return server;
}
