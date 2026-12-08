import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  AUTHORITY_CATEGORY,
  MAX_BADGE_ID_LENGTH,
  MAX_IMPORT_ROWS,
  MAX_NAME_LENGTH,
  MAX_ROLE_LENGTH,
  MAX_SECTOR_LENGTH,
  MAX_SOURCE_LENGTH,
  MAX_TEAM_LENGTH,
  authorityDuplicateKey,
  isValidText,
  nomineeDuplicateKey,
  parseNomineeCategory,
  type CallStage,
  type InvitationTheme,
  type PersonCategory,
} from '../../shared/domain';
import type {
  AuditEventDTO,
  CallState,
  OperateAction,
  OperateResult,
  PersonDTO,
  SnapshotDTO,
  StationSource,
  TvSnapshotDTO,
} from '../../shared/contracts';
import { openDatabase, withTransaction } from './schema';
import { ensureInitialized, generateToken } from './seed';

export class HttpError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface StoredPerson extends PersonDTO {
  token: string;
}

export interface EventRepository {
  snapshot(): SnapshotDTO;
  tvSnapshot(): TvSnapshotDTO;
  getPeopleForExport(
    group: 'autoridades' | 'indicados' | 'todos',
    id?: number
  ): StoredPerson[];
  operate(action: OperateAction): OperateResult;
  close(): void;
}

interface PersonRow {
  id: number;
  external_id: string;
  badge_id: string | null;
  sector: string | null;
  vip_tier: string | null;
  name: string;
  role: string | null;
  team: string;
  category: PersonCategory;
  theme: InvitationTheme;
  token: string;
  checked_in_at: number;
  arrival_id: string | null;
  origin_device: string | null;
  origin_station: string | null;
  origin_operator: string | null;
  updated_at: number;
}

interface AuditRow {
  revision: number;
  person_id: number;
  type: 'chegada' | 'reverter';
  occurred_at: number;
  queued_at: number | null;
  source_device: string;
  source_station: string;
  source_operator: string;
  method: 'QR' | 'Manual';
}

interface CallRow {
  stage: CallStage;
  team: string | null;
  category: string | null;
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function bad(message: string, status = 400): never {
  throw new HttpError(message, status);
}

function validateSource(source: unknown): StationSource {
  if (!source || typeof source !== 'object') {
    bad('Identifique o posto e o operador.');
  }
  const s = source as Record<string, unknown>;
  if (
    !isValidText(s.device, MAX_SOURCE_LENGTH) ||
    !isValidText(s.station, MAX_SOURCE_LENGTH) ||
    !isValidText(s.operator, MAX_SOURCE_LENGTH)
  ) {
    bad('Identifique o posto e o operador.');
  }
  return {
    device: s.device.trim(),
    station: s.station.trim(),
    operator: s.operator.trim(),
  };
}

function toStoredPerson(row: PersonRow): StoredPerson {
  const person: StoredPerson = {
    id: row.id,
    externalId: row.external_id,
    badgeId: row.badge_id,
    sector: row.sector,
    vipTier: row.vip_tier,
    name: row.name,
    team: row.team,
    category: row.category,
    theme: row.theme === 'prata' ? 'prata' : 'dourado',
    time: row.checked_in_at,
    token: row.token,
    tokenHash: sha256Hex(row.token),
  };
  if (row.role) person.role = row.role;
  if (row.arrival_id) person.arrival = row.arrival_id;
  if (row.origin_device && row.origin_station && row.origin_operator) {
    person.origin = {
      device: row.origin_device,
      station: row.origin_station,
      operator: row.origin_operator,
    };
  }
  return person;
}

function toPublicPerson(row: PersonRow): PersonDTO {
  const { token: _token, ...publicPerson } = toStoredPerson(row);
  return publicPerson;
}

function toAuditEvent(row: AuditRow): AuditEventDTO {
  return {
    revision: row.revision,
    id: row.person_id,
    type: row.type,
    time: row.occurred_at,
    queuedAt: row.queued_at,
    source: {
      device: row.source_device,
      station: row.source_station,
      operator: row.source_operator,
    },
    method: row.method,
  };
}

function formatFortalezaTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('pt-BR', {
    timeZone: 'America/Fortaleza',
  });
}

export class SqliteEventRepository implements EventRepository {
  readonly db: DatabaseSync;
  readonly demo: boolean;

