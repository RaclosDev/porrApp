/**
 * Contrato JSON de la API. Cada tipo refleja un DTO del backend
 * (paquete app.porrapp.dto); los nombres de campo coinciden con el JSON.
 */

export type PoolFormat =
  'FULL_BRACKET' | 'KNOCKOUTS_ONLY' | 'MATCH_DAY' | 'SURVIVOR' | 'GRAND_PRIX' | 'SEASON';
/**
 * Fases de una liga de temporada completa (`SEASON`): zonas de la fase regular, sus jornadas y quién pasa
 * cada eliminatoria.
 */
export type SeasonPhase = 'STANDINGS' | 'MATCHDAYS' | 'KNOCKOUTS';
/** RACE: Fórmula 1, Gran Premio a Gran Premio. */
/** `EVENTS`: competición por veladas (la UFC), cada velada es una jornada con su nombre. */
type CompetitionFormat = 'LEAGUE' | 'TOURNAMENT' | 'RACE' | 'EVENTS';
export type PaymentStatus = 'PAID' | 'PENDING';

export interface StatusResponse {
  status: string;
  message?: string;
}

// --- Usuario y sesión ---

export interface LoginResponse {
  token: string;
  userId: number;
  participantName: string;
  status: 'login_success';
  lastSelectedGroupId: number;
  avatarUrl: string;
}

export interface Me {
  /** La cuenta puede abrir el panel de gestión. */
  admin?: boolean;
  profileSetupCompleted: boolean;
  userId: number;
  participantName: string;
  lastSelectedGroupId: number | null;
  avatarUrl: string | null;
}

export interface ProfileResponse {
  status: string;
  participantName: string;
  avatarUrl: string | null;
}

export interface UserPreferences {
  lastSelectedGroupId: number | null;
}

// --- Competiciones y partidos ---

/** Deporte de una competición oficial (`Sport` en el servidor). */
export type Sport =
  | 'FOOTBALL'
  | 'LEAGUE_OF_LEGENDS'
  | 'FORMULA_1'
  | 'BASKETBALL'
  | 'AMERICAN_FOOTBALL'
  | 'TENNIS'
  | 'MMA';

/** Cuadro de un torneo de tenis (`CompetitionDTO.TennisInfo` en el servidor). */
export interface TennisInfo {
  /** Id del torneo en ESPN: los dos cuadros de un torneo lo comparten. */
  tournamentId: number;
  /** Nombre del torneo, sin el cuadro. */
  tournament: string;
  level: 'GRAND_SLAM' | 'MASTERS_1000' | 'FINALS';
  draw: 'MEN' | 'WOMEN';
  /** Sets que hay que ganar: 3 en los Grand Slams masculinos, 2 en el resto. */
  setsToWin: number;
  /** Fechas de la edición actual (la que se juega o la próxima); null si ESPN no la tiene. */
  startDate: string | null;
  endDate: string | null;
}

export interface Competition {
  id: number;
  name: string;
  externalId: string;
  formatType: CompetitionFormat;
  /** Lo manda `GET /competitions`; falta en datos guardados antes de existir. */
  sport?: Sport;
  /** Ya se han jugado todos sus partidos importados. */
  finished?: boolean;
  /** Si tiene fase de grupos; null mientras no haya partidos importados. */
  groupStage?: boolean | null;
  /** Sus eliminatorias se sortean ronda a ronda (Champions, Copa del Rey…): se pronostican ronda a ronda. */
  knockoutDraw?: boolean;
  /** Torneo con fase de grupos que se predice entero antes de empezar (grupos, terceros y cuadro). */
  groupTournament?: boolean;
  /** Rondas eliminatorias de ese torneo con grupos; null si la competición no lo es. */
  tournamentRounds?: TournamentRounds | null;
  /** Torneo y cuadro de un torneo de tenis; null en otros deportes. */
  tennis?: TennisInfo | null;
  /**
   * Por formato de cuadro, cuándo empieza lo que pronostica (ISO): desde entonces nadie podría enviar su
   * predicción y la liga no se puede crear. Falta si se puede crear en cualquier momento.
   */
  bracketClosesAt?: Partial<Record<PoolFormat, string>>;
  /**
   * Se puede jugar como temporada completa; null si no. `standingsCloseAt` (ISO) es cuándo empieza su fase
   * regular: desde entonces ya no se predicen las zonas. Null si aún no hay partidos de la fase regular.
   */
  seasonPool?: { standingsCloseAt: string | null } | null;
  /** Torneo corto que se juega («Clausura 2027»); null si su temporada no se parte en torneos. */
  tournament?: string | null;
  /** Dónde se juega y de qué clase es una competición de fútbol; null en otros deportes. */
  football?: FootballInfo | null;
}

/** Zonas en las que se reparten las competiciones de fútbol al crear una liga. */
export type FootballRegion = 'EUROPE' | 'SOUTH_AMERICA' | 'NORTH_CENTRAL_AMERICA';

export interface FootballInfo {
  /** País («México») o continente de una copa; null en los torneos de selecciones, que no son de ninguna zona. */
  country: string | null;
  region: FootballRegion | null;
  cup: boolean;
  /** Si se conocen sus goleadores: sin ellos no hay pichichi. */
  scorers: boolean;
}

export interface Match {
  id: number;
  home: string;
  away: string;
  home_team_id: number | null;
  away_team_id: number | null;
  homeLogo: string | null;
  awayLogo: string | null;
  homeTeamLogo: string | null;
  awayTeamLogo: string | null;
  /** Bandera del país del tenista (en tenis el escudo es su foto). */
  homeFlag?: string | null;
  awayFlag?: string | null;
  homeScore: number | null;
  awayScore: number | null;
  home_score: number | null;
  away_score: number | null;
  date: string | null;
  /** Fecha que ordena el cruce en el cuadro, si luego se ha movido. */
  bracketDate?: string | null;
  finished: boolean;
  round: string;
  groupName: string | null;
  winner: string | null;
  displayClock: string | null;
  isStartingSoon: boolean;
  status: string;
  /** Datos de pelea; solo en los partidos de la UFC. */
  fight?: FightInfo | null;
}

