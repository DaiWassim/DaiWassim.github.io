import { createApp } from './app.mjs';
import { loadConfig } from './config.mjs';
import { openDb } from './db.mjs';

const config = loadConfig();
const db = openDb(`${config.dir}/bank.sqlite`);
const server = await createApp({ db, ...config });
server.listen(config.port, () => console.log(`Nakhla Bank is running on ${config.origin}`));
