/** Ligas: creación, competición personalizada, ajustes, puntuación y miembros. */
import { isCodeRejection } from '../apiError';
import type {
  Group,
  LeagueSummary,
  GroupMember,
  JoinCodeResponse,
  KickedMember,
  LeagueScoring,
  LeagueImageResponse,
  LeagueStanding,
  MatchSelectionRequest,
  MatchSelectionView,
  Match,
  PaymentStatus,
  PaymentStatusResponse,
  PoolFormat,
  ScoringRules,
  SeasonPhase,
  SeasonStandingsPicker,
  Sport,
  StatusResponse,
} from '../../types/api';
import { request, imageForm } from '../http';
import { trackEvent } from '../analytics';
import { deviceTimeZone } from '../../utils/deviceTime';

export const fetchMyGroups = () => request<Group[]>('/groups/mine');

export const fetchMyLeagueSummaries = () => request<LeagueSummary[]>('/groups/mine/summary');

export const fetchGroup = (id: number | string) => request<Group>(`/groups/${id}`);

/** Liga pública destacada (portada, demo y entrada de invitados). */
export const fetchFeaturedGroup = () => request<Group>('/groups/featured');

/** Metadatos públicos de una invitación, sin unirse a la liga. */
export const fetchGroupInvitationPreview = (joinCode: string) =>
  request<Group>(`/groups/preview/${encodeURIComponent(joinCode)}`);

/**
 * Liga nueva (POST /groups): o `competitionId` o `customCompetitionName`. Los ajustes opcionales
 * (normas, cuota, puntuación y cierre) dejan la liga configurada; si alguno no es válido, no se crea.
 */
export interface CreateGroupRequest {
  name: string;
  competitionId: number | null;
  customCompetitionName?: string;
  /** Deporte de la competición personalizada; sin él se juega con empate. */
  customSport?: Sport;
  poolFormat: PoolFormat;
  pichichi: boolean;
  rules?: string;
  entryFee?: boolean;
  /** Cuota de cada jornada, en céntimos, si se paga por jornadas. */
  roundFeeCents?: number;
  scoring?: ScoringRules;
  lockMode?: CustomLockMode;
  lockOffsetMinutes?: number;
  /** Instante de cierre (ISO), solo con `lockMode = FIXED_DATE`. */
  lockDate?: string;
  /** Partidos que entran en una liga por jornadas; sin él, todos. */
  matchSelection?: MatchSelectionRequest;
  /** Temporada completa: las fases que juega la liga (al menos una). */
  seasonPhases?: SeasonPhase[];
}

/** Calendario de una competición oficial para elegir los partidos de una liga nueva. */
export const fetchSelectableMatches = (competitionId: number) =>
  request<MatchSelectionView>(`/competitions/${competitionId}/selectable-matches`);

/** Calendario de varias competiciones oficiales (la principal primero), agrupado por semanas. */
export const fetchSelectableMatchesOf = (competitionIds: number[]) =>
  competitionIds.length > 1
    ? request<MatchSelectionView>(
        `/competitions/selectable-matches?ids=${competitionIds.join(',')}&timeZone=${encodeURIComponent(deviceTimeZone())}`,
      )
    : fetchSelectableMatches(competitionIds[0]);

/** Partidos que entran en la liga (solo su administrador). */
export const fetchMatchSelection = (groupId: number) =>
  request<MatchSelectionView>(`/groups/${groupId}/competition/match-selection`);

export const saveMatchSelection = (groupId: number, selection: MatchSelectionRequest) =>
  request<MatchSelectionView>(`/groups/${groupId}/competition/match-selection`, {
    method: 'PUT',
    json: selection,
    fallbackError: 'No se pudieron guardar los partidos',
  });

export const createGroup = (league: CreateGroupRequest, idempotencyKey?: string) =>
  request<Group>('/groups', {
    method: 'POST',
    // Los días y las semanas de la liga van en la hora de quien la crea.
    json: { ...league, timeZone: deviceTimeZone() },
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
    fallbackError: 'Error al crear la liga',
  }).then((group) => {
    trackEvent('crear_liga');
    return group;
  });

