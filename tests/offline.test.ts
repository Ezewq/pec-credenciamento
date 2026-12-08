import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { OperateAction, OperateResult, PersonDTO, SnapshotDTO } from '../shared/contracts';
import { sha256Hex, sha256HexPure } from '../web/src/offline/tokenHash';
import { MemoryOfflineStore } from '../web/src/offline/queueDb';
import { OfflineSyncEngine } from '../web/src/offline/syncEngine';

test('sha256HexPure coincide exatamente com crypto.createHash("sha256")', async () => {
  const inputs = [
    '',
    'PEC26-c54c878f10f45a8a7713477d4b96ce81',
    'Elmano de Freitas · Governador',
    'abc',
    'a'.repeat(120),
  ];
  for (const input of inputs) {
    const expected = createHash('sha256').update(input).digest('hex');
    assert.equal(sha256HexPure(input), expected);
    assert.equal(await sha256Hex(input), expected);
  }
});

test('SyncEngine enfileira QR por tokenHash, impede duplicata na fila e drena FIFO sem travar em erros', async () => {
  const token1 = 'PEC26-11111111111111111111111111111111';
  const token2 = 'PEC26-22222222222222222222222222222222';
  const tokenInvalid = 'PEC26-invalid';

  const person1: PersonDTO = {
    id: 1,
    externalId: 'ext-1',
    badgeId: '001',
    sector: 'DOCAS',
    vipTier: 'Very Vip',
    name: 'Elmano de Freitas',
    role: 'Governador',
    team: 'Cerimonial',
    category: 'Autoridade',
    theme: 'dourado',
    time: 0,
    tokenHash: await sha256Hex(token1),
  };
  const person2: PersonDTO = {
    id: 2,
    externalId: 'ext-2',
    badgeId: null,
    sector: null,
    vipTier: null,
    name: 'Caio Nogueira',
    team: 'Atletismo',
    category: 'Atleta masculino',
    theme: 'dourado',
    time: 0,
    tokenHash: await sha256Hex(token2),
  };

  const baseSnapshot: SnapshotDTO = {
    revision: 1,
    call: { stage: 'Espera' },
    demo: true,
    history: [],
    people: [person1, person2],
  };

  const store = new MemoryOfflineStore();
  await store.saveSnapshot(baseSnapshot);

  const source = { device: 'dev-1', station: 'Recepção 1', operator: 'Maria' };
  const sentActions: OperateAction[] = [];

  const engine = new OfflineSyncEngine(store, async (action) => {
    sentActions.push(action);
    if (action.type !== 'chegada') throw new Error('Unexpected');
    if (action.token === tokenInvalid) {
      const err = new Error('QR inválido para este evento.') as Error & { status?: number };
      err.status = 400;
      throw err;
    }
    if (action.id === person2.id) {
      return {
        ...baseSnapshot,
        revision: 2,
        duplicate: true,
        message: 'Já credenciado · Caio Nogueira · 18:10 · Porta B',
      } as OperateResult;
    }
    return {
      ...baseSnapshot,
      revision: 3,
      confirmed: true,
      message: 'Presença confirmada · Elmano de Freitas',
    } as OperateResult;
  });

  await engine.init();

  // Enfileira QR offline resolvendo pessoa pelo tokenHash
  const q1 = await engine.enqueueQr(token1, source, baseSnapshot.people);
  assert.equal(q1.alreadyQueued, false);
  assert.equal(q1.item.displayName, 'Elmano de Freitas');
  assert.equal(q1.item.status, 'pending');

  // Releitura do mesmo QR na fila local não duplica item
  const q1Repeat = await engine.enqueueQr(token1, source, baseSnapshot.people);
  assert.equal(q1Repeat.alreadyQueued, true);
  assert.equal(engine.getItems().length, 1);

  // Enfileira QR inválido + manual que será duplicado no servidor
  await engine.enqueueQr(tokenInvalid, source, baseSnapshot.people);
  await engine.enqueueManual(person2, source);
  assert.equal(engine.getItems().length, 3);

  const summary = await engine.drainQueue();
  assert.equal(sentActions.length, 3);
  assert.equal(summary.confirmed, 1);
  assert.equal(summary.rejected, 1);
  assert.equal(summary.duplicate, 1);

  // Item confirmado é removido; rejected e duplicate permanecem para ciência sem travar os seguintes
  const remaining = engine.getItems();
  assert.equal(remaining.length, 2);
  assert.equal(remaining[0].status, 'rejected');
  assert.equal(remaining[1].status, 'duplicate');
});
