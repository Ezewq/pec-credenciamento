import type { OfflineQueueItem } from '../../../shared/contracts';
import { formatClock } from '../utils/format';

interface OfflineQueuePanelProps {
  items: OfflineQueueItem[];
  online: boolean;
  onSyncNow: () => void;
  onDismissItem: (clientEventId: string) => void;
}

export function OfflineQueuePanel({
  items,
  online,
  onSyncNow,
  onDismissItem,
}: OfflineQueuePanelProps) {
  if (items.length === 0) return null;

  const pendingCount = items.filter(
    (i) => i.status === 'pending' || i.status === 'syncing'
  ).length;

  return (
    <section className="queue-panel" aria-label="Fila offline do aparelho">
      <div className="queue-panel-header">
        <strong>
          {pendingCount > 0
            ? `${pendingCount} leitura(s) salva(s) neste aparelho · aguardando base`
            : `${items.length} registro(s) da fila para revisar`}
        </strong>
        {pendingCount > 0 && (
          <button
            type="button"
            disabled={!online}
            onClick={onSyncNow}
          >
            Sincronizar agora
          </button>
        )}
      </div>

      <div className="queue-items">
        {items.map((item) => {
          const statusLabel =
            item.status === 'syncing'
              ? 'Enviando para a base…'
              : item.status === 'pending'
                ? `Salvo no aparelho às ${formatClock(item.queuedAt)} · aguardando base`
                : item.errorMessage || 'Requer atenção do operador';
          return (
            <div
              key={item.clientEventId}
              className={`queue-item status-${item.status}`}
            >
              <div>
                <strong>{item.displayName || 'Leitura offline'}</strong>{' '}
                <span>({item.method})</span>
                <div>{statusLabel}</div>
              </div>
              {(item.status === 'duplicate' || item.status === 'rejected') && (
                <button
                  type="button"
                  onClick={() => onDismissItem(item.clientEventId)}
                >
                  Dispensar
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
