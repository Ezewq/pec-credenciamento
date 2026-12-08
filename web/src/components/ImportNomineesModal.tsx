import { useEffect, useMemo, useRef, useState } from 'react';
import type { PersonDTO } from '../../../shared/contracts';
import {
  AUTHORITY_CATEGORY,
  MAX_IMPORT_ROWS,
  MAX_NAME_LENGTH,
  MAX_TEAM_LENGTH,
  NOMINEE_CATEGORIES,
  extractNomineeRowsFromTable,
  nomineeDuplicateKey,
  parseNomineeCategory,
  type NomineeImportDraft,
} from '../../../shared/domain';
import { readWorkbookTable } from '../utils/excelLoader';

interface ImportNomineesModalProps {
  open: boolean;
  online: boolean;
  existingPeople: PersonDTO[];
  onConfirm: (rows: NomineeImportDraft[]) => Promise<boolean>;
  onClose: () => void;
}

export function ImportNomineesModal({
  open,
  online,
  existingPeople,
  onConfirm,
  onClose,
}: ImportNomineesModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [rows, setRows] = useState<NomineeImportDraft[]>([]);
  const [sheetError, setSheetError] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  const validation = useMemo(() => {
    const existingKeys = new Set(
      existingPeople
        .filter((p) => p.category !== AUTHORITY_CATEGORY)
        .map((p) => nomineeDuplicateKey({ name: p.name, team: p.team, category: p.category }))
    );
    let hasError = false;
    const errors = rows.map((row) => {
      if (
        !row.name.trim() ||
        !row.team.trim() ||
        row.name.trim().length > MAX_NAME_LENGTH ||
        row.team.trim().length > MAX_TEAM_LENGTH
      ) {
        hasError = true;
        return 'Confira nome e federação';
      }
      const parsedCat = parseNomineeCategory(String(row.category));
      if (!parsedCat) {
        hasError = true;
        return `Categoria inválida (${row.category || 'vazia'}). Use uma das 5 categorias oficiais.`;
      }
      const key = nomineeDuplicateKey({ name: row.name, team: row.team, category: parsedCat });
      if (existingKeys.has(key)) {
        hasError = true;
        return 'Indicado já cadastrado';
      }
      existingKeys.add(key);
      return '';
    });
    return { errors, hasError };
  }, [existingPeople, rows]);

  const handleFileChange = async (file: File | undefined) => {
    setRows([]);
    setSheetError('');
    if (!file) return;
    try {
      const { headerRow, dataRows } = await readWorkbookTable(file, ['Indicados', 'Atletas']);
      const parsed = extractNomineeRowsFromTable(headerRow, dataRows);
      if (parsed.length === 0 || parsed.length > MAX_IMPORT_ROWS) {
        throw new Error(`Importe entre 1 e ${MAX_IMPORT_ROWS} indicados por lote.`);
      }
      setRows(parsed);
    } catch (err) {
      setSheetError(err instanceof Error ? err.message : 'Erro ao ler planilha.');
    }
  };

  return (
    <dialog
      id="import-nominees"
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <h2>Importar indicados (Atletas e Técnicos)</h2>
      <p>
        Planilha <code>.xlsx</code> com colunas <strong>Nome</strong>,{' '}
        <strong>Federação</strong> e <strong>Categoria</strong> (
        {NOMINEE_CATEGORIES.join(', ')}). Indicados não geram exibível VVIP/VIP.
      </p>
      <label>
        Planilha de indicados (.xlsx)
        <input
          ref={fileInputRef}
          type="file"
          id="nominee-sheet-file"
          accept=".xlsx"
          onChange={(e) => void handleFileChange(e.currentTarget.files?.[0])}
        />
      </label>

      <div id="nominee-preview">
        {sheetError && <p className="preview-error">{sheetError}</p>}
        {rows.length > 0 && <h3>Conferir {rows.length} indicado(s)</h3>}
        {rows.map((row, idx) => {
          const error = validation.errors[idx];
          return (
            <article key={idx} className="preview-row">
              <strong>{row.name}</strong>
              <span>{`${row.team} · ${row.category}`}</span>
              {error && <span className="preview-error">{error}</span>}
            </article>
          );
        })}
      </div>

      <div className="actions">
        <button
          id="save-nominees-import"
          type="button"
          className="primary"
          disabled={
            submitting || !online || Boolean(sheetError) || rows.length === 0 || validation.hasError
          }
          onClick={async () => {
            setSubmitting(true);
            const ok = await onConfirm(rows);
            setSubmitting(false);
            if (ok) {
              setRows([]);
              if (fileInputRef.current) fileInputRef.current.value = '';
              onClose();
            }
          }}
        >
          Confirmar indicados
        </button>
        <button type="button" onClick={onClose}>
          Fechar
        </button>
      </div>
    </dialog>
  );
}
