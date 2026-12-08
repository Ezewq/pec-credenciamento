import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import {
  AUTHORITY_CATEGORY,
  MAX_NAME_LENGTH,
  MAX_ROLE_LENGTH,
  formatBadgeId,
  isValidText,
  type InvitationTheme,
} from '../shared/domain';
import type { HealthDTO, OperateAction, SampleRequest } from '../shared/contracts';
import { loadConfig, type ServerConfig } from './config';
import {
  filterPeopleByTheme,
  pdfFor,
  presenceReport,
  qrPng,
  spreadsheet,
  zipFor,
} from './credentials';
import { migrateLegacyJsonToSqlite } from './db/migrate-json';
import { HttpError, SqliteEventRepository } from './db/repository';
import { startSupabaseSync } from './sync/supabase-sync';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.ico': 'image/x-icon',
};

function sendJson(res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

function sendStaticFile(res: ServerResponse, filePath: string, noCache = false): void {
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': noCache ? 'no-cache' : 'public, max-age=300',
  });
  res.end(fs.readFileSync(filePath));
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  let total = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 1_000_000) {
      throw new HttpError('Lote muito grande.', 413);
    }
    chunks.push(buf);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export interface AppServer {
  server: http.Server | https.Server;
  repo: SqliteEventRepository;
  start(): Promise<{ url: string; port: number }>;
  stop(): Promise<void>;
}

