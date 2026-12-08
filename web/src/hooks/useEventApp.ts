import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  OfflineQueueItem,
  OperateAction,
  OperateResult,
  PersonDTO,
  SnapshotDTO,
  StationSource,
  TvSnapshotDTO,
} from '../../../shared/contracts';
import {
  ApiHttpError,
  fetchState,
  fetchTvState,
  isNetworkFailure,
  postOperate,
} from '../api/client';
import {
  playSuccessTone,
  playVipArrivalTone,
  playWarningTone,
} from '../utils/sound';
import { createBrowserOfflineStore } from '../offline/queueDb';
import {
  OfflineSyncEngine,
  createClientEventId,
} from '../offline/syncEngine';

export type AppRoute =
  | 'recepcao'
  | 'cerimonial'
  | 'controle'
  | 'credenciais'
  | 'tv';

export interface ArrivalAlertItem {
  person: PersonDTO;
  time: number;
  queuedAt?: number | null;
}

const STATION_KEY = 'pec26.posto';
const ALERTS_KEY = 'esporte-ceara.avisos-chegada';

function parseRoute(): AppRoute {
  const hash = window.location.hash.slice(1);
  if (
    hash === 'cerimonial' ||
    hash === 'controle' ||
    hash === 'credenciais' ||
    hash === 'tv'
  ) {
    return hash;
  }
  return 'recepcao';
}

function loadStation(): StationSource | null {
  try {
    const raw = localStorage.getItem(STATION_KEY);
    return raw ? (JSON.parse(raw) as StationSource) : null;
  } catch {
    return null;
  }
}

function loadAlertsPref(): boolean {
  try {
    return localStorage.getItem(ALERTS_KEY) !== 'off';
  } catch {
    return true;
  }
}

function createDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    return Array.from(crypto.getRandomValues(new Uint8Array(12)), (v) =>
      v.toString(16).padStart(2, '0')
    ).join('');
  }
  return Math.random().toString(16).slice(2) + Date.now().toString(16);
}