export interface MatchRadar {
  live: Match[];
  last: Match[];
  next: Match[];
}

/** Estadísticas de un equipo en su grupo (StandingsService). */
export interface TeamStanding {
  pts: number;
  diff: number;
  gls: number;
  mp: number;
  fp: number;
  pos: number;
  /** 0 en juego, 1-4 puesto asegurado, 5 entre los dos primeros, -1 eliminado. */
  status: number;
  /** Partidos de grupo cancelados; no viene si no hay. */
  cancelled?: number;
  /** Solo en el tercero de cada grupo: su puesto entre los terceros, con el reglamento del torneo. */
  third?: number;
}

/** Clasificación de grupos: grupo -> equipo -> estadísticas. */
export type GroupStandings = Record<string, Record<string, TeamStanding>>;

export interface LeagueStanding {
  /** Grupo, conferencia o fase («Grupo A», «Fase suiza»…) si la competición tiene varias tablas. */
  group?: string | null;
  rank: number;
  teamName: string;
  /** Nombre corto para pantallas estrechas («Bills»); la NFL y la NBA lo traen. */
  teamShortName?: string | null;
  teamLogo: string | null;
  /** NFL: puesto en su conferencia para los playoffs (entran los 7 primeros). */
  playoffSeed?: number | null;
  points: number;
  gamesPlayed: number;
  wins: number;
  ties: number;
  losses: number;
  goalDiff: number;
  goalsFor: number;
  goalsAgainst: number;
  /** División del equipo en la NBA («Atlántico»…); null en las demás competiciones. */
  division?: string | null;
  /** Racha actual en la NBA («V3», «D1»); null si la competición no la da. */
  streak?: string | null;
  /** Equipo del catálogo, casado por su id en el proveedor; null si no se conoce. */
  teamId?: number | null;
  /** Zona en la que acabaría con este puesto (octavos, playoff, descenso…); null si no cae en ninguna. */
  zone?: StandingsZone | null;
  /** Tabla de la fila: la clave de la tabla en las predicciones de zonas; vacía si solo hay una. */
  tableKey?: string;
}

/** Zona de una tabla, según el formato de temporada de la competición (lo decide el servidor). */
export interface StandingsZone {
  /** Clave estable: la que se guarda en las predicciones de zonas. */
  key: string;
  label: string;
  /** Arriba (pasa), en medio (previa, play-in) o abajo (cae, desciende). */
  tone: 'top' | 'middle' | 'bottom';
}

export interface TeamOdds {
  name: string;
  win: number | null;
  qualify: number | null;
  outright: number | null;
}

/** Probabilidades por grupo: "A" -> equipos. */
export type GroupOdds = Record<string, TeamOdds[]>;

export interface TopScorer {
  name: string;
  shortName: string;
  goals: number;
  position: string;
  playerId: string;
  team: string;
  imageUrl: string;
}

/** Jugador de la competición entre los que se elige el pichichi. */
export interface ScorerCandidate {
  /** Id del jugador en el proveedor; vacío si solo se le conoce por sus goles. */
  playerId: string;
  name: string;
  shortName: string;
  team: string;
  position: string;
  goals: number;
}

/**
 * Qué se sabe del pichichi de una porra: `PLAYER` (elegido de la lista o asignado), `MATCHED` (lo escrito
 * encaja con un solo jugador), `DOUBTFUL` (no se sabe a quién se refiere) o `UNMATCHED` (aún no hay lista
 * con la que compararlo).
 */
type ScorerPickStatus = 'PLAYER' | 'MATCHED' | 'DOUBTFUL' | 'UNMATCHED';

/** Pichichi de una porra con el jugador real al que se refiere. */
export interface ScorerPickView {
  predictionId: number;
  userId: number | null;
  participantName: string | null;
  /** Lo que escribió o eligió el participante. */
  writtenName: string;
  status: ScorerPickStatus;
  playerId: string | null;
  playerName: string | null;
  team: string;
  /** El jugador lo asignó el administrador de la liga. */
  byAdmin: boolean;
  /** Quien consulta puede asignarle un jugador ahora. */
  canAssign: boolean;
  /** Si es dudoso, los jugadores con los que encaja lo escrito. */
  candidates: ScorerCandidate[];
}

/** Pichichi de la liga para quien consulta. */
export interface ScorerPickState {
  /** La liga juega el pichichi. */
  enabled: boolean;
  /** Se elige dentro del cuadro (torneo con grupos), no aparte. */
  inBracket: boolean;
  locked: boolean;
  /** Cuándo se cierra (ISO); null si aún no se sabe. */
  lockAt: string | null;
  mine: ScorerPickView | null;
  /** Quien consulta es el administrador y puede asignar los dudosos. */
  canResolve: boolean;
}

// --- Pronósticos de cuadro completo ---

export type TeamPair = [string | null, string | null] | string[];

/** Cuadro pronosticado (o el oficial). */
export interface PredictionData {
  topologyVersion?: 1 | 2;
  user?: string;
  prediction?: string;
  groups?: Record<string, string[]>;
  thirds?: string[];
  /** Ganadores por ronda; null en lo que otro participante aún puede cambiar (cierre por partes). */
  customRounds?: (string | null)[][];
  /** Playoffs de la NBA: en cuántos partidos se gana cada serie (4 a 7), alineado con `customRounds`. */
  customSeriesGames?: (number | null)[][];
  r32?: TeamPair[];
  /** Mismo contenido que r32; el backend lo sigue enviando para pronósticos antiguos. */
  r1?: TeamPair[];
  r16?: TeamPair[];
  qf?: TeamPair[];
  sf?: TeamPair[];
  final?: TeamPair;
  champion?: string | null;
  thirdPlaceWinner?: string | null;
  thirdPlaceMatch?: TeamPair;
  scorer?: string | null;
  /**
   * Temporada completa: tabla -> zona -> ids de equipo. Null en la de otro participante mientras las zonas
   * sigan abiertas.
   */
  standings?: Record<string, Record<string, number[]>> | null;
  /** Solo al enviar: cuándo se eligió, si fue antes, y lo que se creía guardado, para no pisar otros cruces. */
  chosenAt?: number;
  knownRounds?: (string | null)[][];
  /** Solo al enviar el cuadro del Mundial: guardados (su `chosenAt`) sobre los que se ha editado. */
  knownSaves?: number[];
  knownSeriesGames?: (number | null)[][];
  knownGroups?: Record<string, string[]>;
  knownStandings?: Record<string, Record<string, number[]>>;
  /** Solo al enviar unas eliminatorias: lo que falta respecto a `knownRounds` se ha quitado a propósito. */
  removalsMeant?: boolean;
}

