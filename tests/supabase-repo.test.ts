import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sha256Hex } from '../server/db/common';
import {
  SupabaseEventRepository,
  type SupabaseAuditRow,
  type SupabaseClientLike,
  type SupabasePersonRow,
} from '../server/db/supabase-repository';
import { handleArquivo, handleEstado, handleTvEstado } from '../server/vercel-handler';

function createMemorySupabaseClient(): SupabaseClientLike {
  let revision = 0;
  let nextPersonId = 1;
  const callState = { id: 1, stage: 'Espera', team: null as string | null, category: null as string | null, updated_at: Date.now() };
  const people: SupabasePersonRow[] = [];
  const audit: SupabaseAuditRow[] = [];
  const seenClientIds = new Set<string>();

  return {
    from(table: string) {
      const filters: Array<(r: Record<string, any>) => boolean> = [];
      let orderField = 'id';
      let ascending = true;

      const executeSelect = () => {
        let rows: any[] = [];
        if (table === 'event_meta') rows = [{ key: 'revision', value: String(revision) }];
        else if (table === 'call_state') rows = [{ ...callState }];
        else if (table === 'people') rows = people.map((p) => ({ ...p }));
        else if (table === 'audit_events') rows = audit.map((a) => ({ ...a }));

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
        neq(col: string, val: unknown) {
          filters.push((r) => r[col] !== val);
          return builder;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          orderField = col;
          ascending = opts?.ascending !== false;
          return executeSelect();
        },
        maybeSingle() {
          const res = executeSelect();
          return Promise.resolve({ data: res.data[0] ?? null, error: null });
        },
        insert(rowsToInsert: Array<Record<string, any>>) {
          for (const raw of rowsToInsert) {
            people.push({
              id: nextPersonId++,
              external_id: raw.external_id,
              badge_id: raw.badge_id ?? null,
              sector: raw.sector ?? null,
              vip_tier: raw.vip_tier ?? null,
              name: raw.name,
              role: raw.role ?? null,
              team: raw.team,
              category: raw.category,
              theme: raw.theme || 'dourado',
              token: raw.token,
              token_hash: raw.token_hash,
              checked_in_at: 0,
              arrival_id: null,
              origin_device: null,
              origin_station: null,
              origin_operator: null,
              updated_at: raw.updated_at,
            });
          }
          return Promise.resolve({ error: null });
        },
        update(patch: Record<string, any>) {
          return {
            eq(col: string, val: unknown) {
              for (const row of people) {
                if ((row as Record<string, any>)[col] === val) {
                  Object.assign(row, patch);
                }
              }
              return Promise.resolve({ error: null });
            },
          };
        },
      };
      return builder;
    },

    async rpc(fn: string, params: Record<string, any> = {}) {
      if (fn === 'pec_bump_revision') {
        revision += 1;
        return { data: revision, error: null };
      }

      if (fn === 'pec_checkin') {
        if (params.p_client_event_id && seenClientIds.has(params.p_client_event_id)) {
          const prev = audit.find((a) => a.type === 'chegada');
          const person = people.find((p) => p.id === prev?.person_id);
          return {
            data: { status: 'idempotentReplay', personName: person?.name ?? '' },
            error: null,
          };
        }
        const person =
          params.p_token !== null
            ? people.find((p) => p.token === params.p_token)
            : people.find((p) => p.id === params.p_person_id);
        if (!person) {
          return {
            data: { status: 'not_found', isQr: params.p_token !== null },
            error: null,
          };
        }
        if (person.checked_in_at > 0) {
          return {
            data: {
              status: 'duplicate',
              personName: person.name,
              checkedInAt: person.checked_in_at,
              originStation: person.origin_station,
            },
            error: null,
          };
        }

        const now = Date.now();
        revision += 1;
        person.checked_in_at = now;
        person.arrival_id = randomUUID();
        person.origin_device = params.p_device;
        person.origin_station = params.p_station;
        person.origin_operator = params.p_operator;
        if (params.p_client_event_id) seenClientIds.add(params.p_client_event_id);

        audit.push({
          revision,
          person_id: person.id,
          type: 'chegada',
          occurred_at: now,
          queued_at: params.p_queued_at ?? null,
          source_device: params.p_device,
          source_station: params.p_station,
          source_operator: params.p_operator,
          method: params.p_token !== null ? 'QR' : 'Manual',
        });

        return { data: { status: 'confirmed', personName: person.name, revision }, error: null };
      }

      if (fn === 'pec_revert') {
        if (!params.p_demo) return { data: { status: 'forbidden' }, error: null };
        const person = people.find((p) => p.id === params.p_person_id);
        if (!person) return { data: { status: 'not_found' }, error: null };
        if (person.checked_in_at === 0 || person.arrival_id !== params.p_arrival_id) {
          return { data: { status: 'conflict' }, error: null };
        }
        revision += 1;
        person.checked_in_at = 0;
        person.arrival_id = null;
        person.origin_device = null;
        person.origin_station = null;
        person.origin_operator = null;
        audit.push({
          revision,
          person_id: person.id,
          type: 'reverter',
          occurred_at: Date.now(),
          queued_at: null,
          source_device: params.p_device,
          source_station: params.p_station,
          source_operator: params.p_operator,
          method: 'Manual',
        });
        return { data: { status: 'reverted', personName: person.name, revision }, error: null };
      }

      if (fn === 'pec_update_call') {
        if (params.p_expected_revision !== revision) {
          return { data: { status: 'revision_conflict' }, error: null };
        }
        if (params.p_stage !== 'Espera') {
          const members = people.filter(
            (p) =>
              p.team === params.p_team &&
              p.category === params.p_category &&
              p.category !== 'Autoridade'
          );
          if (members.length === 0 || !members.every((m) => m.checked_in_at > 0)) {
            return { data: { status: 'not_ready' }, error: null };
          }
          callState.stage = params.p_stage;
          callState.team = params.p_team;
          callState.category = params.p_category;
        } else {
          callState.stage = 'Espera';
          callState.team = null;
          callState.category = null;
        }
        revision += 1;
        return { data: { status: 'ok', revision }, error: null };
      }

      throw new Error(`RPC não simulado: ${fn}`);
    },
  };
}

