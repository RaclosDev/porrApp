import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchCompetitions, fetchLeaderboard, fetchMatches } from '../services/api';
import { featuredGroupQuery, leaguePredictionsQuery } from '../services/queries';
import { queryKeys } from '../services/queryKeys';
import { toGroupStageEntries } from '../utils/groupStageBracket';
import type { Match } from '../types/api';
import type { StickerLeader } from '../components/StickerCard';

type LandingLeader = StickerLeader;

interface ChampionPick {
  team: string;
  count: number;
  total: number;
}

/**
 * Datos reales de la liga pública destacada para la portada: los primeros de la clasificación, el campeón
 * más elegido y los próximos partidos de LaLiga. Todo son lecturas públicas.
 */
export function useLandingData() {
  const featured = useQuery(featuredGroupQuery());
  const leagueId = featured.data ? String(featured.data.id) : null;
  const leaderboard = useQuery({
    queryKey: queryKeys.leaderboard(leagueId),
    queryFn: () => fetchLeaderboard(leagueId),
    enabled: leagueId != null,
    staleTime: 60_000,
    retry: 1,
  });
  const predictions = useQuery(leaguePredictionsQuery(leagueId));
  const competitions = useQuery({
    queryKey: queryKeys.competitions(),
    queryFn: fetchCompetitions,
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const competitionId = competitions.data?.find((item) => item.externalId === 'esp.1')?.id;
  const fixtures = useQuery({
    queryKey: queryKeys.matches(competitionId ?? null),
    queryFn: () => (competitionId == null ? Promise.resolve([]) : fetchMatches(competitionId)),
    enabled: competitionId != null,
    staleTime: 5 * 60_000,
    retry: 1,
  });

  const leaders = useMemo<LandingLeader[]>(() => {
    const rows = [...(leaderboard.data ?? [])].sort((a, b) => b.total - a.total);
    return rows.slice(0, 5).map((row, index) => ({
      rank: index + 1,
      userId: row.userId,
      name: row.name,
      avatarUrl: row.avatarUrl,
      total: row.total,
    }));
  }, [leaderboard.data]);

  const champion = useMemo<ChampionPick | null>(() => {
    const entries = toGroupStageEntries(predictions.data ?? [], false);
    const votes = new Map<string, number>();
    for (const entry of entries) {
      // La última ronda del cuadro es la final: quien la pasa es el campeón.
      const champion = entry.picks[entry.picks.length - 1][0];
      if (champion) votes.set(champion, (votes.get(champion) ?? 0) + 1);
    }
    const total = [...votes.values()].reduce((sum, count) => sum + count, 0);
    const [best] = [...votes].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'));
    return best ? { team: best[0], count: best[1], total } : null;
  }, [predictions.data]);

  const nextFixtures = useMemo<Match[]>(() => nextRound(fixtures.data ?? []), [fixtures.data]);

  return {
    leaders,
    leagueName: featured.data?.name ?? null,
    participants: leaderboard.data?.length ?? 0,
    champion,
    nextFixtures,
    loading: featured.isPending || (leagueId != null && leaderboard.isPending),
    error: featured.isError || leaderboard.isError,
  };
}

/** Los tres primeros partidos de la próxima jornada que aún no ha empezado. */
export function nextRound(matches: Match[]): Match[] {
  const now = Date.now();
  const upcoming = matches
    .filter((m) => !m.finished && m.date && new Date(m.date).getTime() > now)
    .sort((a, b) => Date.parse(a.date!) - Date.parse(b.date!));
  const round = upcoming[0]?.round;
  if (!round) return [];
  return upcoming.filter((m) => m.round === round).slice(0, 3);
}
