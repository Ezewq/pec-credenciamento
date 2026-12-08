import type { PersonDTO } from '../../../shared/contracts';
import { categoryLabel } from '../../../shared/domain';

export function personTitle(person: PersonDTO): string {
  return person.name || `Federação de ${person.team}`;
}

export function personDetail(person: PersonDTO): string {
  if (person.category === 'Autoridade') {
    return person.role || person.team;
  }
  return `${person.team} · ${categoryLabel(person.category)}`;
}

export function formatClock(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Fortaleza',
  });
}