export interface CustomTeam {
  id: number;
  name: string;
  groupName: string | null;
  logoUrl: string | null;
}
export const fetchCustomTeams = (groupId: number) =>
  request<CustomTeam[]>(`/groups/${groupId}/competition/teams`);
export const fetchCustomMatches = (groupId: number) =>
  request<Match[]>(`/groups/${groupId}/competition/matches`);
export const fetchCustomStandings = (groupId: number) =>
  request<LeagueStanding[]>(`/groups/${groupId}/competition/standings`);
export const addCustomTeam = (
  groupId: number,
  name: string,
  groupName?: string,
  logoUrl?: string,
) =>
  request<CustomTeam>(`/groups/${groupId}/competition/teams`, {
    method: 'POST',
    json: { name, groupName, logoUrl },
  });
/** Cambia o quita (con null) el escudo de un equipo de la competición personalizada. */
export const setCustomTeamLogo = (groupId: number, teamId: number, logoUrl: string | null) =>
  request<CustomTeam>(`/groups/${groupId}/competition/teams/${teamId}/logo`, {
    method: 'PUT',
    json: { logoUrl },
  });
export const deleteCustomTeam = (groupId: number, teamId: number) =>
  request<void>(`/groups/${groupId}/competition/teams/${teamId}`, { method: 'DELETE' });
/** Cuándo se cierran los pronósticos de una competición personalizada. */
export type CustomLockMode = 'FIXED_DATE' | 'FIRST_MATCH' | 'PER_ROUND' | 'PER_MATCH' | 'PER_DAY';

/** Qué partes del pronóstico están ya cerradas (GET /groups/{id}/competition/lock-state). */
export interface CustomLockState {
  mode: CustomLockMode;
  offsetMinutes: number;
  lockDate: string | null;
  lockedGroups: string[];
  /** Por ronda del cuadro, qué ganadores están cerrados (índice = cruce). */
  lockedPicks: boolean[][];
  anyLocked: boolean;
  fullyLocked: boolean;
  nextLockAt: string | null;
  /** Eliminatorias sorteadas ronda a ronda: sus rondas y cruces; null en el resto. */
  knockoutRounds?: KnockoutRound[] | null;
  /** Playoffs de la NBA aún sin series: cuándo empiezan (el play-in), si se sabe. */
  playoffsStart?: string | null;
  /** Temporada completa: cuándo se cierra la predicción de zonas; null si no la tiene o sin partidos aún. */
  standingsLockAt?: string | null;
  /** Temporada completa: la predicción de zonas ya está cerrada. */
  standingsLocked?: boolean;
  /** Algo está cerrado solo para quien pregunta: movió un partido con las predicciones ya cerradas. */
  ownMove?: boolean;
  /** Con `ownMove`, el cierre de los demás. */
  shared?: CustomLockState | null;
}

/** Cruce de unas eliminatorias sorteadas: el local es el de la ida; `winner`, quién pasa. */
export interface KnockoutTie {
  home: string | null;
  away: string | null;
  winner: string | null;
  /** Sus partidos (ida y vuelta, o uno solo), por fecha. */
  matchIds: number[];
  /** En la NBA, la conferencia de la serie: «E» o «W» (null en las Finales). */
  conference?: string | null;
}

/** Ronda de unas eliminatorias sorteadas ronda a ronda («playoff», «r16», «qf», «sf», «final»…). */
export interface KnockoutRound {
  round: string;
  /** Ya se conocen todos sus cruces: se puede pronosticar. */
  drawn: boolean;
  expectedTies: number;
  /** En la NBA, partidos máximos de cada serie (1 en el play-in, 7 en el resto); 0 en fútbol. */
  bestOf?: number;
  ties: KnockoutTie[];
}

/** Temporada completa: tablas, zonas con sus plazas y cierre de la predicción de la clasificación. */
export const fetchSeasonStandings = (groupId: number) =>
  request<SeasonStandingsPicker>(`/groups/${groupId}/competition/season-standings`);
export const fetchCustomLockState = (groupId: number) =>
  request<CustomLockState>(`/groups/${groupId}/competition/lock-state`);
