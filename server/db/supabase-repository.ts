import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import {
  AUTHORITY_CATEGORY,
  MAX_BADGE_ID_LENGTH,
  MAX_IMPORT_ROWS,
  MAX_NAME_LENGTH,
  MAX_ROLE_LENGTH,
  MAX_SECTOR_LENGTH,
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
  HealthDTO,
  OperateAction,
  OperateResult,
  PersonDTO,
  SnapshotDTO,
  TvSnapshotDTO,
} from '../../shared/contracts';
import {
  type StoredPerson,
  bad,
  formatFortalezaTime,
  generateToken,
  sha256Hex,
  validateSource,
} from './common';

export interface SupabasePersonRow {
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
  token_hash: string;
  checked_in_at: number;
  arrival_id: string | null;
  origin_device: string | null;
  origin_station: string | null;
  origin_operator: string | null;
  updated_at: number;
}

export interface SupabaseAuditRow {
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

export interface SupabaseClientLike {
  from(table: string): any;
  rpc(fn: string, params?: Record<string, unknown>): Promise<{ data: any; error: any }>;
}

function toStoredPerson(row: SupabasePersonRow): StoredPerson {
  const person: StoredPerson = {
    id: Number(row.id),
    externalId: row.external_id,
    badgeId: row.badge_id,
    sector: row.sector,
    vipTier: row.vip_tier,
    name: row.name,
    team: row.team,
    category: row.category,
    theme: row.theme === 'prata' ? 'prata' : 'dourado',
    time: Number(row.checked_in_at || 0),
    token: row.token,
    tokenHash: row.token_hash || sha256Hex(row.token),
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

function toPublicPerson(row: SupabasePersonRow): PersonDTO {
  const { token: _token, ...pub } = toStoredPerson(row);
  return pub;
}

function toAuditEvent(row: SupabaseAuditRow): AuditEventDTO {
  return {
    revision: Number(row.revision),
    id: Number(row.person_id),
    type: row.type,
    time: Number(row.occurred_at),
    queuedAt: row.queued_at !== null && row.queued_at !== undefined ? Number(row.queued_at) : null,
    source: {
      device: row.source_device,
      station: row.source_station,
      operator: row.source_operator,
    },
    method: row.method,
  };
}

export class SupabaseEventRepository {
  readonly client: SupabaseClientLike;
  readonly demo: boolean;

  constructor(client: SupabaseClientLike, options: { demo: boolean }) {
    this.client = client;
    this.demo = options.demo;
  }

  static fromEnv(env: NodeJS.ProcessEnv = process.env): SupabaseEventRepository {
    const url = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim();
    const key = (
      env.SUPABASE_SERVICE_ROLE_KEY ||
      env.SUPABASE_SECRET_KEY ||
      ''
    ).trim();
    if (!url || !key) {
      bad(
        'Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY nas variáveis de ambiente da Vercel.',
        503
      );
    }
    const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    }) as unknown as SupabaseClientLike;
    return new SupabaseEventRepository(client, { demo: env.DEMO_MODE !== '0' });
  }

  private async getRevision(): Promise<number> {
    const { data, error } = await this.client
      .from('event_meta')
      .select('value')
      .eq('key', 'revision')
      .maybeSingle();
    if (error) bad(error.message || 'Erro ao ler revisão no Supabase.', 500);
    return data ? Number((data as { value: string }).value) : 0;
  }

  private async getCallState(): Promise<CallState> {
    const { data, error } = await this.client
      .from('call_state')
      .select('stage, team, category')
      .eq('id', 1)
      .maybeSingle();
    if (error) bad(error.message || 'Erro ao ler chamada no Supabase.', 500);
    const row = data as { stage: CallStage; team: string | null; category: string | null } | null;
    if (!row || row.stage === 'Espera' || !row.team || !row.category) {
      return { stage: 'Espera' };
    }
    return { stage: row.stage, team: row.team, category: row.category };
  }

  async health(): Promise<HealthDTO> {
    const revision = await this.getRevision();
    return {
      ok: true,
      revision,
      db: 'supabase',
      mode: this.demo ? 'demo' : 'evento',
    };
  }

  async snapshot(): Promise<SnapshotDTO> {
    const [revision, call, peopleRes, auditRes] = await Promise.all([
      this.getRevision(),
      this.getCallState(),
      this.client.from('people').select('*').order('id', { ascending: true }),
      this.client.from('audit_events').select('*').order('id', { ascending: true }),
    ]);

    if (peopleRes.error) bad(peopleRes.error.message || 'Erro ao listar participantes.', 500);
    if (auditRes.error) bad(auditRes.error.message || 'Erro ao listar histórico.', 500);

    const people = ((peopleRes.data || []) as SupabasePersonRow[]).map(toPublicPerson);
    const history = ((auditRes.data || []) as SupabaseAuditRow[]).map(toAuditEvent);

    return {
      revision,
      call,
      demo: this.demo,
      history,
      people,
    };
  }

  async tvSnapshot(): Promise<TvSnapshotDTO> {
    const [revision, call] = await Promise.all([this.getRevision(), this.getCallState()]);
    return { revision, call };
  }

  async getPeopleForExport(
    group: 'autoridades' | 'indicados' | 'todos',
    id?: number
  ): Promise<StoredPerson[]> {
    let query = this.client.from('people').select('*');
    if (id !== undefined) {
      query = query.eq('id', id);
    } else if (group === 'autoridades') {
      query = query.eq('category', AUTHORITY_CATEGORY);
    } else if (group === 'indicados') {
      query = query.neq('category', AUTHORITY_CATEGORY);
    }
    const { data, error } = await query.order('id', { ascending: true });
    if (error) bad(error.message || 'Erro ao exportar credenciais.', 500);
    return ((data || []) as SupabasePersonRow[]).map(toStoredPerson);
  }

  async operate(action: OperateAction): Promise<OperateResult> {
    if (!action || typeof action !== 'object') {
      bad('Operação desconhecida.');
    }

    const now = Date.now();

    if (action.type === 'importar') {
      if (
        !Array.isArray(action.rows) ||
        action.rows.length === 0 ||
        action.rows.length > MAX_IMPORT_ROWS ||
        !['prata', 'dourado'].includes(action.theme)
      ) {
        bad(`Lote inválido (máximo de ${MAX_IMPORT_ROWS}).`);
      }

      const { data: existingData, error: existingErr } = await this.client
        .from('people')
        .select('name, role, badge_id')
        .eq('category', AUTHORITY_CATEGORY);
      if (existingErr) bad(existingErr.message || 'Erro ao validar duplicatas.', 500);

      const keys = new Set(
        ((existingData || []) as Array<{ name: string; role: string | null; badge_id: string | null }>).map(
          (a) =>
            authorityDuplicateKey({
              name: a.name,
              role: a.role ?? '',
              badgeId: a.badge_id ?? '',
            })
        )
      );

      const toInsert: Array<Record<string, unknown>> = [];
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

        const dupKey = authorityDuplicateKey({ name, role, badgeId: badgeId ?? '' });
        if (keys.has(dupKey)) {
          bad(`Autoridade já cadastrada: ${name}`, 409);
        }
        keys.add(dupKey);

        const token = generateToken();
        toInsert.push({
          external_id: randomUUID(),
          badge_id: badgeId,
          sector,
          vip_tier: vipTier,
          name,
          role,
          team: 'Cerimonial',
          category: AUTHORITY_CATEGORY,
          theme: rowTheme,
          token,
          token_hash: sha256Hex(token),
          checked_in_at: 0,
          arrival_id: null,
          updated_at: now,
        });
      }

      const { error: insertErr } = await this.client.from('people').insert(toInsert);
      if (insertErr) bad(insertErr.message || 'Erro ao gravar autoridades.', 500);
      await this.client.rpc('pec_bump_revision');
      const snap = await this.snapshot();
      return { ...snap, message: `${action.rows.length} credenciais cadastradas.` };
    }

    if (action.type === 'importar_indicados') {
      if (
        !Array.isArray(action.rows) ||
        action.rows.length === 0 ||
        action.rows.length > MAX_IMPORT_ROWS
      ) {
        bad(`Lote inválido (máximo de ${MAX_IMPORT_ROWS}).`);
      }

      const { data: existingData, error: existingErr } = await this.client
        .from('people')
        .select('name, team, category')
        .neq('category', AUTHORITY_CATEGORY);
      if (existingErr) bad(existingErr.message || 'Erro ao validar duplicatas.', 500);

      const keys = new Set(
        ((existingData || []) as Array<{ name: string; team: string; category: string }>).map(
          nomineeDuplicateKey
        )
      );

      const toInsert: Array<Record<string, unknown>> = [];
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

        const token = generateToken();
        toInsert.push({
          external_id: randomUUID(),
          badge_id: null,
          sector: null,
          vip_tier: null,
          name,
          role: null,
          team,
          category,
          theme: 'dourado',
          token,
          token_hash: sha256Hex(token),
          checked_in_at: 0,
          arrival_id: null,
          updated_at: now,
        });
      }

      const { error: insertErr } = await this.client.from('people').insert(toInsert);
      if (insertErr) bad(insertErr.message || 'Erro ao gravar indicados.', 500);
      await this.client.rpc('pec_bump_revision');
      const snap = await this.snapshot();
      return { ...snap, message: `${action.rows.length} indicados cadastrados.` };
    }

