import type {
  OperateAction,
  OperateResult,
  SampleRequest,
  SnapshotDTO,
  TvSnapshotDTO,
} from '../../../shared/contracts';

export class ApiHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function isNetworkFailure(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err instanceof ApiHttpError) return false;
  return (
    err.name === 'TypeError' ||
    err.name === 'TimeoutError' ||
    err.name === 'AbortError' ||
    /network|fetch|failed to fetch/i.test(err.message)
  );
}

async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    if (body?.error) return body.error;
  } catch {
    // Ignore non-JSON error bodies
  }
  return fallback;
}

export async function fetchState(timeoutMs = 4000): Promise<SnapshotDTO> {
  const res = await fetch('/estado', {
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new ApiHttpError(
      await parseErrorMessage(res, 'Falha ao consultar a base.'),
      res.status
    );
  }
  return (await res.json()) as SnapshotDTO;
}

export async function fetchTvState(timeoutMs = 4000): Promise<TvSnapshotDTO> {
  const res = await fetch('/tv-estado', {
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new ApiHttpError(
      await parseErrorMessage(res, 'Falha ao consultar a TV.'),
      res.status
    );
  }
  return (await res.json()) as TvSnapshotDTO;
}

export async function postOperate(
  action: OperateAction,
  timeoutMs = 7000
): Promise<OperateResult> {
  const res = await fetch('/operar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(action),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = (await res.json()) as OperateResult & { error?: string };
  if (!res.ok) {
    throw new ApiHttpError(data.error || 'Falha ao salvar.', res.status);
  }
  return data;
}

export async function postSamplePdf(sample: SampleRequest): Promise<Blob> {
  const res = await fetch('/amostra', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sample),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    let msg = 'Não foi possível visualizar a amostra.';
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) msg = data.error;
    } catch {
      // Ignore
    }
    throw new ApiHttpError(msg, res.status);
  }
  return res.blob();
}
