import { join } from 'node:path';
import { createApp } from './app.ts';
import { checkAuth, listenHost, loadConfig, loadEnv } from './config.ts';
import { openDb } from './db/open.ts';
import { pickEngine } from './engines/pick.ts';
import { resolvePaths } from './paths.ts';
import { createPtySpawner } from './terminals/pty.ts';

const paths = resolvePaths();
const config = loadConfig(paths);
const env = loadEnv(paths, process.env);
// Nothing this server starts (sessions, shells, git and its hooks, gh, whisper) needs the server token.
delete process.env.IW_SERVER_TOKEN;
const problems = checkAuth(config, env, join(paths.config, 'env'));
if (problems.length) {
  for (const problem of problems) console.error(`Refusing to start: ${problem}`);
  process.exit(1);
}

const { IW_SERVER_TOKEN: token, ...childEnv } = env;
const db = openDb(paths.database);
const engine = pickEngine(config, childEnv);
const { server, close } = createApp({
  config,
  paths,
  db,
  engine,
  spawnPty: createPtySpawner(childEnv),
  token,
  uiDist: join(import.meta.dirname, '../../ui/dist'),
});

server.listen(config.port, listenHost(config, env), () => {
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