    if (action.type === 'editar_pessoa') {
      const { data: existing, error: fetchErr } = await this.client
        .from('people')
        .select('*')
        .eq('id', action.id)
        .maybeSingle();
      if (fetchErr) bad(fetchErr.message || 'Erro ao consultar cadastro.', 500);
      const row = existing as SupabasePersonRow | null;
      if (!row) bad('Cadastro não localizado.', 404);
      if (!isValidText(action.name, MAX_NAME_LENGTH)) {
        bad(`Confira o nome (até ${MAX_NAME_LENGTH} caracteres).`);
      }

      const nextName = action.name.trim();
      let nextRole = row.role;
      let nextTeam = row.team;
      let nextCategory: PersonCategory = row.category;
      if (row.category === AUTHORITY_CATEGORY) {
        if (action.role !== undefined) {
          if (!isValidText(action.role, MAX_ROLE_LENGTH)) {
            bad(`Confira o cargo (até ${MAX_ROLE_LENGTH} caracteres).`);
          }
          nextRole = action.role.trim();
        }
      } else {
        if (action.team !== undefined) {
          if (!isValidText(action.team, MAX_TEAM_LENGTH)) {
            bad(`Confira a federação (até ${MAX_TEAM_LENGTH} caracteres).`);
          }
          nextTeam = action.team.trim();
        }
        if (action.category !== undefined) {
          const parsedCat = parseNomineeCategory(action.category);
          if (!parsedCat) {
            bad(`Categoria inválida para indicado: ${action.category || '(vazia)'}`);
          }
          nextCategory = parsedCat;
        }
      }
      const nextBadgeId =
        action.badgeId !== undefined
          ? action.badgeId.trim().slice(0, MAX_BADGE_ID_LENGTH) || null
          : row.badge_id;
      const nextSector =
        action.sector !== undefined
          ? action.sector.trim().slice(0, MAX_SECTOR_LENGTH) || null
          : row.sector;
      const nextTheme: InvitationTheme =
        action.theme === 'prata' || action.theme === 'dourado'
          ? action.theme
          : row.theme === 'prata'
            ? 'prata'
            : 'dourado';

      const { error: updateErr } = await this.client
        .from('people')
        .update({
          name: nextName,
          role: nextRole,
          team: nextTeam,
          category: nextCategory,
          badge_id: nextBadgeId,
          sector: nextSector,
          theme: nextTheme,
          updated_at: now,
        })
        .eq('id', row.id);
      if (updateErr) bad(updateErr.message || 'Erro ao atualizar cadastro.', 500);

      await this.client.rpc('pec_bump_revision');
      const snap = await this.snapshot();
      return { ...snap, message: `Cadastro atualizado · ${nextName}` };
    }

