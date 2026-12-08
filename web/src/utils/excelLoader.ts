export interface ExcelWorksheetLike {
  name: string;
  getRow(index: number): {
    eachCell(cb: (cell: { text?: string; value?: unknown }, col: number) => void): void;
  };
  eachRow(cb: (row: { getCell(col: number): { text?: string; value?: unknown } }, rowNumber: number) => void): void;
}

export interface ExcelWorkbookLike {
  worksheets: ExcelWorksheetLike[];
  xlsx: {
    load(buffer: ArrayBuffer): Promise<void>;
  };
}

interface ExcelJSGlobal {
  Workbook: new () => ExcelWorkbookLike;
}

let excelLoadPromise: Promise<ExcelJSGlobal> | null = null;

export function loadExcelJs(): Promise<ExcelJSGlobal> {
  const existing = (window as unknown as { ExcelJS?: ExcelJSGlobal }).ExcelJS;
  if (existing) return Promise.resolve(existing);

  if (!excelLoadPromise) {
    excelLoadPromise = new Promise<ExcelJSGlobal>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/excel.js';
      script.onload = () => {
        const loaded = (window as unknown as { ExcelJS?: ExcelJSGlobal }).ExcelJS;
        if (loaded) resolve(loaded);
        else reject(new Error('Falha ao inicializar leitor de planilhas.'));
      };
      script.onerror = () => {
        excelLoadPromise = null;
        reject(new Error('Falha ao carregar o recurso local de planilhas.'));
      };
      document.head.append(script);
    });
  }
  return excelLoadPromise;
}

function cellToString(cell: { text?: string; value?: unknown }): string {
  if (typeof cell.text === 'string' && cell.text.trim()) {
    return cell.text.trim();
  }
  const v = cell.value;
  if (v == null) return '';
  if (typeof v === 'string' || typeof v === 'number') return String(v).trim();
  if (typeof v === 'object' && 'text' in v && typeof (v as { text?: unknown }).text === 'string') {
    return ((v as { text: string }).text || '').trim();
  }
  return String(v).trim();
}

export async function readWorkbookTable(
  file: File,
  preferredSheetNames: string[]
): Promise<{ headerRow: string[]; dataRows: string[][] }> {
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Use uma planilha de até 5 MB.');
  }
  const ExcelJS = await loadExcelJs();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());

  const normalizedTargets = preferredSheetNames.map((n) => n.toLowerCase());
  const sheet =
    workbook.worksheets.find((s) =>
      normalizedTargets.includes(s.name.trim().toLowerCase())
    ) || workbook.worksheets[0];

  if (!sheet) {
    throw new Error('Planilha vazia.');
  }

  let maxCol = 0;
  const headerRow: string[] = [];
  sheet.getRow(1).eachCell((cell, col) => {
    maxCol = Math.max(maxCol, col);
    headerRow[col - 1] = cellToString(cell);
  });

  const dataRows: string[][] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const cols: string[] = [];
    for (let c = 1; c <= maxCol; c++) {
      cols.push(cellToString(row.getCell(c)));
    }
    dataRows.push(cols);
  });

  return { headerRow, dataRows };
}
