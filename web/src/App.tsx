import { useCallback, useEffect, useRef, useState } from 'react';
import type { PersonDTO, StationSource } from '../../shared/contracts';
import { ArrivalModal } from './components/ArrivalModal';
import { EditAuthorityModal } from './components/EditAuthorityModal';
import { ImportAuthoritiesModal } from './components/ImportAuthoritiesModal';
import { ImportNomineesModal } from './components/ImportNomineesModal';
import { QuickAddModal, type QuickAddMode } from './components/QuickAddModal';
import { ScannerModal } from './components/ScannerModal';
import { StationModal } from './components/StationModal';
import { useEventApp } from './hooks/useEventApp';
import { CerimonialView } from './views/CerimonialView';
import { ControlView } from './views/ControlView';
import { CredentialsView } from './views/CredentialsView';
import { ReceptionView } from './views/ReceptionView';
import { TvView } from './views/TvView';

export function App() {
  const app = useEventApp();
  const [stationOpen, setStationOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [importAuthOpen, setImportAuthOpen] = useState(false);
  const [importNomineesOpen, setImportNomineesOpen] = useState(false);
  const [quickAddMode, setQuickAddMode] = useState<QuickAddMode>(null);
  const [editingPerson, setEditingPerson] = useState<PersonDTO | null>(null);
  const pendingStationAction = useRef<((source: StationSource) => void) | null>(null);

  useEffect(() => {
    document.body.classList.toggle('tv', app.route === 'tv');
    if (app.route !== 'recepcao') setScannerOpen(false);
  }, [app.route]);

  const withStation = useCallback(
    (callback: (source: StationSource) => void, forceEdit = false) => {
      if (app.stationInfo && !forceEdit) {
        callback(app.stationInfo);
        return;
      }
      pendingStationAction.current = callback;
      setStationOpen(true);
    },
    [app.stationInfo]
  );

  const isTv = app.route === 'tv';
  const people = app.data?.people || [];
  const presentCount = people.filter((p) => p.time > 0).length;

  return (
    <>
      <header>
        <div className="brand">
          <img src="/premio.png" alt="Prêmio Esporte Ceará" />
        </div>
        <span className="date">10 DEZ 2026 &nbsp; / &nbsp; 18H</span>
        <span
          id="connection"
          role="status"
          className={app.online ? 'ok' : 'offline'}
        >
          {app.online ? 'Rede local conectada' : 'Modo offline (sem base)'}
        </span>
      </header>

      {app.swWaiting && (
        <div className="update-banner" role="status">
          <span>Nova versão do aplicativo disponível neste servidor.</span>
          <button type="button" className="primary" onClick={app.applyAppUpdate}>
            Atualizar aplicativo
          </button>
        </div>
      )}

      {app.configError && (
        <div className="config-banner" role="alert">
          <strong>Configuração pendente no servidor:</strong>{' '}
          <span>{app.configError}</span>
        </div>
      )}

      {!isTv ? (
        <div id="shell">
          <div className="hero">
            <div className="track" aria-hidden="true" />
            <div className="heroText">
              <small>PRÊMIO ESPORTE CEARÁ &nbsp; / &nbsp; 2026</small>
              <h1>
                Central do evento<span>.</span>
              </h1>
              <p>Credenciamento e operação do cerimonial</p>
            </div>
          </div>

          <nav>
            <a
              href="#recepcao"
              className={app.route === 'recepcao' ? 'active' : undefined}
            >
              Credenciamento
            </a>
            <a
              href="#cerimonial"
              className={app.route === 'cerimonial' ? 'active' : undefined}
            >
              Cerimonial
            </a>
            <a
              href="#controle"
              className={app.route === 'controle' ? 'active' : undefined}
            >
              Controle de chamada
            </a>
            <a
              href="#credenciais"
              className={app.route === 'credenciais' ? 'active' : undefined}
            >
              Credenciais
            </a>
            <a className="tvlink" href="#tv" target="_blank" rel="noreferrer">
              Abrir TV ↗
            </a>
          </nav>

          <main>
            <section id="stats">
              <div className="metric">
                <span className="label">NA LISTA</span>
                <b>{people.length}</b>
              </div>
              <div className="metric">
                <span className="label">PRESENTES</span>
                <b>{presentCount}</b>
              </div>
              <div className="metric">
                <span className="label">AGUARDANDO CHEGADA</span>
                <b>{people.length - presentCount}</b>
              </div>
            </section>

            <section className="panel">
              {!app.data ? (
                <div id="heading">
                  <h2>
                    {app.online ? 'Carregando…' : 'Aguardando a base local…'}
                  </h2>
                </div>
              ) : app.route === 'recepcao' ? (
                <ReceptionView
                  people={people}
                  demo={app.data.demo}
                  online={app.online}
                  stationInfo={app.stationInfo}
                  offlineItems={app.offlineItems}
                  onStartReader={() => withStation(() => setScannerOpen(true))}
                  onEditStation={() => withStation(() => {}, true)}
                  onCheckInPerson={(person) =>
                    withStation((source) => void app.checkIn({ person }, source))
                  }
                  onRevertPerson={(person) =>
                    withStation((source) => {
                      if (!person.arrival) return;
                      void app.operateOnlineOnly({
                        type: 'reverter',
                        id: person.id,
                        arrival: person.arrival,
                        source,
                      });
                    })
                  }
                  onSyncNow={() => void app.drainOfflineQueue()}
                  onDismissOfflineItem={(id) => void app.dismissOfflineItem(id)}
                />
              ) : app.route === 'cerimonial' ? (
                <CerimonialView
                  people={people}
                  alertsEnabled={app.alertsEnabled}
                  onToggleAlerts={app.updateAlertsEnabled}
                />
              ) : app.route === 'controle' ? (
                <ControlView
                  people={people}
                  call={app.data.call}
                  revision={app.data.revision}
                  online={app.online}
                  onUpdateCall={(payload) =>
                    void app.operateOnlineOnly({
                      type: 'chamada',
                      stage: payload.stage,
                      team: payload.team,
                      category: payload.category,
                      revision: payload.revision,
                    })
                  }
                />
              ) : (
                <CredentialsView
                  people={people}
                  history={app.data.history}
                  online={app.online}
                  onOpenImportAuthorities={() => setImportAuthOpen(true)}
                  onOpenImportNominees={() => setImportNomineesOpen(true)}
                  onQuickAdd={(mode) => setQuickAddMode(mode)}
                  onEditPerson={(person) => setEditingPerson(person)}
                />
              )}
            </section>

            <footer>
              <img src="/cigesp.png" alt="CIGESP" />
              <span>
                Prêmio Esporte Ceará &nbsp;·&nbsp;{' '}
                {app.data?.demo === false ? 'Operação do evento' : 'Demonstração'}
              </span>
            </footer>
          </main>
        </div>
      ) : (
        <TvView tvData={app.tvData} online={app.online} onNotify={app.notify} />
      )}

      <div id="notice" aria-live="polite">
        {app.notice}
      </div>

      <ArrivalModal
        items={app.arrivalsQueue}
        onDismiss={app.dismissArrivals}
        onMute={() => app.updateAlertsEnabled(false)}
      />

      <StationModal
        open={stationOpen}
        initialStation={app.stationInfo}
        onSave={(station, operator) => {
          try {
            const saved = app.saveStation(station, operator);
            setStationOpen(false);
            const pending = pendingStationAction.current;
            pendingStationAction.current = null;
            pending?.(saved);
          } catch (err) {
            alert(err instanceof Error ? err.message : 'Erro ao salvar posto.');
          }
        }}
        onClose={() => {
          pendingStationAction.current = null;
          setStationOpen(false);
        }}
      />

      <ScannerModal
        open={scannerOpen}
        onScanToken={async (token) => {
          if (!app.stationInfo) return 'Identifique o posto antes de ler.';
          const res = await app.checkIn({ token }, app.stationInfo);
          return res.message;
        }}
        onClose={() => setScannerOpen(false)}
      />

      <ImportAuthoritiesModal
        open={importAuthOpen}
        online={app.online}
        existingPeople={people}
        onConfirm={async (rows, theme) => {
          const res = await app.operateOnlineOnly({ type: 'importar', rows, theme });
          return Boolean(res);
        }}
        onClose={() => setImportAuthOpen(false)}
      />

      <ImportNomineesModal
        open={importNomineesOpen}
        online={app.online}
        existingPeople={people}
        onConfirm={async (rows) => {
          const res = await app.operateOnlineOnly({
            type: 'importar_indicados',
            rows,
          });
          return Boolean(res);
        }}
        onClose={() => setImportNomineesOpen(false)}
      />

      <EditAuthorityModal
        person={editingPerson}
        online={app.online}
        onSave={async (payload) => {
          const res = await app.operateOnlineOnly({
            type: 'editar_pessoa',
            ...payload,
          });
          return Boolean(res);
        }}
        onClose={() => setEditingPerson(null)}
      />

      <QuickAddModal
        mode={quickAddMode}
        online={app.online}
        onAddAuthority={async (row) => {
          const res = await app.operateOnlineOnly({
            type: 'importar',
            rows: [row],
            theme: row.theme,
          });
          return Boolean(res);
        }}
        onAddNominee={async (row) => {
          const res = await app.operateOnlineOnly({
            type: 'importar_indicados',
            rows: [row],
          });
          return Boolean(res);
        }}
        onClose={() => setQuickAddMode(null)}
      />
    </>
  );
}
