import type { Group } from '../types/api';

/** Las competiciones de las que toma partidos una liga. */
export const competitionsOf = (group: Group | undefined): Set<number> =>
  new Set(
    group?.competitions?.length
      ? group.competitions.map((competition) => competition.id)
      : group?.competitionId != null
        ? [group.competitionId]
        : [],
  );

/** Otra liga en la que se predice partido a partido y que comparte alguna competición. */
export const sharesMatches = (group: Group, competitions: Set<number>): boolean =>
  group.poolFormat !== 'SURVIVOR' &&
  !group.isLocked &&
  [...competitionsOf(group)].some((id) => competitions.has(id));
