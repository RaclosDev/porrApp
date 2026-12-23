/**
 * Servidor de la demo: responde a las peticiones de /api con los datos de ejemplo de
 * /demo-data.json. Las predicciones de jornada se guardan en memoria; el resto de cambios se rechaza.
 */

import { withAvatars } from './avatars';
import { withPoker } from './poker';
import { rankByTotal } from '../utils/leaderboardRank';
import type { ParticipantScore } from '../types/api';

interface DemoFixture {
  matchId: number;
  locked: boolean;
  finished: boolean;
  predHomeScore: number | null;
  predAwayScore: number | null;
  predSign: string | null;
  predMethod: string | null;
  predRound: number | null;
}

interface DemoPick {
  matchId: number;
  homeScore: number | null;
  awayScore: number | null;
  sign: string | null;
  method?: string | null;
  round?: number | null;
}

interface DemoVoter {
  userId: number;
}

/** Lo que ha puesto cada participante en un partido; lo ajeno va oculto hasta que empieza. */
interface DemoMatchPick {
  userId: number;
  participantName: string;
  avatarUrl: string | null;
  homeScore: number | null;
  awayScore: number | null;
  sign: string | null;
  method: string | null;
  round: number | null;
  pointsAwarded: number | null;
  isExactScore: boolean | null;
  isCorrectSign: boolean | null;
  scoringDetails: string | null;
  updatedAt: string | null;
  isCaller: boolean;
  hasPredicted: boolean;
}

export interface DemoData {
  recordedAt: string;
  exact: Record<string, unknown>;
  voters: Record<string, Record<string, unknown>>;
  participants: Record<string, Record<string, DemoVoter[]>>;
}

const DAY_MS = 24 * 3600 * 1000;
const ISO_DATE = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
/** El Mundial ya se jugó y conserva sus fechas; lo posterior acompaña al calendario. */
const SHIFT_FROM = Date.parse('2026-08-01T00:00:00Z');
const READ_ONLY = 'Estás en la demo: aquí no se guardan los cambios.';
/** Avisos al servidor que la aplicación manda sola: se aceptan sin hacer nada. */
const SILENT_WRITES = [
  '/auth/session/logout',
  '/push/device-state',
  '/push/receipts',
  '/client-errors',
  '/users/me/preferences',
];

function shiftDate(value: string, days: number): string {
  const match = ISO_DATE.exec(value);
  const time = Date.parse(value);
  if (!match || Number.isNaN(time) || time < SHIFT_FROM) return value;
  const zone = match[2];
  const offsetMinutes =
    zone === 'Z'
      ? 0
      : (zone.startsWith('-') ? -1 : 1) * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(4)));
  const local = new Date(time + days * DAY_MS + offsetMinutes * 60_000);
  return local.toISOString().slice(0, 19) + zone;
}

/** Mueve las fechas de la temporada en curso los días pasados desde que se prepararon los datos. */
export function shiftDates<T>(value: T, days: number): T {
  if (days === 0) return value;
  if (typeof value === 'string') return shiftDate(value, days) as T;
  if (Array.isArray(value)) return value.map((item) => shiftDates(item, days)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, shiftDates(item, days)]),
    ) as T;
  }
  return value;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const fixturesKey = (groupId: string, round: string) =>
  `/predictions/matchday?groupId=${groupId}&round=${encodeURIComponent(round)}`;

/** Todas las jornadas de una liga, que es lo que devuelve el servidor cuando no se pide ninguna. */
function allFixtures(data: DemoData, groupId: string): DemoFixture[] {
  const days = (data.exact[`/leaderboard/matchdays?groupId=${groupId}`] ?? []) as {
    label: string;
  }[];
  return days.flatMap(
    (day) => (data.exact[fixturesKey(groupId, day.label)] ?? []) as DemoFixture[],
  );
}

