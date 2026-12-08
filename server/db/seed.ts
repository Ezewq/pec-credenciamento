import { randomBytes, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  AUTHORITY_CATEGORY,
  NOMINEE_CATEGORIES,
  type InvitationTheme,
  type PersonCategory,
} from '../../shared/domain';
import { SCHEMA_VERSION } from './schema';

const DEMO_TEAMS = ['Atletismo', 'Natação', 'Judô', 'Ciclismo'] as const;
const DEMO_NAMES = [
  'Caio Nogueira',
  'Lívia Abreu',
  'Davi Sales',
  'Bianca Lira',
  'André Braga',
  'Pedro Matos',
  'Clara Vieira',
  'Lucas Paiva',
  'Alice Duarte',
  'Rafael Moura',
  'Ícaro Alves',
  'Sara Castro',
  'Breno Lima',
  'Helena Luz',
  'Mauro Freitas',
  'Vítor Leal',
  'Cecília Maia',
  'Artur Dias',
  'Nina Lopes',
  'Júlio Rocha',
] as const;

export const generateToken = (): string => 'PEC26-' + randomBytes(16).toString('hex');

export function ensureInitialized(db: DatabaseSync, demo: boolean): void {
  const hasRevision = db
    .prepare("SELECT value FROM meta WHERE key = 'revision'")
    .get() as { value: string } | undefined;

  if (hasRevision) return;

  const now = Date.now();
  const insertMeta = db.prepare('INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)');
  insertMeta.run('revision', '0');
  insertMeta.run('schema_version', String(SCHEMA_VERSION));
  insertMeta.run('event_id', randomUUID());

  db.prepare(
    'INSERT OR IGNORE INTO call_state (id, stage, team, category, updated_at) VALUES (1, ?, NULL, NULL, ?)'
  ).run('Espera', now);

  if (!demo) return;

  const insertPerson = db.prepare(`
    INSERT INTO people (
      id, external_id, badge_id, sector, vip_tier, name, role, team, category,
      theme, token, checked_in_at, arrival_id, origin_device, origin_station, origin_operator, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?)
  `);

  const preCheckedIds = new Set([0, 1, 5, 10]);
  let id = 0;

  for (let t = 0; t < DEMO_TEAMS.length; t++) {
    const team = DEMO_TEAMS[t];
    for (let c = 0; c < NOMINEE_CATEGORIES.length; c++) {
      const category: PersonCategory = NOMINEE_CATEGORIES[c];
      const name = DEMO_NAMES[id];
      const checkedInAt = preCheckedIds.has(id) ? now - (30 - id) * 60000 : 0;
      const arrivalId = checkedInAt ? randomUUID() : null;
      const theme: InvitationTheme = 'dourado';

      insertPerson.run(
        id,
        randomUUID(),
        null,
        null,
        null,
        name,
        null,
        team,
        category,
        theme,
        generateToken(),
        checkedInAt,
        arrivalId,
        now
      );
      id++;
    }
  }

  for (const name of ['Rosa Tavares', 'Daniel Melo']) {
    insertPerson.run(
      id,
      randomUUID(),
      String(id + 1).padStart(3, '0'),
      null,
      'Very Vip',
      name,
      null,
      'Cerimonial',
      AUTHORITY_CATEGORY,
      'dourado',
      generateToken(),
      0,
      null,
      now
    );
    id++;
  }
}