export interface PredictionSummary {
  key: string;
  hash: string | null;
  paid: boolean;
  participantName: string;
  userId: number | null;
  predictionName: string | null;
  groupId: number | null;
  data: PredictionData | null;
  /** Cuándo se eligió el cuadro, en milisegundos; null si es de antes de guardarse la fecha. */
  chosenAt?: number | null;
}

export interface PredictionSaved {
  id: number;
  participantName?: string;
  groupId?: string;
  status: 'creada_con_exito';
  /** Fecha de este guardado, como la de `PredictionSummary`. */
  chosenAt?: number;
}

// --- Clasificación ---

export interface ScoreLogEntry {
  stage: string;
  amount: number;
  msg: string;
}

export interface ParticipantScore {
  id: number;
  userId: number | null;
  name: string;
  predictionName: string | null;
  avatarUrl: string | null;
  thirdPlaceMatch: string[] | null;
  thirdPlaceWinner: string | null;
  r1: number;
  r32: number;
  r16: number;
  qf: number;
  sf: number;
  finals: number;
  scorer: number;
  matchPoints: number;
  /** Temporada completa: puntos de las zonas de la fase regular. */
  standings?: number;
  total: number;
  /** Solo en el desglose de un pronóstico (`/predictions/{id}/score`); la clasificación no lo trae. */
  log?: ScoreLogEntry[] | null;
  /** grupo -> posición (1-4) -> acertada. Solo en el desglose. */
  exactMatches?: Record<string, Record<string, boolean>> | null;
  passedTeams?: Record<string, boolean> | null;
  pending: boolean;
  /** Liga superviviente: ya ha caído y sus jornadas superadas no suben más. */
  eliminated?: boolean;
}

export interface MatchdayPoints {
  label: string;
  date: string | null;
  /** Cuándo empieza su último partido. */
  endDate?: string | null;
  finished: boolean;
  current: boolean;
  matchCount: number;
  /** id del pronóstico -> puntos en la jornada. */
  pointsByPrediction: Record<string, number>;
}

// --- Ligas ---

/** Situación del usuario en una de sus ligas; rank y points son null si aún no tiene predicción. */
export interface LeagueSummary {
  groupId: number;
  rank: number | null;
  points: number | null;
  participants: number;
  pendingPredictions: number;
  /** Sin pendientes, el usuario sí ha predicho lo que tocaba; `false` si no llegó a predecir nada. */
  completed?: boolean;
  /** La liga ha terminado: se ha jugado todo lo que cuenta para ella. */
  finished?: boolean;
  /** En una liga de póker, el torneo en juego o el próximo. */
  nextPoker?: { date: string; time: string | null; playing: boolean };
  /** Jornadas, superviviente y temporada completa: cuándo se cierra lo primero que aún puede poner o cambiar. */
  nextLockAt?: string;
}

/** Una de las competiciones de una liga que junta varias. */
export interface LeagueCompetition {
  id: number;
  name: string;
  externalId: string | null;
}

export interface Group {
  id: number;
  name: string;
  /** Clase de liga: porra de predicciones o marcador de juegos de mesa. Sin dato, una porra. */
  kind?: 'POOL' | 'SCOREBOARD' | 'TOURNAMENT' | 'POKER';
  joinCode: string | null;
  /** Cuánta gente hay dentro: solo en la vista previa de una invitación y si hay más de una persona. */
  memberCount?: number | null;
  /** Unas pocas personas de dentro, quien administra la primera: solo en la vista previa de una invitación. */
  invitationMembers?: { name: string; avatarUrl: string | null }[] | null;
  /** Liga pública: cualquiera puede consultarla sin ser miembro. */
  publicLeague?: boolean;
  /** Liga con cuota de inscripción: el ranking marca a quien no ha pagado. */
  entryFee?: boolean;
  /** La cuota se paga por jornadas, del saldo que cada uno lleva en los premios: nadie está «sin pagar». */
  roundPayments?: boolean;
  /** Importe de la cuota y cómo pagarla, en texto libre. */
  entryFeeNote?: string | null;
  /** Cuándo se cierran las predicciones (PER_MATCH, PER_DAY, PER_ROUND…). */
  lockMode?: string | null;
  /** Minutos antes de cada cierre; 0 o nulo, justo al empezar. */
  lockOffsetMinutes?: number | null;
  adminParticipantName: string | null;
  adminUserId: number | null;
  adminUserIds?: number[];
  organizerUserIds?: number[];
  createdAt: string | null;
  /** Cuándo se unió el usuario (solo en sus ligas, `/groups/mine`). */
  joinedAt?: string | null;
  competitionId: number | null;
  customCompetition?: boolean;
  competitionExternalId?: string | null;
  competitionName: string | null;
  formatType: CompetitionFormat | null;
  /** Eliminatorias sorteadas ronda a ronda: en cada ronda se elige quién pasa cada cruce. */
  knockoutDraw?: boolean;
  /** Su competición es un torneo con fase de grupos que se predice entero antes de empezar. */
  groupTournament?: boolean;
  /** Rondas eliminatorias de ese torneo con grupos, para nombrarlas; null si la competición no lo es. */
  tournamentRounds?: TournamentRounds | null;
  poolFormat: PoolFormat | null;
  /** Temporada completa: las fases que juega la liga. Vacío en el resto de formatos. */
  seasonPhases?: SeasonPhase[];
  pichichi: boolean | null;
  lockDate: string | null;
  isLocked: boolean | null;
  rules: string | null;
  imageUrl: string | null;
  /** Liga por jornadas: entran todos los partidos de la competición o solo los elegidos. */
  matchSelection?: MatchSelectionMode | null;
  /** Junta partidos de varias competiciones (la de `competitionId` es la principal); sus jornadas son semanas. */
  multiCompetition?: boolean;
  /** En una liga de varias competiciones, cada una (la principal primero) para ver su tabla. */
  competitions?: LeagueCompetition[] | null;
  /** Tenis de varios torneos: cuáles sigue; null en una liga de un solo torneo. */
  tennisScope?: TennisScope | null;
  /** Tenis de varios torneos: cuadros que sigue. */
  tennisTour?: TennisTour | null;
  /** Temporada de la competición que juega la liga («2025/26», «2026»). */
  season?: string | null;
  /** Esa temporada ya ha terminado: la liga se queda con su clasificación final. */
  seasonEnded?: boolean;
  /** Ha terminado, la competición ya tiene temporada nueva y nadie la ha repetido aún. */
  canRepeat?: boolean;
  /** Temporada nueva para la que se puede repetir. */
  nextSeason?: string | null;
  /** La liga que la repite en la temporada nueva; solo si el usuario también está en ella. */
  nextLeagueId?: number | null;
}

