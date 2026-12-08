import { useState } from 'react';
import type { AuditEventDTO, PersonDTO } from '../../../shared/contracts';
import { AUTHORITY_CATEGORY, formatBadgeId } from '../../../shared/domain';
import { formatClock, personDetail, personTitle } from '../utils/format';
import {
  ParticipantsFilterBar,
  filterPeople,
  type ParticipantGroup,
} from '../components/ParticipantsFilterBar';

interface CredentialsViewProps {
  people: PersonDTO[];
  history: AuditEventDTO[];
  online: boolean;
  onOpenImportAuthorities: () => void;
  onOpenImportNominees: () => void;
  onEditAuthority: (person: PersonDTO) => void;
}

export function CredentialsView({
  people,
  history,
  online,
  onOpenImportAuthorities,
  onOpenImportNominees,
  onEditAuthority,
}: CredentialsViewProps) {
  const [group, setGroup] = useState<ParticipantGroup>('autoridades');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [limit, setLimit] = useState(8);
  const [showAudit, setShowAudit] = useState(false);

  const rows = filterPeople(people, group, category, search);
  const groupParam = group === 'autoridades' ? 'autoridades' : 'indicados';

  return (
    <>
      <ParticipantsFilterBar
        title="Galeria de credenciais"
        pool={people}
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
      />

      <div id="tools">
        <div className="actions">
          <button
            type="button"
            className="primary"
            id="open-import"
            onClick={onOpenImportAuthorities}
          >
            Importar autoridades
          </button>
          <button
            type="button"
            id="open-import-nominees"
            onClick={onOpenImportNominees}
          >
            Importar indicados
          </button>
          {group === 'autoridades' && (
            <a href={`/arquivo/lote?grupo=${groupParam}`}>Baixar lote ZIP</a>
          )}
          <a href={`/arquivo/planilha?grupo=${groupParam}`}>Planilha com QR</a>
          <button
            type="button"
            id="log-toggle"
            onClick={() => setShowAudit((prev) => !prev)}
          >
            Histórico
          </button>
        </div>

        {showAudit && (
          <div id="audit">
            <h3>Últimas operações</h3>
            {history.length === 0 ? (
              <p>Nenhuma operação registrada.</p>
            ) : (
              history
                .slice(-50)
                .reverse()
                .map((h, idx) => {
                  const p = people.find((item) => item.id === h.id);
                  const offlineSuffix = h.queuedAt
                    ? `Lido offline ${formatClock(h.queuedAt)}`
                    : '';
                  return (
                    <p key={`${h.revision}-${idx}`}>
                      {[
                        formatClock(h.time),
                        p?.name,
                        h.type === 'reverter' ? 'Reversão' : 'Chegada',
                        h.method,
                        offlineSuffix,
                        h.source.station,
                        h.source.operator,
                        `Dispositivo ${h.source.device}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  );
                })
            )}
          </div>
        )}
      </div>

      <div id="list">
        {rows.length === 0 ? (
          <p className="empty">Nenhuma pessoa encontrada.</p>
        ) : (
          <>
            <div className="people-grid">
              {rows.slice(0, limit).map((p) => {
                const isAuthority = p.category === AUTHORITY_CATEGORY;
                const badgeLabel = `ID ${formatBadgeId(p.badgeId, p.id)}`;
                return (
                  <article key={p.id} className="person-card">
                    {isAuthority && (
                      <span className={`badge-meta ${p.theme}`}>
                        {`${badgeLabel} · ${p.theme === 'prata' ? 'Prata VIP' : 'Dourado VVIP'}`}
                      </span>
                    )}
                    <strong>{personTitle(p)}</strong>
                    <span>{personDetail(p)}</span>
                    {p.sector && <span>{p.sector}</span>}
                    <div className="downloads">
                      {isAuthority && (
                        <>
                          <a href={`/arquivo/pdf/${p.id}?ver`} target="_blank" rel="noreferrer">
                            Ver convite
                          </a>
                          <a href={`/arquivo/pdf/${p.id}`}>PDF</a>
                        </>
                      )}
                      <a href={`/arquivo/qr/${p.id}`}>QR PNG</a>
                      {isAuthority && (
                        <button
                          type="button"
                          disabled={!online}
                          onClick={() => onEditAuthority(p)}
                        >
                          Editar
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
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
