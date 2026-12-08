import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { CallStage, InvitationTheme } from '../../shared/domain';
import { openDatabase, SCHEMA_VERSION, withTransaction } from './schema';
import { generateToken } from './seed';

interface LegacyOrigin {
  device: string;
  station: string;
  operator: string;
}

interface LegacyPerson {
  id: number;
  name?: string;
  role?: string;
  team?: string;
  category?: string;
  theme?: string;
  token?: string;
  time?: number;
  arrival?: string;
  origin?: LegacyOrigin;
}

interface LegacyHistoryItem {
  revision: number;
  id: number;
  type: 'chegada' | 'reverter';
  time: number;
  source?: LegacyOrigin;
  method?: 'QR' | 'Manual';
}

interface LegacyStore {
  people: LegacyPerson[];
  call?: { stage?: CallStage; team?: string; category?: string };
  revision?: number;
  history?: LegacyHistoryItem[];
}

export interface MigrationSummary {
  peopleCount: number;
  authoritiesCount: number;
  tokensPreserved: number;
  activeCheckins: number;
  revision: number;
}

export function migrateLegacyJsonToSqlite(
  jsonPath: string,
  dbPath: string
): MigrationSummary {
  if (!fs.existsSync(jsonPath)) {
    throw new Error(`Arquivo JSON legado não encontrado: ${jsonPath}`);
  }

  const raw = fs.readFileSync(jsonPath, 'utf8');
  const legacy = JSON.parse(raw) as LegacyStore;
  if (!Array.isArray(legacy.people)) {
    throw new Error('Estrutura inválida no JSON legado: lista people ausente.');
  }

  const db = openDatabase(dbPath);
  try {
    return withTransaction(db, () => {
      const existingCount = (
        db.prepare('SELECT COUNT(*) AS count FROM people').get() as { count: number }
      ).count;
      const existingMeta = db
        .prepare("SELECT value FROM meta WHERE key = 'revision'")
        .get() as { value: string } | undefined;

      if (existingCount > 0 || existingMeta) {
        throw new Error(
          `Banco SQLite de destino já contém registros (${dbPath}). Informe um arquivo novo para migrar.`
        );
      }

      const now = Date.now();
      const revision = Number.isFinite(legacy.revision) ? Number(legacy.revision) : 0;

      const insertMeta = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)');
      insertMeta.run('revision', String(revision));
      insertMeta.run('schema_version', String(SCHEMA_VERSION));
      insertMeta.run('event_id', randomUUID());
      insertMeta.run('migrated_from', jsonPath);
      insertMeta.run('migrated_at', String(now));

      const callStage: CallStage = legacy.call?.stage || 'Espera';
      db.prepare(
        'INSERT INTO call_state (id, stage, team, category, updated_at) VALUES (1, ?, ?, ?, ?)'
      ).run(
        callStage,
        legacy.call?.team ?? null,
        legacy.call?.category ?? null,
        now
      );

      const insertPerson = db.prepare(`
        INSERT INTO people (
          id, external_id, badge_id, sector, vip_tier, name, role, team, category,
          theme, token, checked_in_at, arrival_id, origin_device, origin_station, origin_operator, updated_at
        ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      let tokensPreserved = 0;
      let authoritiesCount = 0;
      let activeCheckins = 0;

      for (const p of legacy.people) {
        if (typeof p.id !== 'number' || !p.name || !p.category) {
          throw new Error(`Registro inválido no JSON legado (id=${String(p.id)}).`);
        }

        const isAuthority = p.category === 'Autoridade';
        if (isAuthority) authoritiesCount++;

        const token = p.token && p.token.trim() ? p.token.trim() : generateToken();
        if (p.token && p.token.trim()) tokensPreserved++;

        const checkedInAt = Number(p.time || 0);
        if (checkedInAt > 0) activeCheckins++;

        const theme: InvitationTheme = p.theme === 'prata' ? 'prata' : 'dourado';
        const arrivalId = checkedInAt > 0 ? p.arrival || randomUUID() : null;
        const badgeId = isAuthority ? String(p.id + 1).padStart(3, '0') : null;
        const vipTier = isAuthority ? (theme === 'dourado' ? 'Very Vip' : 'VIP') : null;

        insertPerson.run(
          p.id,
          randomUUID(),
          badgeId,
          vipTier,
          p.name.trim(),
          p.role?.trim() ?? null,
          p.team?.trim() || (isAuthority ? 'Cerimonial' : ''),
          p.category,
          theme,
          token,
          checkedInAt,
          arrivalId,
          p.origin?.device ?? null,
          p.origin?.station ?? null,
          p.origin?.operator ?? null,
          now
        );
      }

      const insertAudit = db.prepare(`
        INSERT INTO audit_events (
          event_id, client_event_id, revision, person_id, type, method,
          occurred_at, queued_at, source_device, source_station, source_operator
        ) VALUES (?, NULL, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
      `);

      for (const h of legacy.history || []) {
        const src = h.source || {
          device: 'legado',
          station: 'Origem legada',
          operator: 'Operador legado',
        };
        insertAudit.run(
          randomUUID(),
          h.revision,
          h.id,
          h.type,
          h.method === 'QR' ? 'QR' : 'Manual',
          h.time,
          src.device,
          src.station,
          src.operator
        );
      }

      return {
        peopleCount: legacy.people.length,
        authoritiesCount,
        tokensPreserved,
        activeCheckins,
        revision,
      };
    });
  } finally {
    db.close();
  }
}