type MatchSelectionMode = 'ALL' | 'CUSTOM';

/** Partido del calendario al elegir los de una liga. */
export interface SelectableMatch {
  id: number;
  /** Jornada como la agrupa la liga ("Jornada 12", "Grupo A", "Semana 2026-11-02"…). */
  round: string;
  /** Competición del partido. */
  competitionId: number | null;
  date: string | null;
  homeTeamId: number | null;
  home: string;
  homeLogo: string | null;
  awayTeamId: number | null;
  away: string;
  awayLogo: string | null;
  homeScore: number | null;
  awayScore: number | null;
  /** Entra ahora en la liga. */
  selected: boolean;
  /** Ya no admite predicciones. */
  closed: boolean;
  /** Cerrado y con predicciones: se queda en la liga para no cambiar la clasificación. */
  locked: boolean;
  /** Predicciones de la liga sobre este partido. */
  predictions: number;
}

export interface SelectableTeam {
  id: number;
  name: string;
  logoUrl: string | null;
}

/** Selección de partidos de una liga, o el calendario de una competición al crearla. */
/** Competición de la que una liga toma partidos. */
interface SelectableCompetition {
  id: number;
  name: string;
  externalId: string | null;
  /** Tiene partidos cerrados con predicciones en la liga: no se puede quitar. */
  locked: boolean;
  /** Calendario para crear la liga: no tenía partidos y se están cargando ahora de ESPN. */
  importing?: boolean;
  /** Por qué sigue sin partidos (ESPN ha fallado o aún no los ha publicado). */
  importError?: string | null;
}

export interface MatchSelectionView {
  mode: MatchSelectionMode;
  /** Competiciones de la liga, la principal primero; con más de una, sus jornadas son semanas. */
  competitionIds: number[];
  competitions: SelectableCompetition[];
  teamIds: number[];
  includedMatchIds: number[];
  excludedMatchIds: number[];
  teams: SelectableTeam[];
  matches: SelectableMatch[];
  /** Predicciones borradas al guardar (de partidos abiertos que se han quitado). */
  removedPredictions: number;
  /** Partidos que se pidió quitar pero se quedan: ya cerrados y con predicciones. */
  keptMatches: number;
}

/** UFC: veladas numeradas y especiales («UFC 334», «UFC Freedom 250») o las Fight Night. */
export type EventSeries = 'NUMBERED' | 'FIGHT_NIGHT';

/** Tenis: torneos de una liga de varios (todos, Grand Slams o Masters 1000 con las ATP Finals). */
export type TennisScope = 'ALL' | 'GRAND_SLAMS' | 'MASTERS_1000';

/** Tenis de varios torneos: cuadros masculinos (ATP), femeninos (WTA) o los dos. */
export type TennisTour = 'ATP' | 'WTA' | 'BOTH';

/** UFC: partes de la cartelera de una velada (estelar, preliminares y preliminares tempranos). */
export type CardSegment = 'EARLY_PRELIMS' | 'PRELIMS' | 'MAIN';

export interface MatchSelectionRequest {
  mode: MatchSelectionMode;
  /** UFC con todas las veladas: solo las de una serie; sin ella, las que ya tenía (al crear, todas). */
  eventSeries?: EventSeries;
  /** UFC: partes de la cartelera que entran; sin ellas, las que ya tenía (al crear, la velada completa). */
  cardSegments?: CardSegment[];
  /** Tenis: la liga sigue varios torneos y suma los nuevos; sin él, el que ya tenía (al crear, uno). */
  tennisScope?: TennisScope;
  /** Tenis con `tennisScope`: cuadros que sigue; sin él, los que ya tenía (al crear, los dos). */
  tennisTour?: TennisTour;
  /** Competiciones de la liga, con la principal; sin ellas, las que ya tenía. */
  competitionIds?: number[];
  teamIds?: number[];
  includedMatchIds?: number[];
  excludedMatchIds?: number[];
}

