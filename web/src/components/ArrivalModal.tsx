import { useEffect, useRef } from 'react';
import type { ArrivalAlertItem } from '../hooks/useEventApp';
import { formatClock, personDetail, personTitle } from '../utils/format';

interface ArrivalModalProps {
  items: ArrivalAlertItem[];
  onDismiss: () => void;
  onMute: () => void;
}

export function ArrivalModal({ items, onDismiss, onMute }: ArrivalModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const open = items.length > 0;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      id="arrival"
      ref={dialogRef}
      aria-labelledby="arrival-title"
      onCancel={(e) => {
        e.preventDefault();
        onDismiss();
      }}
    >
      <div className="arrival-content">
        <small>PRÊMIO ESPORTE CEARÁ · CERIMONIAL</small>
        <h2 id="arrival-title">Chegou agora</h2>
        <ul id="arrival-names" aria-live="polite">
          {items.map((entry, idx) => {
            const timeLabel = entry.queuedAt
              ? `Lido offline às ${formatClock(entry.queuedAt)} · confirmado ${formatClock(
                  entry.time
                )}`
              : formatClock(entry.time);
            return (
              <li key={`${entry.person.id}-${entry.time}-${idx}`}>
                <strong>{personTitle(entry.person)}</strong>
                <span>{`${personDetail(entry.person)} · ${timeLabel}`}</span>
              </li>
            );
          })}
        </ul>
        <div className="arrival-actions">
          <button id="dismiss" type="button" autoFocus onClick={onDismiss}>
            Voltar à lista
          </button>
          <button id="mute" type="button" onClick={onMute}>
            Desativar avisos neste aparelho
          </button>
        </div>
      </div>
    </dialog>
  );
}
