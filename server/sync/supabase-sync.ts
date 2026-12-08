import { createClient } from '@supabase/supabase-js';
import type { SqliteEventRepository } from '../db/repository';
import { sha256Hex } from '../db/common';
import { withTransaction } from '../db/schema';
import type { SupabaseClientLike } from '../db/supabase-repository';

interface OutboxRow {
  id: number;
  entity_type: string;
  entity_id: string;
  operation: string;
  payload_json: string;
  created_at: number;
}

interface LocalAuditJoinRow {
  event_id: string;
  client_event_id: string | null;
  revision: number;
  person_id: number;
  type: string;
  method: string;
  occurred_at: number;
  queued_at: number | null;
  source_device: string;
  source_station: string;
  source_operator: string;
}

export interface SyncController {
  stop(): void;
}

export interface SyncCycleStats {
  pushed: number;
  pulled: number;
}

async function upsertPersonToRemote(
  client: SupabaseClientLike,
  localPerson: Record<string, unknown>
): Promise<{ ok: boolean }> {
  const token = String(localPerson.token);
  const { error } = await client.from('people').upsert(
    {
      external_id: String(localPerson.external_id),
      badge_id: (localPerson.badge_id as string | null) ?? null,
      sector: (localPerson.sector as string | null) ?? null,
      vip_tier: (localPerson.vip_tier as string | null) ?? null,
      name: String(localPerson.name),
      role: (localPerson.role as string | null) ?? null,
      team: String(localPerson.team),
      category: String(localPerson.category),
      theme: String(localPerson.theme || 'dourado'),
      token,
      token_hash: sha256Hex(token),
      checked_in_at: Number(localPerson.checked_in_at || 0),
      arrival_id: (localPerson.arrival_id as string | null) ?? null,
      origin_device: (localPerson.origin_device as string | null) ?? null,
      origin_station: (localPerson.origin_station as string | null) ?? null,
      origin_operator: (localPerson.origin_operator as string | null) ?? null,
      updated_at: Number(localPerson.updated_at || Date.now()),
    },
    { onConflict: 'external_id' }
  );
  return { ok: !error };
}