/** Puntos por cada acierto; los nombres son los del backend (`ScoringRuleSet`). */
export interface ScoringRules {
  groupQualifierPoints: number;
  groupExactPositionPoints: number;
  roundOf32Points: number;
  roundOf16Points: number;
  quarterFinalPoints: number;
  semiFinalPoints: number;
  championPoints: number;
  runnerUpPoints: number;
  thirdPlacePoints: number;
  fourthPlacePoints: number;
  topScorerPoints: number;
  exactScorePoints: number;
  correctSignPoints: number;
  goalDiffBonusPoints: number;
  /** Fútbol: 1 si se puede predecir el marcador de cada partido; 0 si la liga va solo a 1X2. */
  scorePrediction: number;
  /** Superviviente: puntos por jornada superada. */
  survivorRoundPoints: number;
  /** Superviviente: fallos que aguanta cada participante (1: el primero lo elimina). */
  survivorLives: number;
  /** Superviviente: 1 si un empate también supera la jornada. */
  survivorDrawSurvives: number;
  /** UFC: ganador acertado. */
  fightWinnerPoints: number;
  /** UFC: se suma si además aciertas el método. */
  fightMethodPoints: number;
  /** UFC: se suma si además aciertas el asalto de un KO/TKO o una sumisión. */
  fightRoundPoints: number;
  /** Playoffs de la NBA: por partido del play-in acertado. */
  nbaPlayInPoints: number;
  /** Playoffs de la NBA: por serie acertada en cada ronda. */
  nbaFirstRoundPoints: number;
  nbaConferenceSemifinalPoints: number;
  nbaConferenceFinalPoints: number;
  nbaFinalsPoints: number;
  /** Playoffs de la NBA: extra por acertar también en cuántos partidos se gana la serie. */
  nbaFirstRoundExactPoints: number;
  nbaConferenceSemifinalExactPoints: number;
  nbaConferenceFinalExactPoints: number;
  nbaFinalsExactPoints: number;
  /** Fórmula 1: cada piloto del podio en su puesto exacto. */
  f1ExactPositionPoints: number;
  /** Fórmula 1: cada piloto que sube al podio en otro puesto. */
  f1PodiumPoints: number;
  f1PolePoints: number;
  f1FastestLapPoints: number;
  /** Temporada completa: cada equipo que acaba en la zona predicha. */
  standingsZonePoints: number;
}

/** Podio, pole y vuelta rápida de un Gran Premio (ids de piloto); cualquiera puede faltar. */
export interface GrandPrixPicks {
  first: number | null;
  second: number | null;
  third: number | null;
  pole: number | null;
  fastestLap: number | null;
}

export interface RaceDriver {
  id: number;
  name: string;
  shortName: string | null;
  country: string | null;
  flagUrl: string | null;
  team: string | null;
  /** Hexadecimal sin almohadilla. */
  teamColor: string | null;
  number: string | null;
  /** Foto en el CDN de ESPN; puede dar 404 con un piloto nuevo. */
  headshotUrl?: string | null;
}

type GrandPrixStatus = 'SCHEDULED' | 'LIVE' | 'FINISHED' | 'CANCELLED' | 'POSTPONED';

export interface GrandPrix {
  id: number;
  name: string;
  circuit: string | null;
  city: string | null;
  country: string | null;
  sprint: boolean;
  /** Cierre: empieza la clasificación. */
  lockAt: string | null;
  raceAt: string | null;
  status: GrandPrixStatus;
  locked: boolean;
  /** Pilotos que se pueden elegir. */
  gridIds: number[];
  result: GrandPrixPicks | null;
  pick: GrandPrixPicks | null;
  /** Cuándo se eligió `pick`, en milisegundos. */
  pickChosenAt?: number | null;
  points: number | null;
  details: string | null;
}

export interface GrandPrixBoard {
  grandsPrix: GrandPrix[];
  drivers: RaceDriver[];
  rules: { exactPosition: number; podium: number; pole: number; fastestLap: number };
}

/** Mundial de Fórmula 1 según ESPN. */
export interface FormulaOneStandings {
  season: string | null;
  drivers: {
    rank: number;
    name: string;
    shortName: string | null;
    abbreviation: string | null;
    country: string | null;
    flagUrl: string | null;
    team: string | null;
    /** Hexadecimal sin almohadilla. */
    teamColor: string | null;
    points: number;
    headshotUrl?: string | null;
  }[];
  constructors: { rank: number; name: string; color: string | null; points: number }[];
}

/** Clasificación completa de una carrera de Fórmula 1. */
export interface RaceClassification {
  /** false si la carrera no ha acabado o ESPN aún no la ha publicado. */
  available: boolean;
  rows: RaceClassificationRow[];
}

export interface RaceClassificationRow {
  position: number;
  driverId: number | null;
  name: string;
  team: string | null;
  /** Hexadecimal sin almohadilla. */
  teamColor: string | null;
  number: string | null;
  /** Puesto de salida. */
  grid: number | null;
  laps: number | null;
  /** Tiempo total del ganador. */
  time: string | null;
  /** Diferencia con el ganador de quien acaba en su misma vuelta («+0.799»). */
  gap: string | null;
  /** Vueltas perdidas de quien acaba doblado. */
  lapsBehind: number | null;
  status: 'FINISHED' | 'RETIRED' | 'DISQUALIFIED' | 'DID_NOT_START' | 'OTHER';
  /** Puntos del Mundial en la carrera. */
  points: number | null;
  fastestLap: boolean;
}

export interface GrandPrixMemberPick {
  userId: number | null;
  name: string;
  avatarUrl: string | null;
  mine: boolean;
  pick: GrandPrixPicks;
  points: number | null;
  details: string | null;
}

/** Predicciones de la liga en un Gran Premio ya cerrado (GET /grand-prix/picks). */
export interface GrandPrixRacePicks {
  matchId: number;
  picks: GrandPrixMemberPick[];
}

export type ScoringRuleKey = keyof ScoringRules;

