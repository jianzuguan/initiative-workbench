import { join } from 'node:path';
import { createApp } from './app.ts';
import { checkAuth, loadConfig } from './config.ts';
import { openDb } from './db/open.ts';
import { createFakeEngine } from './engines/fake.ts';
import { resolvePaths } from './paths.ts';

const paths = resolvePaths();
const config = loadConfig(paths);
const problems = checkAuth(config, process.env);
if (problems.length) {
  for (const problem of problems) console.error(`Refusing to start: ${problem}`);
  process.exit(1);
}

const db = openDb(paths.database);
const engine = createFakeEngine({ delayMs: 300 });
const { server, close } = createApp({
  config,
  paths,
  db,
  engine,
  uiDist: join(import.meta.dirname, '../../ui/dist'),
});

server.listen(config.port, config.host, () => {
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : config.port;
  console.log(`listening http://${config.host}:${port}`);
  console.log(`data ${paths.data}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    close().then(() => process.exit(0));
  });
}
