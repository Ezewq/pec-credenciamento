import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { SqliteEventRepository } from '../server/db/repository';
import { sha256Hex } from '../server/db/common';
import type {
  SupabaseAuditRow,
  SupabaseClientLike,
  SupabasePersonRow,
} from '../server/db/supabase-repository';
import { runSyncCycle } from '../server/sync/supabase-sync';

function createSyncMockClient() {
  let revision = 0;
  let nextId = 1;
  let failWrites = false;
  const people: SupabasePersonRow[] = [];
  const audit: Array<SupabaseAuditRow & { event_id: string; client_event_id: string | null }> = [];
  const callState = { id: 1, stage: 'Espera', team: null as string | null, category: null as string | null, updated_at: 0 };

  const client: SupabaseClientLike = {
    from(table: string) {
      const filters: Array<(r: Record<string, any>) => boolean> = [];
      let orderField = 'id';
      let ascending = true;

      const runSelect = () => {
        const rows =
          table === 'people'
            ? people.map((p) => ({ ...p }))
            : table === 'audit_events'
              ? audit.map((a) => ({ ...a }))
              : [];
        const filtered = rows.filter((r) => filters.every((f) => f(r)));
        filtered.sort((a, b) =>
          ascending ? Number(a[orderField]) - Number(b[orderField]) : Number(b[orderField]) - Number(a[orderField])
        );
        return { data: filtered, error: null };
      };

      const builder: any = {
        select() {
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push((r) => r[col] === val);
          return builder;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          orderField = col;
          ascending = opts?.ascending !== false;
          return Promise.resolve(runSelect());
        },
        maybeSingle() {
          const res = runSelect();
          return Promise.resolve({ data: res.data[0] ?? null, error: null });
        },
        async upsert(row: Record<string, any>, opts?: { onConflict?: string; ignoreDuplicates?: boolean }) {
          if (failWrites) return { error: { message: 'network offline' } };
          if (table === 'people') {
            const idx = people.findIndex((p) => p.external_id === row.external_id);
            if (idx === -1) {
              people.push({ ...(row as SupabasePersonRow), id: nextId++ });
            } else {
              people[idx] = { ...people[idx], ...(row as Partial<SupabasePersonRow>) };
            }
          } else if (table === 'audit_events') {
            const exists = audit.some((a) => a.event_id === row.event_id);
            if (!exists || !opts?.ignoreDuplicates) {
              if (!exists) audit.push(row as any);
            }
          } else if (table === 'call_state') {
            Object.assign(callState, row);
          }
          return { error: null };
        },
      };
      return builder;
    },
    async rpc(fn: string) {
      if (failWrites) return { data: null, error: { message: 'network offline' } };
      if (fn === 'pec_bump_revision') {
        revision += 1;
        return { data: revision, error: null };
      }
      return { data: null, error: null };
    },
  };

  return {
    client,
    people,
    audit,
    getRevision: () => revision,
    setFailWrites: (v: boolean) => {
      failWrites = v;
    },
  };
}

test('runSyncCycle envia audit_events/people do SQLite, puxa atualizações preservando tokens e sobrevive a quedas', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pec-sync-'));
  const repo = new SqliteEventRepository(path.join(dir, 'event.sqlite'), { demo: true });
  t.after(() => {
    repo.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const mock = createSyncMockClient();
  const vip = repo.getPeopleForExport('autoridades')[0];
  const originalToken = vip.token;

  // Check-in local gera registro em sync_outbox (audit_event)
  repo.operate({
    type: 'chegada',
    token: originalToken,
    source: { device: 'd1', station: 'Recepção 1', operator: 'Maria' },
    clientEventId: 'sync-evt-1',
  });

  // Falha de rede mantém sync_outbox pendente sem lançar exceção
  mock.setFailWrites(true);
  const failedCycle = await runSyncCycle(repo, mock.client);
  assert.equal(failedCycle.pushed, 0);
  const stillPending = repo.db
    .prepare('SELECT COUNT(*) AS c FROM sync_outbox WHERE synced_at IS NULL')
    .get() as { c: number };
  assert.equal(stillPending.c, 1);

  // Rede volta: push envia pessoa + audit_event e marca synced_at
  mock.setFailWrites(false);
  const pushCycle = await runSyncCycle(repo, mock.client);
  assert.equal(pushCycle.pushed, 1);
  assert.equal(mock.audit.length, 1);
  assert.equal(mock.people.length, 1);
  assert.equal(mock.people[0].checked_in_at > 0, true);
  assert.equal(mock.getRevision(), 1);

  const afterPending = repo.db
    .prepare('SELECT COUNT(*) AS c FROM sync_outbox WHERE synced_at IS NULL')
    .get() as { c: number };
  assert.equal(afterPending.c, 0);

  // Edição remota + novo cadastro remoto são puxados para o SQLite preservando token
  mock.people[0].name = 'Rosa Tavares Atualizada';
  mock.people[0].badge_id = '099';
  mock.people[0].updated_at = Date.now() + 5000;

  const remoteToken = 'PEC26-abcdef1234567890abcdef1234567890';
  mock.people.push({
    id: 99,
    external_id: randomUUID(),
    badge_id: '001',
    sector: 'DOCAS',
    vip_tier: 'Very Vip',
    name: 'Elmano Remoto',
    role: 'Governador',
    team: 'Cerimonial',
    category: 'Autoridade',
    theme: 'dourado',
    token: remoteToken,
    token_hash: sha256Hex(remoteToken),
    checked_in_at: 0,
    arrival_id: null,
    origin_device: null,
    origin_station: null,
    origin_operator: null,
    updated_at: Date.now() + 5000,
  });

  const revBeforePull = repo.snapshot().revision;
  const pullCycle = await runSyncCycle(repo, mock.client);
  assert.equal(pullCycle.pulled, 2);
  assert.ok(repo.snapshot().revision > revBeforePull);

  const localVipAfter = repo.getPeopleForExport('autoridades', vip.id)[0];
  assert.equal(localVipAfter.name, 'Rosa Tavares Atualizada');
  assert.equal(localVipAfter.badgeId, '099');
  assert.equal(localVipAfter.token, originalToken);

  const localRemoteAdded = repo
    .getPeopleForExport('autoridades')
    .find((p) => p.name === 'Elmano Remoto');
  assert.ok(localRemoteAdded);
  assert.equal(localRemoteAdded.token, remoteToken);
});
