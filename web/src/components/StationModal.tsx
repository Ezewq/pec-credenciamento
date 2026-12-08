import { useEffect, useRef, useState } from 'react';
import type { StationSource } from '../../../shared/contracts';

interface StationModalProps {
  open: boolean;
  initialStation: StationSource | null;
  onSave: (station: string, operator: string) => void;
  onClose: () => void;
}

export function StationModal({
  open,
  initialStation,
  onSave,
  onClose,
}: StationModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [station, setStation] = useState(initialStation?.station || '');
  const [operator, setOperator] = useState(initialStation?.operator || '');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setStation(initialStation?.station || '');
      setOperator(initialStation?.operator || '');
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, initialStation]);

  return (
    <dialog
      id="station"
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <form
        id="station-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!station.trim() || !operator.trim()) return;
          onSave(station, operator);
        }}
      >
        <h2>Identificar posto</h2>
        <label>
          Nome do posto
          <input
            name="station"
            required
            maxLength={80}
            placeholder="Recepção 1"
            value={station}
            onChange={(e) => setStation(e.target.value)}
          />
        </label>
        <label>
          Operador
          <input
            name="operator"
            required
            maxLength={80}
            autoComplete="name"
            value={operator}
            onChange={(e) => setOperator(e.target.value)}
          />
        </label>
        <div className="actions">
          <button className="primary" type="submit">
            Salvar posto
          </button>
          <button type="button" data-close="station" onClick={onClose}>
            Cancelar
          </button>
        </div>
      </form>
    </dialog>
  );
}