    if (action.type === 'chamada') {
      const { data, error } = await this.client.rpc('pec_update_call', {
        p_stage: action.stage,
        p_team: action.team ?? null,
        p_category: action.category ?? null,
        p_expected_revision: action.revision,
      });
      if (error) bad(error.message || 'Erro ao atualizar chamada.', 500);
      const res = data as { status: string };
      if (res.status === 'revision_conflict') {
        bad('Outra estação atualizou o painel. Confira e tente novamente.', 409);
      }
      if (res.status === 'invalid_stage') {
        bad('Estágio de chamada inválido.');
      }
      if (res.status === 'not_ready') {
        bad('Aguarde a presença de todos da categoria.');
      }
      const snap = await this.snapshot();
      return { ...snap, message: 'Tela da TV atualizada.' };
    }

    if (action.type === 'chegada') {
      const source = validateSource(action.source);
      const isQr = typeof action.token === 'string';
      const { data, error } = await this.client.rpc('pec_checkin', {
        p_token: isQr ? action.token : null,
        p_person_id: !isQr && typeof action.id === 'number' ? action.id : null,
        p_device: source.device,
        p_station: source.station,
        p_operator: source.operator,
        p_client_event_id: action.clientEventId ?? null,
        p_queued_at:
          typeof action.queuedAt === 'number' && Number.isFinite(action.queuedAt)
            ? action.queuedAt
            : null,
      });
      if (error) bad(error.message || 'Erro ao registrar presença.', 500);
      const res = data as {
        status: string;
        personName?: string;
        checkedInAt?: number;
        originStation?: string;
        isQr?: boolean;
      };
      if (res.status === 'not_found') {
        bad(res.isQr ? 'QR inválido para este evento.' : 'Cadastro não localizado.');
      }
      const snap = await this.snapshot();
      if (res.status === 'idempotentReplay') {
        return {
          ...snap,
          idempotentReplay: true,
          message: `Presença confirmada · ${res.personName || ''}`,
        };
      }
      if (res.status === 'duplicate') {
        return {
          ...snap,
          duplicate: true,
          message: `Já credenciado · ${res.personName || ''} · ${formatFortalezaTime(
            Number(res.checkedInAt || 0)
          )} · ${res.originStation || 'Origem não registrada'}`,
        };
      }
      return {
        ...snap,
        confirmed: true,
        message: `Presença confirmada · ${res.personName || ''}`,
      };
    }

    if (action.type === 'reverter') {
      const source = validateSource(action.source);
      const { data, error } = await this.client.rpc('pec_revert', {
        p_person_id: action.id,
        p_arrival_id: action.arrival,
        p_device: source.device,
        p_station: source.station,
        p_operator: source.operator,
        p_demo: this.demo,
      });
      if (error) bad(error.message || 'Erro ao reverter presença.', 500);
      const res = data as { status: string; personName?: string };
      if (res.status === 'forbidden') {
        bad('Reversão disponível apenas na demonstração.', 403);
      }
      if (res.status === 'not_found') {
        bad('Cadastro não localizado.');
      }
      if (res.status === 'conflict') {
        bad('A presença mudou. Confira o cadastro.', 409);
      }
      const snap = await this.snapshot();
      return { ...snap, message: `Não presente · ${res.personName || ''}` };
    }

    bad('Operação desconhecida.');
  }
}