interface LockConfig {
  mode: CustomLockMode;
  offsetMinutes: number;
  lockDate: string | null;
}
/** Lo que está abierto y ese cierre cerraría en el momento; no guarda nada. */
export const fetchLockClosing = (groupId: number, config: LockConfig) =>
  request<{
    matches: number;
    ties: number;
    groups: number;
    standings: boolean;
    /** Nada de ello tiene predicciones: se puede volver a abrir. */
    reversible?: boolean;
  }>(`/groups/${groupId}/competition/lock/closing`, { method: 'POST', json: config });
export const setCustomLockConfig = (groupId: number, config: LockConfig) =>
  request<CustomLockState>(`/groups/${groupId}/competition/lock`, {
    method: 'PUT',
    json: config,
  });
/** Pasa la liga de cuadro personalizado a una competición oficial con cuadro propio. */
export const linkOfficialCompetition = (groupId: number, competitionId: number) =>
  request<void>(`/groups/${groupId}/competition/link-official`, {
    method: 'POST',
    json: { competitionId },
  });
/** Lo que está abierto y ese paso cerraría en el momento: todo o algunos cruces; no guarda nada. */
export const fetchLinkOfficialClosing = (groupId: number, competitionId: number) =>
  request<{ all: boolean; ties: number }>(
    `/groups/${groupId}/competition/link-official/closing?competitionId=${competitionId}`,
  );
export const addCustomMatch = (
  groupId: number,
  homeTeamId: number,
  awayTeamId: number | null,
  matchDate: string | null,
  round?: string,
) =>
  request<Match>(`/groups/${groupId}/competition/matches`, {
    method: 'POST',
    json: { homeTeamId, awayTeamId, matchDate, round },
  });
export const setCustomResult = (
  groupId: number,
  matchId: number,
  homeScore: number,
  awayScore: number,
  winnerTeamId?: number,
) =>
  request<Match>(`/groups/${groupId}/competition/matches/${matchId}/result`, {
    method: 'PUT',
    json: { homeScore, awayScore, winnerTeamId },
  });
export const clearCustomResult = (groupId: number, matchId: number) =>
  request<Match>(`/groups/${groupId}/competition/matches/${matchId}/result`, { method: 'DELETE' });
export const setCustomMatchDate = (groupId: number, matchId: number, matchDate: string | null) =>
  request<Match>(`/groups/${groupId}/competition/matches/${matchId}/date`, {
    method: 'PUT',
    json: { matchDate },
  });
/**
 * Lo que esa fecha, o poner o quitar el resultado, haría con las predicciones; sin partido, lo que haría añadirlo.
 * No guarda nada.
 */
export const fetchMatchChangeEffect = (
  groupId: number,
  matchId: number | null,
  change:
    | { matchDate: string | null; homeTeamId?: number; awayTeamId?: number | null; round?: string }
    | { clearResult: true }
    | { setResult: true },
) =>
  request<{ closes: boolean; reopens: boolean }>(
    `/groups/${groupId}/competition/matches${matchId ? `/${matchId}` : ''}/effect`,
    { method: 'POST', json: change },
  );
export const deleteCustomMatch = (groupId: number, matchId: number) =>
  request<void>(`/groups/${groupId}/competition/matches/${matchId}`, { method: 'DELETE' });

export const updateGroup = (
  id: number | string,
  name: string | undefined,
  rules: string | undefined,
) =>
  request<Group>(`/groups/${id}`, {
    method: 'PUT',
    json: { name, rules },
    fallbackError: 'Error al actualizar la liga',
  });

/** Activa o quita la cuota de inscripción de una liga privada. */
export const updateGroupEntryFee = (id: number | string, entryFee: boolean) =>
  request<Group>(`/groups/${id}`, {
    method: 'PUT',
    json: { entryFee },
    fallbackError: 'No se pudo cambiar la cuota',
  });

/** Guarda el importe de la cuota y cómo pagarla; vacío lo borra. */
export const updateGroupEntryFeeNote = (id: number | string, entryFeeNote: string) =>
  request<Group>(`/groups/${id}`, {
    method: 'PUT',
    json: { entryFeeNote },
    fallbackError: 'No se pudo guardar el importe de la cuota',
  });

export const deleteGroup = (id: number | string) =>
  request<StatusResponse>(`/groups/${id}`, {
    method: 'DELETE',
    fallbackError: 'Error al borrar la liga',
  });

