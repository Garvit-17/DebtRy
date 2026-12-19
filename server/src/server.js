import dotenv from 'dotenv';
import { loadConfig } from './config.js';
import { createApp } from './app.js';

// Looks for server/.env first, then the repo-root .env (earlier files win).
dotenv.config({ path: ['.env', '../.env'], quiet: true });

let config;
try {
  config = loadConfig();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const app = createApp({ config });
app.listen(config.PORT, () => {
  console.log(`ClearX API listening on http://localhost:${config.PORT}`);
});
