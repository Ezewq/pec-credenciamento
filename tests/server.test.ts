import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import decodeQr from 'jsqr';
import JSZip from 'jszip';
import Excel from 'exceljs';
import { PDFDocument } from 'pdf-lib';
import { createAppServer } from '../server/index';
import type { ServerConfig } from '../server/config';

function makeTestConfig(dir: string, overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    rootDir: path.resolve(__dirname, '..'),
    port: 0,
    demo: true,
    dbPath: path.join(dir, 'evento.sqlite'),
    eventHost: 'localhost',
    ...overrides,
  };
}

test('API completa: /saude, /estado, /tv-estado, concorrência, idempotência, edição, exports e DEMO_MODE=0', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pec-srv-'));
  const app = createAppServer(makeTestConfig(dir));
  const { url } = await app.start();
  t.after(async () => {
    await app.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const get = async (p: string) => (await fetch(url + p)).json();
  const post = async (a: unknown) => {
    const r = await fetch(url + '/operar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(a),
    });
    return { status: r.status, ...(await r.json()) };
  };

  const health = await get('/saude');
  assert.equal(health.ok, true);
  assert.equal(health.db, 'sqlite');

  let state = await get('/estado');
  const vip = state.people.find((p: { category: string }) => p.category === 'Autoridade');
  assert.ok(vip);
  assert.equal(vip.token, undefined);
  assert.match(vip.tokenHash, /^[a-f0-9]{64}$/);

  const qrRes = await fetch(url + '/arquivo/qr/' + vip.id);
  assert.equal(qrRes.status, 200);
  const png = PNG.sync.read(Buffer.from(await qrRes.arrayBuffer()));
  const token = decodeQr(new Uint8ClampedArray(png.data), png.width, png.height)!.data;

  // Concorrência em dois postos
  const sourceA = { station: 'Porta A', operator: 'Maria', device: 'device-A' };
  const sourceB = { station: 'Porta B', operator: 'João', device: 'device-B' };
  const [one, two] = await Promise.all([
    post({ type: 'chegada', token, source: sourceA, clientEventId: 'evt-1' }),
    post({ type: 'chegada', token, source: sourceB, clientEventId: 'evt-2' }),
  ]);
  assert.deepEqual([one.status, two.status], [200, 200]);
  assert.equal([one, two].filter((r) => r.duplicate).length, 1);

  // Reenvio idempotente com clientEventId já processado não gera duplicata nem novo histórico
  const replay = await post({ type: 'chegada', token, source: sourceA, clientEventId: 'evt-1' });
  assert.equal(replay.status, 200);
  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.duplicate, undefined);

  state = await get('/estado');
  assert.equal(state.history.length, 1);

  // Reversão, releitura e conflito 409
  const person = state.people.find((p: { id: number }) => p.id === vip.id);
  assert.equal((await post({ type: 'reverter', id: vip.id, arrival: person.arrival, source: sourceA })).status, 200);
  assert.equal((await post({ type: 'chegada', token, source: sourceA })).status, 200);
  assert.equal((await post({ type: 'reverter', id: vip.id, arrival: person.arrival, source: sourceA })).status, 409);
  assert.equal((await post({ type: 'chegada', token: 'invalido', source: sourceA })).status, 400);

  // Importação de autoridade e edição preservando token
  const imp = await post({
    type: 'importar',
    theme: 'dourado',
    rows: [{ badgeId: '099', sector: 'DOCAS', name: 'Joana Silva', role: 'Diretora de Esportes', vipTier: 'Very Vip', theme: 'dourado' }],
  });
  assert.equal(imp.status, 200);
  const joana = imp.people.find((p: { name: string }) => p.name === 'Joana Silva');
  const joanaQr = PNG.sync.read(Buffer.from(await (await fetch(url + '/arquivo/qr/' + joana.id)).arrayBuffer()));
  const joanaToken = decodeQr(new Uint8ClampedArray(joanaQr.data), joanaQr.width, joanaQr.height)!.data;

  const edited = await post({
    type: 'editar_pessoa',
    id: joana.id,
    name: 'Joana Silva Medeiros',
    role: 'Diretora Geral',
    badgeId: '100',
    theme: 'prata',
  });
  assert.equal(edited.status, 200);
  assert.equal((await post({ type: 'chegada', token: joanaToken, source: sourceA })).status, 200);

  // Exibível PDF exclusivo para Autoridade (400 para Indicado)
  const athlete = state.people.find((p: { category: string }) => p.category !== 'Autoridade');
  assert.equal((await fetch(url + '/arquivo/pdf/' + athlete.id)).status, 400);
  const vipPdf = await fetch(url + '/arquivo/pdf/' + joana.id);
  assert.equal(vipPdf.status, 200);
  assert.ok(vipPdf.headers.get('content-disposition')?.includes('100'));
  const pdfDoc = await PDFDocument.load(await vipPdf.arrayBuffer());
  assert.equal(pdfDoc.getPageCount(), 1);

  // Planilha e ZIP de autoridades (incluindo filtro ?tema=prata)
  const sheet = new Excel.Workbook();
  await sheet.xlsx.load(await (await fetch(url + '/arquivo/planilha?grupo=autoridades')).arrayBuffer());
  assert.equal(sheet.worksheets[0].getImages().length, 3);
  const zip = await JSZip.loadAsync(await (await fetch(url + '/arquivo/lote?grupo=autoridades')).arrayBuffer());
  assert.equal(Object.keys(zip.files).length, 3);
  const zipPrata = await JSZip.loadAsync(await (await fetch(url + '/arquivo/lote?grupo=autoridades&tema=prata')).arrayBuffer());
  assert.equal(Object.keys(zipPrata.files).length, 1);

  // Editar indicado preserva token e valida categoria
  const editAthlete = await post({
    type: 'editar_pessoa',
    id: athlete.id,
    name: 'Atleta Editado',
    team: 'Paratletismo',
    category: 'Atleta masculino PcD',
  });
  assert.equal(editAthlete.status, 200);

  // Relatório XLSX completo (Presenças + Histórico)
  const reportRes = await fetch(url + '/arquivo/relatorio');
  assert.equal(reportRes.status, 200);
  const reportBook = new Excel.Workbook();
  await reportBook.xlsx.load(await reportRes.arrayBuffer());
  assert.deepEqual(
    reportBook.worksheets.map((w) => w.name),
    ['Presenças', 'Histórico']
  );
  assert.ok(reportBook.worksheets[0].rowCount >= 24);
  assert.ok(reportBook.worksheets[1].rowCount >= 4);

  // /tv-estado estritamente sem pessoas ou histórico
  const tv = await get('/tv-estado');
  assert.equal(tv.people, undefined);
  assert.equal(tv.history, undefined);
});

