import type { OfflineQueueItem, SnapshotDTO } from '../../../shared/contracts';

export interface OfflineStore {
  loadSnapshot(): Promise<SnapshotDTO | null>;
  saveSnapshot(snapshot: SnapshotDTO): Promise<void>;
  listQueue(): Promise<OfflineQueueItem[]>;
  upsertQueueItem(item: OfflineQueueItem): Promise<void>;
  removeQueueItem(clientEventId: string): Promise<void>;
}

const DB_NAME = 'pec26-offline-db';
const DB_VERSION = 1;
const STORE_SNAPSHOTS = 'snapshots';
const STORE_QUEUE = 'queue';
const SNAPSHOT_KEY = 'latest';

const LS_SNAPSHOT_KEY = 'pec26.offline.snapshot';
const LS_QUEUE_KEY = 'pec26.offline.queue';

export class MemoryOfflineStore implements OfflineStore {
  private snapshot: SnapshotDTO | null = null;
  private queue = new Map<string, OfflineQueueItem>();

  async loadSnapshot(): Promise<SnapshotDTO | null> {
    return this.snapshot ? structuredClone(this.snapshot) : null;
  }

  async saveSnapshot(snapshot: SnapshotDTO): Promise<void> {
    this.snapshot = structuredClone(snapshot);
  }

  async listQueue(): Promise<OfflineQueueItem[]> {
    return Array.from(this.queue.values())
      .map((item) => structuredClone(item))
      .sort((a, b) => a.queuedAt - b.queuedAt);
  }

  async upsertQueueItem(item: OfflineQueueItem): Promise<void> {
    this.queue.set(item.clientEventId, structuredClone(item));
  }

  async removeQueueItem(clientEventId: string): Promise<void> {
    this.queue.delete(clientEventId);
  }
}

class LocalStorageOfflineStore implements OfflineStore {
  async loadSnapshot(): Promise<SnapshotDTO | null> {
    try {
      const raw = localStorage.getItem(LS_SNAPSHOT_KEY);
      return raw ? (JSON.parse(raw) as SnapshotDTO) : null;
    } catch {
      return null;
    }
  }

  async saveSnapshot(snapshot: SnapshotDTO): Promise<void> {
    try {
      localStorage.setItem(LS_SNAPSHOT_KEY, JSON.stringify(snapshot));
    } catch {
      // Ignore storage quota errors
    }
  }

  async listQueue(): Promise<OfflineQueueItem[]> {
    try {
      const raw = localStorage.getItem(LS_QUEUE_KEY);
      const list = raw ? (JSON.parse(raw) as OfflineQueueItem[]) : [];
      return list.sort((a, b) => a.queuedAt - b.queuedAt);
    } catch {
      return [];
    }
  }

  async upsertQueueItem(item: OfflineQueueItem): Promise<void> {
    const list = await this.listQueue();
    const idx = list.findIndex((i) => i.clientEventId === item.clientEventId);
    if (idx === -1) list.push(item);
    else list[idx] = item;
    try {
      localStorage.setItem(LS_QUEUE_KEY, JSON.stringify(list));
    } catch {
      // Ignore storage quota errors
    }
  }

  async removeQueueItem(clientEventId: string): Promise<void> {
    const list = (await this.listQueue()).filter((i) => i.clientEventId !== clientEventId);
    try {
      localStorage.setItem(LS_QUEUE_KEY, JSON.stringify(list));
    } catch {
      // Ignore
    }
  }
}

class IndexedDbOfflineStore implements OfflineStore {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
          db.createObjectStore(STORE_SNAPSHOTS);
        }
        if (!db.objectStoreNames.contains(STORE_QUEUE)) {
          db.createObjectStore(STORE_QUEUE, { keyPath: 'clientEventId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB indisponível'));
    });
    return this.dbPromise;
  }

  private async runTx<T>(
    storeName: string,
    mode: IDBTransactionMode,
    op: (store: IDBObjectStore) => IDBRequest<T>
  ): Promise<T> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const req = op(store);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async loadSnapshot(): Promise<SnapshotDTO | null> {
    const res = await this.runTx<SnapshotDTO | undefined>(
      STORE_SNAPSHOTS,
      'readonly',
      (s) => s.get(SNAPSHOT_KEY)
    );
    return res ?? null;
  }

  async saveSnapshot(snapshot: SnapshotDTO): Promise<void> {
    await this.runTx(STORE_SNAPSHOTS, 'readwrite', (s) => s.put(snapshot, SNAPSHOT_KEY));
  }

  async listQueue(): Promise<OfflineQueueItem[]> {
    const items = await this.runTx<OfflineQueueItem[]>(STORE_QUEUE, 'readonly', (s) =>
      s.getAll()
    );
    return (items || []).sort((a, b) => a.queuedAt - b.queuedAt);
  }

  async upsertQueueItem(item: OfflineQueueItem): Promise<void> {
    await this.runTx(STORE_QUEUE, 'readwrite', (s) => s.put(item));
  }

  async removeQueueItem(clientEventId: string): Promise<void> {
    await this.runTx(STORE_QUEUE, 'readwrite', (s) => s.delete(clientEventId));
  }
}

export function createBrowserOfflineStore(): OfflineStore {
  if (typeof indexedDB !== 'undefined') {
    const idb = new IndexedDbOfflineStore();
    const fallback =
      typeof localStorage !== 'undefined'
        ? new LocalStorageOfflineStore()
        : new MemoryOfflineStore();

    return {
      async loadSnapshot() {
        try {
          return await idb.loadSnapshot();
        } catch {
          return fallback.loadSnapshot();
        }
      },
      async saveSnapshot(snapshot) {
        try {
          await idb.saveSnapshot(snapshot);
        } catch {
          await fallback.saveSnapshot(snapshot);
        }
      },
      async listQueue() {
        try {
          return await idb.listQueue();
        } catch {
          return fallback.listQueue();
        }
      },
      async upsertQueueItem(item) {
        try {
          await idb.upsertQueueItem(item);
        } catch {
          await fallback.upsertQueueItem(item);
        }
      },
      async removeQueueItem(id) {
        try {
          await idb.removeQueueItem(id);
        } catch {
          await fallback.removeQueueItem(id);
        }
      },
    };
  }
  if (typeof localStorage !== 'undefined') {
    return new LocalStorageOfflineStore();
  }
  return new MemoryOfflineStore();
}
