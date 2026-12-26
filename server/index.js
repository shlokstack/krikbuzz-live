import { loadConfig } from './config.js';
import { createApp } from './app.js';

const config = loadConfig();
const app = await createApp(config);
app.server.listen(config.port, () => {
  console.log(`Krikbuzz Live on http://localhost:${config.port}`);
  if (!config.databaseUrl) console.log('No DATABASE_URL: using the local database in ./data');
  if (!config.groqKey && !config.geminiKey) console.log('No AI key: commentary and moderation use built-in rules');
  app.startSimulator();
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => app.close().finally(() => process.exit(0)));
