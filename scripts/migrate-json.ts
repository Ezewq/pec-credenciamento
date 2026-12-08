import path from 'node:path';
import { resolveProjectRoot } from '../server/config';
import { migrateLegacyJsonToSqlite } from '../server/db/migrate-json';

const root = resolveProjectRoot(__dirname);
const jsonArg = process.argv[2] || 'presencas-demo.json';
const dbArg = process.argv[3] || process.env.EVENT_DB || 'evento.sqlite';

const jsonPath = path.resolve(root, jsonArg);
const dbPath = path.resolve(root, dbArg);

const summary = migrateLegacyJsonToSqlite(jsonPath, dbPath);
console.log('Migração concluída com sucesso:');
console.log(JSON.stringify({ jsonPath, dbPath, ...summary }, null, 2));
