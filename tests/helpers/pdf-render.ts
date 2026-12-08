import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { chromium } from 'playwright-core';

let hasPdftoppmCache: boolean | null = null;
function hasPdftoppm(): boolean {
  if (hasPdftoppmCache !== null) return hasPdftoppmCache;
  try {
    const res = spawnSync('pdftoppm', ['-v'], { stdio: 'ignore' });
    hasPdftoppmCache = res.status === 0 || res.status === 1;
  } catch {
    hasPdftoppmCache = false;
  }
  return hasPdftoppmCache;
}

export interface RenderedPdfPage {
  png: Buffer;
  text: string;
}

export async function renderPdfPages(
  pdfBuffer: Buffer,
  workDir: string,
  pageNumbers: number[] = [1]
): Promise<RenderedPdfPage[]> {
  const pdfJsDir = path.dirname(require.resolve('pdfjs-dist/package.json'));
  const pdfMjs = fs.readFileSync(path.join(pdfJsDir, 'build', 'pdf.min.mjs'));
  const workerMjs = fs.readFileSync(path.join(pdfJsDir, 'build', 'pdf.worker.min.mjs'));

  const browser = await chromium.launch({
    channel: process.env.TEST_BROWSER || 'msedge',
    headless: true,
  });

  try {
    const page = await browser.newPage();
    await page.route('https://pdf-helper.local/*', async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === '/index.html') {
        await route.fulfill({
          status: 200,
          contentType: 'text/html; charset=utf-8',
          body: '<!doctype html><html><body><canvas id="c"></canvas></body></html>',
        });
        return;
      }
      if (pathname === '/pdf.min.mjs') {
        await route.fulfill({
          status: 200,
          contentType: 'text/javascript; charset=utf-8',
          body: pdfMjs,
        });
        return;
      }
      if (pathname === '/pdf.worker.min.mjs') {
        await route.fulfill({
          status: 200,
          contentType: 'text/javascript; charset=utf-8',
          body: workerMjs,
        });
        return;
      }
      await route.abort();
    });

    await page.goto('https://pdf-helper.local/index.html');
    const results = await page.evaluate(
      async ({ base64Pdf, pages, skipCanvas }) => {
        // @ts-expect-error runtime ESM import inside Playwright page
        const pdfjsLib = await import('/pdf.min.mjs');
        pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

        const bin = atob(base64Pdf);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);

        const doc = await pdfjsLib.getDocument({ data: bytes }).promise;
        const output: Array<{ dataUrl: string; text: string }> = [];
        for (const pageNum of pages) {
          const pdfPage = await doc.getPage(pageNum);
          const content = await pdfPage.getTextContent();
          const text = content.items
            .map((item: { str?: string }) => item.str || '')
            .join(' ');
          let dataUrl = '';
          if (!skipCanvas) {
            const viewport = pdfPage.getViewport({ scale: 3 });
            const canvas = document.getElementById('c') as HTMLCanvasElement;
            canvas.width = Math.round(viewport.width);
            canvas.height = Math.round(viewport.height);
            const ctx = canvas.getContext('2d')!;
            await pdfPage.render({ canvasContext: ctx, viewport }).promise;
            dataUrl = canvas.toDataURL('image/png');
          }
          output.push({ dataUrl, text });
        }
        return output;
      },
      { base64Pdf: pdfBuffer.toString('base64'), pages: pageNumbers, skipCanvas: hasPdftoppm() }
    );

    const out: RenderedPdfPage[] = [];
    for (let i = 0; i < pageNumbers.length; i++) {
      const pageNumber = pageNumbers[i];
      let pngBuf: Buffer;
      if (hasPdftoppm()) {
        const pdfPath = path.join(workDir, `render-${pageNumber}.pdf`);
        const prefix = path.join(workDir, `render-${pageNumber}`);
        if (!fs.existsSync(pdfPath)) fs.writeFileSync(pdfPath, pdfBuffer);
        execFileSync(
          'pdftoppm',
          ['-f', String(pageNumber), '-l', String(pageNumber), '-scale-to', '960', '-singlefile', '-png', pdfPath, prefix],
          { stdio: 'pipe' }
        );
        pngBuf = fs.readFileSync(prefix + '.png');
      } else {
        const base64Png = results[i].dataUrl.replace(/^data:image\/png;base64,/, '');
        pngBuf = Buffer.from(base64Png, 'base64');
      }
      out.push({ png: pngBuf, text: results[i].text });
    }
    return out;
  } finally {
    await browser.close();
  }
}

export async function renderPdfPageToPng(
  pdfBuffer: Buffer,
  workDir: string,
  pageNumber = 1
): Promise<Buffer> {
  const [first] = await renderPdfPages(pdfBuffer, workDir, [pageNumber]);
  return first.png;
}
