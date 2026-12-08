import type { TvSnapshotDTO } from '../../../shared/contracts';
import { categoryLabel } from '../../../shared/domain';

interface TvViewProps {
  tvData: TvSnapshotDTO | null;
  online: boolean;
  onNotify: (message: string) => void;
}

export function TvView({ tvData, online, onNotify }: TvViewProps) {
  if (!tvData) {
    return <div id="tv">Aguardando a base local…</div>;
  }

  const current = tvData.call.team ? tvData.call : null;
  const signal = online ? tvData.call.stage : 'Sinal interrompido';

  return (
    <div id="tv">
      <div className="stage">{signal.toUpperCase()}</div>
      {current && online ? (
        <>
          <h2>{`Federação de ${current.team}`}</h2>
          <h1>{categoryLabel(current.category || '')}</h1>
          <p>
            {signal === 'Preparação'
              ? 'Dirija-se à área de preparação.'
              : 'Dirija-se ao palco.'}
          </p>
        </>
      ) : (
        <>
          <h1>
            Prêmio
            <br />
            Esporte Ceará.
          </h1>
          <p>
            {online
              ? 'Aguarde a chamada da sua federação.'
              : 'Aguarde a reconexão com o cerimonial.'}
          </p>
        </>
      )}
      <button
        id="full"
        type="button"
        onClick={() => {
          document.documentElement
            .requestFullscreen()
            .catch(() => onNotify('Use a opção de tela cheia do navegador.'));
        }}
      >
        Tela cheia
      </button>
    </div>
  );
}
