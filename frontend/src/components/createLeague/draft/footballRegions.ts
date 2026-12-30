import type { Competition, FootballRegion } from '../../../types/api';
import { foldText } from '../../../utils/text';

/** Zonas del fútbol, en el orden de sus pestañas. */
export const FOOTBALL_REGIONS: { id: FootballRegion; label: string }[] = [
  { id: 'EUROPE', label: 'Europa' },
  { id: 'SOUTH_AMERICA', label: 'Sudamérica' },
  { id: 'NORTH_CENTRAL_AMERICA', label: 'Norte y Centro' },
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