/**
 * Repite una liga terminada para la temporada nueva: otra liga con los mismos miembros y ajustes.
 * Solo el administrador; repetir la petición devuelve la misma liga.
 */
export const repeatGroup = (id: number | string) =>
  request<Group>(`/groups/${id}/repeat`, {
    method: 'POST',
    fallbackError: 'No se pudo repetir la liga',
  });

export const joinGroup = (joinCode: string) =>
  request<Group>('/groups/join', {
    method: 'POST',
    json: { joinCode },
    fallbackError: (status) => isCodeRejection(status) && 'Grupo no encontrado o código inválido',
  }).then((group) => {
    trackEvent('unirse_liga');
    return group;
  });

export const leaveGroup = (id: number | string) =>
  request<StatusResponse>(`/groups/${id}/leave`, {
    method: 'DELETE',
    fallbackError: 'Error al abandonar el grupo',
  });

/** Reglas de puntuación de la liga, las de por defecto y si quien consulta puede cambiarlas. */
export const fetchLeagueScoring = (groupId: number | string) =>
  request<LeagueScoring>(`/groups/${groupId}/scoring`);

/**
 * Cambia la puntuación de la liga; el servidor recalcula los puntos. Solo el administrador. Con `seen`, las
 * reglas que tenía delante, responde 409 si otro administrador las ha cambiado mientras tanto.
 */
export const updateLeagueScoring = (
  groupId: number | string,
  rules: ScoringRules,
  seen: ScoringRules,
) =>
  request<LeagueScoring>(`/groups/${groupId}/scoring`, {
    method: 'PUT',
    json: { ...rules, seenRules: seen },
    fallbackError: 'No se pudo guardar la puntuación',
  });

export const fetchGroupMembers = (groupId: number | string) =>
  request<GroupMember[]>(`/groups/${groupId}/members`);

export const toggleGroupMemberPayment = (
  groupId: number | string,
  userId: number,
  status: PaymentStatus,
) =>
  request<PaymentStatusResponse>(`/groups/${groupId}/members/${userId}/payment`, {
    method: 'PUT',
    json: { status },
    fallbackError: 'Error al actualizar estado de pago',
  });

export const kickGroupMember = (groupId: number | string, userId: number) =>
  request<StatusResponse>(`/groups/${groupId}/members/${userId}`, {
    method: 'DELETE',
    fallbackError: 'Error al expulsar al miembro',
  });

export const fetchKickedMembers = (groupId: number | string) =>
  request<KickedMember[]>(`/groups/${groupId}/kicked`);

export const allowMemberBack = (groupId: number | string, userId: number) =>
  request<StatusResponse>(`/groups/${groupId}/kicked/${userId}`, {
    method: 'DELETE',
    fallbackError: 'No se ha podido dejar que vuelva',
  });

export const regenerateGroupJoinCode = (groupId: number | string) =>
  request<JoinCodeResponse>(`/groups/${groupId}/regenerate-code`, {
    method: 'POST',
    fallbackError: 'Error al regenerar código',
  });

export const uploadGroupImage = (groupId: number | string, blob: Blob) =>
  request<LeagueImageResponse>(`/groups/${groupId}/image`, {
    method: 'PUT',
    form: imageForm(blob),
  });

export const deleteGroupImage = (groupId: number | string) =>
  request<LeagueImageResponse>(`/groups/${groupId}/image`, { method: 'DELETE' });

/** Cede la propiedad de la liga a otro miembro. */
export const transferGroupAdmin = (groupId: number | string, userId: number) =>
  request<StatusResponse>(`/groups/${groupId}/members/${userId}/admin`, {
    method: 'PUT',
    fallbackError: 'No se pudo ceder la liga',
  });

export type LeagueMemberRole = 'MEMBER' | 'ADMIN' | 'ORGANIZER';

export const setGroupMemberRole = (
  groupId: number | string,
  userId: number,
  role: LeagueMemberRole,
) =>
  request<StatusResponse>(`/groups/${groupId}/members/${userId}/role`, {
    method: 'PUT',
    json: { role },
    fallbackError: 'No se pudieron actualizar los permisos',
  });
