import toast from 'react-hot-toast';
import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { useActiveLeague, useLeagueRanking, useSession } from '../context/leagueData';
import type { MatchdayPoints, ParticipantScore } from '../types/api';
import { rankMovement } from '../utils/leaderboardRank';
import { keepRound, keptRound } from '../utils/keptRound';
import { rankingMatchday } from '../utils/matchday';
import { canvasToPngBlob, shareOrDownload } from '../utils/shareImage';

/** Fila de la clasificación tal como la pinta la interfaz. */
export interface LeaderboardRow {
  /** id del pronóstico, o `member-<userId>` para miembros sin pronóstico. */
  key: number | string;
  id: number;
  userId: number | null;
  name: string;
  predictionName: string;
  avatarUrl: string;
  points: ParticipantScore & { matchday: number };
  matchdayPoints: number;
  paid: boolean;
  thirdPlaceMatch: string[] | null;
  thirdPlaceWinner: string | null;
  /** Posición entre los que han pagado; '-' si no cuenta. */
  rank?: number | '-';
  /** Puestos que ha subido (o bajado, en negativo) en la general con la última jornada. */
  moved?: number;
}

/** Columnas numéricas por las que se puede ordenar la clasificación. */
export type SortColumn =
  | 'total'
  | 'matchday'
  | 'matchPoints'
  | 'standings'
  | 'r1'
  | 'r32'
  | 'r16'
  | 'qf'
  | 'sf'
  | 'finals'
  | 'scorer';

interface Sort {
  column: SortColumn;
  direction: 'asc' | 'desc';
}

const EMPTY_MATCHDAYS: MatchdayPoints[] = [];

/**
 * Copia de las filas ordenada de mayor a menor por `col`, con la posición de cada una: quien no ha
 * pagado va al final sin posición y los empates comparten puesto. En empate de una columna que no
 * es el total, desempata el total.
 */
function rankRows(list: LeaderboardRow[], col: SortColumn) {
  const rows = list.map((row) => ({ ...row }));
  rows.sort((a, b) => {
    if (a.paid !== b.paid) return a.paid ? -1 : 1;
    const valA = Number(a.points[col]) || 0;
    const valB = Number(b.points[col]) || 0;
    if (valB !== valA) return valB - valA;
    if (col !== 'total') return b.points.total - a.points.total;
    return 0;
  });

  let currentRank = 1;
  let previousVal: number | null = null;
  rows.forEach((r) => {
    if (!r.paid) {
      r.rank = '-';
      return;
    }
    const val = Number(r.points[col]) || 0;
    if (previousVal !== null && val !== previousVal) currentRank++;
    r.rank = currentRank;
    previousVal = val;
  });
  return { rows };
}