function savePicks(data: DemoData, groupId: string, picks: DemoPick[]): number {
  const byMatch = new Map(picks.map((pick) => [pick.matchId, pick]));
  const current = (data.exact[fixturesKey(groupId, 'current')] ?? []) as DemoFixture[];
  let saved = 0;
  for (const fixture of [...allFixtures(data, groupId), ...current]) {
    const pick = byMatch.get(fixture.matchId);
    if (!pick || fixture.locked || fixture.finished) continue;
    fixture.predHomeScore = pick.homeScore;
    fixture.predAwayScore = pick.awayScore;
    fixture.predSign = pick.sign;
    fixture.predMethod = pick.method ?? null;
    fixture.predRound = pick.round ?? null;
    byMatch.delete(fixture.matchId);
    saved++;
  }
  return saved;
}

interface DemoMember {
  userId: number;
  participantName: string;
  avatarUrl: string | null;
}

const myId = (data: DemoData) => (data.exact['/users/me'] as { userId: number }).userId;
const membersOf = (data: DemoData, groupId: string) =>
  (data.exact[`/groups/${groupId}/members`] ?? []) as DemoMember[];

/** Partido de la liga en el que todavía se puede predecir. */
function isOpen(data: DemoData, groupId: string, matchId: number): boolean {
  const current = (data.exact[fixturesKey(groupId, 'current')] ?? []) as DemoFixture[];
  const fixture = [...allFixtures(data, groupId), ...current].find(
    (item) => item.matchId === matchId,
  );
  return Boolean(fixture && !fixture.locked && !fixture.finished);
}

/**
 * En las ligas reales casi nadie predice hasta que se acerca el partido, así que la jornada abierta
 * llegaría vacía: la demo hace como que la mitad ya la ha completado, uno de cada cuatro va a medias
 * y el resto aún no ha empezado. Siempre los mismos, para que la demo no cambie al recargar.
 */
function alreadyPicked(data: DemoData, groupId: string, userId: number, matchId: number) {
  const others = membersOf(data, groupId)
    .map((member) => member.userId)
    .filter((id) => id !== myId(data))
    .sort((a, b) => a - b);
  const rank = others.indexOf(userId);
  if (rank < 0 || rank % 4 === 3) return false;
  return rank % 4 !== 2 || (userId + matchId) % 3 !== 0;
}

/** Quién ha predicho un partido: lo grabado o, si nadie lo ha hecho aún, todos pendientes. */
function matchPicks(
  data: DemoData,
  groupId: string,
  matchId: number,
  key: string,
): DemoMatchPick[] {
  const me = myId(data);
  const recorded =
    (data.exact[key] as DemoMatchPick[] | undefined) ??
    membersOf(data, groupId).map((member) => ({
      userId: member.userId,
      participantName: member.participantName,
      avatarUrl: member.avatarUrl,
      homeScore: null,
      awayScore: null,
      sign: null,
      method: null,
      round: null,
      pointsAwarded: null,
      isExactScore: null,
      isCorrectSign: null,
      scoringDetails: 'Predicción pendiente',
      updatedAt: null,
      isCaller: member.userId === me,
      hasPredicted: false,
    }));
  // Lo de los demás sigue oculto hasta el pitido inicial, como en el servidor.
  const rows = isOpen(data, groupId, matchId)
    ? recorded.map((row) =>
        !row.isCaller && !row.hasPredicted && alreadyPicked(data, groupId, row.userId, matchId)
          ? {
              ...row,
              hasPredicted: true,
              scoringDetails: 'Predicción oculta hasta el pitido inicial',
              updatedAt: new Date(
                Date.now() - (2 + ((row.userId + matchId) % 40)) * 3600_000,
              ).toISOString(),
            }
          : row,
      )
    : recorded;
  const mine = allFixtures(data, groupId).find((fixture) => fixture.matchId === matchId);
  if (!mine || mine.locked || mine.finished) return rows;
  // Mientras el partido sigue abierto, la fila propia refleja lo último guardado en la demo.
  return rows.map((row) =>
    row.isCaller
      ? {
          ...row,
          homeScore: mine.predHomeScore,
          awayScore: mine.predAwayScore,
          sign: mine.predSign,
          method: mine.predMethod,
          round: mine.predRound,
          hasPredicted: mine.predSign !== null || mine.predHomeScore !== null,
          scoringDetails: null,
        }
      : row,
  );
}

