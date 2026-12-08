import { useState } from 'react';
import type { CallState, PersonDTO } from '../../../shared/contracts';
import {
  AUTHORITY_CATEGORY,
  NOMINEE_CATEGORIES,
  categoryLabel,
  type CallStage,
} from '../../../shared/domain';

interface ControlViewProps {
  people: PersonDTO[];
  call: CallState;
  revision: number;
  online: boolean;
  onUpdateCall: (payload: {
    stage: CallStage;
    team?: string;
    category?: string;
    revision: number;
  }) => void;
}

export function ControlView({
  people,
  call,
  revision,
  online,
  onUpdateCall,
}: ControlViewProps) {
  const [selectedTeam, setSelectedTeam] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<string>('');

  const eligible = people
    .filter((p) => p.category !== AUTHORITY_CATEGORY)
    .sort((a, b) => a.team.localeCompare(b.team));
  const teams = Array.from(new Set(eligible.map((p) => p.team)));

  const activeTeam = teams.includes(selectedTeam) ? selectedTeam : '';
  const readyCategories = NOMINEE_CATEGORIES.filter((cat) => {
    const entries = eligible.filter((p) => p.team === activeTeam && p.category === cat);
    return entries.length > 0 && entries.every((p) => p.time > 0);
  });

  const current = call.team ? call : null;
  const signal = online ? call.stage : 'Sinal interrompido';

  const stageButtons: Array<[CallStage, string]> = [
    ['Preparação', 'Preparar'],
    ['Chamada', 'Chamar ao palco'],
    ['Espera', 'Voltar à espera'],
  ];

  return (
    <>
      <div id="heading">
        <h2>Controle de chamada</h2>
      </div>
      <div id="list">
        <p className="signal">
          <strong>{`Na TV · ${signal}`}</strong>
          {current ? ` · ${current.team} · ${categoryLabel(current.category || '')}` : ''}
        </p>

        <h3>Federação</h3>
        <div className="picks">
          {teams.map((t) => (
            <button
              key={t}
              type="button"
              data-team={t}
              aria-pressed={activeTeam === t}
              onClick={() => {
                setSelectedTeam(t);
                setSelectedCategory('');
              }}
            >
              {t}
            </button>
          ))}
        </div>
        {teams.length === 0 && (
          <p>Aguardando o cadastro ou credenciamento de uma federação.</p>
        )}

        {activeTeam && (
          <>
            <h3>Categoria</h3>
            <div className="picks">
              {NOMINEE_CATEGORIES.map((cat) => {
                const members = eligible.filter(
                  (p) => p.team === activeTeam && p.category === cat
                );
                const arrived = readyCategories.includes(cat);
                const names = members.map((p) => p.name).join(', ');
                const count = `${members.filter((p) => p.time > 0).length} de ${
                  members.length
                } presentes`;
                return (
                  <button
                    key={cat}
                    type="button"
                    disabled={!arrived}
                    data-callcategory={cat}
                    aria-pressed={selectedCategory === cat}
                    onClick={() => setSelectedCategory(cat)}
                  >
                    {categoryLabel(cat)}
                    {names && <small>{names}</small>}
                    <small>{count}</small>
                  </button>
                );
              })}
            </div>
          </>
        )}

        <h3>Comandos da TV</h3>
        <div className="actions">
          {stageButtons.map(([stage, label]) => {
            const disabled =
              !online ||
              (stage !== 'Espera' &&
                !readyCategories.includes(selectedCategory as (typeof NOMINEE_CATEGORIES)[number]));
            return (
              <button
                key={stage}
                type="button"
                data-stage={stage}
                className={stage === 'Chamada' ? 'primary' : ''}
                disabled={disabled}
                onClick={() =>
                  onUpdateCall({
                    stage,
                    team: activeTeam || undefined,
                    category: selectedCategory || undefined,
                    revision,
                  })
                }
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}