  constructor(dbPath: string, options: { demo: boolean }) {
    this.demo = options.demo;
    this.db = openDatabase(dbPath);
    withTransaction(this.db, () => {
      ensureInitialized(this.db, this.demo);
    });
  }

  private getRevision(): number {
    const row = this.db
      .prepare("SELECT value FROM meta WHERE key = 'revision'")
      .get() as { value: string } | undefined;
    return row ? Number(row.value) : 0;
  }

  private setRevision(revision: number): void {
    this.db
      .prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('revision', ?)")
      .run(String(revision));
  }

  private getCallState(): CallState {
    const row = this.db
      .prepare('SELECT stage, team, category FROM call_state WHERE id = 1')
      .get() as unknown as CallRow | undefined;
    if (!row || row.stage === 'Espera' || !row.team || !row.category) {
      return { stage: 'Espera' };
    }
    return {
      stage: row.stage,
      team: row.team,
      category: row.category,
    };
  }

  private enqueueOutbox(
    entityType: 'person' | 'audit_event' | 'call_state',
    entityId: string,
    payload: unknown,
    now: number
  ): void {
    this.db
      .prepare(
        'INSERT INTO sync_outbox (entity_type, entity_id, operation, payload_json, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(entityType, entityId, 'upsert', JSON.stringify(payload), now);
  }

  snapshot(): SnapshotDTO {
    const revision = this.getRevision();
    const call = this.getCallState();
    const peopleRows = this.db
      .prepare('SELECT * FROM people ORDER BY id ASC')
      .all() as unknown as PersonRow[];
    const auditRows = this.db
      .prepare('SELECT * FROM audit_events ORDER BY id ASC')
      .all() as unknown as AuditRow[];

    return {
      revision,
      call,
      demo: this.demo,
      history: auditRows.map(toAuditEvent),
      people: peopleRows.map(toPublicPerson),
    };
  }

  tvSnapshot(): TvSnapshotDTO {
    return {
      revision: this.getRevision(),
      call: this.getCallState(),
    };
  }

  getPeopleForExport(
    group: 'autoridades' | 'indicados' | 'todos',
    id?: number
  ): StoredPerson[] {
    if (id !== undefined) {
      const row = this.db
        .prepare('SELECT * FROM people WHERE id = ?')
        .get(id) as unknown as PersonRow | undefined;
      return row ? [toStoredPerson(row)] : [];
    }
    if (group === 'todos') {
      const rows = this.db
        .prepare('SELECT * FROM people ORDER BY id ASC')
        .all() as unknown as PersonRow[];
      return rows.map(toStoredPerson);
    }
    const op = group === 'autoridades' ? '=' : '!=';
    const rows = this.db
      .prepare(`SELECT * FROM people WHERE category ${op} ? ORDER BY id ASC`)
      .all(AUTHORITY_CATEGORY) as unknown as PersonRow[];
    return rows.map(toStoredPerson);
  }

  operate(action: OperateAction): OperateResult {
    if (!action || typeof action !== 'object') {
      bad('Operação desconhecida.');
    }

    let result: OperateResult | null = null;

    withTransaction(this.db, () => {
      const now = Date.now();
      const currentRev = this.getRevision();

      if (action.type === 'importar') {
        if (
          !Array.isArray(action.rows) ||
          action.rows.length === 0 ||
          action.rows.length > MAX_IMPORT_ROWS ||
          !['prata', 'dourado'].includes(action.theme)
        ) {
          bad(`Lote inválido (máximo de ${MAX_IMPORT_ROWS}).`);
        }

        const existingAuths = this.db
          .prepare('SELECT name, role, badge_id FROM people WHERE category = ?')
          .all(AUTHORITY_CATEGORY) as Array<{
          name: string;
          role: string | null;
          badge_id: string | null;
        }>;

        const keys = new Set(
          existingAuths.map((a) =>
            authorityDuplicateKey({
              name: a.name,
              role: a.role ?? '',
              badgeId: a.badge_id ?? '',
            })
          )
        );

        const maxRow = this.db
          .prepare('SELECT COALESCE(MAX(id), -1) AS maxId FROM people')
          .get() as { maxId: number };
        let nextId = Number(maxRow.maxId) + 1;

        const insertStmt = this.db.prepare(`
          INSERT INTO people (
            id, external_id, badge_id, sector, vip_tier, name, role, team, category,
            theme, token, checked_in_at, arrival_id, origin_device, origin_station, origin_operator, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, NULL, NULL, ?)
        `);

        for (const raw of action.rows) {
          if (
            !raw ||
            !isValidText(raw.name, MAX_NAME_LENGTH) ||
            !isValidText(raw.role, MAX_ROLE_LENGTH)
          ) {
            bad(
              `Confira nome (até ${MAX_NAME_LENGTH} caracteres) e cargo (até ${MAX_ROLE_LENGTH}).`
            );
          }

          const badgeId =
            raw.badgeId && raw.badgeId.trim()
              ? raw.badgeId.trim().slice(0, MAX_BADGE_ID_LENGTH)
              : null;
          const sector =
            raw.sector && raw.sector.trim()
              ? raw.sector.trim().slice(0, MAX_SECTOR_LENGTH)
              : null;
          const vipTier = raw.vipTier && raw.vipTier.trim() ? raw.vipTier.trim() : null;
          const rowTheme: InvitationTheme =
            raw.theme === 'prata' || raw.theme === 'dourado' ? raw.theme : action.theme;

          const name = raw.name.trim();
          const role = raw.role.trim();
          const dupKey = authorityDuplicateKey({
            name,
            role,
            badgeId: badgeId ?? '',
          });
          if (keys.has(dupKey)) {
            bad(`Autoridade já cadastrada: ${name}`, 409);
          }
          keys.add(dupKey);

          const externalId = randomUUID();
          const token = generateToken();
          const personId = nextId++;

          insertStmt.run(
            personId,
            externalId,
            badgeId,
            sector,
            vipTier,
            name,
            role,
            'Cerimonial',
            AUTHORITY_CATEGORY,
            rowTheme,
            token,
            now
          );

          this.enqueueOutbox(
            'person',
            externalId,
            { id: personId, externalId, name, role, badgeId, sector, vipTier, theme: rowTheme, category: AUTHORITY_CATEGORY },
            now
          );
        }

        this.setRevision(currentRev + 1);
        const snap = this.snapshot();
        result = { ...snap, message: `${action.rows.length} credenciais cadastradas.` };
        return;
      }

      if (action.type === 'importar_indicados') {
        if (
          !Array.isArray(action.rows) ||
          action.rows.length === 0 ||
          action.rows.length > MAX_IMPORT_ROWS
        ) {
          bad(`Lote inválido (máximo de ${MAX_IMPORT_ROWS}).`);
        }

        const existingNominees = this.db
          .prepare('SELECT name, team, category FROM people WHERE category != ?')
          .all(AUTHORITY_CATEGORY) as Array<{
          name: string;
          team: string;
          category: string;
        }>;
        const keys = new Set(existingNominees.map(nomineeDuplicateKey));

        const maxRow = this.db
          .prepare('SELECT COALESCE(MAX(id), -1) AS maxId FROM people')
          .get() as { maxId: number };
        let nextId = Number(maxRow.maxId) + 1;

        const insertStmt = this.db.prepare(`
          INSERT INTO people (
            id, external_id, badge_id, sector, vip_tier, name, role, team, category,
            theme, token, checked_in_at, arrival_id, origin_device, origin_station, origin_operator, updated_at
          ) VALUES (?, ?, NULL, NULL, NULL, ?, NULL, ?, ?, 'dourado', ?, 0, NULL, NULL, NULL, NULL, ?)
        `);

        for (const raw of action.rows) {
          if (
            !raw ||
            !isValidText(raw.name, MAX_NAME_LENGTH) ||
            !isValidText(raw.team, MAX_TEAM_LENGTH)
          ) {
            bad(
              `Confira nome (até ${MAX_NAME_LENGTH} caracteres) e federação (até ${MAX_TEAM_LENGTH}).`
            );
          }
          const category = parseNomineeCategory(String(raw.category || ''));
          if (!category) {
            bad(`Categoria inválida para indicado: ${raw.category || '(vazia)'}`);
          }
          const name = raw.name.trim();
          const team = raw.team.trim();
          const dupKey = nomineeDuplicateKey({ name, team, category });
          if (keys.has(dupKey)) {
            bad(`Indicado já cadastrado: ${name} (${team})`, 409);
          }
          keys.add(dupKey);

          const externalId = randomUUID();
          const personId = nextId++;
          insertStmt.run(personId, externalId, name, team, category, generateToken(), now);
          this.enqueueOutbox(
            'person',
            externalId,
            { id: personId, externalId, name, team, category },
            now
          );
        }

        this.setRevision(currentRev + 1);
        const snap = this.snapshot();
        result = { ...snap, message: `${action.rows.length} indicados cadastrados.` };
        return;
      }

      if (action.type === 'editar_pessoa') {
        const existing = this.db
          .prepare('SELECT * FROM people WHERE id = ?')
          .get(action.id) as unknown as PersonRow | undefined;
        if (!existing) {
          bad('Cadastro não localizado.', 404);
        }
        if (!isValidText(action.name, MAX_NAME_LENGTH)) {
          bad(`Confira o nome (até ${MAX_NAME_LENGTH} caracteres).`);
        }

        const nextName = action.name.trim();
        let nextRole = existing.role;
        if (existing.category === AUTHORITY_CATEGORY) {
          if (action.role !== undefined) {
            if (!isValidText(action.role, MAX_ROLE_LENGTH)) {
              bad(`Confira o cargo (até ${MAX_ROLE_LENGTH} caracteres).`);
            }
            nextRole = action.role.trim();
          }
        }
        const nextBadgeId =
          action.badgeId !== undefined
            ? action.badgeId.trim().slice(0, MAX_BADGE_ID_LENGTH) || null
            : existing.badge_id;
        const nextSector =
          action.sector !== undefined
            ? action.sector.trim().slice(0, MAX_SECTOR_LENGTH) || null
            : existing.sector;
        const nextTheme: InvitationTheme =
          action.theme === 'prata' || action.theme === 'dourado'
            ? action.theme
            : existing.theme === 'prata'
              ? 'prata'
              : 'dourado';

        this.db
          .prepare(
            `UPDATE people
             SET name = ?, role = ?, badge_id = ?, sector = ?, theme = ?, updated_at = ?
             WHERE id = ?`
          )
          .run(nextName, nextRole, nextBadgeId, nextSector, nextTheme, now, existing.id);

        this.enqueueOutbox(
          'person',
          existing.external_id,
          {
            id: existing.id,
            externalId: existing.external_id,
            name: nextName,
            role: nextRole,
            badgeId: nextBadgeId,
            sector: nextSector,
            theme: nextTheme,
          },
          now
        );

        this.setRevision(currentRev + 1);
        const snap = this.snapshot();
        result = { ...snap, message: `Cadastro atualizado · ${nextName}` };
        return;
      }

      if (action.type === 'chamada') {
        if (action.revision !== currentRev) {
          bad('Outra estação atualizou o painel. Confira e tente novamente.', 409);
        }
        if (!['Espera', 'Preparação', 'Chamada'].includes(action.stage)) {
          bad('Estágio de chamada inválido.');
        }

        if (action.stage !== 'Espera') {
          if (!action.team || !action.category) {
            bad('Aguarde a presença de todos da categoria.');
          }
          const entries = this.db
            .prepare(
              'SELECT checked_in_at FROM people WHERE team = ? AND category = ? AND category != ?'
            )
            .all(action.team, action.category, AUTHORITY_CATEGORY) as Array<{
            checked_in_at: number;
          }>;
          if (entries.length === 0 || !entries.every((e) => e.checked_in_at > 0)) {
            bad('Aguarde a presença de todos da categoria.');
          }
          this.db
            .prepare(
              'UPDATE call_state SET stage = ?, team = ?, category = ?, updated_at = ? WHERE id = 1'
            )
            .run(action.stage, action.team, action.category, now);
        } else {
          this.db
            .prepare(
              'UPDATE call_state SET stage = ?, team = NULL, category = NULL, updated_at = ? WHERE id = 1'
            )
            .run('Espera', now);
        }

        this.enqueueOutbox('call_state', '1', this.getCallState(), now);
        this.setRevision(currentRev + 1);
        const snap = this.snapshot();
        result = { ...snap, message: 'Tela da TV atualizada.' };
        return;
      }

      if (action.type === 'chegada' || action.type === 'reverter') {
        const source = validateSource(action.source);

        if (action.type === 'chegada' && action.clientEventId) {
          const priorEvent = this.db
            .prepare('SELECT person_id FROM audit_events WHERE client_event_id = ?')
            .get(action.clientEventId) as { person_id: number } | undefined;

          if (priorEvent) {
            const existingPerson = this.db
              .prepare('SELECT name FROM people WHERE id = ?')
              .get(priorEvent.person_id) as { name: string } | undefined;
            const snap = this.snapshot();
            result = {
              ...snap,
              idempotentReplay: true,
              message: `Presença confirmada · ${existingPerson?.name ?? ''}`,
            };
            return;
          }
        }

        const isQr = action.type === 'chegada' && typeof action.token === 'string';
        let person: PersonRow | undefined;
        if (isQr) {
          person = this.db
            .prepare('SELECT * FROM people WHERE token = ?')
            .get((action as { token: string }).token) as unknown as PersonRow | undefined;
        } else if (typeof action.id === 'number' && Number.isFinite(action.id)) {
          person = this.db
            .prepare('SELECT * FROM people WHERE id = ?')
            .get(action.id) as unknown as PersonRow | undefined;
        }

        if (!person) {
          bad(isQr ? 'QR inválido para este evento.' : 'Cadastro não localizado.');
        }

        if (action.type === 'chegada' && person.checked_in_at > 0) {
          const snap = this.snapshot();
          const stationLabel = person.origin_station || 'Origem não registrada';
          result = {
            ...snap,
            duplicate: true,
            message: `Já credenciado · ${person.name} · ${formatFortalezaTime(
              person.checked_in_at
            )} · ${stationLabel}`,
          };
          return;
        }

        const nextRevision = currentRev + 1;
        const eventId = randomUUID();
        const method: 'QR' | 'Manual' = isQr ? 'QR' : 'Manual';

        if (action.type === 'reverter') {
          if (!this.demo) {
            bad('Reversão disponível apenas na demonstração.', 403);
          }
          if (!person.checked_in_at || person.arrival_id !== action.arrival) {
            bad('A presença mudou. Confira o cadastro.', 409);
          }

          this.db
            .prepare(
              `UPDATE people
               SET checked_in_at = 0, arrival_id = NULL, origin_device = NULL,
                   origin_station = NULL, origin_operator = NULL, updated_at = ?
               WHERE id = ?`
            )
            .run(now, person.id);

          this.db
            .prepare(
              `INSERT INTO audit_events (
                event_id, client_event_id, revision, person_id, type, method,
                occurred_at, queued_at, source_device, source_station, source_operator
              ) VALUES (?, NULL, ?, ?, 'reverter', 'Manual', ?, NULL, ?, ?, ?)`
            )
            .run(
              eventId,
              nextRevision,
              person.id,
              now,
              source.device,
              source.station,
              source.operator
            );

          this.enqueueOutbox(
            'audit_event',
            eventId,
            { eventId, personExternalId: person.external_id, type: 'reverter', occurredAt: now, source },
            now
          );
          this.setRevision(nextRevision);
          const snap = this.snapshot();
          result = { ...snap, message: `Não presente · ${person.name}` };
          return;
        }

        const arrivalId = randomUUID();
        const queuedAt =
          typeof action.queuedAt === 'number' && Number.isFinite(action.queuedAt)
            ? action.queuedAt
            : null;
        const clientEventId =
          typeof action.clientEventId === 'string' && action.clientEventId.trim()
            ? action.clientEventId.trim()
            : null;

        this.db
          .prepare(
            `UPDATE people
             SET checked_in_at = ?, arrival_id = ?, origin_device = ?,
                 origin_station = ?, origin_operator = ?, updated_at = ?
             WHERE id = ?`
          )
          .run(now, arrivalId, source.device, source.station, source.operator, now, person.id);

        this.db
          .prepare(
            `INSERT INTO audit_events (
              event_id, client_event_id, revision, person_id, type, method,
              occurred_at, queued_at, source_device, source_station, source_operator
            ) VALUES (?, ?, ?, ?, 'chegada', ?, ?, ?, ?, ?, ?)`
          )
          .run(
            eventId,
            clientEventId,
            nextRevision,
            person.id,
            method,
            now,
            queuedAt,
            source.device,
            source.station,
            source.operator
          );

        this.enqueueOutbox(
          'audit_event',
          eventId,
          {
            eventId,
            clientEventId,
            personExternalId: person.external_id,
            type: 'chegada',
            method,
            occurredAt: now,
            queuedAt,
            source,
          },
          now
        );

        this.setRevision(nextRevision);
        const snap = this.snapshot();
        result = {
          ...snap,
          confirmed: true,
          message: `Presença confirmada · ${person.name}`,
        };
        return;
      }

      bad('Operação desconhecida.');
    });

    if (!result) {
      bad('Não foi possível concluir a operação.', 500);
    }
    return result;
  }

  close(): void {
    this.db.close();
  }
}
