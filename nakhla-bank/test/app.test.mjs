import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createApp } from '../server/app.mjs';
import { createCustomer, openDb } from '../server/db.mjs';
import { stepOf, totp } from '../server/security.mjs';
import { makeRib, ribKey, toCsv, validRib } from '../../public/nakhla-bank/rules.mjs';

const ORIGIN = 'http://bank.test';
const PASSWORD = 'Correct-Horse-2026';
const key = randomBytes(32);
let now = Date.UTC(2026, 11, 12, 9);
let db, server, base, secrets;

const nextCode = (who = 'amina') => { now += 31_000; return totp(secrets[who], stepOf(now)); };

before(async () => {
  db = openDb(':memory:');
  secrets = {
    amina: await createCustomer(db, key, { username: 'amina', password: PASSWORD, accountBase: 1000, now }),
    karim: await createCustomer(db, key, { username: 'karim', password: PASSWORD, accountBase: 2000, now }),
  };
  server = await createApp({ db, key, origin: ORIGIN, clock: () => now });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

function client() {
  let cookie = '';
  let csrf = '';
  const call = async (path, body, extra = {}) => {
    const res = await fetch(`${base}/api/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { ...(body && { origin: ORIGIN, 'content-type': 'application/json', 'x-csrf-token': csrf }), cookie, ...extra },
      body: body && JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const data = await res.json();
    if (data.csrf) csrf = data.csrf;
    return { status: res.status, data, set };
  };
  call.login = async (username) => {
    const first = await call('login', { username, password: PASSWORD });
    return call('login/verify', { ticket: first.data.ticket, code: nextCode(username) });
  };
  return call;
}

const transfer = (extra) => ({ from: 'cur', amount: 100_00, label: '', idempotencyKey: randomBytes(12).toString('hex'), ...extra });
const outside = { beneficiary: { name: 'Lina Haddad', rib: makeRib(9999) } };

test('TOTP matches the RFC 6238 test vector', () => {
  assert.equal(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1), '287082');
});

test('RIB check key and CSV formula defence', () => {
  const rib = makeRib(12345);
  assert.ok(validRib(rib));
  assert.ok(!validRib(rib.slice(0, 19) + ((Number(rib[19]) + 1) % 10)));
  assert.equal(ribKey(rib.slice(0, 18)), rib.slice(18));
  assert.equal(toCsv([['=HYPERLINK(1)', '-12.50']]), `"'=HYPERLINK(1)";"-12.50"`);
});

test('password alone gives no session', async () => {
  const c = client();
  const res = await c('login', { username: 'amina', password: PASSWORD });
  assert.equal(res.status, 200);
  assert.equal(res.set, null);
  assert.equal((await c('me')).status, 401);
});

test('unknown user and wrong password look the same', async () => {
  const c = client();
  const a = await c('login', { username: 'nobody', password: 'x' });
  const b = await c('login', { username: 'amina', password: 'x' });
  assert.deepEqual([a.status, a.data.error], [b.status, b.data.error]);
});

test('session cookie is HttpOnly and SameSite=Strict; a code works once', async () => {
  const c = client();
  const first = await c('login', { username: 'amina', password: PASSWORD });
  const code = nextCode();
  const ok = await c('login/verify', { ticket: first.data.ticket, code });
  assert.match(ok.set, /HttpOnly; SameSite=Strict/);
  const again = client();
  const second = await again('login', { username: 'amina', password: PASSWORD });
  assert.equal((await again('login/verify', { ticket: second.data.ticket, code })).data.error, 'code');
});

test('cross-site and token-less POSTs are refused', async () => {
  const c = client();
  await c.login('amina');
  assert.equal((await c('transfers', transfer({ toAccount: 'sav' }), { origin: 'https://evil.example' })).status, 403);
  assert.equal((await c('transfers', transfer({ toAccount: 'sav' }), { 'x-csrf-token': 'wrong' })).status, 403);
});

test('money moves once, even when the request is repeated', async () => {
  const c = client();
  await c.login('amina');
  const before = (await c('me')).data.accounts;
  const body = transfer({ toAccount: 'sav' });
  assert.equal((await c('transfers', body)).status, 200);
  assert.equal((await c('transfers', body)).data.repeated, true);
  const after = (await c('me')).data.accounts;
  assert.equal(after[0].balance, before[0].balance - 100_00);
  assert.equal(after[1].balance, before[1].balance + 100_00);
});

test('paying someone else needs a fresh code', async () => {
  const c = client();
  await c.login('amina');
  assert.equal((await c('transfers', transfer(outside))).data.error, 'code');
  assert.equal((await c('transfers', transfer({ ...outside, code: nextCode() }))).status, 200);
});

test('overdraft, negative, fractional and over-limit amounts are refused', async () => {
  const c = client();
  await c.login('amina');
  for (const [amount, error] of [[-500, 'amount'], [1.5, 'amount'], ['100', 'amount'], [900_000_00, 'funds']]) {
    assert.equal((await c('transfers', transfer({ toAccount: 'sav', amount }))).data.error, error);
  }
  assert.equal((await c('transfers', transfer({ ...outside, amount: 250_000_00 }))).data.error, 'limit');
});

test('one customer never sees or touches another', async () => {
  const c = client();
  await c.login('karim');
  const me = (await c('me')).data;
  assert.ok(me.accounts.every((a) => a.rib.slice(8, 18).endsWith('200' + a.rib.slice(17, 18))));
  const ops = (await c('operations')).data.operations;
  assert.ok(ops.every((o) => o.text !== 'Lina Haddad'));
  assert.equal((await c('transfers', transfer({ from: '1', toAccount: 'sav' }))).data.error, 'account');
});

test('unlocking the card needs a code; a stolen session cannot guess it', async () => {
  const c = client();
  await c.login('karim');
  assert.equal((await c('card', { action: 'lock' })).status, 200);
  for (let i = 0; i < 5; i++) assert.equal((await c('card', { action: 'unlock', code: 'abc' })).data.error, 'code');
  assert.equal((await c('card', { action: 'unlock', code: nextCode('karim') })).data.error, 'locked');
  now += 16 * 60_000;
});

test('idle sessions expire and logout ends the session', async () => {
  const c = client();
  await c.login('amina');
  now += 5 * 60_000 + 1;
  assert.equal((await c('me')).status, 401);
  await c.login('amina');
  assert.equal((await c('logout', {})).status, 200);
  assert.equal((await c('me')).status, 401);
});

test('five wrong passwords lock further attempts', async () => {
  const c = client();
  now += 16 * 60_000;
  for (let i = 0; i < 5; i++) await c('login', { username: 'karim', password: 'wrong' });
  const res = await c('login', { username: 'karim', password: PASSWORD });
  assert.equal(res.status, 429);
});

test('parallel guesses cannot outrun the limit', async () => {
  const c = client();
  now += 16 * 60_000;
  const results = await Promise.all(Array.from({ length: 12 }, () => c('login', { username: 'ghost', password: 'wrong' })));
  assert.equal(results.filter((r) => r.status === 401).length, 5);
});

test('files outside the app are not served', async () => {
  for (const path of ['/..%2f..%2fREADME.md', '/%2e%2e/index.html', '/demo.mjs', '/package.json']) {
    const res = await fetch(base + path);
    assert.ok(res.status === 404 || (await res.text()).includes('<div id="app">'), path);
  }
  const page = await fetch(base + '/');
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
});

test('oversized and non-JSON bodies are refused', async () => {
  const send = (body, type) => fetch(`${base}/api/login`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': type }, body });
  assert.equal((await send('a=1', 'application/x-www-form-urlencoded')).status, 415);
  assert.equal((await send(JSON.stringify({ username: 'a'.repeat(9000) }), 'application/json')).status, 413);
});

test('changing the password needs the old one and a code, and signs out other devices', async () => {
  now += 16 * 60_000;
  const here = client();
  const there = client();
  await there.login('amina');
  await here.login('amina');
  const next = 'Another-Strong-2027';
  assert.equal((await here('password', { current: 'wrong', next, code: nextCode() })).status, 403);
  assert.equal((await here('password', { current: PASSWORD, next: 'short', code: nextCode() })).data.error, 'weak');
  assert.equal((await here('password', { current: PASSWORD, next, code: nextCode() })).status, 200);
  assert.equal((await there('me')).status, 401);
  assert.equal((await here('me')).status, 200);
  assert.equal((await client()('login', { username: 'amina', password: next })).status, 200);
});
