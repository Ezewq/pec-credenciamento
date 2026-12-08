import { createClient } from '@supabase/supabase-js';
import type { SqliteEventRepository } from '../db/repository';
import { sha256Hex } from '../db/common';

interface OutboxRow {
  id: number;
  entity_type: string;
  entity_id: string;
  operation: string;
  payload_json: string;
  created_at: number;
}

export interface SyncController {
  stop(): void;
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
  });

  let running = false;
  let stopped = false;

  const syncOnce = async () => {
    if (running || stopped) return;
    running = true;
    try {
      // 1. Empurra pendências locais do sync_outbox para o Supabase (idempotente)
      const pending = repo.db
        .prepare('SELECT * FROM sync_outbox WHERE synced_at IS NULL ORDER BY id ASC LIMIT 50')
        .all() as unknown as OutboxRow[];

      for (const item of pending) {
        if (stopped) break;
        const payload = JSON.parse(item.payload_json) as Record<string, unknown>;
        if (item.entity_type === 'person') {
          const localPerson = repo.db
            .prepare('SELECT * FROM people WHERE external_id = ?')
            .get(item.entity_id) as Record<string, unknown> | undefined;
          if (localPerson) {
            const token = String(localPerson.token);
            const { error } = await client.from('people').upsert(
              {
                external_id: localPerson.external_id,
                badge_id: localPerson.badge_id,
                sector: localPerson.sector,
                vip_tier: localPerson.vip_tier,
                name: localPerson.name,
                role: localPerson.role,
                team: localPerson.team,
                category: localPerson.category,
                theme: localPerson.theme,
                token,
                token_hash: sha256Hex(token),
                checked_in_at: localPerson.checked_in_at,
                arrival_id: localPerson.arrival_id,
                origin_device: localPerson.origin_device,
                origin_station: localPerson.origin_station,
                origin_operator: localPerson.origin_operator,
                updated_at: localPerson.updated_at,
              },
              { onConflict: 'external_id' }
            );
            if (error) break;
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
          if (error) break;
        }
        repo.db
          .prepare('UPDATE sync_outbox SET synced_at = ? WHERE id = ?')
          .run(Date.now(), item.id);
      }

      // 2. Puxa novos cadastros do Supabase para o SQLite preservando tokens PEC26-...
      const { data: remotePeople, error: pullErr } = await client
        .from('people')
        .select('*')
        .order('id', { ascending: true });
      if (!pullErr && Array.isArray(remotePeople)) {
        const insertMissing = repo.db.prepare(`
          INSERT OR IGNORE INTO people (
            id, external_id, badge_id, sector, vip_tier, name, role, team, category,
            theme, token, checked_in_at, arrival_id, origin_device, origin_station, origin_operator, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        const maxRow = repo.db
          .prepare('SELECT COALESCE(MAX(id), -1) AS maxId FROM people')
          .get() as { maxId: number };
        let nextId = Number(maxRow.maxId) + 1;

        for (const rp of remotePeople as Array<Record<string, unknown>>) {
          const exists = repo.db
            .prepare('SELECT id FROM people WHERE external_id = ? OR token = ?')
            .get(String(rp.external_id), String(rp.token)) as { id: number } | undefined;
          if (!exists) {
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
              Number(rp.updated_at || Date.now())
            );
          }
        }
      }
    } catch {
      // Sem internet ou falha momentânea: tenta novamente no próximo ciclo
    } finally {
      running = false;
    }
  };

  void syncOnce();
  const timer = setInterval(() => void syncOnce(), 15000);
  return {
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}
