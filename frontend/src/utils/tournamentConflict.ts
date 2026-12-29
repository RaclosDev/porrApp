import type {
  OrganizedTournament,
  TournamentMatch,
} from '../services/endpoints/organizedTournaments';

const sameTime = (a: string | null, b: string | null) =>
  a === b || (a !== null && b !== null && Date.parse(a) === Date.parse(b));

const sameResult = (a: TournamentMatch, b: TournamentMatch) =>
  a.homeScore === b.homeScore && a.awayScore === b.awayScore && a.outcome === b.outcome;

const matchOf = (path: string) => /^matches\/([^/]+)(\/result)?$/.exec(path);

/**
 * Lo que otro organizador ha cambiado de lo que se va a guardar, en una línea; vacío si no ha tocado
 * eso y se puede guardar encima. `seen` es lo que había en pantalla y `now`, lo último del servidor.
 */
export function tournamentConflict(
  path: string,
  seen: OrganizedTournament,
  now: OrganizedTournament,
  seenMatch?: TournamentMatch,
): string {
  const say = (what: string) => `Otro organizador ha ${what}: revísalo antes de guardar.`;
  const match = matchOf(path);
  if (match) {
    const before = seenMatch ?? seen.matches.find((m) => m.id === match[1]);
    const after = now.matches.find((m) => m.id === match[1]);
    if (!before || !after) return say('rehecho el calendario');
    if (before.homeId !== after.homeId || before.awayId !== after.awayId)
      return say('cambiado quién juega');
    if (!match[2])
      return sameTime(before.scheduledAt, after.scheduledAt) && before.venue === after.venue
        ? ''
        : say('cambiado la fecha o el lugar');
    if (sameResult(before, after)) return '';
    if (!after.outcome) return say('borrado el resultado');
    return after.homeScore === null
      ? say('puesto otro ganador')
      : say(`puesto ${after.homeScore}–${after.awayScore}`);
  }
  const participant = /^participants\/(.+)$/.exec(path)?.[1];
  if (participant) {
    const nameIn = (t: OrganizedTournament) =>
      t.participants.find((p) => p.id === participant)?.name;
    return nameIn(seen) === nameIn(now) ? '' : say('cambiado este participante');
  }
  if (['order', 'schedule', 'positions'].includes(path)) {
    const layout = (t: OrganizedTournament) =>
      JSON.stringify([t.participants.map((p) => p.id), t.matches]);
    return layout(seen) === layout(now) ? '' : say('cambiado el torneo');
  }
  // Publicar o añadir a alguien no pisa nada.
  return '';
}

/** El otro organizador ya ha guardado ese mismo resultado: no hay nada que enviar. */
export function resultAlreadySaved(
  path: string,
  data: object | undefined,
  now: OrganizedTournament,
) {
  const [, id, isResult] = matchOf(path) ?? [];
  const match = isResult && now.matches.find((m) => m.id === id);
  if (!match || !data) return false;
  const sent = data as Pick<TournamentMatch, 'homeScore' | 'awayScore' | 'outcome'>;
  return (
    match.homeScore === sent.homeScore &&
    match.awayScore === sent.awayScore &&
    (match.outcome === sent.outcome || (sent.outcome === null && sent.homeScore !== null))
  );
}
