import { useEffect, useMemo, useRef, useState } from 'react';
import type { PersonDTO } from '../../../shared/contracts';
import {
  AUTHORITY_CATEGORY,
  MAX_IMPORT_ROWS,
  MAX_NAME_LENGTH,
  MAX_ROLE_LENGTH,
  authorityDuplicateKey,
  extractAuthorityRowsFromTable,
  normalizeText,
  type AuthorityImportDraft,
  type InvitationTheme,
} from '../../../shared/domain';
import { postSamplePdf } from '../api/client';
import { readWorkbookTable } from '../utils/excelLoader';

interface EditableRow extends AuthorityImportDraft {
  included: boolean;
}

interface ImportAuthoritiesModalProps {
  open: boolean;
  online: boolean;
  existingPeople: PersonDTO[];
  onConfirm: (rows: AuthorityImportDraft[], theme: InvitationTheme) => Promise<boolean>;
  onClose: () => void;
}

export function ImportAuthoritiesModal({
  open,
  online,
  existingPeople,
  onConfirm,
  onClose,
}: ImportAuthoritiesModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [defaultTheme, setDefaultTheme] = useState<InvitationTheme>('dourado');
  const [rows, setRows] = useState<EditableRow[]>([]);
  const [sheetError, setSheetError] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  const analysis = useMemo(() => {
    const existingAuths = existingPeople.filter((p) => p.category === AUTHORITY_CATEGORY);
    const seenKeys = new Set(
      existingAuths.map((p) =>
        authorityDuplicateKey({
          name: p.name,
          role: p.role || '',
          badgeId: p.badgeId || '',
        })
      )
    );
    const seenNames = new Set(existingAuths.map((p) => normalizeText(p.name)));
    let hasError = false;
    let includedCount = 0;

    const annotated = rows.map((row) => {
      if (!row.included) {
        return { error: '', note: 'Desmarcado (não será importado)' };
      }
      includedCount++;
      const key = authorityDuplicateKey(row);
      let error = '';
      if (
        !row.name.trim() ||
        !row.role.trim() ||
        row.name.trim().length > MAX_NAME_LENGTH ||
        row.role.trim().length > MAX_ROLE_LENGTH
      ) {
        error = 'Confira nome e cargo';
      } else if (seenKeys.has(key)) {
        error = 'Registro duplicado (mesmo ID, nome e cargo)';
      }

      const note =
        !error && seenNames.has(normalizeText(row.name))
          ? 'Nome repetido em outra linha — confira'
          : '';
      seenKeys.add(key);
      seenNames.add(normalizeText(row.name));
      if (error) hasError = true;
      return { error, note };
    });

    return { annotated, hasError, includedCount };
  }, [existingPeople, rows]);

  const handleFileChange = async (file: File | undefined) => {
    setRows([]);
    setSheetError('');
    if (!file) return;
    try {
      const { headerRow, dataRows } = await readWorkbookTable(file, ['Autoridades']);
      const parsed = extractAuthorityRowsFromTable(headerRow, dataRows, defaultTheme);
      if (parsed.length === 0 || parsed.length > MAX_IMPORT_ROWS) {
        throw new Error(`Importe entre 1 e ${MAX_IMPORT_ROWS} autoridades por lote.`);
      }
      setRows(parsed.map((r) => ({ ...r, included: true })));
    } catch (err) {
      setSheetError(err instanceof Error ? err.message : 'Erro ao ler planilha.');
    }
  };

  const handlePreviewSample = async (row: EditableRow) => {
    const tab = window.open('about:blank', '_blank');
    try {
      const blob = await postSamplePdf({
        name: row.name,
        role: row.role,
        badgeId: row.badgeId || undefined,
        theme: row.theme,
      });
      const url = URL.createObjectURL(blob);
      if (tab) tab.location.href = url;
      else window.location.href = url;
      window.setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch (err) {
      tab?.close();
      alert(err instanceof Error ? err.message : 'Não foi possível visualizar a amostra.');
    }
  };

  const canConfirm =
    !submitting &&
    online &&
    !sheetError &&
    analysis.includedCount > 0 &&
    !analysis.hasError;

  return (
    <dialog
      id="import"
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <h2>Importar autoridades (VVIP / VIP)</h2>
      <p>
        Aceita planilha oficial (<code>Nº, Setor, Nome completo, Cargo, Contato, Categoria</code>) ou
        simples (<code>Nome, Cargo</code>). Very Vip usa Dourado automaticamente.
      </p>
      <label>
        Planilha de autoridades (.xlsx)
        <input
          ref={fileInputRef}
          type="file"
          id="sheet-file"
          accept=".xlsx"
          onChange={(e) => void handleFileChange(e.currentTarget.files?.[0])}
        />
      </label>
      <label>
        Modelo padrão quando Categoria estiver em branco
        <select
          id="theme"
          value={defaultTheme}
          onChange={(e) => {
            const nextTheme = e.target.value === 'prata' ? 'prata' : 'dourado';
            setDefaultTheme(nextTheme);
            setRows((prev) =>
              prev.map((r) => (!r.vipTier ? { ...r, theme: nextTheme } : r))
            );
          }}
        >
          <option value="dourado">Dourado (VVIP)</option>
          <option value="prata">Prata (VIP)</option>
        </select>
      </label>

      <div id="preview">
        {sheetError && <p className="preview-error">{sheetError}</p>}
        {rows.length > 0 && (
          <h3>
            Conferir {analysis.includedCount} de {rows.length} registro(s)
          </h3>
        )}
        {rows.map((row, idx) => {
          const info = analysis.annotated[idx];
          return (
            <article key={idx} className="preview-row">
              <div className="preview-row-top">
                <label className="preview-check">
                  <input
                    type="checkbox"
                    checked={row.included}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, included: checked } : r))
                      );
                    }}
                  />
                  <span>Incluir no lote</span>
                </label>
                {row.sector && <small>{row.sector}</small>}
                {!info.error && row.included && (
                  <button
                    type="button"
                    data-sample={idx}
                    onClick={() => void handlePreviewSample(row)}
                  >
                    Ver convite
                  </button>
                )}
              </div>

              <div className="preview-fields">
                <input
                  aria-label={`ID linha ${idx + 1}`}
                  placeholder="ID"
                  value={row.badgeId}
                  onChange={(e) => {
                    const val = e.target.value;
                    setRows((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, badgeId: val } : r))
                    );
                  }}
                />
                <input
                  aria-label={`Nome linha ${idx + 1}`}
                  placeholder="Nome completo"
                  value={row.name}
                  onChange={(e) => {
                    const val = e.target.value;
                    setRows((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, name: val } : r))
                    );
                  }}
                />
                <select
                  aria-label={`Modelo linha ${idx + 1}`}
                  value={row.theme}
                  onChange={(e) => {
                    const val = e.target.value === 'prata' ? 'prata' : 'dourado';
                    setRows((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, theme: val } : r))
                    );
                  }}
                >
                  <option value="dourado">Dourado</option>
                  <option value="prata">Prata</option>
                </select>
              </div>
              <input
                aria-label={`Cargo linha ${idx + 1}`}
                placeholder="Cargo / Função"
                value={row.role}
                onChange={(e) => {
                  const val = e.target.value;
                  setRows((prev) =>
                    prev.map((r, i) => (i === idx ? { ...r, role: val } : r))
                  );
                }}
              />
              {info.error && <span className="preview-error">{info.error}</span>}
              {info.note && <span className="preview-note">{info.note}</span>}
            </article>
          );
        })}
      </div>

      <div className="actions">
        <button
          id="save-import"
          type="button"
          className="primary"
          disabled={!canConfirm}
          onClick={async () => {
            setSubmitting(true);
            const selectedRows = rows
              .filter((r) => r.included)
              .map(({ included: _inc, ...rest }) => rest);
            const ok = await onConfirm(selectedRows, defaultTheme);
            setSubmitting(false);
            if (ok) {
              setRows([]);
              if (fileInputRef.current) fileInputRef.current.value = '';
              onClose();
            }
          }}
        >
          Confirmar lote
        </button>
        <button type="button" data-close="import" onClick={onClose}>
          Fechar
        </button>
      </div>
    </dialog>
  );
}