/** Puntuación de una liga: sus reglas, las de por defecto y si quien la ve puede cambiarlas. */
export interface LeagueScoring {
  /**
   * Deporte de la competición de la liga: en la NFL se puntúa el ganador, sin empate; en tenis, el
   * ganador de cada ronda y los sets.
   */
  sport?: Sport | null;
  /** Eliminatorias sorteadas ronda a ronda: se puntúa cada cruce acertado según su ronda. */
  knockoutDraw?: boolean;
  /** Liga de la UFC: se puntúan ganador, método y asalto de cada pelea. */
  fights?: boolean;
  /** Playoffs de la NBA: puntos por serie acertada y extra por acertar en cuántos partidos. */
  nbaSeries?: boolean;
  /** Rondas eliminatorias de su torneo con grupos: solo se enseñan sus reglas. */
  tournamentRounds?: TournamentRounds | null;
  poolFormat: PoolFormat | null;
  /** Temporada completa: las fases que juega, cada una con sus reglas. */
  seasonPhases?: SeasonPhase[];
  pichichi: boolean;
  editable: boolean;
  maxPoints: number;
  rules: ScoringRules;
  defaults: ScoringRules;
}

export interface GroupMember {
  userId: number;
  participantName: string;
  role: string;
  creator?: boolean;
  /** null en las ligas públicas, que no tienen pagos. */
  paymentStatus: PaymentStatus | null;
  joinedAt: string | null;
  /** Cuándo dejó de estar pagado quien ya lo estaba. */
  unpaidSince?: string | null;
  /** Si su último pago duró poco, cuándo se marcó y desde cuándo estaba sin pagar antes. */
  paidSince?: string | null;
  unpaidBefore?: string | null;
  isAdmin: boolean;
  avatarUrl: string | null;
}

export interface PaymentStatusResponse {
  status: string;
  paymentStatus: PaymentStatus;
}

/** Alguien expulsado de una liga. */
export interface KickedMember {
  userId: number;
  participantName: string;
  avatarUrl: string | null;
}

export interface JoinCodeResponse {
  joinCode: string;
}

export interface LeagueImageResponse {
  status: string;
  imageUrl: string | null;
}

// --- Pronósticos por jornada ---

export interface MatchdayFixture {
  matchId: number;
  homeTeam: string;
  awayTeam: string;
  homeTeamId: number | null;
  awayTeamId: number | null;
  homeTeamLogo: string | null;
  awayTeamLogo: string | null;
  matchDate: string | null;
  round: string | null;
  /** Jornada en curso: el partido es de otra jornada (un aplazado o un adelantado) que se juega con ella. */
  otherRound?: boolean | null;
  groupName: string | null;
  /** Competición del partido, solo en las ligas que juntan varias. */
  competitionName?: string | null;
  /** Deporte del partido: en la NFL se predice quién gana, sin X. */
  sport?: Sport | null;
  finished: boolean | null;
  status: string | null;
  actualHomeScore: number | null;
  actualAwayScore: number | null;
  displayClock: string | null;
  /**
   * Tenis: sets que hay que ganar (2 o 3). LoL: partidas que hay que ganar en una serie al mejor de tres
   * o de cinco, para predecir su resultado. Falta en el resto.
   */
  setsToWin?: number | null;
  /** LoL: la serie es al mejor de 1, 3 o 5 partidas. Falta si no se sabe o no es LoL. */
  bestOf?: number | null;
  /** Tenis: quién ha ganado, también tras una retirada o un W.O., que no tienen marcador. */
  winnerSign?: '1' | '2' | null;
  /** Se puede predecir el marcador, además del signo: fútbol en una liga con esa regla. */
  scorePick?: boolean;
  predHomeScore: number | null;
  predAwayScore: number | null;
  predSign: string | null;
  /** Pelea de la UFC: método (KO_TKO, SUBMISSION, DECISION) y asalto elegidos. */
  predMethod?: string | null;
  predRound?: number | null;
  /** Cuándo se eligió, en milisegundos. */
  predChosenAt?: number | null;
  /** Datos de pelea; solo en las ligas de la UFC. */
  fight?: FightInfo | null;
  locked: boolean;
  lockReason: string | null;
  /** Cerrado solo para quien pregunta: movió el partido con las predicciones ya cerradas. */
  ownMove?: boolean;
  /** Aún falta un rival («Por definir»): cerrado hasta que se conozcan los dos. */
  awaitingTeams?: boolean;
  /** Cuándo se cierra el pronóstico; puede ser antes de que empiece el partido. */
  lockAt?: string | null;
  pointsAwarded: number | null;
  isExactScore: boolean | null;
  isCorrectSign: boolean | null;
  scoringDetails: string | null;
}

export interface MatchdayPredictionInput {
  matchId: number;
  homeScore: number | null;
  awayScore: number | null;
  sign: '1' | 'X' | '2' | string | null;
  /** Pelea de la UFC: método y asalto, opcionales. */
  method?: FightMethod | null;
  round?: number | null;
  /** Cuándo se eligió (milisegundos, hora del servidor), si se envía más tarde. */
  chosenAt?: number;
}

/** Métodos que se pueden predecir en una pelea. */
export type FightMethod = 'KO_TKO' | 'SUBMISSION' | 'DECISION';

/** Datos de una pelea de la UFC (`FightInfoDTO`). */
export interface FightInfo {
  eventId: string;
  eventName: string | null;
  /** Bloque de la cartelera. */
  segment: CardSegment | null;
  /** 1 es la pelea estelar. */
  order: number | null;
  weightClass: string | null;
  /** Título en juego como lo da ESPN («UFC Heavyweight Title»); null o ausente si no hay título. */
  title?: string | null;
  scheduledRounds: number | null;
  homeRecord: string | null;
  awayRecord: string | null;
  /** Cómo acabó; null si no ha acabado. */
  resultMethod: FightMethod | 'DRAW' | 'NO_CONTEST' | 'DISQUALIFICATION' | 'OTHER' | null;
  resultDetail: string | null;
  resultRound: number | null;
  resultClock: string | null;
  /** Tarjetas de los jueces de una decisión: «30-27 | 29-28 | 30-27». */
  judgesScores?: string | null;
  /** '1' ganó la esquina roja (local), '2' la azul; null sin ganador. */
  winner: '1' | '2' | null;
}

