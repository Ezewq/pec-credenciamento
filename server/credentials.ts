import fs from 'node:fs';
import path from 'node:path';
import QR from 'qrcode';
import Excel from 'exceljs';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { AUTHORITY_CATEGORY, formatBadgeId, type InvitationTheme } from '../shared/domain';
import type { AuditEventDTO } from '../shared/contracts';
import { resolveProjectRoot } from './config';

export interface CredentialPerson {
  id: number;
  badgeId?: string | null;
  sector?: string | null;
  vipTier?: string | null;
  name: string;
  role?: string;
  team?: string;
  category: string;
  theme?: InvitationTheme;
  time?: number;
  origin?: {
    station: string;
    operator: string;
  };
  token: string;
}

const PAGE_W = 327;
const PAGE_H = 580;
const QR_PNG_OPTIONS = { width: 480, margin: 4, errorCorrectionLevel: 'M' as const };

function readAsset(name: string): Buffer {
  const root = resolveProjectRoot(__dirname);
  const candidates = [
    path.join(root, 'assets', name),
    path.join(process.cwd(), 'assets', name),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return fs.readFileSync(candidate);
    }
  }
  throw new Error(`Asset não encontrado: ${name}`);
}

function safePdfText(text: string, font: PDFFont): string {
  const normalized = text.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"');
  return Array.from(normalized, (ch) => {
    try {
      font.encodeText(ch);
      return ch;
    } catch {
      return ch === '—' || ch === '–' ? '-' : ' ';
    }
  }).join('');
}

function wrapLines(text: string, font: PDFFont, maxWidth: number, size: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [''];
  for (const word of words) {
    const last = lines.length - 1;
    const candidate = lines[last] ? `${lines[last]} ${word}` : word;
    if (lines[last] && font.widthOfTextAtSize(candidate, size) > maxWidth) {
      lines.push(word);
    } else {
      lines[last] = candidate;
    }
  }
  return lines;
}

function fitTextBlock(
  text: string,
  font: PDFFont,
  maxWidth: number,
  maxSize: number,
  minSize: number,
  maxLines: number
): { size: number; lines: string[] } {
  const safe = safePdfText(text, font);
  let size = maxSize;
  let lines = wrapLines(safe, font, maxWidth, size);
  while (size > minSize) {
    lines = wrapLines(safe, font, maxWidth, size);
    if (
      lines.length <= maxLines &&
      lines.every((line) => font.widthOfTextAtSize(line, size) <= maxWidth)
    ) {
      break;
    }
    size -= 0.5;
  }
  return { size, lines: wrapLines(safe, font, maxWidth, size) };
}

function drawCenteredLines(
  page: PDFPage,
  lines: string[],
  font: PDFFont,
  size: number,
  topFromPageTop: number,
  lineHeightRatio: number,
  color = rgb(0.08, 0.09, 0.12)
): void {
  const lineHeight = size * lineHeightRatio;
  lines.forEach((line, index) => {
    const textWidth = font.widthOfTextAtSize(line, size);
    const baselineFromTop = topFromPageTop + size * 0.78 + index * lineHeight;
    page.drawText(line, {
      font,
      size,
      x: (PAGE_W - textWidth) / 2,
      y: PAGE_H - baselineFromTop,
      color,
    });
  });
}

