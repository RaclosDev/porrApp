import type { ReactNode } from 'react';
import {
  describeCompetitions,
  describeSelection,
  isMultiCompetition,
  leagueCompetitionIds,
} from '../matchSelection/matchSelection';
import { useSelectableCalendar } from '../matchSelection/useSelectableCalendar';
import { describeSegments } from '../../utils/fights';
import { madridLocalToInstant } from '../../utils/madridTime';
import { LeagueAvatar } from '../Avatar';
import { describeLockOffset } from '../groups/custom/lockModes';
import { EVENT_SERIES_LABELS, SPORT_LABELS, type DraftContext } from './draft/competitions';
import { formatCopy } from './draft/formatCopy';
import {
  isFightNights,
  matchSelectionApplies,
  pichichiApplies,
  selectedCompetition,
  type LeagueDraft,
} from './draft/leagueDraft';
import { lockModesFor, lockOffsetMinutes } from './draft/lock';
import { customScoringRules } from './draft/request';
import { SEASON_PHASE_COPY } from './draft/seasonPhases';
import { TENNIS_DRAW_LABELS, TENNIS_SCOPE_LABELS, TENNIS_TOUR_LABELS } from './draft/tennis';
import { LEAGUE_STEPS, type LeagueStepId } from './draft/validation';

function describeLock(draft: LeagueDraft, ctx: DraftContext) {
  if (draft.poolFormat === 'GRAND_PRIX') return 'Cada Gran Premio, al empezar la clasificación';
  const mode = lockModesFor(draft, ctx).find((item) => item.value === draft.lockMode);
  if (!mode) return 'Cada elección, al empezar su partido';
  if (mode.value === 'FIXED_DATE') {
    // Fecha en hora de Madrid, la del servidor: se enseña tal cual la escribió, sea cual sea la zona del navegador.
    const date = new Date(madridLocalToInstant(draft.lockDate));
    return `${mode.label}: ${date.toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Madrid' })}`;
  }
  const margin = describeLockOffset(lockOffsetMinutes(draft));
  return margin ? `${mode.label}, ${margin}` : mode.label;
}

function describeScoring(draft: LeagueDraft, ctx: DraftContext) {
  const rules = customScoringRules(draft, ctx);
  if (draft.poolFormat === 'SURVIVOR') {
    // En superviviente lo que importa son las vidas y el empate, más que los puntos.
    const points = rules?.survivorRoundPoints ?? 1;
    const lives = rules?.survivorLives ?? 1;
    // Como en el panel de puntuación: la NFL va por semanas y una serie del LoL nunca se empata.
    const round = draft.sport === 'AMERICAN_FOOTBALL' ? 'semana' : 'jornada';
    return [
      `${points} ${points === 1 ? 'punto' : 'puntos'} por ${round} superada`,
      lives === 1 ? 'eliminado al primer fallo' : `${lives} vidas`,
      ...(draft.sport === 'LEAGUE_OF_LEGENDS'
        ? []
        : [rules?.survivorDrawSurvives === 1 ? 'el empate salva' : 'el empate elimina']),
    ].join(', ');
  }
  const base = rules ? 'Personalizada' : 'Por defecto';
  // También sin él: quien no ha pasado por las reglas se entera de que existe.
  return pichichiApplies(draft, ctx) ? `${base}, ${draft.pichichi ? 'con' : 'sin'} pichichi` : base;
}

const excerpt = (text: string, max = 160) =>
  text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;

