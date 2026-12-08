import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import QR from 'qrcode';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { PNG } from 'pngjs';
import decodeQr from 'jsqr';
import { migrateLegacyJsonToSqlite } from '../server/db/migrate-json';
import { SqliteEventRepository } from '../server/db/repository';
import { renderPdfPageToPng } from './helpers/pdf-render';

/**
 * Embute o formato exato de geração de PDF da versão legada (`credenciais.cjs`)
 * como fixture permanente de regressão, garantindo validação após remoção do arquivo antigo.
 */
async function generateLegacyV1Pdf(
  person: { id: number; name: string; role: string; theme: string; token: string },
  assetsDir: string
): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const theme = person.theme === 'prata' ? 'prata' : 'dourado';
  const bg = await pdf.embedJpg(fs.readFileSync(path.join(assetsDir, theme + '.jpg')));
  const page = pdf.addPage([327, 580]);
  page.drawImage(bg, { x: 0, y: 0, width: 327, height: 580 });

  const drawCentered = (text: string, font: typeof bold, centerY: number, size: number) => {
    page.drawText(text, {
      font,
      size,
      x: (327 - font.widthOfTextAtSize(text, size)) / 2,
      y: 580 - centerY - size * 0.34,
    });
  };
  drawCentered(person.role, regular, 282, 12);
  drawCentered(person.name, bold, 315, 21);
  drawCentered('ID ' + String(person.id + 1).padStart(3, '0'), bold, 553, 9);

  const matrix = QR.create(person.token, { errorCorrectionLevel: 'M' }).modules;
  const size = 88;
  const step = size / (matrix.size + 8);
  const left = (327 - size) / 2;
  const bottom = 580 - 519;
  page.drawRectangle({ x: left, y: bottom, width: size, height: size, color: rgb(1, 1, 1) });
  for (let y = 0; y < matrix.size; y++) {
    for (let x = 0; x < matrix.size; x++) {
      if (matrix.get(y, x)) {
        page.drawRectangle({
          x: left + (4 + x) * step,
          y: bottom + (matrix.size + 3 - y) * step,
          width: step + 0.025,
          height: step + 0.025,
          color: rgb(0, 0, 0),
        });
      }
    }
  }
  return Buffer.from(await pdf.save());
}

test('PDF emitido pela versão anterior registra exatamente uma presença após migração para SQLite', { timeout: 60000 }, async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pec-legacy-pdf-'));
  let repo: SqliteEventRepository | null = null;
  t.after(() => {
    repo?.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const legacyToken = 'PEC26-c54c878f10f45a8a7713477d4b96ce81';
  const legacyPerson = {
    id: 20,
    name: 'Rosa Tavares',
    role: 'Secretária de Esporte',
    team: 'Cerimonial',
    category: 'Autoridade',
    theme: 'dourado',
    time: 0,
    token: legacyToken,
  };

  const legacyPdf = await generateLegacyV1Pdf(
    legacyPerson,
    path.resolve(__dirname, '..', 'assets')
  );

  const jsonPath = path.join(tmp, 'presencas-demo.json');
  fs.writeFileSync(
    jsonPath,
    JSON.stringify({ people: [legacyPerson], call: { stage: 'Espera' }, revision: 5, history: [] })
  );

  const dbPath = path.join(tmp, 'evento.sqlite');
  migrateLegacyJsonToSqlite(jsonPath, dbPath);

  repo = new SqliteEventRepository(dbPath, { demo: false });

  const pngBuf = await renderPdfPageToPng(legacyPdf, tmp, 1);
  const png = PNG.sync.read(pngBuf);
  const decoded = decodeQr(new Uint8ClampedArray(png.data), png.width, png.height);
  assert.ok(decoded, 'QR do PDF legado não foi decodificado');
  assert.equal(decoded.data, legacyToken);

  const source = { device: 'dev-1', station: 'Recepção 1', operator: 'Maria' };
  const firstScan = repo.operate({ type: 'chegada', token: decoded.data, source });
  assert.equal(firstScan.confirmed, true);
  assert.equal(firstScan.duplicate, undefined);
  assert.equal(firstScan.history.length, 1);

  const secondScan = repo.operate({
    type: 'chegada',
    token: decoded.data,
    source: { ...source, station: 'Recepção 2', device: 'dev-2' },
  });
  assert.equal(secondScan.duplicate, true);
  assert.match(secondScan.message, /^Já credenciado · Rosa Tavares/);
  assert.equal(secondScan.history.length, 1);
});
