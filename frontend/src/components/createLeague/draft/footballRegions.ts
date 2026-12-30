import type { Competition, FootballRegion } from '../../../types/api';
import { foldText } from '../../../utils/text';

/** Zonas del fútbol, en el orden de sus pestañas. */
export const FOOTBALL_REGIONS: { id: FootballRegion; label: string; international: string }[] = [
  { id: 'EUROPE', label: 'Europa', international: 'Competiciones europeas' },
  { id: 'SOUTH_AMERICA', label: 'Sudamérica', international: 'Competiciones sudamericanas' },
  { id: 'NORTH_CENTRAL_AMERICA', label: 'Norte y Centro', international: 'Internacionales' },
];

const SOUTH_AMERICA =
  /^(America\/(Argentina\/.+|Buenos_Aires|Catamarca|Cordoba|Jujuy|Mendoza|Rosario|Sao_Paulo|Bahia|Belem|Fortaleza|Recife|Maceio|Araguaina|Santarem|Manaus|Cuiaba|Campo_Grande|Porto_Velho|Boa_Vista|Rio_Branco|Eirunepe|Noronha|Bogota|Santiago|Punta_Arenas|Coyhaique|Montevideo|Lima|Guayaquil|Asuncion|La_Paz|Caracas|Guyana|Paramaribo|Cayenne)|Pacific\/(Galapagos|Easter))$/;

/** Zona que se abre según dónde está el dispositivo; fuera de América, Europa. */
export function regionOfTimeZone(timeZone: string): FootballRegion {
  if (SOUTH_AMERICA.test(timeZone)) return 'SOUTH_AMERICA';
  return timeZone.startsWith('America/') ? 'NORTH_CENTRAL_AMERICA' : 'EUROPE';
}

/** Las copas continentales traen el continente en vez de un país. */
const CONTINENTS = new Set(['Europa', 'Sudamérica', 'Norte y Centroamérica']);

/**
 * Lo que distingue a una competición debajo de su nombre: el país, salvo que el nombre ya lo diga o sea una copa
 * de todo el continente, y el torneo que se juega («México · Clausura 2027»).
 */
export function competitionDetail({
  name,
  tournament,
  football,
  finished,
}: Competition): string | null {
  const country = football?.country;
  // «Liga AUF Uruguaya» y «Brasileirão» ya dicen de dónde son: basta con el principio del país.
  const named = country && foldText(name).includes(foldText(country).slice(0, 6));
  const continental = country && CONTINENTS.has(country);
  return (
    [!named && !continental && country, !finished && tournament].filter(Boolean).join(' · ') || null
  );
}

/** Competición de varios países (Champions, Libertadores…), no de uno. */
export const isInternational = ({ football }: Competition) =>
  Boolean(football?.country && CONTINENTS.has(football.country));

/** Las que todo el mundo llama por un nombre más corto que el oficial. */
const SHORT_NAMES: Record<string, string> = {
  'esp.1': 'LaLiga',
  'mex.1': 'Liga MX',
  'uefa.champions': 'Champions League',
  'uefa.europa': 'Europa League',
  'uefa.europa.conf': 'Conference League',
  'conmebol.libertadores': 'Libertadores',
  'conmebol.sudamericana': 'Sudamericana',
  'concacaf.champions': 'Concacaf Champions',
};

/**
 * Nombre y dato de una ficha pequeña, para que quepan dos por fila. Las ligas de América se conocen por su país
 * («Colombia»), no por su nombre oficial («Primera A de Colombia»).
 */
export function competitionTile(competition: Competition): {
  title: string;
  detail: string | null;
} {
  const { name, externalId, football, tournament, finished } = competition;
  const country = football && !isInternational(competition) ? football.country : null;
  const current = finished ? null : tournament;
  const short = SHORT_NAMES[externalId];
  if (short || !country) return { title: short ?? name, detail: current ?? country };
  if (football?.region === 'EUROPE' || externalId === 'usa.1') {
    return { title: name, detail: externalId === 'usa.1' ? 'EE. UU.' : country };
  }
  // «Primera División de Chile» debajo de «Chile» lo repetiría.
  const league = name.replace(new RegExp(`( de)? ${country}$`), '').replace(/ Serie A$/, '');
  return { title: country, detail: finished ? null : (current ?? league) };
}

/** Busca por nombre, país o torneo, sin tildes; con varias palabras, tienen que estar todas. */
export function matchesCompetition(
  { name, tournament, football }: Competition,
  query: string,
): boolean {
  const text = foldText([name, football?.country, tournament].filter(Boolean).join(' '));
  return foldText(query)
    .split(/\s+/)
    .every((word) => text.includes(word));
}