export async function runSyncCycle(
  repo: SqliteEventRepository,
  client: SupabaseClientLike
): Promise<SyncCycleStats> {
  let pushed = 0;
  let pulled = 0;

  try {
    // 1. Empurra pendências locais do sync_outbox para o Supabase (idempotente)
    const pending = repo.db
      .prepare('SELECT * FROM sync_outbox WHERE synced_at IS NULL ORDER BY id ASC LIMIT 50')
      .all() as unknown as OutboxRow[];

    for (const item of pending) {
      const payload = JSON.parse(item.payload_json) as Record<string, unknown>;
      let synced = false;

      if (item.entity_type === 'person') {
        const localPerson = repo.db
          .prepare('SELECT * FROM people WHERE external_id = ?')
          .get(item.entity_id) as Record<string, unknown> | undefined;
        if (!localPerson) {
          synced = true;
        } else {
          const { ok } = await upsertPersonToRemote(client, localPerson);
          if (ok) {
            await client.rpc('pec_bump_revision');
            synced = true;
          }
        }
      } else if (item.entity_type === 'audit_event') {
        const localAudit = repo.db
          .prepare('SELECT * FROM audit_events WHERE event_id = ?')
          .get(item.entity_id) as unknown as LocalAuditJoinRow | undefined;

        if (!localAudit) {
          synced = true;
        } else {
          const localPerson = repo.db
            .prepare('SELECT * FROM people WHERE id = ?')
            .get(localAudit.person_id) as Record<string, unknown> | undefined;

          if (localPerson) {
            const { ok } = await upsertPersonToRemote(client, localPerson);
            if (ok) {
              const remoteLookup = await client
                .from('people')
                .select('id')
                .eq('external_id', String(localPerson.external_id))
                .maybeSingle();

              const remoteId = (remoteLookup.data as { id?: number } | null)?.id;
              if (!remoteLookup.error && typeof remoteId === 'number') {
                const { error: auditErr } = await client.from('audit_events').upsert(
                  {
                    event_id: localAudit.event_id,
                    client_event_id: localAudit.client_event_id,
                    revision: localAudit.revision,
                    person_id: remoteId,
                    type: localAudit.type,
                    method: localAudit.method,
                    occurred_at: localAudit.occurred_at,
                    queued_at: localAudit.queued_at,
                    source_device: localAudit.source_device,
                    source_station: localAudit.source_station,
                    source_operator: localAudit.source_operator,
                  },
                  { onConflict: 'event_id', ignoreDuplicates: true }
                );
                if (!auditErr) {
                  await client.rpc('pec_bump_revision');
                  synced = true;
                }
              }
            }
          }
        }
      } else if (item.entity_type === 'call_state') {
        const { error } = await client.from('call_state').upsert(
          {
            id: 1,
            stage: String(payload.stage || 'Espera'),
            team: (payload.team as string | null) ?? null,
            category: (payload.category as string | null) ?? null,
            updated_at: item.created_at,
          },
          { onConflict: 'id' }
        );
        if (!error) {
          await client.rpc('pec_bump_revision');
          synced = true;
        }
      } else {
        synced = true;
      }

      if (!synced) break;

      repo.db
        .prepare('UPDATE sync_outbox SET synced_at = ? WHERE id = ?')
        .run(Date.now(), item.id);
      pushed += 1;
    }

    // 2. Puxa cadastros/atualizações do Supabase para o SQLite preservando tokens PEC26-...
    const { data: remotePeople, error: pullErr } = await client
      .from('people')
      .select('*')
      .order('id', { ascending: true });

    if (!pullErr && Array.isArray(remotePeople) && remotePeople.length > 0) {
      withTransaction(repo.db, () => {
        const insertMissing = repo.db.prepare(`
          INSERT OR IGNORE INTO people (
            id, external_id, badge_id, sector, vip_tier, name, role, team, category,
            theme, token, checked_in_at, arrival_id, origin_device, origin_station, origin_operator, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        const updateExisting = repo.db.prepare(`
          UPDATE people
          SET badge_id = ?, sector = ?, vip_tier = ?, name = ?, role = ?, team = ?,
              category = ?, theme = ?, checked_in_at = ?, arrival_id = ?,
              origin_device = ?, origin_station = ?, origin_operator = ?, updated_at = ?
          WHERE id = ?
        `);
        const maxRow = repo.db
          .prepare('SELECT COALESCE(MAX(id), -1) AS maxId FROM people')
          .get() as { maxId: number };
        let nextId = Number(maxRow.maxId) + 1;

        for (const rp of remotePeople as Array<Record<string, unknown>>) {
          const existing = repo.db
            .prepare('SELECT id, updated_at FROM people WHERE external_id = ? OR token = ?')
            .get(String(rp.external_id), String(rp.token)) as
            | { id: number; updated_at: number }
            | undefined;

          const remoteUpdatedAt = Number(rp.updated_at || 0);
          if (!existing) {
            insertMissing.run(
              nextId++,
              String(rp.external_id),
              (rp.badge_id as string | null) ?? null,
              (rp.sector as string | null) ?? null,
              (rp.vip_tier as string | null) ?? null,
              String(rp.name),
              (rp.role as string | null) ?? null,
              String(rp.team),
              String(rp.category),
              String(rp.theme || 'dourado'),
              String(rp.token),
              Number(rp.checked_in_at || 0),
              (rp.arrival_id as string | null) ?? null,
              (rp.origin_device as string | null) ?? null,
              (rp.origin_station as string | null) ?? null,
              (rp.origin_operator as string | null) ?? null,
              remoteUpdatedAt || Date.now()
            );
            pulled += 1;
          } else if (remoteUpdatedAt > Number(existing.updated_at || 0)) {
            updateExisting.run(
              (rp.badge_id as string | null) ?? null,
              (rp.sector as string | null) ?? null,
              (rp.vip_tier as string | null) ?? null,
              String(rp.name),
              (rp.role as string | null) ?? null,
              String(rp.team),
              String(rp.category),
              String(rp.theme || 'dourado'),
              Number(rp.checked_in_at || 0),
              (rp.arrival_id as string | null) ?? null,
              (rp.origin_device as string | null) ?? null,
              (rp.origin_station as string | null) ?? null,
              (rp.origin_operator as string | null) ?? null,
              remoteUpdatedAt,
              existing.id
            );
            pulled += 1;
          }
        }

        if (pulled > 0) {
          const revRow = repo.db
            .prepare("SELECT value FROM meta WHERE key = 'revision'")
            .get() as { value: string } | undefined;
          const nextRev = (revRow ? Number(revRow.value) : 0) + 1;
          repo.db
            .prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('revision', ?)")
            .run(String(nextRev));
        }
      });
    }
  } catch {
    // Sem internet ou falha momentânea: retorna o que foi possível e tenta no próximo ciclo
  }

  return { pushed, pulled };
}

export function startSupabaseSync(
  repo: SqliteEventRepository,
  env: NodeJS.ProcessEnv = process.env
): SyncController | null {
  const url = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim();
  const key = (env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY || '').trim();
  if (!url || !key) return null;

  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  }) as unknown as SupabaseClientLike;

  let running = false;
  let stopped = false;

  const tick = async () => {
    if (running || stopped) return;
    running = true;
    try {
      await runSyncCycle(repo, client);
    } finally {
      running = false;
    }
  };

  void tick();
  const timer = setInterval(() => void tick(), 15000);
  return {
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}