export function useLeaderboard() {
  const { activeGroupId, userId, userName } = useSession();
  const {
    activeGroupName,
    activeCompetitionName,
    activeGroupPichichi,
    activeGroupScorerPick,
    activeGroupPoolFormat,
    activeGroupAdminIds,
    loadingGroup,
    leagueKind,
  } = useActiveLeague();
  const { leaderboardData, leaderboardMatchdays, loadingLeaderboard, loadingMatchdays } =
    useLeagueRanking();
  const [sharing, setSharing] = useState(false);
  const [sort, setSort] = useState<Sort>(() => ({
    column: keptRound(activeGroupId) ? 'matchday' : 'total',
    direction: 'desc',
  }));
  const [selectedMatchdayState, setSelectedMatchdayState] = useState<string | null>(() =>
    keptRound(activeGroupId),
  );
  // Con las jornadas llegan el selector, las pestañas y otra columna: sin esperarlas, la tabla saltaría.
  // Los partidos no hacen falta: solo los usa la gráfica, que los espera ella.
  const loading = loadingGroup || loadingLeaderboard || loadingMatchdays;

  const isLeagueAdmin = Boolean(
    userId && activeGroupAdminIds?.some((id) => String(id) === String(userId)),
  );

  const matchdays = Array.isArray(leaderboardMatchdays) ? leaderboardMatchdays : EMPTY_MATCHDAYS;

  // La jornada actual en cuanto alguien puntúa; hasta entonces, la anterior (no todos a cero).
  const currentMatchday = useMemo(() => rankingMatchday(matchdays), [matchdays]);

  // Sin elección explícita se muestra la jornada actual.
  const selectedMatchdayInfo = useMemo(() => {
    if (selectedMatchdayState === null) return currentMatchday;
    return (
      matchdays.find((matchday) => matchday.label === selectedMatchdayState) || currentMatchday
    );
  }, [selectedMatchdayState, matchdays, currentMatchday]);

  // Las pestañas y el selector responden al momento; la tabla y el podio, que en una liga grande
  // tardan en pintarse, van justo detrás sin bloquear el toque.
  // Se aplaza la jornada por su nombre: con un objeto que cambiara en cada pintado no acabaría nunca.
  const selectedMatchday = selectedMatchdayInfo?.label || null;
  const { column: sortColumn, direction: sortDirection } = useDeferredValue(sort);
  const laterLabel = useDeferredValue(selectedMatchday);
  // Al entrar aún no hay jornada anterior que enseñar: se pinta ya la elegida.
  const viewLabel = matchdays.some((matchday) => matchday.label === laterLabel)
    ? laterLabel
    : selectedMatchday;
  const viewMatchday = useMemo(
    () => matchdays.find((matchday) => matchday.label === viewLabel) ?? null,
    [matchdays, viewLabel],
  );
  const matchdayIndex = selectedMatchdayInfo
    ? matchdays.findIndex((matchday) => matchday.label === selectedMatchdayInfo.label)
    : -1;

  // Superviviente, temporada completa y goleador reparten puntos fuera de las jornadas: ahí no se sabe cómo iba la general.
  const moves = useMemo(() => {
    const rows = leaderboardData ?? [];
    const outside =
      activeGroupPoolFormat === 'SURVIVOR' ||
      leagueKind === 'season' ||
      activeGroupPichichi ||
      activeGroupScorerPick ||
      rows.some((row: ParticipantScore) => (row.scorer ?? 0) > 0);
    return rankMovement(outside ? [] : rows, matchdays, currentMatchday);
  }, [
    leaderboardData,
    matchdays,
    currentMatchday,
    activeGroupPoolFormat,
    leagueKind,
    activeGroupPichichi,
    activeGroupScorerPick,
  ]);

  const { results, validResults, generalValidResults, matchdayStats } = useMemo(() => {
    const getMatchdayPoints = (backendScore: ParticipantScore) => {
      if (!viewMatchday || backendScore.id == null) return 0;
      const pointsByPrediction = viewMatchday.pointsByPrediction;
      if (!pointsByPrediction) return 0;
      const value = pointsByPrediction[String(backendScore.id)];
      return Number(value) || 0;
    };

    const list: LeaderboardRow[] = (leaderboardData || []).map((backendScore: ParticipantScore) => {
      const matchdayPoints = getMatchdayPoints(backendScore);
      return {
        key: backendScore.id ?? `member-${backendScore.userId}`,
        id: backendScore.id,
        userId: backendScore.userId,
        name: backendScore.name || 'Anónimo',
        predictionName: backendScore.predictionName || '',
        avatarUrl: backendScore.avatarUrl || '',
        points: { ...backendScore, matchday: matchdayPoints },
        matchdayPoints,
        paid: !backendScore.pending,
        thirdPlaceMatch: backendScore.thirdPlaceMatch,
        thirdPlaceWinner: backendScore.thirdPlaceWinner,
        moved: sortColumn === 'total' ? moves.get(backendScore.id) : undefined,
      };
    });

    const col = sortColumn || 'total';
    const ranked = rankRows(list, col);
    // La general siempre por el total: es la que sale en la imagen para compartir.
    const general = col === 'total' ? ranked : rankRows(list, 'total');
    const rows = ranked.rows;

    // Si el usuario ha pedido orden ascendente (de menor a mayor), reordenamos el array manteniendo las posiciones/rangos reales
    if (sortDirection === 'asc') {
      rows.sort((a, b) => {
        if (a.paid !== b.paid) return a.paid ? -1 : 1;
        const valA = Number(a.points[col]) || 0;
        const valB = Number(b.points[col]) || 0;
        if (valB !== valA) return valA - valB;
        if (col !== 'total') return a.points.total - b.points.total;
        return 0;
      });
    }

    let stats: {
      myPoints: number;
      /** Puesto en la jornada (empates comparten puesto); null si nadie ha puntuado aún. */
      myRank: number | null;
      leader: LeaderboardRow | null;
    } | null = null;
    if (viewMatchday) {
      const paidList = rows.filter((r) => r.paid);
      const namedRows = paidList.filter((r) => Boolean(userName) && r.name === userName);
      const me = userId
        ? paidList.find((r) => r.userId != null && String(r.userId) === String(userId))
        : namedRows.length === 1
          ? namedRows[0]
          : undefined;
      const leader =
        [...paidList]
          .filter((r) => Number(r.points.matchday) > 0)
          .sort(
            (a, b) =>
              Number(b.points.matchday) - Number(a.points.matchday) ||
              Number(b.points.total) - Number(a.points.total),
          )[0] || null;

      const myPoints = Number(me?.points.matchday) || 0;
      // Mismo criterio que la columna de la tabla: puestos densos por puntos de la jornada.
      const scores = [...new Set(paidList.map((r) => Number(r.points.matchday) || 0))].sort(
        (a, b) => b - a,
      );
      stats = {
        myPoints,
        myRank: me && leader ? scores.indexOf(myPoints) + 1 : null,
        leader,
      };
    }

    return {
      results: rows,
      validResults: rows.filter((r) => r.paid),
      generalValidResults: general.rows.filter((r) => r.paid),
      matchdayStats: stats,
    };
  }, [leaderboardData, sortColumn, sortDirection, viewMatchday, userId, userName, moves]);

  const handleShare = async () => {
    setSharing(true);
    try {
      const { drawRanking } = await import('../components/leaderboard/rankingImage');
      const canvas = await drawRanking({
        rows: generalValidResults,
        competitionName: activeCompetitionName,
        leagueName: activeGroupName,
        userId,
        userName,
      });
      const blob = await canvasToPngBlob(canvas);
      await shareOrDownload(blob, 'Clasificacion_Porra.png');
    } catch (e) {
      console.error(e);
      toast.error('Error al generar la imagen para compartir');
    } finally {
      setSharing(false);
    }
  };

  const handleSort = useCallback((column: SortColumn) => {
    setSort((current) => ({
      column,
      direction: current.column === column && current.direction === 'desc' ? 'asc' : 'desc',
    }));
  }, []);

  /** Ordena la clasificación por el total («general») o por los puntos de la jornada elegida. */
  const handleRankingView = useCallback(
    (view: 'general' | 'matchday') => {
      const column = view === 'matchday' ? 'matchday' : 'total';
      if (view === 'general') keepRound(activeGroupId, null);
      // Pedir lo que ya se ve no repinta nada.
      setSort((current) =>
        current.column === column && current.direction === 'desc'
          ? current
          : { column, direction: 'desc' },
      );
    },
    [activeGroupId],
  );

  // Al moverse entre jornadas, la clasificación y el podio pasan a contar esa jornada.
  const handleSelectMatchday = useCallback(
    (label: string) => {
      if (!label) return;
      setSelectedMatchdayState(label);
      keepRound(activeGroupId, label);
      handleRankingView('matchday');
    },
    [handleRankingView, activeGroupId],
  );

  const handleStepMatchday = (direction: 1 | -1) => {
    const nextIndex = matchdayIndex + direction;
    if (nextIndex >= 0 && nextIndex < matchdays.length) {
      setSelectedMatchdayState(matchdays[nextIndex].label);
      keepRound(activeGroupId, matchdays[nextIndex].label);
      handleRankingView('matchday');
    }
  };

  return {
    results,
    loading,
    activeGroupName,
    activeGroupId,
    activeGroupPichichi,
    activeGroupScorerPick,
    activeGroupPoolFormat,
    userId,
    userName,
    isLeagueAdmin,
    sharing,
    handleShare,
    validResults,
    /** Pagados por el total, sea cual sea el orden de la tabla. */
    generalValidResults,
    /** Lo elegido, para los controles. */
    sortColumn: sort.column,
    /** Lo que enseñan la tabla y el podio: lo elegido, un instante después. */
    view: { column: sortColumn, direction: sortDirection, matchday: viewMatchday },
    handleSort,
    matchdays,
    currentMatchday,
    selectedMatchday,
    selectedMatchdayInfo,
    matchdayStats,
    matchdayIndex,
    canGoPrevMatchday: matchdayIndex > 0,
    canGoNextMatchday:
      matchdays.length > 0 && (matchdayIndex === -1 || matchdayIndex < matchdays.length - 1),
    handleSelectMatchday,
    handleRankingView,
    handleStepMatchday,
  };
}