function drawRoleAndName(
  page: PDFPage,
  roleText: string,
  nameText: string,
  regular: PDFFont,
  bold: PDFFont,
  theme: InvitationTheme
): void {
  // Espaço útil entre a faixa "CREDENCIAL VIP" (258.7 dourado / 271.4 prata) e a caixa do evento (343.4)
  const zoneTop = theme === 'prata' ? 275 : 265;
  const zoneBottom = 339;
  const maxBlockHeight = zoneBottom - zoneTop - 4;
  const roleLineRatio = 1.15;
  const nameLineRatio = 1.12;

  let roleScale = 1.0;
  let roleFit = fitTextBlock(roleText, regular, 284, 11.5, 7.5, 3);
  let nameFit = fitTextBlock(nameText, bold, 286, 20, 11, 2);
  let gap = 7;

  for (let step = 0; step < 12; step++) {
    roleFit = fitTextBlock(
      roleText,
      regular,
      284,
      Math.max(7.5, 11.5 * roleScale),
      7.0,
      3
    );
    nameFit = fitTextBlock(
      nameText,
      bold,
      286,
      Math.max(11, 20 * roleScale),
      10.5,
      2
    );
    gap = roleFit.lines.length >= 3 || nameFit.lines.length >= 2 ? 5.5 : 7.5;
    const roleH = roleFit.lines.length * roleFit.size * roleLineRatio;
    const nameH = nameFit.lines.length * nameFit.size * nameLineRatio;
    if (roleH + gap + nameH <= maxBlockHeight) {
      break;
    }
    roleScale -= 0.06;
  }

  const roleHeight = roleFit.lines.length * roleFit.size * roleLineRatio;
  const nameHeight = nameFit.lines.length * nameFit.size * nameLineRatio;
  const totalHeight = roleHeight + gap + nameHeight;
  const startTop = (zoneTop + zoneBottom) / 2 - totalHeight / 2;

  drawCenteredLines(
    page,
    roleFit.lines,
    regular,
    roleFit.size,
    startTop,
    roleLineRatio,
    rgb(0.14, 0.16, 0.2)
  );
  drawCenteredLines(
    page,
    nameFit.lines,
    bold,
    nameFit.size,
    startTop + roleHeight + gap,
    nameLineRatio,
    rgb(0.06, 0.08, 0.12)
  );
}

export async function qrPng(person: CredentialPerson): Promise<Buffer> {
  return QR.toBuffer(person.token, QR_PNG_OPTIONS);
}

export async function pdfFor(people: CredentialPerson[]): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const backgrounds: Partial<Record<InvitationTheme, Awaited<ReturnType<typeof pdf.embedJpg>>>> =
    {};

  for (const person of people) {
    const theme: InvitationTheme = person.theme === 'prata' ? 'prata' : 'dourado';
    if (!backgrounds[theme]) {
      backgrounds[theme] = await pdf.embedJpg(readAsset(`${theme}.jpg`));
    }
    const page = pdf.addPage([PAGE_W, PAGE_H]);
    page.drawImage(backgrounds[theme]!, { x: 0, y: 0, width: PAGE_W, height: PAGE_H });

    drawRoleAndName(page, person.role || person.category, person.name, regular, bold, theme);

    // Pílula inferior do ID: y=540.9..563.8 (centro 552.5pt), largura interna ~69pt
    if (theme === 'prata') {
      // Cobre apenas o pequeno artefato '||' no centro da pílula prata no mesmo tom prateado
      page.drawRectangle({
        x: 147,
        y: PAGE_H - 562.5,
        width: 33,
        height: 17,
        color: rgb(0.812, 0.816, 0.831),
      });
    }
    const idText = `ID ${formatBadgeId(person.badgeId, person.id)}`;
    const idFit = fitTextBlock(idText, bold, 58, 10.5, 7, 1);
    const idWidth = bold.widthOfTextAtSize(idFit.lines[0], idFit.size);
    page.drawText(idFit.lines[0], {
      font: bold,
      size: idFit.size,
      x: (PAGE_W - idWidth) / 2,
      y: PAGE_H - 552.5 - idFit.size * 0.34,
      color: rgb(0.08, 0.1, 0.16),
    });

    // QR Code centralizado entre a caixa do evento (y=425) e "Uso pessoal..." (y=529)
    const matrix = QR.create(person.token, { errorCorrectionLevel: 'M' }).modules;
    const qrSize = 88;
    const step = qrSize / (matrix.size + 8);
    const left = (PAGE_W - qrSize) / 2;
    const bottom = PAGE_H - 521;
    page.drawRectangle({
      x: left,
      y: bottom,
      width: qrSize,
      height: qrSize,
      color: rgb(1, 1, 1),
    });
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
  }

  return Buffer.from(await pdf.save());
}

