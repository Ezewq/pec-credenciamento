import type {
  OfflineQueueItem,
  OperateAction,
  OperateResult,
  PersonDTO,
  StationSource,
} from '../../../shared/contracts';
import { categoryLabel } from '../../../shared/domain';
import type { OfflineStore } from './queueDb';
import { sha256Hex } from './tokenHash';

export type OperateSender = (action: OperateAction) => Promise<OperateResult>;

export interface DrainSummary {
  confirmed: number;
  duplicate: number;
  rejected: number;
  remainingPending: number;
  lastResult?: OperateResult;
}

export function createClientEventId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(
    16,
    20
  )}-${hex.slice(20)}`;
}

function personDisplayDetail(p: PersonDTO): string {
  return p.category === 'Autoridade'
    ? p.role || p.team
    : `${p.team} · ${categoryLabel(p.category)}`;
}

export class OfflineSyncEngine {
  private items: OfflineQueueItem[] = [];
  private listeners = new Set<() => void>();
  private draining = false;

  constructor(
    private readonly store: OfflineStore,
    private readonly sendOperate: OperateSender
  ) {}

  async init(): Promise<void> {
    this.items = await this.store.listQueue();
    // Reset any stuck 'syncing' items after an unexpected reload/crash
    let changed = false;
    for (const item of this.items) {
      if (item.status === 'syncing') {
        item.status = 'pending';
        await this.store.upsertQueueItem(item);
        changed = true;
      }
    }
    if (changed) this.notify();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  getItems(): OfflineQueueItem[] {
    return this.items.map((item) => ({ ...item }));
  }

  getPendingForPerson(person: PersonDTO): OfflineQueueItem | undefined {
    return this.items.find(
      (i) =>
        (i.status === 'pending' || i.status === 'syncing') &&
        (i.personId === person.id || (i.tokenHash && i.tokenHash === person.tokenHash))
    );
  }

  async enqueueManual(
    person: PersonDTO,
    source: StationSource,
    clientEventId = createClientEventId(),
    queuedAt = Date.now()
  ): Promise<{ item: OfflineQueueItem; alreadyQueued: boolean }> {
    const existing = this.getPendingForPerson(person);
    if (existing) {
      return { item: { ...existing }, alreadyQueued: true };
    }
    const item: OfflineQueueItem = {
      clientEventId,
      queuedAt,
      method: 'Manual',
      personId: person.id,
      tokenHash: person.tokenHash,
      displayName: person.name,
      displayDetail: personDisplayDetail(person),
      isAuthority: person.category === 'Autoridade',
      source: { ...source },
      status: 'pending',
      attempts: 0,
    };
    this.items.push(item);
    await this.store.upsertQueueItem(item);
    this.notify();
    return { item: { ...item }, alreadyQueued: false };
  }

  async enqueueQr(
    token: string,
    source: StationSource,
    knownPeople: PersonDTO[],
    clientEventId = createClientEventId(),
    queuedAt = Date.now()
  ): Promise<{ item: OfflineQueueItem; alreadyQueued: boolean; matchedPerson?: PersonDTO }> {
    const hash = await sha256Hex(token);
    const matched = knownPeople.find((p) => p.tokenHash === hash);
    const existing = this.items.find(
      (i) =>
        (i.status === 'pending' || i.status === 'syncing') &&
        (i.token === token ||
          i.tokenHash === hash ||
          (matched && i.personId === matched.id))
    );
    if (existing) {
      return { item: { ...existing }, alreadyQueued: true, matchedPerson: matched };
    }

    const item: OfflineQueueItem = {
      clientEventId,
      queuedAt,
      method: 'QR',
      token,
      personId: matched?.id,
      tokenHash: hash,
      displayName: matched?.name || 'QR lido offline',
      displayDetail: matched ? personDisplayDetail(matched) : 'Aguardando confirmação da base',
      isAuthority: matched?.category === 'Autoridade',
      source: { ...source },
      status: 'pending',
      attempts: 0,
    };
    this.items.push(item);
    await this.store.upsertQueueItem(item);
    this.notify();
    return { item: { ...item }, alreadyQueued: false, matchedPerson: matched };
  }

  async dismissItem(clientEventId: string): Promise<void> {
    this.items = this.items.filter((i) => i.clientEventId !== clientEventId);
    await this.store.removeQueueItem(clientEventId);
    this.notify();
  }

  async drainQueue(): Promise<DrainSummary> {
    if (this.draining) {
      return {
        confirmed: 0,
        duplicate: 0,
        rejected: 0,
        remainingPending: this.items.filter((i) => i.status === 'pending').length,
      };
    }

    this.draining = true;
    const summary: DrainSummary = {
      confirmed: 0,
      duplicate: 0,
      rejected: 0,
      remainingPending: 0,
    };

    try {
      const pendingIds = this.items
        .filter((i) => i.status === 'pending')
        .map((i) => i.clientEventId);

      for (const id of pendingIds) {
        const item = this.items.find((i) => i.clientEventId === id);
        if (!item || item.status !== 'pending') continue;

        item.status = 'syncing';
        item.attempts += 1;
        await this.store.upsertQueueItem(item);
        this.notify();

        const action: OperateAction =
          item.method === 'QR' && item.token
            ? {
                type: 'chegada',
                token: item.token,
                source: item.source,
                clientEventId: item.clientEventId,
                queuedAt: item.queuedAt,
              }
            : {
                type: 'chegada',
                id: item.personId,
                source: item.source,
                clientEventId: item.clientEventId,
                queuedAt: item.queuedAt,
              };

        try {
          const result = await this.sendOperate(action);
          summary.lastResult = result;
          if (result.duplicate) {
            item.status = 'duplicate';
            item.errorMessage = result.message;
            await this.store.upsertQueueItem(item);
            summary.duplicate += 1;
          } else {
            this.items = this.items.filter((i) => i.clientEventId !== item.clientEventId);
            await this.store.removeQueueItem(item.clientEventId);
            summary.confirmed += 1;
          }
          this.notify();
        } catch (err) {
          const status = (err as { status?: number })?.status;
          const message = err instanceof Error ? err.message : 'Falha ao sincronizar.';
          if (status && status >= 400 && status < 500) {
            item.status = 'rejected';
            item.errorMessage = message;
            await this.store.upsertQueueItem(item);
            summary.rejected += 1;
            this.notify();
          } else {
            // Erro de rede/timeout: volta para pending e interrompe tentativa atual
            item.status = 'pending';
            item.errorMessage = 'Aguardando conexão com a base local.';
            await this.store.upsertQueueItem(item);
            this.notify();
            break;
          }
        }
      }

      summary.remainingPending = this.items.filter((i) => i.status === 'pending').length;
      return summary;
    } finally {
      this.draining = false;
    }
  }
}
