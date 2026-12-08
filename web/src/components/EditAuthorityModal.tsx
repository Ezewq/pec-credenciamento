import { useEffect, useRef, useState } from 'react';
import type { PersonDTO } from '../../../shared/contracts';
import {
  AUTHORITY_CATEGORY,
  NOMINEE_CATEGORIES,
  categoryLabel,
  type InvitationTheme,
} from '../../../shared/domain';

interface EditAuthorityModalProps {
  person: PersonDTO | null;
  online: boolean;
  onSave: (payload: {
    id: number;
    name: string;
    role?: string;
    badgeId?: string;
    sector?: string;
    theme?: InvitationTheme;
    team?: string;
    category?: string;
  }) => Promise<boolean>;
  onClose: () => void;
}

export function EditAuthorityModal({
  person,
  online,
  onSave,
  onClose,
}: EditAuthorityModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [badgeId, setBadgeId] = useState('');
  const [sector, setSector] = useState('');
  const [theme, setTheme] = useState<InvitationTheme>('dourado');
  const [team, setTeam] = useState('');
  const [category, setCategory] = useState<string>(NOMINEE_CATEGORIES[0]);
  const [saving, setSaving] = useState(false);

  const isAuthority = person?.category === AUTHORITY_CATEGORY;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (person) {
      setName(person.name);
      setRole(person.role || '');
      setBadgeId(person.badgeId || '');
      setSector(person.sector || '');
      setTheme(person.theme);
      setTeam(person.team || '');
      setCategory(
        person.category === AUTHORITY_CATEGORY ? NOMINEE_CATEGORIES[0] : person.category
      );
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [person]);

  return (
    <dialog
      id="edit-authority"
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!person || !online || saving) return;
          setSaving(true);
          const payload = isAuthority
            ? { id: person.id, name, role, badgeId, sector, theme }
            : { id: person.id, name, team, category };
          const ok = await onSave(payload);
          setSaving(false);
          if (ok) onClose();
        }}
      >
        <h2>{isAuthority ? 'Editar autoridade' : 'Editar indicado'}</h2>
        <p>O QR Code já emitido é preservado ao alterar o cadastro.</p>

        {isAuthority ? (
          <>
            <label>
              ID no convite (Nº)
              <input
                name="badgeId"
                maxLength={24}
                placeholder="001"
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
            Salvar alterações
          </button>
          <button type="button" onClick={onClose}>
            Cancelar
          </button>
        </div>
      </form>
    </dialog>
  );
}
