import type { LeagueStanding, StandingsZone } from '../types/api';

/**
 * Zonas que aparecen en una tabla (quién pasa, quién juega la eliminatoria previa, quién cae), en el orden en
 * que salen: la leyenda de la tabla. Las fija el servidor por competición y temporada, en cada fila.
 */
export function zonesInTable(rows: LeagueStanding[]): StandingsZone[] {
  const zones = new Map<string, StandingsZone>();
  for (const row of rows) {
    if (row.zone && !zones.has(row.zone.key)) zones.set(row.zone.key, row.zone);
  }
  return [...zones.values()];
}
