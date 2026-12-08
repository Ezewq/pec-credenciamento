import fs from 'node:fs';
import path from 'node:path';

export interface ServerConfig {
  rootDir: string;
  port: number;
  demo: boolean;
  dbPath: string;
  migrateFromJson?: string;
  tlsCert?: string;
  tlsKey?: string;
  eventHost: string;
}

export function resolveProjectRoot(startDir = __dirname): string {
  let dir = path.resolve(startDir);
  while (true) {
    if (fs.existsSync(path.join(dir, 'package.json'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(startDir);
    dir = parent;
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const rootDir = resolveProjectRoot(__dirname);
  const demo = env.DEMO_MODE !== '0';
  const defaultDb = demo ? 'evento.sqlite' : 'evento-producao.sqlite';
  const dbPath = path.resolve(rootDir, env.EVENT_DB || env.DEMO_STORE || defaultDb);
  const tlsCert = env.TLS_CERT ? path.resolve(rootDir, env.TLS_CERT) : undefined;
  const tlsKey = env.TLS_KEY ? path.resolve(rootDir, env.TLS_KEY) : undefined;

  if (Boolean(tlsCert) !== Boolean(tlsKey)) {
    throw new Error('Informe TLS_CERT e TLS_KEY juntos.');
  }

  return {
    rootDir,
    port: Number(env.PORT ?? 8765),
    demo,
    dbPath,
    migrateFromJson: env.MIGRATE_FROM_JSON
      ? path.resolve(rootDir, env.MIGRATE_FROM_JSON)
      : undefined,
    tlsCert,
    tlsKey,
    eventHost: env.EVENT_HOST || 'localhost',
  };
}
