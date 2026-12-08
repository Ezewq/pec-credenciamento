import { useEffect, useRef, useState } from 'react';
import {
  NOMINEE_CATEGORIES,
  categoryLabel,
  type AuthorityImportDraft,
  type InvitationTheme,
  type NomineeImportDraft,
} from '../../../shared/domain';

export type QuickAddMode = 'autoridade' | 'indicado' | null;

interface QuickAddModalProps {
  mode: QuickAddMode;
  online: boolean;
  onAddAuthority: (row: AuthorityImportDraft) => Promise<boolean>;
  onAddNominee: (row: NomineeImportDraft) => Promise<boolean>;
  onClose: () => void;
}

export function QuickAddModal({
  mode,
  online,
  onAddAuthority,
  onAddNominee,
  onClose,
}: QuickAddModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [badgeId, setBadgeId] = useState('');
  const [sector, setSector] = useState('');
  const [theme, setTheme] = useState<InvitationTheme>('dourado');
  const [team, setTeam] = useState('');
  const [category, setCategory] = useState<string>(NOMINEE_CATEGORIES[0]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (mode) {
      setName('');
      setRole('');
      setBadgeId('');
      setSector('');
      setTheme('dourado');
      setTeam('');
      setCategory(NOMINEE_CATEGORIES[0]);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [mode]);

  return (
    <dialog
      id="quick-add"
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!mode || !online || saving) return;
          setSaving(true);
          let ok = false;
          if (mode === 'autoridade') {
            ok = await onAddAuthority({
              badgeId: badgeId.trim(),
              sector: sector.trim(),
              name: name.trim(),
              role: role.trim(),
              vipTier: theme === 'dourado' ? 'Very Vip' : 'VIP',
              theme,
            });
          } else {
            ok = await onAddNominee({
              name: name.trim(),
              team: team.trim(),
              category,
            });
          }
          setSaving(false);
          if (ok) onClose();
        }}
      >
        <h2>{mode === 'autoridade' ? 'Nova autoridade' : 'Novo indicado'}</h2>

        {mode === 'autoridade' ? (
          <>
            <label>
              ID no convite (Nº, opcional)
              <input
                name="badgeId"
                maxLength={24}
                placeholder="045"
                value={badgeId}
                onChange={(e) => setBadgeId(e.target.value)}
              />
            </label>
            <label>
              Nome completo
              <input
                name="name"
                required
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Cargo / Função
              <input
                name="role"
                required
                maxLength={180}
                value={role}
                onChange={(e) => setRole(e.target.value)}
              />
            </label>
            <label>
              Setor / Vaga autorizada (opcional)
              <input
                name="sector"
                maxLength={140}
                value={sector}
                onChange={(e) => setSector(e.target.value)}
              />
            </label>
            <label>
              Modelo do exibível
              <select
                name="theme"
                value={theme}
                onChange={(e) =>
                  setTheme(e.target.value === 'prata' ? 'prata' : 'dourado')
                }
              >
                <option value="dourado">Dourado (VVIP)</option>
                <option value="prata">Prata (VIP)</option>
              </select>
            </label>
          </>
        ) : (
          <>
            <label>
              Nome completo
              <input
                name="name"
                required
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Federação
              <input
                name="team"
                required
                maxLength={120}
                placeholder="Atletismo"
                value={team}
                onChange={(e) => setTeam(e.target.value)}
              />
            </label>
            <label>
              Categoria
              <select
                name="category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {NOMINEE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {categoryLabel(cat)}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}

        <div className="actions">
          <button type="submit" className="primary" disabled={!online || saving}>
            Cadastrar
          </button>
          <button type="button" onClick={onClose}>
            Cancelar
          </button>
        </div>
      </form>
    </dialog>
  );
}