/** Elección de una jornada en una liga superviviente. */
interface SurvivorPick {
  matchId: number;
  round: string;
  teamId: number | null;
  teamName: string | null;
  teamLogo: string | null;
  /** WON: su equipo ganó; LOST: no ganó (eliminado); PENDING: por jugar o en juego. */
  result: 'WON' | 'LOST' | 'PENDING';
  /** Su partido se canceló: el equipo no cuenta como usado. */
  cancelled?: boolean;
}

/** Otra liga propia en la que caben las predicciones de la jornada, y cuántas le faltan. */
export interface CopyTarget {
  leagueId: number;
  leagueName: string;
  count: number;
}

/** Situación del usuario en una liga superviviente (`/predictions/matchday/survivor`). */
export interface SurvivorStatus {
  eliminated: boolean;
  survived: number;
  /** Jornada en que cayó, o null si sigue vivo. */
  eliminatedRound: string | null;
  /** Cayó por no elegir equipo en esa jornada. */
  missed: boolean;
  picks: SurvivorPick[];
  /** Vidas que le quedan. */
  livesLeft?: number;
  /** Vidas con las que empieza cada participante en esta liga. */
  lives?: number;
  /** En esta liga un empate también supera la jornada. */
  drawSurvives?: boolean;
}

export interface MatchdaySubmissionResult {
  success: boolean;
  saved: number;
  message: string;
}

export interface FriendPrediction {
  userId: number;
  participantName: string;
  avatarUrl: string | null;
  homeScore: number | null;
  awayScore: number | null;
  sign: string | null;
  /** Pelea de la UFC: método y asalto elegidos. */
  method?: string | null;
  round?: number | null;
  pointsAwarded: number | null;
  isExactScore: boolean | null;
  isCorrectSign: boolean | null;
  scoringDetails: string | null;
  updatedAt: string | null;
  isCaller: boolean;
  hasPredicted: boolean;
}

// --- Estadísticas de las ligas por jornadas ---

/** Marcador pronosticado y cuántos lo han puesto. */
interface ScoreCount {
  home: number;
  away: number;
  count: number;
}

/** Reparto de los pronósticos de la liga en un partido que ya ha empezado. */
export interface MatchStats {
  matchId: number;
  round: string;
  matchDate: string | null;
  homeTeam: string;
  awayTeam: string;
  homeTeamLogo: string | null;
  awayTeamLogo: string | null;
  finished: boolean;
  live: boolean;
  homeScore: number | null;
  awayScore: number | null;
  predictions: number;
  homeWins: number;
  draws: number;
  awayWins: number;
  topScores: ScoreCount[];
  /** null mientras el partido no ha terminado. */
  exactHits: number | null;
  signHits: number | null;
  /** UFC: cuántos eligieron cada método, del más elegido al menos; vacío en el resto. */
  methods?: MethodCount[];
  /** Deporte de sus reglas: dice si se podía elegir el empate. */
  sport?: string | null;
  /** Resultado al terminar; en el tenis, también si acaba por retirada. */
  result?: '1' | 'X' | '2' | null;
}

/** Un método de victoria pronosticado en una pelea de la UFC y cuántos lo eligieron. */
interface MethodCount {
  method: string;
  count: number;
}

/** Un miembro que ha pronosticado un signo. */
export interface MatchVoter {
  userId: number;
  name: string;
  avatarUrl: string | null;
  /** Marcador, sets o partidas que predijo, si los dio. */
  homeScore?: number;
  awayScore?: number;
  /** Pelea de la UFC: método y asalto elegidos. */
  method?: string;
  round?: number;
}

/** Quién ha pronosticado 1, X y 2 en un partido ya cerrado (`/stats/voters`). */
export interface MatchVoters {
  matchId: number;
  home: MatchVoter[];
  draw: MatchVoter[];
  away: MatchVoter[];
  /** El deporte no tiene empate (UFC, tenis…); un servidor antiguo no lo manda. */
  twoWay?: boolean;
  /** Se predice el marcador (o los sets, o las partidas): se enseña el de cada uno. */
  scorePick?: boolean;
}

/** Estadísticas de una liga por jornadas (`/api/predictions/matchday/stats`). */
export interface MatchdayStats {
  members: number;
  matches: MatchStats[];
}

/** Forma de un torneo con fase de grupos, para pintar y rellenar su cuadro. */
export interface TournamentFormat {
  /** Letras de sus grupos, en orden. */
  groups: string[];
  /** Terceros de grupo que pasan a las eliminatorias. */
  bestThirds: number;
  /** Se juega el partido por el tercer puesto. */
  thirdPlaceMatch: boolean;
  /** Ronda en la que empieza el cuadro, con el nombre con el que se guarda. */
  firstRound: 'r32' | 'r16' | 'qf' | 'sf';
  /** Cruces de esa ronda en el orden del cuadro: un puesto de grupo («1E») o un tercero («3ABCDF»). */
  firstKnockoutRound: string[][];
}

/**
 * Rondas eliminatorias que juega un torneo con grupos. Llega con la liga, para nombrarlas sin pedir
 * la forma entera de su cuadro.
 */
export type TournamentRounds = Pick<TournamentFormat, 'thirdPlaceMatch'> & {
  /** `final` en un cuadro propio de un solo partido. */
  firstRound: TournamentFormat['firstRound'] | 'final';
};

/** Resumen del panel de administración (solo lo recibe quien es administrador). */
export interface AdminOverview {
  generatedAt: string;
  totals: {
    users: number;
    newUsers24h: number;
    newUsers7d: number;
    newUsers30d: number;
    active24h: number;
    active7d: number;
    leagues: number;
    publicLeagues: number;
    newLeagues7d: number;
    memberships: number;
    leaguesByKind: Record<string, number>;
  };
  signupsByDay: { day: string; count: number }[];
  recentUsers: {
    id: number;
    name: string;
    email: string;
    method: 'google' | 'apple' | 'email';
    joinedAt: string;
    lastActiveAt: string;
    leagues: number;
    /** Tiene los avisos activados en algún dispositivo. */
    notifications: boolean;
    /** Ha entrado desde un iPhone o iPad. */
    iphone: boolean;
    /** Ha entrado desde un Android, en la app o en el navegador. */
    android: boolean;
  }[];
  leagues: {
    id: number;
    name: string;
    kind: string;
    isPublic: boolean;
    owner: string | null;
    members: number;
    createdAt: string;
    /** Plan de la liga (FREE, LIGA, CLUB, CUSTOM) y si tiene la música de la TV de póker. */
    plan: 'FREE' | 'LIGA' | 'CLUB' | 'CUSTOM';
    pokerMusic: boolean;
  }[];
}

