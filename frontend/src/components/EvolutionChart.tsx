import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { leaderboardLogsQuery } from '../services/queries';
import { customRoundNumber } from '../utils/customBracket';
import { useCustomLock } from '../hooks/useCustomLock';
import PaperLoading from './PaperLoading';
import {
  asCustomBracket,
  buildEvolution,
  buildStages,
  type ChartUser,
  type DrawnBracket,
  type EvolutionChartProps,
  type Selection,
  type TimeScale,
} from './evolution/evolutionData';
import ChartToolbar from './evolution/ChartToolbar';
import StageInspector from './evolution/StageInspector';
import ChartCanvas from './evolution/ChartCanvas';
import ParticipantFilter from './evolution/ParticipantFilter';

export default function EvolutionChart({
  validResults: rows,
  userName,
  allGames: leagueGames,
  groupId,
  tournament,
  leagueKind,
  knockoutsOnly,
  seasonPhases,
}: EvolutionChartProps) {
  const [mode, setMode] = useState<'rank' | 'points'>('rank');
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [boxWidth, setBoxWidth] = useState(320);
  useEffect(() => {
    if (!box) return;
    const measure = () => setBoxWidth(box.clientWidth || 320);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [box]);
  const [timeScale, setTimeScale] = useState<TimeScale>('rounds');

  const allGames = useMemo(
    () => (leagueKind === 'ownBracket' ? asCustomBracket(leagueGames, rows) : leagueGames),
    [leagueKind, leagueGames, rows],
  );
  const season = leagueKind === 'season';
  const drawsKnockouts =
    leagueKind === 'knockoutDraw' || (season && Boolean(seasonPhases?.includes('KNOCKOUTS')));
  const lock = useCustomLock(drawsKnockouts && groupId != null ? String(groupId) : null);
  const rounds = lock.state?.knockoutRounds;
  const drawn = useMemo<DrawnBracket | null>(
    () =>
      drawsKnockouts || season
        ? {
            rounds: (drawsKnockouts && rounds) || [],
            seasonPhases: season ? seasonPhases : undefined,
          }
        : null,
    [drawsKnockouts, season, seasonPhases, rounds],
  );

  const ownBracket = useMemo(
    () => allGames.some((game) => customRoundNumber(game) != null),
    [allGames],
  );
  // La clasificación no trae el registro de puntos: lo piden aparte la escala por partidos y los cuadros
  // propios o sorteados, que solo guardan la suma de todo el cuadro.
  const { data: logs, isLoading: loadingLogs } = useQuery({
    ...leaderboardLogsQuery(groupId ?? ''),
    enabled:
      (timeScale === 'matches' || ownBracket || drawsKnockouts) &&
      groupId != null &&
      groupId !== '',
  });
  const validResults = useMemo(
    () =>
      logs
        ? rows.map((r) => ({
            ...r,
            points: { ...r.points, log: logs[String(r.id)] ?? r.points.log },
          }))
        : rows,
    [rows, logs],
  );
  const [hoveredUser, setHoveredUser] = useState<ChartUser['key'] | null>(null);
  const [hoveredStageIdx, setHoveredStageIdx] = useState<number | null>(null);
  const [zoomLevel, setZoomLevel] = useState(1); // Zoom horizontal de 0.75 a 3.5

  // Default selected: all if <= 10, otherwise top 8 + current user
  const defaultSelected = useMemo(() => {
    if (!validResults || validResults.length === 0) return {};
    const sel: Selection = {};
    validResults.forEach((r, idx) => {
      const isMe = r.name === userName;
      if (validResults.length <= 10 || idx < 8 || isMe) {
        sel[r.key] = true;
      } else {
        sel[r.key] = false;
      }
    });
    return sel;
  }, [validResults, userName]);

  const [selectedUsers, setSelectedUsers] = useState(defaultSelected);

  useEffect(() => {
    if (Object.keys(selectedUsers).length === 0 && validResults.length > 0) {
      setTimeout(() => setSelectedUsers(defaultSelected), 0);
    }
  }, [defaultSelected, selectedUsers, validResults.length]);

  const toggleUser = (key: ChartUser['key']) => {
    setSelectedUsers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const selectAll = () => {
    const sel: Selection = {};
    validResults.forEach((r) => (sel[r.key] = true));
    setSelectedUsers(sel);
  };

  const selectNone = () => {
    const sel: Selection = {};
    validResults.forEach((r) => (sel[r.key] = false));
    setSelectedUsers(sel);
  };

  const selectTopN = (n: number) => {
    const sel: Selection = {};
    validResults.forEach((r, idx) => {
      sel[r.key] = idx < n || r.name === userName;
    });
    setSelectedUsers(sel);
  };

  const activeStages = useMemo(
    () =>
      buildStages(timeScale, validResults, allGames, tournament ?? undefined, drawn, knockoutsOnly),
    [timeScale, allGames, validResults, tournament, drawn, knockoutsOnly],
  );

  const evolutionData = useMemo(
    () =>
      buildEvolution(
        validResults,
        userName,
        timeScale,
        activeStages,
        selectedUsers,
        allGames,
        drawn,
      ),
    [drawn, allGames, validResults, userName, timeScale, activeStages, selectedUsers],
  );

  const { users, yMin, yMax, yGridLines, maxRank } = evolutionData;

  // A tamaño real, no a escala: en el móvil la letra se lee y, si las etapas no caben, se desliza.
  const padding = { top: 24, right: 42, bottom: 36, left: mode === 'rank' ? 40 : 60 };
  const labels = activeStages.filter((stage) => stage.showLabel).length;
  const natural = Math.max(
    boxWidth,
    padding.left + padding.right + (labels - 1) * 84,
    timeScale === 'matches' ? 750 : 0,
  );
  const width = Math.max(boxWidth, Math.round(natural * zoomLevel));
  const height = boxWidth < 640 ? 300 : 350;
  const chartW = width - padding.left - padding.right;
  const chartH = height - padding.top - padding.bottom;

  const getX = (idx: number) =>
    padding.left + (idx / Math.max(activeStages.length - 1, 1)) * chartW;

  const getY = (val: number, isRank: boolean) => {
    if (isRank) {
      if (maxRank === 1) return padding.top + chartH / 2;
      return padding.top + ((val - 1) / (maxRank - 1)) * chartH;
    } else {
      const range = Math.max(yMax - yMin, 1);
      return padding.top + chartH - ((val - yMin) / range) * chartH;
    }
  };

  const currentInspectedStage = hoveredStageIdx !== null ? activeStages[hoveredStageIdx] : null;
  const inspectedIdx = hoveredStageIdx ?? 0;

  // Las rondas salen de sus cruces y del registro: hasta tenerlos se diría «Eliminatorias» un instante.
  if (drawsKnockouts && groupId != null && (loadingLogs || (!lock.state && !lock.failed)))
    return <PaperLoading embedded label="Cargando gráfica" />;

  // Sin rondas ni puntos sería un punto suelto. Puede haber jornadas o cruces jugados sin puntuar.
  if (
    activeStages.length < 2 &&
    !activeStages[0]?.gameIds?.length &&
    activeStages[0]?.mIdx == null &&
    rows.every((row) => !Number(row.points.total))
  )
    return (
      <p className="m-0 p-5 text-center text-muted">
        {season ? 'Aún no hay puntos.' : 'Aún no hay rondas jugadas.'}
      </p>
    );

  return (
    <div ref={setBox} className="w-full pt-2">
      <ChartToolbar
        mode={mode}
        setMode={setMode}
        timeScale={timeScale}
        setTimeScale={setTimeScale}
        zoomLevel={zoomLevel}
        setZoomLevel={setZoomLevel}
        setHoveredStageIdx={setHoveredStageIdx}
      />

      <StageInspector
        mode={mode}
        setHoveredStageIdx={setHoveredStageIdx}
        selectedUsers={selectedUsers}
        users={users}
        currentInspectedStage={currentInspectedStage}
        inspectedIdx={inspectedIdx}
      />

      <ChartCanvas
        mode={mode}
        timeScale={timeScale}
        hoveredUser={hoveredUser}
        setHoveredUser={setHoveredUser}
        hoveredStageIdx={hoveredStageIdx}
        setHoveredStageIdx={setHoveredStageIdx}
        selectedUsers={selectedUsers}
        activeStages={activeStages}
        users={users}
        yGridLines={yGridLines}
        maxRank={maxRank}
        width={width}
        height={height}
        padding={padding}
        chartW={chartW}
        chartH={chartH}
        getX={getX}
        getY={getY}
      />

      <ParticipantFilter
        mode={mode}
        hoveredUser={hoveredUser}
        setHoveredUser={setHoveredUser}
        selectedUsers={selectedUsers}
        toggleUser={toggleUser}
        selectAll={selectAll}
        selectNone={selectNone}
        selectTopN={selectTopN}
        activeStages={activeStages}
        users={users}
      />
    </div>
  );
}
