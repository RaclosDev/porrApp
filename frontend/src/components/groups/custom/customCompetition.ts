import type { fetchMatchChangeEffect } from '../../../services/api';
import type { Match } from '../../../types/api';
import { getCustomRoundTitle, getTotalRounds } from '../../../utils/customBracket';
import { formatMatchDate as formatDate } from '../../../utils/matchday';

export type CustomTab = 'summary' | 'teams' | 'matches' | 'results';

/**
 * Ejecuta un cambio contra la API, refresca los datos y avisa; devuelve si se ha guardado. `ask` va antes, ya con todo
 * apagado: si contesta que no, no se cambia nada.
 */
export type SaveAction = (
  action: () => Promise<unknown>,
  success: string,
  ask?: () => Promise<boolean>,
) => Promise<boolean>;

/** Lleva el foco a un botón o campo que vuelve a estar disponible en el siguiente repintado. */
export const focusSoon = (id: string) =>
  requestAnimationFrame(() => document.getElementById(id)?.focus());

/** Pregunta antes de quitar un resultado con predicciones hechas, solo o con su partido. */
export const LOSES_POINTS = '¿Quitar el resultado y sus puntos?';

/** Lo que añadir un partido, mover su fecha o tocar su resultado hace con las predicciones, o vacío si nada. */
export const changeEffectText = (
  { closes, reopens }: Awaited<ReturnType<typeof fetchMatchChangeEffect>>,
  undo = 'corrijas la fecha',
) =>
  closes
    ? `Se cerrarán predicciones y tú no podrás cambiar las tuyas, aunque ${undo}.`
    : reopens
      ? 'Se volverán a abrir predicciones, pero tú no podrás cambiar las tuyas.'
      : '';

/** Un cruce con un solo equipo: pasa de ronda sin jugar. */
export const isBye = (match: Match) => match.round?.startsWith('bracket-') && !match.away_team_id;

export const isKnockout = (match: Match) => Boolean(match.round?.startsWith('bracket-'));

const roundNumber = (match: Match) => (isKnockout(match) ? Number(match.round.substring(8)) : 0);

/** «la final», «los cruces de semifinales»: lo que falta por crear en una ronda. */
export const roundToCreate = (title: string) =>
  title === 'Final' ? 'la final' : `los cruces de ${title.toLowerCase()}`;

/** Título de la fase de un partido: grupo, ronda del cuadro o jornada. */
const phaseLabel = (match: Match, rounds: number) => {
  if (isKnockout(match)) return getCustomRoundTitle(roundNumber(match) - 1, rounds);
  if (match.groupName) return `Grupo ${match.groupName}`;
  return 'Jornadas';
};

/** Fecha corta para listas: «sáb 12 oct, 18:00». */
export const formatMatchDate = (date: string | null) => formatDate(date, 'Sin fecha');

/**
 * Agrupa partidos por fase en orden: grupos, luego rondas del cuadro, cada uno por fecha. `all`: todos los de la
 * competición, si solo se agrupan algunos.
 */
export const groupByPhase = (matches: Match[], all = matches) => {
  const rounds = getTotalRounds(all.filter((match) => match.round === 'bracket-1').length);
  const sorted = [...matches].sort(
    (a, b) =>
      Number(isKnockout(a)) - Number(isKnockout(b)) ||
      roundNumber(a) - roundNumber(b) ||
      (a.groupName ?? '').localeCompare(b.groupName ?? '') ||
      (a.date ?? '').localeCompare(b.date ?? '') ||
      a.id - b.id,
  );
  const phases: { label: string; matches: Match[] }[] = [];
  for (const match of sorted) {
    const label = phaseLabel(match, rounds);
    const last = phases[phases.length - 1];
    if (last?.label === label) last.matches.push(match);
    else phases.push({ label, matches: [match] });
  }
  return phases;
};
