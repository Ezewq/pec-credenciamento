import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { SqliteEventRepository } from '../server/db/repository';
import { migrateLegacyJsonToSqlite } from '../server/db/migrate-json';

function mkTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'pec-repo-'));
}

test('DEMO_MODE=0 inicia vazio e bloqueia reversão; DEMO_MODE=1 cria 22 registros', (t) => {
  const dir = mkTempDir();
  const emptyDb = path.join(dir, 'prod.sqlite');
  const prodRepo = new SqliteEventRepository(emptyDb, { demo: false });
  const demoDb = path.join(dir, 'demo.sqlite');
  const demoRepo = new SqliteEventRepository(demoDb, { demo: true });
  t.after(() => {
    prodRepo.close();
    demoRepo.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const prodSnap = prodRepo.snapshot();
  assert.equal(prodSnap.people.length, 0);
  assert.equal(prodSnap.demo, false);
  assert.equal(prodSnap.call.stage, 'Espera');

  const demoSnap = demoRepo.snapshot();
  assert.equal(demoSnap.people.length, 22);
  assert.equal(demoSnap.demo, true);
  assert.equal(demoSnap.people.filter((p) => p.category === 'Autoridade').length, 2);

  // Nunca expõe token em texto claro e sempre expõe tokenHash SHA-256
  for (const person of demoSnap.people) {
    assert.equal('token' in person, false);
    assert.match(person.tokenHash, /^[a-f0-9]{64}$/);
  }

  // tvSnapshot nunca expõe pessoas, histórico nem tokenHash
  const tv = demoRepo.tvSnapshot();
  assert.deepEqual(Object.keys(tv).sort(), ['call', 'revision']);
});

test('idempotência com clientEventId, duplicidade, reversão e outbox', (t) => {
  const dir = mkTempDir();
  const dbPath = path.join(dir, 'event.sqlite');
  const repo = new SqliteEventRepository(dbPath, { demo: true });
  t.after(() => {
    repo.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const vip = repo.getPeopleForExport('autoridades')[0];
  const expectedHash = createHash('sha256').update(vip.token).digest('hex');
  assert.equal(
    repo.snapshot().people.find((p) => p.id === vip.id)?.tokenHash,
    expectedHash
  );

  const source = { device: 'dev-1', station: 'Porta A', operator: 'Maria' };
  const queuedAt = Date.now() - 15000;
  const clientEventId = 'evt-offline-001';

  const first = repo.operate({
    type: 'chegada',
    token: vip.token,
    source,
    clientEventId,
    queuedAt,
  });
  assert.equal(first.confirmed, true);
  assert.equal(first.duplicate, undefined);
  assert.equal(first.history.length, 1);
  assert.equal(first.history[0].queuedAt, queuedAt);
  const confirmedPerson = first.people.find((p) => p.id === vip.id)!;
  assert.ok(confirmedPerson.time >= queuedAt);

  // Reenvio idempotente com o mesmo clientEventId não duplica
  const replay = repo.operate({
    type: 'chegada',
    token: vip.token,
    source,
    clientEventId,
    queuedAt,
  });
  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.duplicate, undefined);
  assert.equal(replay.history.length, 1);

  // Nova leitura com outro clientEventId acusa duplicidade
  const dup = repo.operate({
    type: 'chegada',
    token: vip.token,
    source: { ...source, station: 'Porta B', device: 'dev-2' },
    clientEventId: 'evt-offline-002',
  });
  assert.equal(dup.duplicate, true);
  assert.match(dup.message, /^Já credenciado/);
  assert.equal(dup.history.length, 1);

  // Reverter e testar erro 409 com arrival antigo
  const arrival = confirmedPerson.arrival!;
  const undone = repo.operate({ type: 'reverter', id: vip.id, arrival, source });
  assert.equal(undone.people.find((p) => p.id === vip.id)?.time, 0);
  assert.throws(
    () => repo.operate({ type: 'reverter', id: vip.id, arrival, source }),
    (err: { status?: number }) => err.status === 409
  );
});

test('DEMO_MODE=0 bloqueia reversão com 403 e suporta importar autoridades, editar preservando token e importar indicados', (t) => {
  const dir = mkTempDir();
  const dbPath = path.join(dir, 'prod.sqlite');
  const repo = new SqliteEventRepository(dbPath, { demo: false });
  t.after(() => {
    repo.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const importedAuth = repo.operate({
    type: 'importar',
    theme: 'dourado',
    rows: [
      {
        badgeId: '001',
        sector: 'ESTACION. DOCAS (DOURADA)',
        name: 'Elmano de Freitas',
        role: 'Governador do Estado do Ceará',
        vipTier: 'Very Vip',
        theme: 'dourado',
      },
      {
        badgeId: '023',
        sector: 'ESTACION. DOCAS (DOURADA)',
        name: 'Rennê Mazza',
        role: 'Presidente CREF5',
        vipTier: 'VIP',
        theme: 'prata',
      },
    ],
  });
  assert.equal(importedAuth.people.length, 2);

  const beforeEdit = repo.getPeopleForExport('autoridades')[0];
  const originalToken = beforeEdit.token;

  const edited = repo.operate({
    type: 'editar_pessoa',
    id: beforeEdit.id,
    name: 'Elmano de Freitas da Costa',
    role: 'Governador do Ceará',
    badgeId: '001-A',
    theme: 'prata',
  });
  const afterEdit = repo.getPeopleForExport('autoridades', beforeEdit.id)[0];
  assert.equal(afterEdit.token, originalToken);
  assert.equal(afterEdit.name, 'Elmano de Freitas da Costa');
  assert.equal(afterEdit.badgeId, '001-A');
  assert.equal(afterEdit.theme, 'prata');
  assert.equal(edited.people.find((p) => p.id === beforeEdit.id)?.name, 'Elmano de Freitas da Costa');

  const source = { device: 'd1', station: 'Portaria', operator: 'Ana' };
  const checkin = repo.operate({ type: 'chegada', token: originalToken, source });
  const arrival = checkin.people.find((p) => p.id === beforeEdit.id)!.arrival!;

  assert.throws(
    () => repo.operate({ type: 'reverter', id: beforeEdit.id, arrival, source }),
    (err: { status?: number }) => err.status === 403
  );

  // Importação separada de indicados
  const importedNom = repo.operate({
    type: 'importar_indicados',
    rows: [
      { name: 'Caio Nogueira', team: 'Atletismo', category: 'Atleta masculino' },
      { name: 'André Braga', team: 'Atletismo', category: 'Técnico' },
    ],
  });
  assert.equal(importedNom.people.length, 4);

  assert.throws(
    () =>
      repo.operate({
        type: 'importar_indicados',
        rows: [{ name: 'Inválido', team: 'Judô', category: 'Modalidade Desconhecida' }],
      }),
    (err: { status?: number }) => err.status === 400
  );
});

test('migração explícita de JSON legado preserva tokens PEC26-..., histórico, chamada e não altera o JSON original', (t) => {
  const dir = mkTempDir();
  let repo: SqliteEventRepository | null = null;
  t.after(() => {
    repo?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const legacyJsonPath = path.join(dir, 'presencas-demo.json');
  const legacyPayload = {
    people: [
      {
        id: 0,
        team: 'Atletismo',
        category: 'Atleta masculino',
        time: 1796143941090,
        name: 'Caio Nogueira',
        token: 'PEC26-c36ab0deb66c40cc47518815c1abf923',
        arrival: '9b9815c6-437c-42ff-9a0f-d59f07b3f80c',
      },
      {
        id: 20,
        name: 'Rosa Tavares',
        role: 'Secretária de Esporte',
        team: 'Cerimonial',
        category: 'Autoridade',
        theme: 'dourado',
        time: 0,
        token: 'PEC26-c54c878f10f45a8a7713477d4b96ce81',
      },
    ],
    call: { stage: 'Chamada', team: 'Atletismo', category: 'Atleta masculino' },
    revision: 19,
    history: [
      {
        revision: 19,
        id: 0,
        type: 'chegada',
        time: 1796143941090,
        source: { device: 'dev-old', station: 'Recepção 1', operator: 'Ana' },
        method: 'QR',
      },
    ],
  };
  const rawOriginal = JSON.stringify(legacyPayload);
  fs.writeFileSync(legacyJsonPath, rawOriginal, 'utf8');

  const sqlitePath = path.join(dir, 'migrated.sqlite');
  const summary = migrateLegacyJsonToSqlite(legacyJsonPath, sqlitePath);
  assert.equal(summary.peopleCount, 2);
  assert.equal(summary.authoritiesCount, 1);
  assert.equal(summary.tokensPreserved, 2);
  assert.equal(fs.readFileSync(legacyJsonPath, 'utf8'), rawOriginal);

  repo = new SqliteEventRepository(sqlitePath, { demo: false });
  const snap = repo.snapshot();
  assert.equal(snap.revision, 19);
  assert.deepEqual(snap.call, legacyPayload.call);
  assert.equal(snap.history.length, 1);

  const rosa = repo.getPeopleForExport('autoridades', 20)[0];
  assert.equal(rosa.token, 'PEC26-c54c878f10f45a8a7713477d4b96ce81');

  // Recusar sobrescrever banco já populado
  assert.throws(() => migrateLegacyJsonToSqlite(legacyJsonPath, sqlitePath), /já contém registros/i);
});
