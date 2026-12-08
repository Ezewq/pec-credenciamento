import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import JSZip from 'jszip';
import { PNG } from 'pngjs';
import decodeQr from 'jsqr';
import { pdfFor, zipFor, spreadsheet, type CredentialPerson } from '../server/credentials';
import { renderPdfPages } from './helpers/pdf-render';

test('gera exibíveis VVIP/VIP formatados com ID oficial, acentos intactos e QR legível', { timeout: 60000 }, async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pec-cred-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const people: CredentialPerson[] = [
    {
      id: 0,
      badgeId: '001',
      name: 'Elmano de Freitas',
      role: 'Governador do Estado do Ceará',
      category: 'Autoridade',
      theme: 'dourado',
      token: 'PEC26-00000000000000000000000000000001',
    },
    {
      id: 11,
      badgeId: '012',
      name: 'Dr. Wander Almeida Timbó',
      role: 'Promotor de Justiça e Coordenador do Núcleo do Desporto e Defesa do Torcedor do Ministério Público do Ceará.',
      category: 'Autoridade',
      theme: 'dourado',
      token: 'PEC26-00000000000000000000000000000012',
    },
    {
      id: 21,
      badgeId: '022',
      name: 'Mauro Carmélio Santos Costa Júnior',
      role: 'Presidente da Federação Cearense de Futebol.',
      category: 'Autoridade',
      theme: 'dourado',
      token: 'PEC26-00000000000000000000000000000022',
    },
    {
      id: 22,
      badgeId: '023',
      name: 'Rennê Mazza',
      role: 'Presidente do Conselho Regional de Educação Física da 5ª Região – Ceará.',
      category: 'Autoridade',
      theme: 'prata',
      token: 'PEC26-00000000000000000000000000000023',
    },
  ];

  const pdfBytes = await pdfFor(people);
  const doc = await PDFDocument.load(pdfBytes);
  assert.equal(doc.getPageCount(), 4);

  const rendered = await renderPdfPages(pdfBytes, tmp, [1, 2, 3, 4]);
  for (let i = 0; i < people.length; i++) {
    const { png: pngBuf, text } = rendered[i];
    assert.equal(text.includes('?'), false, `Caractere '?' detectado na página ${i + 1}: ${text}`);
    assert.equal(text.includes(`ID ${people[i].badgeId}`), true, `ID esperado na página ${i + 1}: ${text}`);

    const png = PNG.sync.read(pngBuf);
    const decoded = decodeQr(new Uint8ClampedArray(png.data), png.width, png.height);
    assert.ok(decoded, `QR não decodificado na página ${i + 1}`);
    assert.equal(decoded.data, people[i].token);
  }
  assert.equal(rendered[3].text.includes('5ª Região – Ceará.'), true);

  // Valida nomes dos arquivos no ZIP com badgeId oficial
  const zipBuf = await zipFor(people);
  const zip = await JSZip.loadAsync(zipBuf);
  const files = Object.keys(zip.files).sort();
  assert.equal(files.includes('001 - Elmano de Freitas.pdf'), true);
  assert.equal(files.includes('012 - Dr Wander Almeida Timbó.pdf'), true);
  assert.equal(files.includes('023 - Rennê Mazza.pdf'), true);

  // Valida planilha com QR incorporado
  const xlsxBuf = await spreadsheet(people, 'http://localhost:8765');
  assert.ok(xlsxBuf.length > 1000);
});
