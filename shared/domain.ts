export const NOMINEE_CATEGORIES = [
  'Atleta masculino',
  'Atleta feminino',
  'Atleta masculino PcD',
  'Atleta feminino PcD',
  'Técnico',
] as const;

export type NomineeCategory = (typeof NOMINEE_CATEGORIES)[number];

export const AUTHORITY_CATEGORY = 'Autoridade' as const;
export type PersonCategory = NomineeCategory | typeof AUTHORITY_CATEGORY;

export type InvitationTheme = 'dourado' | 'prata';
export type CallStage = 'Espera' | 'Preparação' | 'Chamada';

export const MAX_NAME_LENGTH = 120;
export const MAX_ROLE_LENGTH = 180;
export const MAX_TEAM_LENGTH = 120;
export const MAX_BADGE_ID_LENGTH = 24;
export const MAX_SECTOR_LENGTH = 140;
export const MAX_SOURCE_LENGTH = 80;
export const MAX_IMPORT_ROWS = 500;

export function normalizeText(value: string): string {
  return value
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function isValidText(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= maxLength;
}

export function categoryLabel(category: string): string {
  if (category === 'Atleta feminino PcD') {
    return 'Atleta feminina com deficiência (PcD)';
  }
  if (category === 'Atleta masculino PcD') {
    return 'Atleta masculino com deficiência (PcD)';
  }
  return category;
}

const CATEGORY_ALIASES = new Map<string, NomineeCategory>([
  ['atleta masculino', 'Atleta masculino'],
  ['atleta feminino', 'Atleta feminino'],
  ['atleta feminina', 'Atleta feminino'],
  ['atleta masculino pcd', 'Atleta masculino PcD'],
  ['atleta masculino com deficiencia (pcd)', 'Atleta masculino PcD'],
  ['atleta masculino com deficiencia pcd', 'Atleta masculino PcD'],
  ['atleta masculino com deficiencia', 'Atleta masculino PcD'],
  ['atleta feminino pcd', 'Atleta feminino PcD'],
  ['atleta feminina pcd', 'Atleta feminino PcD'],
  ['atleta feminina com deficiencia (pcd)', 'Atleta feminino PcD'],
  ['atleta feminino com deficiencia (pcd)', 'Atleta feminino PcD'],
  ['atleta feminina com deficiencia pcd', 'Atleta feminino PcD'],
  ['atleta feminina com deficiencia', 'Atleta feminino PcD'],
  ['tecnico', 'Técnico'],
  ['tecnico(a)', 'Técnico'],
  ['tecnica', 'Técnico'],
]);

export function parseNomineeCategory(raw: string): NomineeCategory | null {
  if (!raw) return null;
  const normalized = normalizeText(raw);
  return CATEGORY_ALIASES.get(normalized) ?? null;
}

export function inferAuthorityTheme(
  categoryRaw: string | undefined,
  fallback: InvitationTheme = 'dourado'
): InvitationTheme {
  const norm = normalizeText(categoryRaw || '');
  if (!norm) return fallback;
  if (norm.includes('very vip') || norm.includes('vvip') || norm.includes('dourad')) {
    return 'dourado';
  }
  if (norm === 'vip' || norm.includes('prata')) {
    return 'prata';
  }
  return fallback;
}

export function formatBadgeId(
  badgeId: string | null | undefined,
  numericId: number
): string {
  const cleaned = (badgeId || '').trim();
  if (cleaned) {
    if (/^\d+$/.test(cleaned)) {
      return cleaned.padStart(3, '0');
    }
    return cleaned;
  }
  return String(numericId + 1).padStart(3, '0');
}

export interface AuthorityImportDraft {
  badgeId: string;
  sector: string;
  name: string;
  role: string;
  vipTier: string;
  theme: InvitationTheme;
}

export interface NomineeImportDraft {
  name: string;
  team: string;
  category: NomineeCategory | string;
}

export function authorityDuplicateKey(row: {
  name: string;
  role?: string;
  badgeId?: string;
}): string {
  const base = normalizeText(row.name) + '|' + normalizeText(row.role || '');
  const badge = normalizeText(row.badgeId || '');
  return badge ? `${badge}|${base}` : base;
}

export function nomineeDuplicateKey(row: {
  name: string;
  team: string;
  category: string;
}): string {
  return (
    normalizeText(row.name) +
    '|' +
    normalizeText(row.team) +
    '|' +
    normalizeText(row.category)
  );
}

function findHeaderIndex(headers: string[], candidates: string[]): number {
  const normalized = headers.map((h) => normalizeText(h));
  for (const candidate of candidates) {
    const exactIdx = normalized.findIndex((h) => h === candidate);
    if (exactIdx !== -1) return exactIdx;
  }
  for (const candidate of candidates) {
    if (candidate.length <= 2) continue;
    const prefixIdx = normalized.findIndex(
      (h) => h.startsWith(candidate + ' ') || h.startsWith(candidate + '/') || h.includes(candidate)
    );
    if (prefixIdx !== -1) return prefixIdx;
  }
  return -1;
}

export function extractAuthorityRowsFromTable(
  headerRow: string[],
  dataRows: string[][],
  fallbackTheme: InvitationTheme = 'dourado'
): AuthorityImportDraft[] {
  const idxId = findHeaderIndex(headerRow, ['nº', 'n°', 'no', 'numero', 'id']);
  const idxSector = findHeaderIndex(headerRow, ['setor', 'vaga']);
  const idxName = findHeaderIndex(headerRow, ['nome completo', 'nome']);
  const idxRole = findHeaderIndex(headerRow, ['cargo / funcao', 'cargo', 'funcao']);
  const idxCategory = findHeaderIndex(headerRow, ['categoria', 'tipo', 'modelo']);

  if (idxName === -1 || idxRole === -1) {
    throw new Error('A primeira linha deve conter as colunas Nome e Cargo.');
  }

  const out: AuthorityImportDraft[] = [];
  for (const row of dataRows) {
    const badgeId = idxId !== -1 ? (row[idxId] ?? '').trim() : '';
    const sector = idxSector !== -1 ? (row[idxSector] ?? '').trim() : '';
    const name = (row[idxName] ?? '').trim();
    const role = (row[idxRole] ?? '').trim();
    const vipTier = idxCategory !== -1 ? (row[idxCategory] ?? '').trim() : '';

    if (!badgeId && !sector && !name && !role && !vipTier) {
      continue;
    }

    out.push({
      badgeId,
      sector,
      name,
      role,
      vipTier,
      theme: inferAuthorityTheme(vipTier, fallbackTheme),
    });
  }
  return out;
}

export function extractNomineeRowsFromTable(
  headerRow: string[],
  dataRows: string[][]
): NomineeImportDraft[] {
  const idxName = findHeaderIndex(headerRow, ['nome completo', 'nome']);
  const idxTeam = findHeaderIndex(headerRow, ['federacao', 'modalidade', 'equipe']);
  const idxCategory = findHeaderIndex(headerRow, ['categoria']);

  if (idxName === -1 || idxTeam === -1 || idxCategory === -1) {
    throw new Error('A primeira linha deve conter as colunas Nome, Federação e Categoria.');
  }

  const out: NomineeImportDraft[] = [];
  for (const row of dataRows) {
    const name = (row[idxName] ?? '').trim();
    const team = (row[idxTeam] ?? '').trim();
    const rawCat = (row[idxCategory] ?? '').trim();
    if (!name && !team && !rawCat) continue;

    out.push({
      name,
      team,
      category: parseNomineeCategory(rawCat) ?? rawCat,
    });
  }
  return out;
}