/** Respuesta de la demo a una petición de /api (`path` va sin el prefijo /api). */
interface DemoSummary {
  groupId: number;
  rank: number | null;
  points: number;
  pendingPredictions: number;
}

/** Tu puesto y tus puntos en la clasificación de la liga, con el criterio de la app (los empates comparten puesto). */
function withLiveRank(data: DemoData, summary: DemoSummary): DemoSummary {
  const rows = data.exact[`/leaderboard?groupId=${summary.groupId}`] as
    ParticipantScore[] | undefined;
  const me = rows?.find((row) => row.userId === myId(data));
  if (!rows || !me) return summary;
  return { ...summary, rank: rankByTotal(rows).get(me) ?? null, points: me.total || 0 };
}

export function demoResponse(
  data: DemoData,
  method: string,
  path: string,
  body?: unknown,
): Response {
  const url = new URL(path, 'http://demo.local');
  const groupId = url.searchParams.get('groupId') ?? '';

  if (method !== 'GET') {
    if (url.pathname === '/auth/session/refresh') return json({ token: 'demo' });
    if (SILENT_WRITES.includes(url.pathname)) return json({});
    if (method === 'POST' && url.pathname === '/predictions/matchday') {
      const sent = JSON.parse(String(body)) as { groupId: number; predictions: DemoPick[] };
      const saved = savePicks(data, String(sent.groupId), sent.predictions);
      return json({ success: true, saved, message: 'Predicciones guardadas en la demo' });
    }
    return json({ error: READ_ONLY }, 403);
  }

  if (url.pathname.startsWith('/predictions/matchday/stats/')) {
    const ids = (url.searchParams.get('matchIds') ?? '').split(',');
    if (url.pathname.endsWith('/voters')) {
      return json(ids.map((id) => data.voters[groupId]?.[id]).filter(Boolean));
    }
    const people = new Map<number, DemoVoter>();
    ids.forEach((id) =>
      data.participants[groupId]?.[id]?.forEach((voter) => people.set(voter.userId, voter)),
    );
    for (const id of ids.map(Number).filter((id) => isOpen(data, groupId, id)))
      for (const member of membersOf(data, groupId))
        if (!people.has(member.userId) && alreadyPicked(data, groupId, member.userId, id))
          people.set(member.userId, {
            userId: member.userId,
            name: member.participantName,
            avatarUrl: member.avatarUrl,
          } as DemoVoter);
    return json([...people.values()]);
  }

  if (url.pathname === '/predictions/matchday/copy') return json([]);

  if (url.pathname === '/predictions/matchday' && !url.searchParams.get('round')) {
    return json(allFixtures(data, groupId));
  }

  const picksOf = /^\/predictions\/matchday\/matches\/(\d+)\/predictions$/.exec(url.pathname);
  if (picksOf) {
    return json(matchPicks(data, groupId, Number(picksOf[1]), url.pathname + url.search));
  }

  if (url.pathname === '/users/me') {
    const me = data.exact['/users/me'] as object;
    return json({ ...me, lastSelectedGroupId: Number(localStorage.getItem('activeGroupId')) });
  }

  // «Mis ligas» saca tu puesto y tus puntos de la misma clasificación que el resto de pantallas:
  // la copia fija del resumen puede ir por detrás de la clasificación que llega en vivo.
  if (url.pathname === '/groups/mine/summary') {
    const summaries = (data.exact['/groups/mine/summary'] ?? []) as DemoSummary[];
    return json(summaries.map((summary) => withLiveRank(data, summary)));
  }

  const found = data.exact[url.pathname + url.search];
  if (found === undefined) return json({ error: 'No disponible en la demo' }, 404);
  // El reloj de ciegas cuenta desde la hora del servidor: en la demo, la de cada respuesta.
  if (found && typeof found === 'object' && 'serverNow' in found) {
    return json({ ...found, serverNow: Date.now() });
  }
  return json(found);
}