test('DEMO_MODE=0 inicia vazio e MIGRATE_FROM_JSON preserva tokens legados', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pec-srv-prod-'));
  const jsonPath = path.join(dir, 'legacy.json');
  const token = 'PEC26-11112222333344445555666677778888';
  fs.writeFileSync(
    jsonPath,
    JSON.stringify({
      people: [
        { id: 0, name: 'Autoridade Legada', role: 'Secretário', team: 'Cerimonial', category: 'Autoridade', theme: 'dourado', time: 0, token },
      ],
      call: { stage: 'Espera' },
      revision: 3,
      history: [],
    })
  );

  const emptyApp = createAppServer(makeTestConfig(dir, { demo: false, dbPath: path.join(dir, 'empty.sqlite') }));
  const migratedApp = createAppServer(
    makeTestConfig(dir, {
      demo: false,
      dbPath: path.join(dir, 'migrated.sqlite'),
      migrateFromJson: jsonPath,
    })
  );

  const emptyStarted = await emptyApp.start();
  const migratedStarted = await migratedApp.start();

  t.after(async () => {
    await emptyApp.stop();
    await migratedApp.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const emptyState = await (await fetch(emptyStarted.url + '/estado')).json();
  assert.equal(emptyState.people.length, 0);
  assert.equal(emptyState.demo, false);

  const migratedState = await (await fetch(migratedStarted.url + '/estado')).json();
  assert.equal(migratedState.people.length, 1);
  assert.equal(migratedState.revision, 3);

  const scan = await fetch(migratedStarted.url + '/operar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'chegada',
      token,
      source: { station: 'Portaria', operator: 'Ana', device: 'dev-1' },
    }),
  });
  assert.equal(scan.status, 200);
  const scanJson = await scan.json();
  assert.equal(scanJson.confirmed, true);
});
