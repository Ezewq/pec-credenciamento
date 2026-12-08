import {
  AUTHORITY_CATEGORY,
  MAX_NAME_LENGTH,
  MAX_ROLE_LENGTH,
  formatBadgeId,
  isValidText,
  type InvitationTheme,
} from '../shared/domain';
import type { OperateAction, SampleRequest } from '../shared/contracts';
import {
  filterPeopleByTheme,
  pdfFor,
  presenceReport,
  qrPng,
  spreadsheet,
  zipFor,
} from './credentials';
import { HttpError } from './db/common';
import { SupabaseEventRepository } from './db/supabase-repository';

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function handleError(err: unknown): Response {
  if (err instanceof HttpError) {
    return jsonResponse({ error: err.message }, err.status);
  }
  if (err instanceof SyntaxError) {
    return jsonResponse({ error: 'JSON inválido.' }, 400);
  }
  console.error('Vercel handler error:', err);
  return jsonResponse({ error: 'Não foi possível concluir a operação.' }, 500);
}

export async function handleSaude(
  repo: SupabaseEventRepository = SupabaseEventRepository.fromEnv()
): Promise<Response> {
  try {
    return jsonResponse(await repo.health());
  } catch (err) {
    return handleError(err);
  }
}

export async function handleEstado(
  repo: SupabaseEventRepository = SupabaseEventRepository.fromEnv()
): Promise<Response> {
  try {
    return jsonResponse(await repo.snapshot());
  } catch (err) {
    return handleError(err);
  }
}

export async function handleTvEstado(
  repo: SupabaseEventRepository = SupabaseEventRepository.fromEnv()
): Promise<Response> {
  try {
    return jsonResponse(await repo.tvSnapshot());
  } catch (err) {
    return handleError(err);
  }
}

export async function handleOperar(
  request: Request,
  repo: SupabaseEventRepository = SupabaseEventRepository.fromEnv()
): Promise<Response> {
  try {
    const contentType = request.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      throw new HttpError('Content-Type inválido.', 403);
    }
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, 'utf8') > 1_000_000) {
      throw new HttpError('Lote muito grande.', 413);
    }
    const body = JSON.parse(rawBody) as OperateAction;
    return jsonResponse(await repo.operate(body));
  } catch (err) {
    return handleError(err);
  }
}

export async function handleAmostra(request: Request): Promise<Response> {
  try {
    const contentType = request.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      throw new HttpError('Content-Type inválido.', 403);
    }
    const sample = (await request.json()) as Partial<SampleRequest>;
    if (
      !sample ||
      !isValidText(sample.name, MAX_NAME_LENGTH) ||
      !isValidText(sample.role, MAX_ROLE_LENGTH)
    ) {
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
    return new Response(new Uint8Array(pdfBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return handleError(err);
  }
}

export async function handleArquivo(
  request: Request,
  repo: SupabaseEventRepository = SupabaseEventRepository.fromEnv()
): Promise<Response> {
  try {
    const url = new URL(request.url);
    const segments = url.pathname.split('/').filter(Boolean);
    // Suporta /api/arquivo?kind=pdf&id=0 (via rewrite) ou /arquivo/pdf/0 direto
    const kind = url.searchParams.get('kind') || segments[1] || '';
    const rawId = url.searchParams.get('id') ?? segments[2];
    const groupParam = url.searchParams.get('grupo');
    const group: 'autoridades' | 'indicados' | 'todos' =
      groupParam === 'indicados'
        ? 'indicados'
        : groupParam === 'todos'
          ? 'todos'
          : 'autoridades';

    const numericId = rawId !== undefined && rawId !== '' ? Number(rawId) : undefined;
    if (numericId !== undefined && (!Number.isInteger(numericId) || numericId < 0)) {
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
      const [allPeople, snap] = await Promise.all([
        repo.getPeopleForExport('todos'),
        repo.snapshot(),
      ]);
      const buffer = await presenceReport(allPeople, snap.history);
      return new Response(new Uint8Array(buffer), {
        status: 200,
        headers: {
          'Content-Type': mime,
          'Cache-Control': 'no-store',
          'Content-Disposition': 'attachment; filename="relatorio-presencas.xlsx"',
        },
      });
    }

    const themeParam = url.searchParams.get('tema');
    const basePeople = await repo.getPeopleForExport(group, numericId);
    const people =
      numericId === undefined && (typedKind === 'lote' || typedKind === 'planilha')
        ? filterPeopleByTheme(basePeople, group, themeParam)
        : basePeople;
    if (people.length === 0) {
      throw new HttpError('Nenhuma credencial disponível.', 404);
    }

    let buffer: Buffer;

    switch (typedKind) {
      case 'qr':
        if (numericId === undefined) throw new HttpError('Selecione uma pessoa.', 400);
        buffer = await qrPng(people[0]);
        break;
      case 'pdf': {
        const authorities = people.filter((p) => p.category === AUTHORITY_CATEGORY);
        if (
          authorities.length === 0 ||
          (numericId !== undefined && people[0].category !== AUTHORITY_CATEGORY)
        ) {
          throw new HttpError(
            'Exibíveis em PDF são exclusivos para autoridades (VVIP/VIP).',
            400
          );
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
          throw new HttpError(
            'O lote de convites em PDF é exclusivo para autoridades (VVIP/VIP).',
            400
          );
        }
        buffer = await zipFor(authorities);
        break;
      }
    }

    const disposition = url.searchParams.has('ver') ? 'inline' : 'attachment';
    const fileLabel =
      numericId !== undefined
        ? formatBadgeId(people[0].badgeId, people[0].id)
        : themeParam === 'dourado' || themeParam === 'prata'
          ? `${group}-${themeParam}`
          : group;

    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': mime,
        'Cache-Control': 'no-store',
        'Content-Disposition': `${disposition}; filename="credencial-${fileLabel}.${ext}"`,
      },
    });
  } catch (err) {
    return handleError(err);
  }
}
