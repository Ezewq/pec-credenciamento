import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';
import Excel from 'exceljs';
import { renderPdfPageToPng } from './helpers/pdf-render';

test(
  'fluxo completo: planilha 6 colunas, PDF real, 2 postos, indicados, TV sem nomes e PWA offline reload',
  { timeout: 180000 },
  async (t) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pec-e2e-'));
    const serverEntry = path.resolve(__dirname, '..', 'dist', 'server', 'server', 'index.js');
    assert.equal(
      fs.existsSync(serverEntry),
      true,
      'Execute npm run build antes de rodar npm run test:interface'
    );

    const server = spawn(process.execPath, [serverEntry], {
      cwd: path.resolve(__dirname, '..'),
      env: {
        ...process.env,
        PORT: '0',
        EVENT_DB: path.join(tmp, 'evento.sqlite'),
        DEMO_MODE: '1',
      },
    });

    const base = await new Promise<string>((resolve, reject) => {
      server.stdout.on('data', (chunk) => {
        const match = String(chunk).match(/https?:\/\/localhost:\d+/);
        if (match) resolve(match[0]);
      });
      server.once('exit', (code) =>
        reject(new Error(`Servidor não iniciou (exit ${String(code)})`))
      );
    });

    const browser = await chromium.launch({
      channel: process.env.TEST_BROWSER || 'msedge',
      headless: true,
    });

    const ctxA = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: { width: 360, height: 800 },
    });
    const ctxB = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: { width: 390, height: 800 },
    });
    const ctxCer = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: { width: 1024, height: 800 },
    });
    const ctxTv = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: { width: 1280, height: 720 },
    });

    t.after(async () => {
      await ctxA.close();
      await ctxB.close();
      await ctxCer.close();
      await ctxTv.close();
      await browser.close();
      if (server.exitCode === null && !server.signalCode) {
        const ended = new Promise<void>((res) => server.once('exit', () => res()));
        server.kill();
        await ended;
      }
      fs.rmSync(tmp, { recursive: true, force: true });
    });

    const a = await ctxA.newPage();
    const b = await ctxB.newPage();
    const cer = await ctxCer.newPage();
    const tv = await ctxTv.newPage();

    const errors: string[] = [];
    for (const p of [a, b, cer, tv]) {
      p.on('pageerror', (err) => errors.push(err.message));
    }

    // 1. Importar planilha oficial de 6 colunas para Autoridades (VVIP/VIP)
    await a.goto(`${base}/#credenciais`);
    await a.locator('#heading').waitFor();
    await a.getByRole('button', { name: 'Importar autoridades' }).click();

    const authBook = new Excel.Workbook();
    const authSheet = authBook.addWorksheet('Autoridades');
    authSheet.addRows([
      ['Nº', 'Setor / Vaga autorizada', 'Nome completo', 'Cargo / Função', 'Contato (opcional)', 'Categoria'],
      ['001', 'ESTACION. DOCAS (DOURADA)', 'Elmano de Freitas', 'Governador do Estado do Ceará', '', 'Very Vip'],
      ['', '', '', '', '', ''],
      ['023', 'ESTACION. DOCAS (DOURADA)', 'Rennê Mazza', 'Presidente do Conselho Regional de Educação Física da 5ª Região – Ceará.', '', 'VIP'],
    ]);

    await a.locator('#sheet-file').setInputFiles({
      name: 'autoridades.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from(await authBook.xlsx.writeBuffer()),
    });
    await a.getByRole('button', { name: 'Confirmar lote' }).click();
    await a.locator('#import').waitFor({ state: 'hidden' });

    // Editar nome na galeria preservando o QR
    await a.locator('#search').fill('Rennê');
    const cardRenne = a.locator('article.person-card').filter({ hasText: 'Rennê Mazza' });
    await cardRenne.waitFor();
    await cardRenne.getByRole('button', { name: 'Editar' }).click();
    await a.locator('#edit-authority input[name="name"]').fill('Rennê Mazza Editado');
    await a.getByRole('button', { name: 'Salvar alterações' }).click();
    await a.locator('#edit-authority').waitFor({ state: 'hidden' });

    const editedCard = a.locator('article.person-card').filter({ hasText: 'Rennê Mazza Editado' });
    const pdfHref = await editedCard.getByRole('link', { name: 'PDF', exact: true }).getAttribute('href');
    assert.ok(pdfHref);
    const pdfBuffer = Buffer.from(await (await a.request.get(base + pdfHref)).body());
    const renderedPng = await renderPdfPageToPng(pdfBuffer, tmp, 1);
    const pngPath = path.join(tmp, 'convite-renne.png');
    fs.writeFileSync(pngPath, renderedPng);

    // 2. Cerimonial aberto + Leitura em 2 postos (câmera simulada + imagem) + reversão
    await cer.goto(`${base}/#cerimonial`);
    await cer.locator('#alerts').waitFor();

    const setupScanner = async (page: typeof a, station: string) => {
      await page.goto(`${base}/#recepcao`);
      await page.getByRole('button', { name: 'Ler QR Code', exact: true }).click();
      await page.locator('#station input[name="station"]').fill(station);
      await page.locator('#station input[name="operator"]').fill(`${station} operador`);
      await page.getByRole('button', { name: 'Salvar posto' }).click();
      await page.locator('#scanner[open]').waitFor();
    };

    await a.evaluate((src) => {
      navigator.mediaDevices.getUserMedia = async () => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        const stream = canvas.captureStream(10);
        const timer = setInterval(() => ctx.drawImage(img, 0, 0), 100);
        stream.getVideoTracks()[0].addEventListener('ended', () => clearInterval(timer));
        return stream;
      };
    }, 'data:image/png;base64,' + renderedPng.toString('base64'));

    await setupScanner(a, 'Recepção 1');
    await a.locator('#read-status').filter({ hasText: 'Presença confirmada' }).waitFor();

    await cer.locator('#arrival[open]').waitFor();
    assert.match(
      await cer.locator('#arrival-names').innerText(),
      /Rennê Mazza Editado[\s\S]*Conselho Regional/
    );
    await cer.locator('#dismiss').click();

    await setupScanner(b, 'Recepção 2');
    await b.locator('#scan-file').setInputFiles(pngPath);
    await b.locator('#read-status').filter({ hasText: 'Já credenciado' }).waitFor();

    // Reversão na Recepção 1 e releitura na Recepção 2
    await a.locator('[data-close="scanner"]').click();
    await a.locator('[data-group="autoridades"]').click();
    await a.locator('#search').fill('Rennê');
    a.once('dialog', (d) => d.accept());
    await a
      .locator('article.person-card')
      .filter({ hasText: 'Rennê Mazza Editado' })
      .getByRole('button', { name: 'Voltar para não presente' })
      .click();
    await a.getByRole('button', { name: /Rennê Mazza Editado.*Credenciar/ }).waitFor();

    await b.locator('#scan-file').setInputFiles(pngPath);
    await b.locator('#read-status').filter({ hasText: 'Presença confirmada' }).waitFor();
    await cer.locator('#arrival[open]').waitFor();
    await cer.locator('#dismiss').click();

    const stateAfterRenne = await (await a.request.get(`${base}/estado`)).json();
    assert.deepEqual(
      stateAfterRenne.history.map((h: { type: string }) => h.type),
      ['chegada', 'reverter', 'chegada']
    );
    assert.deepEqual(
      stateAfterRenne.history.map((h: { source: { station: string } }) => h.source.station),
      ['Recepção 1', 'Recepção 1', 'Recepção 2']
    );

    // 3. Importação separada de Indicados (sem exibível VVIP/VIP, sem alerta no Cerimonial, TV sem nomes)
    await b.locator('[data-close="scanner"]').click();
    await b.goto(`${base}/#credenciais`);
    await b.getByRole('button', { name: 'Importar indicados' }).click();
    const nomBook = new Excel.Workbook();
    const nomSheet = nomBook.addWorksheet('Indicados');
    nomSheet.addRows([
      ['Nome', 'Federação', 'Categoria'],
      ['Mariana Costa', 'Vôlei', 'Atleta feminino PcD'],
    ]);
    await b.locator('#nominee-sheet-file').setInputFiles({
      name: 'indicados.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from(await nomBook.xlsx.writeBuffer()),
    });
    await b.getByRole('button', { name: 'Confirmar indicados' }).click();
    await b.locator('#import-nominees').waitFor({ state: 'hidden' });

    await b.locator('[data-group="indicados"]').click();
    await b.locator('#search').fill('Mariana');
    const marianaCard = b.locator('article.person-card').filter({ hasText: 'Mariana Costa' });
    await marianaCard.waitFor();
    assert.equal(await marianaCard.getByRole('link', { name: 'PDF', exact: true }).count(), 0);

    // Credenciar indicado não dispara modal no Cerimonial
    await a.locator('[data-group="indicados"]').click();
    await a.locator('#search').fill('Mariana');
    await a.getByRole('button', { name: /Mariana Costa.*Credenciar/ }).click();
    await cer.waitForFunction(
      () => document.body.innerText.includes('Mariana Costa')
    );
    assert.equal(
      await cer.locator('#arrival').evaluate((el: HTMLDialogElement) => el.open),
      false
    );

    // Controle chama equipe na TV sem expor nomes
    await b.goto(`${base}/#controle`);
    await tv.goto(`${base}/#tv`);
    await b.locator('[data-team="Vôlei"]').click();
    await b.locator('[data-callcategory="Atleta feminino PcD"]').click();
    await b.getByRole('button', { name: 'Chamar ao palco' }).click();
    await tv.locator('#tv h2').filter({ hasText: 'Federação de Vôlei' }).waitFor();
    const tvText = await tv.locator('#tv').innerText();
    assert.equal(tvText.includes('Mariana Costa'), false);

    // 4. PWA Offline Reload + Fila Persistente + Alerta atrasado no Cerimonial
    await a.goto(`${base}/#recepcao`);
    await a.waitForFunction(async () => {
      if (!('serviceWorker' in navigator)) return false;
      await navigator.serviceWorker.ready;
      return Boolean(navigator.serviceWorker.controller);
    });

    await ctxA.setOffline(true);
    await a.reload();
    await a.locator('#heading').waitFor();
    await a.locator('#connection').filter({ hasText: 'Modo offline' }).waitFor();

    await a.locator('[data-group="autoridades"]').click();
    await a.locator('#search').fill('Elmano');
    await a.getByRole('button', { name: /Elmano de Freitas.*Credenciar/ }).click();

    const queuedCard = a.locator('article.person-card.queued-local').filter({
      hasText: 'Elmano de Freitas',
    });
    await queuedCard.waitFor();
    assert.match(await queuedCard.innerText(), /Salvo no aparelho · aguardando base/);

    // Reconectar e validar sincronização automática + alerta atrasado no Cerimonial
    await ctxA.setOffline(false);
    await a
      .locator('article.person-card')
      .filter({ hasText: 'Elmano de Freitas' })
      .filter({ hasText: '✓ Presente' })
      .waitFor({ timeout: 15000 });

    await cer.locator('#arrival[open]').waitFor({ timeout: 15000 });
    const arrivalText = await cer.locator('#arrival-names').innerText();
    assert.match(arrivalText, /Elmano de Freitas[\s\S]*Lido offline às/);

    const finalState = await (await a.request.get(`${base}/estado`)).json();
    const elmanoEvent = finalState.history.find(
      (h: { id: number; type: string }) =>
        h.type === 'chegada' &&
        finalState.people.find((p: { id: number }) => p.id === h.id)?.name ===
          'Elmano de Freitas'
    );
    assert.ok(elmanoEvent?.queuedAt, 'queuedAt deve estar persistido no histórico');

    // Zero overflow horizontal em 360px e zero erros de página
    assert.equal(
      await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true
    );
    assert.deepEqual(errors, []);
  }
);
