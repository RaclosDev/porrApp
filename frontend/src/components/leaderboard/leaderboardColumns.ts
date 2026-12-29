import type { SortColumn } from '../../hooks/useLeaderboard';
import type { SeasonPhase, TournamentRounds } from '../../types/api';
import { displayRoundLabel } from '../../utils/matchday';
import { WORLD_CUP_2026_FORMAT, playsRound } from '../../utils/firstKnockoutRound';

export interface LeaderboardColumn {
  key: SortColumn;
  label: string;
  shortLabel?: string;
  /** Rótulo del desglose en el móvil, donde las fases van en una línea bajo cada participante. */
  phaseLabel?: string;
  kind: 'total' | 'matchday' | 'detail';
}

/** Rondas de los playoffs de la NFL, abreviadas. */
const NFL_PLAYOFF_SHORT: Record<string, string> = {
  'Ronda de comodines': 'WC',
  'Ronda divisional': 'Div.',
  'Final de conferencia': 'Conf.',
  'Super Bowl': 'SB',
};

/** Rondas eliminatorias: enteras no caben sobre una columna de puntos. */
const KNOCKOUT_SHORT: Record<string, string> = {
  Dieciseisavos: '1/16',
  'Octavos de final': '1/8',
  'Cuartos de final': '1/4',
  Semifinales: 'Semis',
  'Tercer puesto': '3.º',
  'Fase de grupos': 'Grupos',
  'Ronda previa': 'Previa',
  'Primera ronda': 'R1',
  'Segunda ronda': 'R2',
};

/** «Jornada 12» -> «J12»; «Semana 9» (NFL) -> «S9»; «Fecha 2026-03-14» o «Semana 2026-03-14» -> «14/03»; «UFC 335: Oliveira vs. Lopes» -> «335». */
export const compactMatchdayLabel = (label: string | null) => {
  if (!label) return '';
  const jornada = /^jornada\s+(\d+)$/i.exec(label);
  if (jornada) return `J${jornada[1]}`;
  const semana = /^semana\s+(\d+)$/i.exec(label);
  if (semana) return `S${semana[1]}`;
  if (NFL_PLAYOFF_SHORT[label]) return NFL_PLAYOFF_SHORT[label];
  const round = displayRoundLabel(label);
  if (KNOCKOUT_SHORT[round]) return KNOCKOUT_SHORT[round];
  const fecha = /^(?:fecha|semana)\s+(\d{4})-(\d{2})-(\d{2})$/i.exec(label);
  if (fecha) return `${fecha[3]}/${fecha[2]}`;
  const numbered = /^UFC (\d+)/.exec(label);
  if (numbered) return numbered[1];
  if (/\bUFC\b/.test(label)) return 'Vel.';
  return label;
};

/** La fila es del usuario: por id cuando las dos partes lo tienen y, si no, por nombre. */
export function isOwnRow(
  row: { userId?: number | string | null; name?: string },
  userId: number | string | null | undefined,
  userName: string | null | undefined,
): boolean {
  if (row.userId != null && userId != null) return String(row.userId) === String(userId);
  return Boolean(userName) && row.name === userName;
}

interface ColumnOptions {
  isMatchday: boolean;
  ownBracket: boolean;
  pichichi: boolean;
  /** Algún pronóstico tiene puntos de la fase de grupos (solo en los cuadros propios). */
  ownBracketHasGroupPoints: boolean;
  selectedMatchday: string | null;
  /**
   * Columna con los puntos de jornada. En la Fórmula 1 todos los puntos son de Gran Premio y la
   * columna repetiría el total.
   */
  roundPointsColumn?: boolean;
  /**
   * Rondas del torneo con grupos de la liga: una que no juega (dieciseisavos si empieza en octavos)
   * saldría siempre a 0. Sin el dato, las del Mundial 2026.
   */
  tournament?: TournamentRounds | null;
  /** «Solo eliminatorias»: ni la fase de grupos ni sus partidos se predicen. */
  knockoutsOnly?: boolean;
  /** Temporada completa: las fases que juega la liga, cada una con su columna. */
  seasonPhases?: readonly SeasonPhase[];
}

