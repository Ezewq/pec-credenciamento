import { createHash, randomBytes } from 'node:crypto';
import { MAX_SOURCE_LENGTH, isValidText } from '../../shared/domain';
import type { PersonDTO, StationSource } from '../../shared/contracts';

export class HttpError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface StoredPerson extends PersonDTO {
  token: string;
}

export function bad(message: string, status = 400): never {
  throw new HttpError(message, status);
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function generateToken(): string {
  return 'PEC26-' + randomBytes(16).toString('hex');
}

export function validateSource(source: unknown): StationSource {
  if (!source || typeof source !== 'object') {
    bad('Identifique o posto e o operador.');
  }
  const s = source as Record<string, unknown>;
  if (
    !isValidText(s.device, MAX_SOURCE_LENGTH) ||
    !isValidText(s.station, MAX_SOURCE_LENGTH) ||
    !isValidText(s.operator, MAX_SOURCE_LENGTH)
  ) {
    bad('Identifique o posto e o operador.');
  }
  return {
    device: s.device.trim(),
    station: s.station.trim(),
    operator: s.operator.trim(),
  };
}

export function formatFortalezaTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('pt-BR', {
    timeZone: 'America/Fortaleza',
  });
}
