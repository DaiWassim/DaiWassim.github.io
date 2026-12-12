import { loadConfig } from './config.mjs';
import { createCustomer, openDb } from './db.mjs';
import { token } from './security.mjs';

const config = loadConfig();
const db = openDb(`${config.dir}/bank.sqlite`);
const username = 'client.test';
if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) {
  console.log(`${username} already exists. Delete ${config.dir}/ to start again.`);
} else {
  const password = `Na-${token(12)}-7a`;
  const secret = await createCustomer(db, config.key, { username, password });
  console.log(`\nUsername: ${username}\nPassword: ${password}\n\nAdd this key to Google Authenticator or any TOTP app:\n${secret}\n\nIt is shown only once.\n`);
}