/** Columnas de la tabla según el formato de la liga. */
export function leaderboardColumns({
  isMatchday,
  ownBracket,
  pichichi,
  ownBracketHasGroupPoints,
  selectedMatchday,
  roundPointsColumn = true,
  tournament,
  knockoutsOnly = false,
  seasonPhases,
}: ColumnOptions): LeaderboardColumn[] {
  if (seasonPhases) {
    const phaseColumns: Record<SeasonPhase, LeaderboardColumn> = {
      STANDINGS: { key: 'standings', label: 'Zonas', kind: 'detail' },
      MATCHDAYS: { key: 'matchPoints', label: 'Jornadas', kind: 'detail' },
      KNOCKOUTS: { key: 'r32', label: 'Eliminatorias', kind: 'detail' },
    };
    const order: SeasonPhase[] = ['STANDINGS', 'MATCHDAYS', 'KNOCKOUTS'];
    return [
      { key: 'total', label: 'Total', kind: 'total' },
      ...order.filter((phase) => seasonPhases.includes(phase)).map((phase) => phaseColumns[phase]),
    ];
  }
  const scorerColumn: LeaderboardColumn[] = pichichi
    ? [{ key: 'scorer', label: 'Pichichi', phaseLabel: 'Pich.', kind: 'detail' }]
    : [];
  if (isMatchday) {
    const roundColumn: LeaderboardColumn[] = selectedMatchday
      ? [
          {
            key: 'matchday',
            label: selectedMatchday,
            shortLabel: compactMatchdayLabel(selectedMatchday),
            kind: 'matchday',
          },
        ]
      : roundPointsColumn
        ? [
            {
              key: 'matchPoints',
              label: 'Puntos de jornada',
              shortLabel: 'Jorn.',
              kind: 'detail',
            },
          ]
        : [];
    return [
      { key: 'total', label: 'Total', kind: 'total' },
      ...roundColumn,
      ...scorerColumn.map((column) => ({ ...column, shortLabel: column.phaseLabel })),
    ];
  }
  if (ownBracket) {
    return [
      { key: 'total', label: 'Total', kind: 'total' },
      // Sin fase de grupos (o sin nada que puntuar en ella) la columna sería siempre 0.
      ...(ownBracketHasGroupPoints
        ? [{ key: 'r1', label: 'Grupos', kind: 'detail' } as LeaderboardColumn]
        : []),
      { key: 'r32', label: 'Cuadro', kind: 'detail' },
    ];
  }
  const groupTournamentColumns: LeaderboardColumn[] = [
    { key: 'total', label: 'Total', kind: 'total' },
    { key: 'matchPoints', label: 'Jornadas', phaseLabel: 'Jorn.', kind: 'detail' },
    { key: 'r1', label: 'F.Grupos', phaseLabel: 'Grupos', kind: 'detail' },
    { key: 'r32', label: 'Dieciseisavos', phaseLabel: '1/16', kind: 'detail' },
    { key: 'r16', label: 'Octavos', phaseLabel: '1/8', kind: 'detail' },
    { key: 'qf', label: 'Cuartos', phaseLabel: '1/4', kind: 'detail' },
    { key: 'sf', label: 'Semis', phaseLabel: 'Semis', kind: 'detail' },
    { key: 'finals', label: 'Finales', phaseLabel: 'Final', kind: 'detail' },
    ...scorerColumn,
  ];
  const rounds = tournament ?? WORLD_CUP_2026_FORMAT;
  return groupTournamentColumns.filter(
    ({ key }) =>
      playsRound(rounds, key) && !(knockoutsOnly && (key === 'matchPoints' || key === 'r1')),
  );
}
