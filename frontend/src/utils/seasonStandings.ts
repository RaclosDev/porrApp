import type { SeasonStandingsTable } from '../types/api';

/** Predicción de zonas: tabla -> zona -> ids de equipo, en el orden en que se eligieron. */
export type ZonePicks = Record<string, Record<string, number[]>>;

/** Zona en la que está elegido un equipo de una tabla; null si no está en ninguna. */
export function pickedZone(picks: ZonePicks, table: string, teamId: number): string | null {
  const zones = picks[table] ?? {};
  for (const [zone, teams] of Object.entries(zones)) if (teams.includes(teamId)) return zone;
  return null;
}

/** Equipos elegidos en una zona de una tabla. */
export const zoneCount = (picks: ZonePicks, table: string, zone: string) =>
  picks[table]?.[zone]?.length ?? 0;

/**
 * Pasa un equipo a una zona: si ya estaba en ella, la deja libre; si estaba en otra, lo mueve. Una zona
 * llena no admite más equipos (`full`), y las elecciones no cambian.
 */
export function assignZone(
  picks: ZonePicks,
  table: SeasonStandingsTable,
  teamId: number,
  zone: string,
): { picks: ZonePicks; full: boolean } {
  const target = table.zones.find((item) => item.key === zone);
  if (!target) return { picks, full: false };
  const current = pickedZone(picks, table.key, teamId);
  const zones = { ...(picks[table.key] ?? {}) };
  if (current === zone) {
    zones[zone] = zones[zone].filter((id) => id !== teamId);
    return { picks: { ...picks, [table.key]: zones }, full: false };
  }
  if ((zones[zone]?.length ?? 0) >= target.places) return { picks, full: true };
  if (current) zones[current] = zones[current].filter((id) => id !== teamId);
  zones[zone] = [...(zones[zone] ?? []), teamId];
  return { picks: { ...picks, [table.key]: zones }, full: false };
}

/** Todas las zonas que se eligen están llenas: la última se deduce sola. */
export const tableComplete = (picks: ZonePicks, table: SeasonStandingsTable) =>
  table.zones.every((zone) => zoneCount(picks, table.key, zone.key) >= zone.places);

/** Elecciones sin tablas ni zonas vacías, ni equipos que ya no juegan la tabla: lo que se guarda. */
export function cleanZonePicks(picks: ZonePicks, tables: SeasonStandingsTable[]): ZonePicks {
  const clean: ZonePicks = {};
  for (const table of tables) {
    const teams = new Set(table.teams.map((team) => team.id));
    const zones: Record<string, number[]> = {};
    for (const zone of table.zones) {
      const chosen = (picks[table.key]?.[zone.key] ?? []).filter((id) => teams.has(id));
      if (chosen.length) zones[zone.key] = chosen.slice(0, zone.places);
    }
    if (Object.keys(zones).length) clean[table.key] = zones;
  }
  return clean;
}

/** Equipos elegidos en todas las tablas, para el resumen («20 de 24»). */
export function zoneProgress(picks: ZonePicks, tables: SeasonStandingsTable[]) {
  let chosen = 0;
  let total = 0;
  for (const table of tables) {
    for (const zone of table.zones) {
      chosen += Math.min(zone.places, zoneCount(picks, table.key, zone.key));
      total += zone.places;
    }
  }
  return { chosen, total };
}