export async function spreadsheet(
  people: CredentialPerson[],
  origin?: string
): Promise<Buffer> {
  const workbook = new Excel.Workbook();
  const sheet = workbook.addWorksheet('Credenciais');
  sheet.columns = [
    { header: 'Nome', width: 34 },
    { header: 'Cargo ou categoria', width: 40 },
    { header: 'ID', width: 12 },
    { header: 'QR Code', width: 25 },
    { header: 'Convite na rede local', width: 27 },
  ];
  sheet.getRow(1).font = { bold: true };

  for (const person of people) {
    const idLabel = formatBadgeId(person.badgeId, person.id);
    const row = sheet.addRow([person.name, person.role || person.category, idLabel]);
    row.height = 108;
    if (origin && person.category === 'Autoridade') {
      row.getCell(5).value = {
        text: 'Abrir convite',
        hyperlink: `${origin}/arquivo/pdf/${person.id}?ver`,
      };
    }
    const imageId = workbook.addImage({
      buffer: (await qrPng(person)) as unknown as Excel.Buffer,
      extension: 'png',
    });
    sheet.addImage(imageId, {
      tl: { col: 3, row: row.number - 1 },
      ext: { width: 140, height: 140 },
      editAs: 'oneCell',
    });
  }

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export async function zipFor(people: CredentialPerson[]): Promise<Buffer> {
  const zip = new JSZip();
  for (const person of people) {
    const idLabel = formatBadgeId(person.badgeId, person.id);
    const cleanName = person.name.replace(/[^\p{L}\p{N} -]/gu, '').slice(0, 70);
    zip.file(`${idLabel} - ${cleanName}.pdf`, await pdfFor([person]));
  }
  return zip.generateAsync({ type: 'nodebuffer' });
}

function formatDateTimePtBr(ts: number): string {
  return new Date(ts).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza' });
}

export async function presenceReport(
  people: CredentialPerson[],
  history: AuditEventDTO[]
): Promise<Buffer> {
  const workbook = new Excel.Workbook();

  const sheet = workbook.addWorksheet('Presenças');
  sheet.columns = [
    { header: 'ID', width: 10 },
    { header: 'Grupo', width: 14 },
    { header: 'Nome', width: 34 },
    { header: 'Cargo / Federação', width: 40 },
    { header: 'Categoria', width: 24 },
    { header: 'Modelo', width: 14 },
    { header: 'Setor', width: 26 },
    { header: 'Status', width: 16 },
    { header: 'Chegada', width: 22 },
    { header: 'Posto', width: 20 },
    { header: 'Operador', width: 20 },
  ];
  sheet.getRow(1).font = { bold: true };

  for (const p of people) {
    const isAuth = p.category === AUTHORITY_CATEGORY;
    const present = Number(p.time || 0) > 0;
    sheet.addRow([
      formatBadgeId(p.badgeId, p.id),
      isAuth ? 'Autoridade' : 'Indicado',
      p.name,
      isAuth ? p.role || '' : p.team || '',
      p.category,
      isAuth ? (p.theme === 'prata' ? 'Prata VIP' : 'Dourado VVIP') : '-',
      p.sector || '',
      present ? 'Presente' : 'Aguardando',
      present ? formatDateTimePtBr(Number(p.time)) : '',
      p.origin?.station || '',
      p.origin?.operator || '',
    ]);
  }

  const auditSheet = workbook.addWorksheet('Histórico');
  auditSheet.columns = [
    { header: 'Horário', width: 22 },
    { header: 'Lido offline', width: 22 },
    { header: 'Nome', width: 32 },
    { header: 'Operação', width: 14 },
    { header: 'Método', width: 12 },
    { header: 'Posto', width: 20 },
    { header: 'Operador', width: 20 },
    { header: 'Dispositivo', width: 28 },
  ];
  auditSheet.getRow(1).font = { bold: true };

  const byId = new Map(people.map((p) => [p.id, p]));
  for (const h of history) {
    const p = byId.get(h.id);
    auditSheet.addRow([
      formatDateTimePtBr(h.time),
      h.queuedAt ? formatDateTimePtBr(h.queuedAt) : '',
      p?.name || `ID ${h.id}`,
      h.type === 'reverter' ? 'Reversão' : 'Chegada',
      h.method,
      h.source.station,
      h.source.operator,
      h.source.device,
    ]);
  }

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export function filterPeopleByTheme<T extends { category: string; theme?: InvitationTheme }>(
  people: T[],
  group: 'autoridades' | 'indicados' | 'todos',
  themeParam: string | null
): T[] {
  if (group === 'autoridades' && (themeParam === 'dourado' || themeParam === 'prata')) {
    return people.filter((p) => p.theme === themeParam);
  }
  return people;
}
