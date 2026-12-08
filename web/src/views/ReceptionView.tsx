import { useState } from 'react';
import type { OfflineQueueItem, PersonDTO, StationSource } from '../../../shared/contracts';
import { formatClock, personDetail, personTitle } from '../utils/format';
import { OfflineQueuePanel } from '../components/OfflineQueuePanel';
import {
  ParticipantsFilterBar,
  filterPeople,
  type ParticipantGroup,
} from '../components/ParticipantsFilterBar';

interface ReceptionViewProps {
  people: PersonDTO[];
  demo: boolean;
  online: boolean;
  stationInfo: StationSource | null;
  offlineItems: OfflineQueueItem[];
  onStartReader: () => void;
  onEditStation: () => void;
  onCheckInPerson: (person: PersonDTO) => void;
  onRevertPerson: (person: PersonDTO) => void;
  onSyncNow: () => void;
  onDismissOfflineItem: (clientEventId: string) => void;
}

export function ReceptionView({
  people,
  demo,
  online,
  stationInfo,
  offlineItems,
  onStartReader,
  onEditStation,
  onCheckInPerson,
  onRevertPerson,
  onSyncNow,
  onDismissOfflineItem,
}: ReceptionViewProps) {
  const [group, setGroup] = useState<ParticipantGroup>('indicados');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [limit, setLimit] = useState(4);

  const rows = filterPeople(people, group, category, search);

  const findPending = (person: PersonDTO) =>
    offlineItems.find(
      (i) =>
        (i.status === 'pending' || i.status === 'syncing') &&
        (i.personId === person.id || (i.tokenHash && i.tokenHash === person.tokenHash))
    );

  return (
    <>
      <ParticipantsFilterBar
        title="Credenciamento"
        pool={people}
        group={group}
        onGroupChange={(nextGroup) => {
          setGroup(nextGroup);
          setCategory('');
          setLimit(4);
        }}
        search={search}
        onSearchChange={(val) => {
          setSearch(val);
          setLimit(4);
        }}
        category={category}
        onCategoryChange={(cat) => {
          setCategory(cat);
          setLimit(4);
        }}
      />

      <div id="tools">
        <div className="actions">
          <button type="button" className="primary" id="start-reader" onClick={onStartReader}>
            Ler QR Code
          </button>
          <button type="button" id="edit-station" onClick={onEditStation}>
            {stationInfo?.station || 'Identificar posto'}
          </button>
        </div>
      </div>

      <OfflineQueuePanel
        items={offlineItems}
        online={online}
        onSyncNow={onSyncNow}
        onDismissItem={onDismissOfflineItem}
      />

      <div id="list">
        {rows.length === 0 ? (
          <p className="empty">Nenhuma pessoa encontrada.</p>
        ) : (
          <>
            <div className="people-grid">
              {rows.slice(0, limit).map((p) => {
                if (p.time > 0) {
                  return (
                    <article key={p.id} className="person-card">
                      <strong>{personTitle(p)}</strong>
                      <span>{personDetail(p)}</span>
                      <b>{`✓ Presente · ${formatClock(p.time)}`}</b>
                      <span>
                        {p.origin
                          ? `${p.origin.station} · ${p.origin.operator}`
                          : 'Origem não registrada'}
                      </span>
                      {demo && (
                        <button
                          type="button"
                          disabled={!online}
                          onClick={() => {
                            if (window.confirm(`Voltar ${p.name} para não presente?`)) {
                              onRevertPerson(p);
                            }
                          }}
                        >
                          Voltar para não presente
                        </button>
                      )}
                    </article>
                  );
                }

                const pending = findPending(p);
                if (pending) {
                  return (
                    <article key={p.id} className="person-card queued-local">
                      <strong>{personTitle(p)}</strong>
                      <span>{personDetail(p)}</span>
                      <b>Salvo no aparelho · aguardando base</b>
                      <span>{`Lido às ${formatClock(pending.queuedAt)} (${pending.method})`}</span>
                    </article>
                  );
                }

                return (
                  <button
                    key={p.id}
                    type="button"
                    className="person-card"
                    onClick={() => onCheckInPerson(p)}
                  >
                    <strong>{personTitle(p)}</strong>
                    <span>{personDetail(p)}</span>
                    <b>＋ Credenciar</b>
                  </button>
                );
              })}
            </div>
            {rows.length > limit && (
              <button
                type="button"
                className="more"
                onClick={() => setLimit((prev) => prev + 4)}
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
