import type { Group } from '../types/api';
import { isScoreboardLeague } from './scoreboardLeague';

/** Bandera del país de la competición; sin país conocido, la liga muestra su monograma. */
export function getCompetitionBadge(competitionName: string | null | undefined) {
  if (!competitionName) return null;
  const lower = competitionName.toLowerCase();
  if (lower.includes('laliga') || lower.includes('copa del rey') || lower.includes('españa'))
    return '🇪🇸';
  if (lower.includes('premier') || lower.includes('inglaterra')) return '🏴󠁧󠁢󠁥󠁮󠁧󠁿';
  if (lower.includes('champions') || lower.includes('europa') || lower.includes('conference'))
    return '🇪🇺';
  if (lower.includes('serie a') || lower.includes('italia')) return '🇮🇹';
  if (lower.includes('bundesliga') || lower.includes('alemania')) return '🇩🇪';
  if (lower.includes('ligue 1') || lower.includes('francia')) return '🇫🇷';
  if (lower.includes('mex') || lower.includes('bbva')) return '🇲🇽';
  if (lower.includes('mls') || lower.includes('usa')) return '🇺🇸';
  return null;
}

/** Emblema de una liga sin foto: el mismo en la cabecera, en su desplegable y en Mis ligas. */
export function leagueBadge(group: Group) {
  if (group.kind === 'POKER') return '♠️';
  if (isScoreboardLeague(group)) return '🎲';
  return group.multiCompetition ? null : getCompetitionBadge(group.competitionName);
}