/** Un lado de una incidencia: lo que había guardado o lo que ha mandado el proveedor. */
export interface AdminIncidentSide {
  /** Estado ya en texto («terminado», «en directo»…). */
  status: string;
  homeScore: number | null;
  awayScore: number | null;
  winner: string | null;
}

/** Un resultado que la sincronización ha retenido para que lo revise el administrador. */
export interface AdminIncident {
  id: number;
  kind: 'REGRESSION' | 'SCORE_CHANGE' | 'FIGHT_MISSING';
  /** BLOCKED y PENDING están abiertas; APPLIED y DISMISSED, resueltas. */
  status: 'BLOCKED' | 'PENDING' | 'APPLIED' | 'DISMISSED';
  matchId: number;
  match: string;
  competition: string | null;
  matchDate: string | null;
  previous: AdminIncidentSide;
  received: AdminIncidentSide;
  firstSeenAt: string;
  lastSeenAt: string;
  seenCount: number;
  /** Cuándo se aplica sola si el proveedor lo sigue confirmando; null si no se aplica sola. */
  autoApplyAt: string | null;
  resolvedAt: string | null;
  resolvedBy: 'auto' | 'admin' | null;
}

/** Partido que no se juega con su jornada (adelantado o aplazado), en el panel de gestión. */
export interface AdminMisplacedMatch {
  /** ADVANCED: adelantado; LATE: aplazado con fecha nueva lejos de su jornada; POSTPONED: aplazado sin fecha. */
  kind: 'ADVANCED' | 'LATE' | 'POSTPONED';
  competition: string;
  matchId: number;
  match: string;
  /** Jornada del partido («Jornada 23»). */
  round: string;
  matchDate: string | null;
  /** Jornada con la que se juega de hecho; null si aún no tiene fecha. */
  playedInRound: string | null;
}

/** Resultado de un aviso del panel de gestión. */
export interface AdminAnnouncementResult {
  leagues: number;
  members: number;
  devices: number;
  /** Aceptados por el servicio push. */
  sent: number;
  /** No aceptados a la primera; se reintentan solos. */
  retrying: number;
  /** No se entregarán: dispositivo dado de baja o rechazo definitivo. */
  failed: number;
}

/** Pantalla de la predicción de zonas de una liga de temporada completa (`/competition/season-standings`). */
export interface SeasonStandingsPicker {
  /** Cierre (ISO): el primer partido de la fase regular con el margen de la liga; null sin partidos aún. */
  lockAt: string | null;
  locked: boolean;
  tables: SeasonStandingsTable[];
}

export interface SeasonStandingsTable {
  /** Clave de la tabla en la predicción; vacía si la competición tiene una sola. */
  key: string;
  /** Nombre visible («Grupo A»); null si no lo tiene. */
  title: string | null;
  /** Equipos en el orden de la clasificación actual. */
  teams: {
    id: number;
    name: string;
    shortName: string | null;
    logo: string | null;
    rank: number;
    /** Zona en la que acabó; null hasta que termina la fase regular. */
    finalZone?: string | null;
  }[];
  /** Zonas que se eligen, de arriba abajo, con sus plazas. */
  zones: SeasonStandingsZone[];
  /** Última zona: se deduce con las demás; null si el formato no tiene. */
  deducedZone: SeasonStandingsZone | null;
}

export interface SeasonStandingsZone {
  key: string;
  label: string;
  tone: 'top' | 'middle' | 'bottom';
  places: number;
}

/** Una tarjeta del resumen del año; se pinta lo que traiga. */
export interface YearRecapCard {
  tone: 'paper' | 'red' | 'blue' | 'green' | 'gold' | 'ink';
  label?: string;
  /** Id de esa liga: su foto sale junto al nombre. */
  league?: number;
  /** Ids de las personas cuya foto sale. */
  faces?: number[];
  /** Escudos, banderas o jugadores de los que habla (direcciones de imagen). */
  pics?: string[];
  /** Banderas a los lados de `big` (código de país). */
  flags?: string[];
  kicker?: string;
  big?: string;
  title?: string;
  text?: string[];
  rows?: {
    label: string;
    value: string;
    flag?: string;
    /** Imagen delante del texto y, en un partido, la del segundo equipo detrás. */
    icon?: string;
    iconEnd?: string;
    /** Id de la persona cuya foto sale delante. */
    face?: number;
    highlight?: boolean;
  }[];
  aside?: { big: string; title: string; icon?: string };
  /** Títulos del Hall of Fame del póker. */
  medals?: { id: string; name: string; text: string }[];
  /** La que se comparte como imagen. */
  shareable?: boolean;
  action?: { label: string; path: string };
}

/** Resumen del año de una persona (`/resumen/<código>`). */
export interface YearRecap {
  year: number;
  userId: number;
  name: string;
  people: Record<string, { name: string; avatarUrl: string | null }>;
  /** Foto de cada liga que sale, por id. */
  leagues: Record<string, string>;
  cards: YearRecapCard[];
}

/** Quién ha visto su resumen, para el panel de gestión. */
export interface YearRecapAdminRow {
  userId: number;
  name: string;
  year: number;
  token: string;
  sentAt: string | null;
  firstOpenedAt: string | null;
  lastOpenedAt: string | null;
  openCount: number;
  finishedAt: string | null;
  sharedAt: string | null;
}