export function createAppServer(config: ServerConfig = loadConfig()): AppServer {
  const dbExisted = fs.existsSync(config.dbPath);

  if (config.migrateFromJson) {
    if (!dbExisted) {
      const summary = migrateLegacyJsonToSqlite(config.migrateFromJson, config.dbPath);
      console.log('Base migrada com sucesso:', JSON.stringify(summary));
    }
  } else if (!dbExisted) {
    const legacyDefault = path.join(config.rootDir, 'presencas-demo.json');
    if (fs.existsSync(legacyDefault)) {
      console.log(
        `[aviso] presencas-demo.json detectado. Para preservar tokens antigos ao criar ${path.basename(
          config.dbPath
        )}, execute: npm run migrate:json`
      );
    }
  }

  const repo = new SqliteEventRepository(config.dbPath, { demo: config.demo });
  const syncController =
    process.env.DISABLE_CLOUD_SYNC === '1' ? null : startSupabaseSync(repo);
  const webDistDir = path.join(config.rootDir, 'dist', 'web');
  const assetsDir = path.join(config.rootDir, 'assets');
  const excelBundlePath = require.resolve('exceljs/dist/exceljs.min.js');

  const staticShortcuts: Record<string, string> = {
    '/anton.ttf': path.join(assetsDir, 'anton.ttf'),
    '/premio.png': path.join(assetsDir, 'premio.png'),
    '/cigesp.png': path.join(assetsDir, 'cigesp.png'),
    '/excel.js': excelBundlePath,
  };

  async function handleFileDownload(res: ServerResponse, url: URL): Promise<void> {
    const parts = url.pathname.split('/');
    const kind = parts[2];
    const rawId = parts[3];
    const groupParam = url.searchParams.get('grupo');
    const group: 'autoridades' | 'indicados' | 'todos' =
      groupParam === 'indicados'
        ? 'indicados'
        : groupParam === 'todos'
          ? 'todos'
          : 'autoridades';

    const numericId = rawId !== undefined ? Number(rawId) : undefined;
    if (rawId !== undefined && (!Number.isInteger(numericId) || numericId! < 0)) {
      throw new HttpError('Identificador inválido.', 400);
    }

    const types = {
      qr: ['image/png', 'png'],
      pdf: ['application/pdf', 'pdf'],
      planilha: [
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'xlsx',
      ],
      lote: ['application/zip', 'zip'],
      relatorio: [
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'xlsx',
      ],
    } as const;

    if (!kind || !(kind in types)) {
      throw new HttpError('Arquivo desconhecido.', 404);
    }

    const typedKind = kind as keyof typeof types;
    const [mime, ext] = types[typedKind];

    if (typedKind === 'relatorio') {
      const allPeople = repo.getPeopleForExport('todos');
      const snap = repo.snapshot();
      const buffer = await presenceReport(allPeople, snap.history);
      res.writeHead(200, {
        'Content-Type': mime,
        'Cache-Control': 'no-store',
        'Content-Disposition': 'attachment; filename="relatorio-presencas.xlsx"',
      });
      res.end(buffer);
      return;
    }

    const themeParam = url.searchParams.get('tema');
    const basePeople = repo.getPeopleForExport(group, numericId);
    const people =
      rawId === undefined && (typedKind === 'lote' || typedKind === 'planilha')
        ? filterPeopleByTheme(basePeople, group, themeParam)
        : basePeople;
    if (people.length === 0) {
      throw new HttpError('Nenhuma credencial disponível.', 404);
    }

    let buffer: Buffer;

    switch (typedKind) {
      case 'qr':
        if (rawId === undefined) throw new HttpError('Selecione uma pessoa.', 400);
        buffer = await qrPng(people[0]);
        break;
      case 'pdf': {
        const authorities = people.filter((p) => p.category === AUTHORITY_CATEGORY);
        if (authorities.length === 0 || (rawId !== undefined && people[0].category !== AUTHORITY_CATEGORY)) {
          throw new HttpError('Exibíveis em PDF são exclusivos para autoridades (VVIP/VIP).', 400);
        }
        buffer = await pdfFor(authorities);
        break;
      }
      case 'planilha':
        buffer = await spreadsheet(people, url.origin);
        break;
      case 'lote': {
        const authorities = people.filter((p) => p.category === AUTHORITY_CATEGORY);
        if (authorities.length === 0) {
          throw new HttpError('O lote de convites em PDF é exclusivo para autoridades (VVIP/VIP).', 400);
        }
        buffer = await zipFor(authorities);
        break;
      }
    }

    const disposition = url.searchParams.has('ver') ? 'inline' : 'attachment';
    const fileLabel =
      rawId !== undefined
        ? formatBadgeId(people[0].badgeId, people[0].id)
        : themeParam === 'dourado' || themeParam === 'prata'
          ? `${group}-${themeParam}`
          : group;

    res.writeHead(200, {
      'Content-Type': mime,
      'Cache-Control': 'no-store',
      'Content-Disposition': `${disposition}; filename="credencial-${fileLabel}.${ext}"`,
    });
    res.end(buffer);
  }

  async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const host = req.headers.host || `${config.eventHost}:${config.port}`;
      const encrypted = Boolean((req.socket as { encrypted?: boolean }).encrypted);
      const origin = `${encrypted ? 'https' : 'http'}://${host}`;
      const url = new URL(req.url || '/', origin);

      if (req.method === 'GET') {
        if (url.pathname === '/saude') {
          const snap = repo.tvSnapshot();
          const health: HealthDTO = {
            ok: true,
            revision: snap.revision,
            db: 'sqlite',
            mode: config.demo ? 'demo' : 'evento',
          };
          return sendJson(res, 200, health);
        }
        if (url.pathname === '/estado') {
          return sendJson(res, 200, repo.snapshot());
        }
        if (url.pathname === '/tv-estado') {
          return sendJson(res, 200, repo.tvSnapshot());
        }
        if (url.pathname.startsWith('/arquivo/')) {
          return await handleFileDownload(res, url);
        }
        if (Object.hasOwn(staticShortcuts, url.pathname)) {
          const target = staticShortcuts[url.pathname];
          if (fs.existsSync(target)) {
            return sendStaticFile(res, target, false);
          }
        }

        // Servir build estático do frontend (dist/web)
        if (fs.existsSync(webDistDir)) {
          const relPath = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
          const candidate = path.resolve(webDistDir, relPath);
          if (
            candidate.startsWith(webDistDir) &&
            fs.existsSync(candidate) &&
            fs.statSync(candidate).isFile()
          ) {
            const noCache =
              relPath === 'index.html' ||
              relPath === 'sw.js' ||
              relPath === 'manifest.webmanifest';
            return sendStaticFile(res, candidate, noCache);
          }
          // Fallback SPA para navegação offline/deep link
          const indexHtml = path.join(webDistDir, 'index.html');
          if (!url.pathname.includes('.') && fs.existsSync(indexHtml)) {
            return sendStaticFile(res, indexHtml, true);
          }
        }

        throw new HttpError('Não encontrado.', 404);
      }

      if (req.method !== 'POST' || !['/operar', '/amostra'].includes(url.pathname)) {
        throw new HttpError('Não encontrado.', 404);
      }

      if (
        req.headers['content-type'] !== 'application/json' ||
        (req.headers.origin && req.headers.origin !== origin)
      ) {
        throw new HttpError('Origem inválida.', 403);
      }

      const body = await readJsonBody(req);

      if (url.pathname === '/amostra') {
        const sample = body as Partial<SampleRequest>;
        if (!sample || !isValidText(sample.name, MAX_NAME_LENGTH) || !isValidText(sample.role, MAX_ROLE_LENGTH)) {
          throw new HttpError(
            `Confira nome (até ${MAX_NAME_LENGTH} caracteres) e cargo (até ${MAX_ROLE_LENGTH}).`,
            400
          );
        }
        const theme: InvitationTheme = sample.theme === 'prata' ? 'prata' : 'dourado';
        const pdfBytes = await pdfFor([
          {
            id: 0,
            badgeId: sample.badgeId?.trim() || '001',
            name: sample.name.trim(),
            role: sample.role.trim(),
            category: AUTHORITY_CATEGORY,
            theme,
            token: 'AMOSTRA-SEM-VALIDADE',
          },
        ]);
        res.writeHead(200, {
          'Content-Type': 'application/pdf',
          'Cache-Control': 'no-store',
        });
        res.end(pdfBytes);
        return;
      }

      const result = repo.operate(body as OperateAction);
      sendJson(res, 200, result);
    } catch (err) {
      if (err instanceof HttpError) {
        return sendJson(res, err.status, { error: err.message });
      }
      if (err instanceof SyntaxError) {
        return sendJson(res, 400, { error: 'JSON inválido.' });
      }
      return sendJson(res, 500, { error: 'Não foi possível concluir a operação.' });
    }
  }

  const server =
    config.tlsCert && config.tlsKey
      ? https.createServer(
          {
            cert: fs.readFileSync(config.tlsCert),
            key: fs.readFileSync(config.tlsKey),
          },
          handler
        )
      : http.createServer(handler);

  return {
    server,
    repo,
    start(): Promise<{ url: string; port: number }> {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(config.port, '0.0.0.0', () => {
          server.off('error', reject);
          const addr = server.address() as AddressInfo;
          const protocol = config.tlsCert ? 'https' : 'http';
          resolve({
            url: `${protocol}://localhost:${addr.port}`,
            port: addr.port,
          });
        });
      });
    },
    stop(): Promise<void> {
      syncController?.stop();
      return new Promise((resolve) => {
        server.close(() => {
          repo.close();
          resolve();
        });
      });
    },
  };
}

if (require.main === module) {
  const config = loadConfig();
  const app = createAppServer(config);
  app.start().then(({ url, port }) => {
    const protocol = config.tlsCert ? 'https' : 'http';
    console.log(`Neste computador: ${url}`);
    if (config.eventHost !== 'localhost') {
      console.log(`Endereço do evento: ${protocol}://${config.eventHost}:${port}`);
    }
    for (const list of Object.values(os.networkInterfaces())) {
      for (const net of list || []) {
        if (net.family === 'IPv4' && !net.internal) {
          console.log(`Na mesma rede: ${protocol}://${net.address}:${port}`);
        }
      }
    }
  });
}
