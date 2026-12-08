import type {
  AuthorityImportDraft,
  CallStage,
  InvitationTheme,
  NomineeImportDraft,
  PersonCategory,
} from './domain';

export interface StationSource {
  device: string;
  station: string;
  operator: string;
}

export interface PersonDTO {
  id: number;
  externalId: string;
  badgeId: string | null;
  sector: string | null;
  vipTier: string | null;
  name: string;
  role?: string;
  team: string;
  category: PersonCategory;
  theme: InvitationTheme;
  time: number;
  arrival?: string;
  origin?: StationSource;
  tokenHash: string;
}

export interface AuditEventDTO {
  revision: number;
  id: number;
  type: 'chegada' | 'reverter';
  time: number;
  queuedAt?: number | null;
  source: StationSource;
  method: 'QR' | 'Manual';
}

export interface CallState {
  stage: CallStage;
  team?: string;
  category?: string;
}

export interface SnapshotDTO {
  revision: number;
  call: CallState;
  demo: boolean;
  history: AuditEventDTO[];
  people: PersonDTO[];
}

export interface TvSnapshotDTO {
  revision: number;
  call: CallState;
}

export interface HealthDTO {
  ok: boolean;
  revision: number;
  db: 'sqlite' | 'supabase';
  mode: 'demo' | 'evento';
}

export type OperateAction =
  | {
      type: 'chegada';
      token?: string;
      id?: number;
      source: StationSource;
      clientEventId?: string;
      queuedAt?: number;
    }
  | {
      type: 'reverter';
      id: number;
      arrival: string;
      source: StationSource;
    }
  | {
      type: 'chamada';
      stage: CallStage;
      team?: string;
      category?: string;
      revision: number;
    }
  | {
      type: 'importar';
      rows: Array<
        Pick<AuthorityImportDraft, 'name' | 'role'> &
          Partial<Pick<AuthorityImportDraft, 'badgeId' | 'sector' | 'vipTier' | 'theme'>>
      >;
      theme: InvitationTheme;
    }
  | {
      type: 'importar_indicados';
      rows: NomineeImportDraft[];
    }
  | {
      type: 'editar_pessoa';
      id: number;
      name: string;
      role?: string;
      badgeId?: string;
      sector?: string;
      theme?: InvitationTheme;
      team?: string;
      category?: string;
    };

export interface OperateResult extends SnapshotDTO {
  message: string;
  duplicate?: boolean;
  idempotentReplay?: boolean;
  confirmed?: boolean;
}

export type SampleRequest =
  | {
      kind?: 'autoridade';
      name: string;
      role: string;
      badgeId?: string;
      theme: InvitationTheme;
    };

export type OfflineQueueStatus = 'pending' | 'syncing' | 'duplicate' | 'rejected';

export interface OfflineQueueItem {
  clientEventId: string;
  queuedAt: number;
  method: 'QR' | 'Manual';
  token?: string;
  personId?: number;
  tokenHash?: string;
  displayName?: string;
  displayDetail?: string;
  isAuthority?: boolean;
  source: StationSource;
  status: OfflineQueueStatus;
  errorMessage?: string;
  attempts: number;
}
