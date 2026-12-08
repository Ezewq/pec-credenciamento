import { useState } from 'react';
import type { PersonDTO } from '../../../shared/contracts';
import { formatClock, personDetail, personTitle } from '../utils/format';
import {
  ParticipantsFilterBar,
  filterPeople,
  type ParticipantGroup,
} from '../components/ParticipantsFilterBar';

interface CerimonialViewProps {
  people: PersonDTO[];
  alertsEnabled: boolean;
  onToggleAlerts: (enabled: boolean) => void;
}

export function CerimonialView({
  people,
  alertsEnabled,
  onToggleAlerts,
}: CerimonialViewProps) {
  const [group, setGroup] = useState<ParticipantGroup>('indicados');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [limit, setLimit] = useState(8);

  const present = people
    .filter((p) => p.time > 0)
    .sort((a, b) => b.time - a.time);

  const rows = filterPeople(present, group, category, search);

  return (
    <>
      <ParticipantsFilterBar
        title="Chegadas ao evento"
        pool={present}
        group={group}
        onGroupChange={(nextGroup) => {
          setGroup(nextGroup);
          setCategory('');
          setLimit(8);
        }}
        search={search}
        onSearchChange={(val) => {
          setSearch(val);
          setLimit(8);
        }}
        category={category}
        onCategoryChange={(cat) => {
          setCategory(cat);
          setLimit(8);
        }}
        extraHeader={
          <label className="alert-pref">
            <input
              id="alerts"
              type="checkbox"
              checked={alertsEnabled}
              onChange={(e) => onToggleAlerts(e.target.checked)}
            />
            Avisar chegada de autoridades em tela inteira
          </label>
        }
      />

      <div id="list">
        {rows.length === 0 ? (
          <p className="empty">Nenhuma pessoa encontrada.</p>
        ) : (
          <>
            <div className="people-grid">
              {rows.slice(0, limit).map((p) => (
                <article key={p.id} className="person-card">
                  <strong>{personTitle(p)}</strong>
                  <span>{personDetail(p)}</span>
                  <b>{`✓ Presente · ${formatClock(p.time)}`}</b>
                  <span>
                    {p.origin
                      ? `${p.origin.station} · ${p.origin.operator}`
                      : 'Origem não registrada'}
                  </span>
                </article>
              ))}
            </div>
            {rows.length > limit && (
              <button
                type="button"
                className="more"
                onClick={() => setLimit((prev) => prev + 8)}
              >
                {`Mostrar mais (${rows.length - limit})`}
              </button>
            )}
          </>
        )}
      </div>
    </>
  );
}