/** Cuánto se espera a los datos en vivo antes de tirar solo de la copia fija. */
const LIVE_TIMEOUT_MS = 6000;

/** Datos en vivo de las ligas reales, anonimizados por el servidor; null si no llegan a tiempo. */
async function loadLive(realFetch: typeof window.fetch): Promise<DemoData | null> {
  try {
    const res = await realFetch('/api/demo/data', { signal: AbortSignal.timeout(LIVE_TIMEOUT_MS) });
    return res.ok ? ((await res.json()) as DemoData) : null;
  } catch {
    return null;
  }
}

/** Lo que llega en vivo manda; la copia fija rellena lo que el servidor no recorre. */
function mergeLive(base: DemoData, live: DemoData | null): DemoData {
  if (!live?.exact) return base;
  const byGroup = <T>(
    a: Record<string, Record<string, T>>,
    b?: Record<string, Record<string, T>>,
  ) => {
    const out = { ...a };
    for (const [group, entries] of Object.entries(b ?? {}))
      out[group] = { ...a[group], ...entries };
    return out;
  };
  // Las listas de ligas se unen por id: el servidor solo recorre algunas y la porra de la UFC vive en la copia fija.
  const byId = (key: string, id: string) => {
    const a = base.exact[key];
    const b = live.exact[key];
    if (!Array.isArray(a) || !Array.isArray(b)) return {};
    const fresh = new Map(b.map((item: Record<string, unknown>) => [item[id], item]));
    const merged = a.map((item: Record<string, unknown>) => fresh.get(item[id]) ?? item);
    const known = new Set(a.map((item: Record<string, unknown>) => item[id]));
    return {
      [key]: [...merged, ...b.filter((item: Record<string, unknown>) => !known.has(item[id]))],
    };
  };
  return {
    recordedAt: live.recordedAt,
    exact: {
      ...base.exact,
      ...live.exact,
      ...byId('/groups/mine', 'id'),
      ...byId('/groups/mine/summary', 'groupId'),
    },
    voters: byGroup(base.voters, live.voters),
    participants: byGroup(base.participants, live.participants),
  };
}

/** Atiende /api desde la demo; el resto de peticiones sigue saliendo a la red. */
export function installDemoBackend(): void {
  const realFetch = window.fetch.bind(window);
  let loading: Promise<DemoData> | null = null;
  const load = () => {
    loading ??= Promise.all([
      realFetch('/demo-data.json').then((res) => {
        if (!res.ok) throw new Error(`demo-data.json: ${res.status}`);
        return res.json() as Promise<DemoData>;
      }),
      loadLive(realFetch),
    ])
      .then(([data, live]) => {
        const days = Math.floor((Date.now() - Date.parse(data.recordedAt)) / DAY_MS);
        return mergeLive({ ...data, exact: shiftDates(data.exact, Math.max(0, days)) }, live);
      })
      // Ninguna liga real de la demo es de póker: la suya se inventa al cargar, con la hora actual.
      .then((data) => withPoker(data, Date.now()))
      // Fotos también en votantes y participantes, que van aparte de `exact`.
      .then((data) => withAvatars(data))
      .catch((error: unknown) => {
        // Una descarga fallida no se recuerda: «Reintentar» vuelve a pedir los datos.
        loading = null;
        throw error;
      });
    return loading;
  };

  window.fetch = async (input, init) => {
    const target = input instanceof Request ? input.url : String(input);
    const url = new URL(target, window.location.origin);
    if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/')) {
      return realFetch(input, init);
    }
    let data: DemoData;
    try {
      data = await load();
    } catch {
      return json({ error: 'No se han podido cargar los datos de la demo' }, 503);
    }
    return demoResponse(
      data,
      (init?.method ?? 'GET').toUpperCase(),
      url.pathname.slice('/api'.length) + url.search,
      init?.body,
    );
  };
}