/** Paso 5: todo lo elegido, con un acceso a cada paso para cambiarlo, y el botón de crear. */
export default function SummaryStep({
  draft,
  ctx,
  goTo,
}: {
  draft: LeagueDraft;
  ctx: DraftContext;
  goTo: (step: LeagueStepId) => void;
}) {
  const competition = selectedCompetition(draft, ctx);
  const picksMatches = matchSelectionApplies(draft, ctx);
  // El calendario ya está en caché desde el paso del modo de juego.
  const calendar = useSelectableCalendar(
    leagueCompetitionIds(draft.matches, draft.competitionId),
    picksMatches && draft.matches.mode !== 'ALL',
  );
  const selectionText =
    draft.matches.mode === 'ALL' || !calendar.data
      ? draft.matches.mode === 'ALL'
        ? 'Todos los partidos'
        : 'Elegidos por ti'
      : describeSelection(draft.matches, calendar.data.teams, calendar.data.matches);
  const competitionNames = draft.matches.competitionIds.map(
    (id) => ctx.competitions.find((item) => item.id === id)?.name ?? '',
  );
  const fightNights = isFightNights(draft, ctx);
  const chosenNight = calendar.data?.matches.find((match) =>
    draft.matches.included.includes(match.id),
  )?.round;
  const matchesText = fightNights
    ? draft.matches.mode === 'ALL'
      ? `${draft.eventSeries ? EVENT_SERIES_LABELS[draft.eventSeries] : 'Todas'}, desde hoy`
      : (chosenNight ?? 'Una sola velada')
    : isMultiCompetition(draft.matches)
      ? `${selectionText} de ${describeCompetitions(competitionNames)}, por semanas`
      : selectionText;
  // Visibilidad no tiene paso: toda liga nueva es privada.
  const rows: { label: string; value: ReactNode; step: LeagueStepId | null }[] = [
    { label: 'Deporte', value: draft.sport ? SPORT_LABELS[draft.sport] : '', step: 'sport' },
    {
      label: 'Competición',
      value: draft.custom
        ? `${draft.customName.trim()} (personalizada)`
        : competition?.tennis && draft.tennisScope
          ? `${TENNIS_SCOPE_LABELS[draft.tennisScope]}, desde hoy`
          : (competition?.tennis?.tournament ??
            [competition?.name, competition?.tournament].filter(Boolean).join(' · ')),
      step: competition?.tennis && draft.tennisScope && !draft.custom ? 'format' : 'competition',
    },
    ...(competition?.tennis && !draft.custom
      ? [
          draft.tennisScope
            ? {
                label: 'Circuito',
                value: TENNIS_TOUR_LABELS[draft.tennisDraw],
                step: 'format' as LeagueStepId,
              }
            : {
                label: 'Cuadro',
                value: TENNIS_DRAW_LABELS[draft.tennisDraw],
                step: 'competition' as LeagueStepId,
              },
        ]
      : []),
    {
      label: 'Modo de juego',
      value: draft.poolFormat ? formatCopy(draft.poolFormat, draft, ctx).title : '',
      step: 'format',
    },
    ...(draft.poolFormat === 'SEASON'
      ? [
          {
            label: 'Fases',
            value: draft.seasonPhases.map((phase) => SEASON_PHASE_COPY[phase].title).join(', '),
            step: 'format' as LeagueStepId,
          },
        ]
      : []),
    ...(picksMatches
      ? [
          {
            label: fightNights ? 'Veladas' : 'Partidos',
            value: matchesText,
            step: 'format' as LeagueStepId,
          },
          ...(fightNights
            ? [
                {
                  label: 'Peleas',
                  value: describeSegments(draft.cardSegments),
                  step: 'format' as LeagueStepId,
                },
              ]
            : []),
        ]
      : []),
    { label: 'Cierre', value: describeLock(draft, ctx), step: 'rules' },
    { label: 'Puntuación', value: describeScoring(draft, ctx), step: 'rules' },
    { label: 'Cuota', value: draft.entryFee ? 'Sí' : 'Sin cuota', step: 'rules' },
    { label: 'Visibilidad', value: 'Privada, con invitación', step: null },
    {
      label: 'Nombre',
      value: (
        <span className="create-league-summary-name">
          <LeagueAvatar url={draft.image} name={draft.name} size={32} />
          {draft.name.trim()}
        </span>
      ),
      step: 'identity',
    },
    {
      label: 'Normas',
      value: draft.rules.trim() ? excerpt(draft.rules.trim()) : 'Sin normas',
      step: 'identity',
    },
  ];
  const stepLabel = (step: LeagueStepId) =>
    LEAGUE_STEPS.find((item) => item.id === step)?.label ?? '';

  return (
    <dl className="create-league-summary">
      {rows.map((row) => (
        <div key={row.label} className="create-league-summary-row">
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
          {row.step && (
            <dd className="create-league-summary-edit">
              <button
                type="button"
                className="create-league-link"
                onClick={() => row.step && goTo(row.step)}
                aria-label={`Cambiar ${row.label.toLowerCase()} (paso ${stepLabel(row.step)})`}
              >
                Cambiar
              </button>
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}
