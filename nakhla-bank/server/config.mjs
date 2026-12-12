import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  mkdirSync(env.DATA_DIR || '.data', { recursive: true, mode: 0o700 });
  const dir = env.DATA_DIR || '.data';

  let hex = env.NAKHLA_KEY;
  if (!hex) {
    if (production) throw new Error('Set NAKHLA_KEY (64 hex characters) before running in production.');
    const file = `${dir}/dev.key`;
    if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600 });
    hex = readFileSync(file, 'utf8').trim();
  }
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error('NAKHLA_KEY must be 64 hex characters.');

  const port = Number(env.PORT || 3000);
  const origin = env.PUBLIC_ORIGIN || `http://localhost:${port}`;
  if (production && !origin.startsWith('https://')) throw new Error('PUBLIC_ORIGIN must be an https:// address in production.');

  return { dir, port, origin, key: Buffer.from(hex, 'hex'), secure: production, trustProxy: env.TRUST_PROXY === '1' };
}
