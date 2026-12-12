import { DatabaseSync } from 'node:sqlite';
import { makeRib, sampleData } from '../../public/nakhla-bank/rules.mjs';
import { base32, hashPassword, seal } from './security.mjs';
import { randomBytes } from 'node:crypto';

const SCHEMA = `
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  password TEXT NOT NULL, totp TEXT NOT NULL, last_step INTEGER NOT NULL DEFAULT 0,
  card_last4 TEXT NOT NULL, card_status TEXT NOT NULL DEFAULT 'active');
CREATE TABLE IF NOT EXISTS accounts (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users,
  slug TEXT NOT NULL, kind TEXT NOT NULL, currency TEXT NOT NULL, rib TEXT UNIQUE NOT NULL,
  balance INTEGER NOT NULL CHECK (balance >= 0), UNIQUE (user_id, slug));
CREATE TABLE IF NOT EXISTS operations (id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts,
  at INTEGER NOT NULL, key TEXT NOT NULL, text TEXT NOT NULL, amount INTEGER NOT NULL, balance INTEGER NOT NULL,
  external INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users,
  csrf TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER NOT NULL, agent TEXT NOT NULL, ip TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tickets (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users,
  expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS throttle (key TEXT PRIMARY KEY, fails INTEGER NOT NULL, since INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS idempotency (user_id INTEGER NOT NULL, key TEXT NOT NULL, request TEXT NOT NULL,
  PRIMARY KEY (user_id, key));
CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, user_id INTEGER, at INTEGER NOT NULL,
  event TEXT NOT NULL, ip TEXT NOT NULL);
`;

export function openDb(path) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  return db;
}

/** Creates one customer with sample accounts. Returns the TOTP secret. */
export async function createCustomer(db, key, { username, password, accountBase = 4567000, now = Date.now() }) {
  const data = sampleData(now);
  const secret = base32(randomBytes(20));
  const userId = db.prepare('INSERT INTO users (username, name, password, totp, card_last4) VALUES (?,?,?,?,?)')
    .run(username, data.name, await hashPassword(password), seal(secret, key), data.card.last4).lastInsertRowid;
  const ids = {};
  data.accounts.forEach((a, i) => {
    ids[a.id] = db.prepare('INSERT INTO accounts (user_id, slug, kind, currency, rib, balance) VALUES (?,?,?,?,?,?)')
      .run(userId, a.id, a.kind, a.currency, makeRib(accountBase + i + 1), a.balance).lastInsertRowid;
  });
  const add = db.prepare('INSERT INTO operations (account_id, at, key, text, amount, balance) VALUES (?,?,?,?,?,?)');
  for (const o of data.operations) add.run(ids[o.account], o.at, o.key, o.text, o.amount, o.balance);
  return secret;
}
