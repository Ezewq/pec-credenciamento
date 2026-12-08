import type { ReactNode } from 'react';
import {
  AUTHORITY_CATEGORY,
  NOMINEE_CATEGORIES,
  categoryLabel,
} from '../../../shared/domain';
import type { PersonDTO } from '../../../shared/contracts';
import { personDetail, personTitle } from '../utils/format';
import { normalizeText } from '../../../shared/domain';

export type ParticipantGroup = 'indicados' | 'autoridades';

interface ParticipantsFilterBarProps {
  title: string;
  pool: PersonDTO[];
  group: ParticipantGroup;
  onGroupChange: (group: ParticipantGroup) => void;
  search: string;
  onSearchChange: (value: string) => void;
  category: string;
  onCategoryChange: (value: string) => void;
  extraHeader?: ReactNode;
}

export function ParticipantsFilterBar({
  title,
  pool,
  group,
  onGroupChange,
  search,
  onSearchChange,
  category,
  onCategoryChange,
  extraHeader,
}: ParticipantsFilterBarProps) {
  const authoritiesCount = pool.filter(
    (p) => p.category === AUTHORITY_CATEGORY
  ).length;
  const nomineesCount = pool.length - authoritiesCount;
  const searchPlaceholder =
    group === 'autoridades'
      ? 'Buscar autoridade ou ID'
      : 'Buscar nome, federação ou categoria';

  return (
    <>
      <div id="heading">
        <h2>{title}</h2>
        {extraHeader}
        <div
          className="groups"
          role="group"
          aria-label="Grupo de participantes"
        >
          <button
            type="button"
            data-group="indicados"
            aria-pressed={group === 'indicados'}
            onClick={() => onGroupChange('indicados')}
          >
            Indicados <b>{nomineesCount}</b>
          </button>
          <button
            type="button"
            data-group="autoridades"
            aria-pressed={group === 'autoridades'}
            onClick={() => onGroupChange('autoridades')}
          >
            Autoridades <b>{authoritiesCount}</b>
          </button>
        </div>
      </div>

      <div id="filters">
        <input
          id="search"
          type="search"
          placeholder={searchPlaceholder}
          aria-label={searchPlaceholder}
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
        />
        {group !== 'autoridades' && (
          <div
            id="category"
            className="picks"
            role="group"
            aria-label="Filtrar categoria"
          >
            {(['', ...NOMINEE_CATEGORIES] as const).map((cat) => (
              <button
                key={cat || 'todas'}
                type="button"
                data-category={cat}
                aria-pressed={category === cat}
                onClick={() => onCategoryChange(cat)}
              >
                {cat ? categoryLabel(cat) : 'Todas'}
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

export function filterPeople(
  pool: PersonDTO[],
  group: ParticipantGroup,
  category: string,
  search: string
): PersonDTO[] {
  const q = normalizeText(search);
  return pool.filter((p) => {
    const isAuth = p.category === AUTHORITY_CATEGORY;
    if (isAuth !== (group === 'autoridades')) return false;
    if (!isAuth && category && p.category !== category) return false;
    if (!q) return true;
    const haystack = normalizeText(
      `${personTitle(p)} ${personDetail(p)} ${p.badgeId || ''} ${p.sector || ''}`
    );
    return haystack.includes(q);
  });
}