export function useEventApp() {
  const [route, setRoute] = useState<AppRoute>(parseRoute);
  const [data, setData] = useState<SnapshotDTO | null>(null);
  const [tvData, setTvData] = useState<TvSnapshotDTO | null>(null);
  const [online, setOnline] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [notice, setNotice] = useState<string>('');
  const [stationInfo, setStationInfo] = useState<StationSource | null>(loadStation);
  const [alertsEnabled, setAlertsEnabled] = useState<boolean>(loadAlertsPref);
  const [arrivalsQueue, setArrivalsQueue] = useState<ArrivalAlertItem[]>([]);
  const [offlineItems, setOfflineItems] = useState<OfflineQueueItem[]>([]);
  const [swWaiting, setSwWaiting] = useState<ServiceWorker | null>(null);
  const [configError, setConfigError] = useState<string>('');

  const store = useMemo(() => createBrowserOfflineStore(), []);
  const syncEngine = useMemo(
    () => new OfflineSyncEngine(store, (action) => postOperate(action)),
    [store]
  );

  const dataRef = useRef<SnapshotDTO | null>(null);
  const routeRef = useRef<AppRoute>(route);
  const alertsRef = useRef<boolean>(alertsEnabled);
  const onlineRef = useRef<boolean>(online);
  const noticeTimerRef = useRef<number | null>(null);

  dataRef.current = data;
  routeRef.current = route;
  alertsRef.current = alertsEnabled;
  onlineRef.current = online;

  const notify = useCallback((msg: string) => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    setNotice(msg);
    noticeTimerRef.current = window.setTimeout(() => setNotice(''), 5000);
  }, []);

  const applySnapshot = useCallback(
    (next: SnapshotDTO) => {
      const prev = dataRef.current;
      if (prev && next.revision < prev.revision) return;

      if (prev && routeRef.current === 'cerimonial' && alertsRef.current) {
        const newArrivals: ArrivalAlertItem[] = [];
        for (const h of next.history || []) {
          if (h.revision > prev.revision && h.type === 'chegada') {
            const p = next.people.find((person) => person.id === h.id);
            if (p && p.category === 'Autoridade' && p.time > 0) {
              newArrivals.push({ person: p, time: h.time, queuedAt: h.queuedAt });
            }
          }
        }
        if (newArrivals.length > 0) {
          setArrivalsQueue((current) => [...current, ...newArrivals]);
          playVipArrivalTone();
        }
      }

      dataRef.current = next;
      setData(next);
      setOnline(true);
      setConfigError('');
      void store.saveSnapshot(next);
    },
    [store]
  );

  const drainOfflineQueue = useCallback(async () => {
    if (!onlineRef.current && typeof navigator !== 'undefined' && !navigator.onLine) {
      return;
    }
    const summary = await syncEngine.drainQueue();
    if (summary.lastResult) {
      applySnapshot(summary.lastResult);
    }
    if (summary.confirmed > 0) {
      notify(`${summary.confirmed} presença(s) da fila sincronizada(s) com a base.`);
    } else if (summary.duplicate > 0 || summary.rejected > 0) {
      notify('Confira a fila offline: há registros que exigem revisão.');
    }
  }, [applySnapshot, notify, syncEngine]);

  const refresh = useCallback(async () => {
    const activeRoute = routeRef.current;
    try {
      if (activeRoute === 'tv') {
        const tv = await fetchTvState();
        if (routeRef.current === 'tv') {
          setTvData(tv);
          setOnline(true);
          setConfigError('');
        }
      } else {
        const snap = await fetchState();
        if (routeRef.current !== 'tv') {
          applySnapshot(snap);
          if (syncEngine.getItems().some((i) => i.status === 'pending')) {
            void drainOfflineQueue();
          }
        }
      }
    } catch (err) {
      if (err instanceof ApiHttpError && err.status === 503) {
        setConfigError(err.message);
      }
      setOnline(false);
    }
  }, [applySnapshot, drainOfflineQueue, syncEngine]);

  useEffect(() => {
    let active = true;
    const unsub = syncEngine.subscribe(() => {
      if (active) setOfflineItems(syncEngine.getItems());
    });

    void (async () => {
      await syncEngine.init();
      if (active) setOfflineItems(syncEngine.getItems());

      const cached = await store.loadSnapshot();
      if (active && cached && !dataRef.current) {
        dataRef.current = cached;
        setData(cached);
      }
    })();

    const onHash = () => {
      const nextRoute = parseRoute();
      setRoute(nextRoute);
      setArrivalsQueue([]);
      void refresh();
    };
    const onOnline = () => {
      void refresh();
    };
    const onSwUpdate = (ev: Event) => {
      const custom = ev as CustomEvent<ServiceWorker>;
      if (custom.detail) setSwWaiting(custom.detail);
    };

    window.addEventListener('hashchange', onHash);
    window.addEventListener('online', onOnline);
    window.addEventListener('pec-sw-waiting', onSwUpdate);

    let timerId: number | null = null;
    const poll = async () => {
      await refresh();
      if (active) {
        timerId = window.setTimeout(poll, 1000);
      }
    };
    void poll();

    return () => {
      active = false;
      unsub();
      if (timerId !== null) window.clearTimeout(timerId);
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pec-sw-waiting', onSwUpdate);
    };
  }, [refresh, store, syncEngine]);

  const saveStation = useCallback((station: string, operator: string): StationSource => {
    const device = stationInfo?.device || createDeviceId();
    const next: StationSource = {
      device,
      station: station.trim(),
      operator: operator.trim(),
    };
    try {
      localStorage.setItem(STATION_KEY, JSON.stringify(next));
    } catch {
      throw new Error('Ative o armazenamento do navegador para identificar o aparelho.');
    }
    setStationInfo(next);
    return next;
  }, [stationInfo]);

  const updateAlertsEnabled = useCallback((enabled: boolean) => {
    setAlertsEnabled(enabled);
    try {
      localStorage.setItem(ALERTS_KEY, enabled ? 'on' : 'off');
    } catch {
      // Ignore
    }
    if (!enabled) setArrivalsQueue([]);
  }, []);

  const operateOnlineOnly = useCallback(
    async (action: OperateAction): Promise<OperateResult | null> => {
      if (busy) return null;
      if (!onlineRef.current) {
        notify('Esta operação exige conexão ativa com a base local.');
        return null;
      }
      setBusy(true);
      try {
        const result = await postOperate(action);
        applySnapshot(result);
        notify(result.message);
        return result;
      } catch (err) {
        const message = isNetworkFailure(err)
          ? 'Sem confirmação da base. Confira a conexão e tente novamente.'
          : err instanceof Error
            ? err.message
            : 'Falha ao salvar.';
        notify(message);
        await refresh();
        return null;
      } finally {
        setBusy(false);
      }
    },
    [applySnapshot, busy, notify, refresh]
  );

  const checkIn = useCallback(
    async (
      params: { person?: PersonDTO; token?: string },
      source: StationSource
    ): Promise<{ message: string; queuedOffline?: boolean; duplicate?: boolean }> => {
      const clientEventId = createClientEventId();
      const queuedAt = Date.now();
      const action: OperateAction =
        params.token !== undefined
          ? { type: 'chegada', token: params.token, source, clientEventId, queuedAt }
          : { type: 'chegada', id: params.person?.id, source, clientEventId, queuedAt };

      if (onlineRef.current && (typeof navigator === 'undefined' || navigator.onLine)) {
        try {
          const result = await postOperate(action);
          applySnapshot(result);
          notify(result.message);
          if (result.duplicate) playWarningTone();
          else playSuccessTone();
          return { message: result.message, duplicate: result.duplicate };
        } catch (err) {
          if (!isNetworkFailure(err)) {
            const msg = err instanceof Error ? err.message : 'Não foi possível credenciar.';
            notify(msg);
            playWarningTone();
            return { message: msg };
          }
          setOnline(false);
        }
      }

      // Offline ou falha de rede: persiste na fila IndexedDB com o mesmo clientEventId
      if (params.token !== undefined) {
        const knownPeople = dataRef.current?.people || [];
        const queued = await syncEngine.enqueueQr(
          params.token,
          source,
          knownPeople,
          clientEventId,
          queuedAt
        );
        const label = queued.matchedPerson ? queued.matchedPerson.name : 'QR lido';
        const message = queued.alreadyQueued
          ? `Já salvo neste aparelho · ${label}`
          : `Salvo no aparelho · aguardando base (${label})`;
        notify(message);
        if (queued.alreadyQueued) playWarningTone();
        else playSuccessTone();
        return { message, queuedOffline: true };
      }

      if (params.person) {
        const queued = await syncEngine.enqueueManual(
          params.person,
          source,
          clientEventId,
          queuedAt
        );
        const message = queued.alreadyQueued
          ? `Já salvo neste aparelho · ${params.person.name}`
          : `Salvo no aparelho · aguardando base (${params.person.name})`;
        notify(message);
        if (queued.alreadyQueued) playWarningTone();
        else playSuccessTone();
        return { message, queuedOffline: true };
      }

      return { message: 'Cadastro não localizado.' };
    },
    [applySnapshot, notify, syncEngine]
  );

  const applyAppUpdate = useCallback(() => {
    if (!swWaiting) return;
    swWaiting.postMessage({ type: 'SKIP_WAITING' });
    setSwWaiting(null);
  }, [swWaiting]);

  return {
    route,
    data,
    tvData,
    online,
    busy,
    notice,
    notify,
    stationInfo,
    saveStation,
    alertsEnabled,
    updateAlertsEnabled,
    arrivalsQueue,
    dismissArrivals: () => setArrivalsQueue([]),
    offlineItems,
    dismissOfflineItem: (id: string) => syncEngine.dismissItem(id),
    drainOfflineQueue,
    operateOnlineOnly,
    checkIn,
    swWaiting,
    applyAppUpdate,
    configError,
  };
}