test('SupabaseEventRepository e handlers Vercel preservam tokens, privacidade da TV e idempotência', async () => {
  const repo = new SupabaseEventRepository(createMemorySupabaseClient(), { demo: true });

  await repo.operate({
    type: 'importar',
    theme: 'dourado',
    rows: [
      {
        badgeId: '001',
        sector: 'DOCAS',
        name: 'Elmano de Freitas',
        role: 'Governador do Estado do Ceará',
        vipTier: 'Very Vip',
        theme: 'dourado',
      },
    ],
  });

  await repo.operate({
    type: 'importar_indicados',
    rows: [{ name: 'Caio Nogueira', team: 'Atletismo', category: 'Atleta masculino' }],
  });

  const exportAuth = repo.getPeopleForExport('autoridades');
  const auth = (await exportAuth)[0];
  const originalToken = auth.token;
  assert.equal((await repo.snapshot()).people[0].tokenHash, sha256Hex(originalToken));
  assert.equal('token' in (await repo.snapshot()).people[0], false);

  // Editar autoridade mantém o mesmo token
  await repo.operate({
    type: 'editar_pessoa',
    id: auth.id,
    name: 'Elmano de Freitas Editado',
    role: 'Governador',
    badgeId: '001',
    theme: 'prata',
  });
  const afterEdit = (await repo.getPeopleForExport('autoridades', auth.id))[0];
  assert.equal(afterEdit.token, originalToken);

  // Check-in idempotente e duplicidade
  const src = { device: 'dev-1', station: 'Porta A', operator: 'Ana' };
  const c1 = await repo.operate({
    type: 'chegada',
    token: originalToken,
    source: src,
    clientEventId: 'cli-1',
    queuedAt: Date.now() - 5000,
  });
  assert.equal(c1.confirmed, true);

  const replay = await repo.operate({
    type: 'chegada',
    token: originalToken,
    source: src,
    clientEventId: 'cli-1',
  });
  assert.equal(replay.idempotentReplay, true);

  const dup = await repo.operate({
    type: 'chegada',
    token: originalToken,
    source: src,
    clientEventId: 'cli-2',
  });
  assert.equal(dup.duplicate, true);

  // Handlers HTTP Web API
  const estadoRes = await handleEstado(repo);
  assert.equal(estadoRes.status, 200);
  const estadoJson = await estadoRes.json();
  assert.equal(estadoJson.people.length, 2);
  assert.equal(estadoJson.people[0].token, undefined);

  const tvRes = await handleTvEstado(repo);
  const tvJson = await tvRes.json();
  assert.deepEqual(Object.keys(tvJson).sort(), ['call', 'revision']);

  const athlete = estadoJson.people.find((p: { category: string }) => p.category !== 'Autoridade');
  const athletePdfRes = await handleArquivo(
    new Request(`https://pec-credenciamentov1.vercel.app/api/arquivo?kind=pdf&id=${athlete.id}`),
    repo
  );
  assert.equal(athletePdfRes.status, 400);

  const authPdfRes = await handleArquivo(
    new Request(`https://pec-credenciamentov1.vercel.app/api/arquivo?kind=pdf&id=${auth.id}`),
    repo
  );
  assert.equal(authPdfRes.status, 200);
  assert.equal(authPdfRes.headers.get('content-type'), 'application/pdf');

  // Filtro ?tema=dourado (auth foi editado para prata -> retorna 404) e relatório XLSX
  const emptyGoldRes = await handleArquivo(
    new Request('https://pec-credenciamentov1.vercel.app/api/arquivo?kind=lote&grupo=autoridades&tema=dourado'),
    repo
  );
  assert.equal(emptyGoldRes.status, 404);

  const reportRes = await handleArquivo(
    new Request('https://pec-credenciamentov1.vercel.app/api/arquivo?kind=relatorio'),
    repo
  );
  assert.equal(reportRes.status, 200);

  // Editar indicado mantém o mesmo token
  const athleteBefore = (await repo.getPeopleForExport('indicados', athlete.id))[0];
  await repo.operate({
    type: 'editar_pessoa',
    id: athlete.id,
    name: 'Caio Editado',
    team: 'Natação',
    category: 'Técnico',
  });
  const athleteAfter = (await repo.getPeopleForExport('indicados', athlete.id))[0];
  assert.equal(athleteAfter.token, athleteBefore.token);
  assert.equal(athleteAfter.team, 'Natação');
  assert.equal(athleteAfter.category, 'Técnico');
});
