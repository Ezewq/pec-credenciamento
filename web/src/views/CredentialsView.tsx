import { useState } from 'react';
import type { AuditEventDTO, PersonDTO } from '../../../shared/contracts';
import {
  AUTHORITY_CATEGORY,
  formatBadgeId,
  type InvitationTheme,
} from '../../../shared/domain';
import { formatClock, personDetail, personTitle } from '../utils/format';
import {
  ParticipantsFilterBar,
  filterPeople,
  type ParticipantGroup,
} from '../components/ParticipantsFilterBar';

type ThemeFilter = 'todos' | InvitationTheme;

interface CredentialsViewProps {
  people: PersonDTO[];
  history: AuditEventDTO[];
  online: boolean;
  onOpenImportAuthorities: () => void;
  onOpenImportNominees: () => void;
  onQuickAdd: (mode: 'autoridade' | 'indicado') => void;
  onEditPerson: (person: PersonDTO) => void;
}

export function CredentialsView({
  people,
  history,
  online,
  onOpenImportAuthorities,
  onOpenImportNominees,
  onQuickAdd,
  onEditPerson,
}: CredentialsViewProps) {
  const [group, setGroup] = useState<ParticipantGroup>('autoridades');
  const [themeFilter, setThemeFilter] = useState<ThemeFilter>('todos');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [limit, setLimit] = useState(8);
  const [showAudit, setShowAudit] = useState(false);

  const baseRows = filterPeople(people, group, category, search);
  const rows =
    group === 'autoridades' && themeFilter !== 'todos'
      ? baseRows.filter((p) => p.theme === themeFilter)
      : baseRows;

  const groupParam = group === 'autoridades' ? 'autoridades' : 'indicados';
  const themeQuery =
    group === 'autoridades' && themeFilter !== 'todos' ? `&tema=${themeFilter}` : '';

  return (
    <>
      <ParticipantsFilterBar
        title="Galeria de credenciais"
        pool={people}
        group={group}
        onGroupChange={(nextGroup) => {
          setGroup(nextGroup);
          setCategory('');
          setThemeFilter('todos');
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

      {group === 'autoridades' && (
        <div
          className="picks"
          role="group"
          aria-label="Filtrar modelo do exibível"
          style={{ marginTop: 10 }}
        >
          {(
            [
              ['todos', 'Todos os modelos'],
              ['dourado', 'Dourado (VVIP)'],
              ['prata', 'Prata (VIP)'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              data-theme-filter={val}
              aria-pressed={themeFilter === val}
              onClick={() => {
                setThemeFilter(val);
                setLimit(8);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}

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
          <button
            type="button"
            id="quick-add-authority"
            disabled={!online}
            onClick={() => onQuickAdd('autoridade')}
          >
            + Nova autoridade
          </button>
          <button
            type="button"
            id="quick-add-nominee"
            disabled={!online}
            onClick={() => onQuickAdd('indicado')}
          >
            + Novo indicado
          </button>
          {group === 'autoridades' && (
            <a href={`/arquivo/lote?grupo=${groupParam}${themeQuery}`}>
              Baixar lote ZIP
            </a>
          )}
          <a href={`/arquivo/planilha?grupo=${groupParam}${themeQuery}`}>
            Planilha com QR
          </a>
          <a href="/arquivo/relatorio">Relatório (.xlsx)</a>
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
                        {`${badgeLabel} · ${
                          p.theme === 'prata' ? 'Prata VIP' : 'Dourado VVIP'
                        }`}
                      </span>
                    )}
                    <strong>{personTitle(p)}</strong>
                    <span>{personDetail(p)}</span>
                    {p.sector && <span>{p.sector}</span>}
                    <div className="downloads">
                      {isAuthority && (
                        <>
                          <a
                            href={`/arquivo/pdf/${p.id}?ver`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Ver convite
                          </a>
                          <a href={`/arquivo/pdf/${p.id}`}>PDF</a>
                        </>
                      )}
                      <a href={`/arquivo/qr/${p.id}`}>QR PNG</a>
                      <button
                        type="button"
                        disabled={!online}
                        onClick={() => onEditPerson(p)}
                      >
                        Editar
                      </button>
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
