import { useMemo } from 'react';
import Field from '../Field';
import SelectMenu from '../SelectMenu';
import type { TennisScope } from '../../types/api';
import MatchSelectionPicker from '../matchSelection/MatchSelectionPicker';
import {
  ALL_MATCHES,
  addableCompetitions,
  groupByRound,
  isImporting,
  leagueCompetitionIds,
} from '../matchSelection/matchSelection';
import { formatMatchDate } from '../../utils/matchday';
import { useSelectableCalendar } from '../matchSelection/useSelectableCalendar';
import CalendarImportNotice from '../matchSelection/CalendarImportNotice';
import { EVENT_SERIES_LABELS } from './draft/competitions';
import { competitionDetail } from './draft/footballRegions';
import { formatCopy } from './draft/formatCopy';
import { formatsOffered, formatUnavailableReason } from './draft/formats';
import { isFightNights, matchSelectionApplies } from './draft/leagueDraft';
import { TENNIS_SCOPE_LABELS, TENNIS_TOUR_LABELS, tennisScopeDrawChoices } from './draft/tennis';
import { errorId, FIELD_IDS } from './draft/validation';
import CardSegmentsField from './CardSegmentsField';
import SeasonPhasesField from './SeasonPhasesField';
import { FieldError, OptionCard, StepSection } from './parts';
import type { StepProps } from './useLeagueDraft';

/**
 * Qué partidos entran: todos, los de un equipo o elegidos a mano, también de otras competiciones
 * oficiales del mismo deporte.
 */
function MatchesSection({ draft, update, errors, ctx }: StepProps) {
  const competitionId = draft.competitionId;
  const calendar = useSelectableCalendar(leagueCompetitionIds(draft.matches, competitionId));
  const primary = ctx.competitions.find((item) => item.id === competitionId);
  const others =
    competitionId == null
      ? []
      : addableCompetitions(ctx.competitions, competitionId, draft.matches.competitionIds);
  return (
    <StepSection id="cl-matches" title="Partidos">
      {calendar.isPending ? (
        <p className="create-league-hint">Cargando el calendario…</p>
      ) : calendar.isError ? (
        <p className="create-league-hint">
          No se pudo cargar el calendario. Entran todos los partidos; puedes elegirlos luego en
          Administrar.
        </p>
      ) : (
        <>
          <CalendarImportNotice calendar={calendar.data} />
          <MatchSelectionPicker
            teams={calendar.data.teams}
            matches={calendar.data.matches}
            value={draft.matches}
            onChange={(matches) => update({ matches })}
            primaryCompetition={primary && { id: primary.id, name: primary.name }}
            otherCompetitions={others.map((item) => ({
              id: item.id,
              name: item.name,
              detail: competitionDetail(item),
            }))}
            loadingCalendar={calendar.isPlaceholderData}
            fieldId={FIELD_IDS.matches}
            errorId={errors.matches ? errorId(FIELD_IDS.matches) : undefined}
          />
        </>
      )}
      <FieldError fieldId={FIELD_IDS.matches} message={errors.matches} />
    </StepSection>
  );
}

/**
 * UFC: la liga cubre todas las veladas desde hoy (o numeradas y especiales, o solo las Fight Night) o una
 * sola. Una velada se guarda como sus peleas elegidas a mano; las que se añadan después a su cartelera
 * entran solas.
 */
function FightNightsSection({ draft, update, errors, ctx }: StepProps) {
  const competitionId = draft.competitionId;
  const calendar = useSelectableCalendar(competitionId == null ? [] : [competitionId]);
  const nights = useMemo(
    () =>
      groupByRound(calendar.data?.matches ?? [])
        .filter((group) => !group.closed)
        .map((group) => ({
          round: group.round,
          date: group.matches.map((match) => match.date).find(Boolean) ?? null,
          ids: group.matches.map((match) => match.id),
        })),
    [calendar.data],
  );
  const single = draft.matches.mode !== 'ALL';
  const chosen =
    calendar.data?.matches.find((match) => draft.matches.included.includes(match.id))?.round ?? '';
  const choose = (round: string) =>
    update({
      matches: {
        ...ALL_MATCHES,
        mode: 'PICK',
        included: nights.find((night) => night.round === round)?.ids ?? [],
      },
    });
  return (
    <StepSection id="cl-matches" title="Veladas">
      <fieldset
        id={FIELD_IDS.matches}
        className="create-league-fieldset"
        aria-describedby={errors.matches ? errorId(FIELD_IDS.matches) : undefined}
      >
        <legend className="sr-only">Qué veladas cubre la liga</legend>
        <div className="create-league-options">
          <OptionCard
            name="cl-nights"
            value="all"
            checked={!single && !draft.eventSeries}
            onChange={() => update({ matches: ALL_MATCHES, eventSeries: null })}
            title="Todas las veladas"
            description="Numeradas, especiales y Fight Night."
          />
          <OptionCard
            name="cl-nights"
            value="numbered"
            checked={!single && draft.eventSeries === 'NUMBERED'}
            onChange={() => update({ matches: ALL_MATCHES, eventSeries: 'NUMBERED' })}
            title={EVENT_SERIES_LABELS.NUMBERED}
            description="UFC 334, UFC Freedom 250…"
          />
          <OptionCard
            name="cl-nights"
            value="fight-night"
            checked={!single && draft.eventSeries === 'FIGHT_NIGHT'}
            onChange={() => update({ matches: ALL_MATCHES, eventSeries: 'FIGHT_NIGHT' })}
            title={EVENT_SERIES_LABELS.FIGHT_NIGHT}
          />
          <OptionCard
            name="cl-nights"
            value="one"
            checked={single}
            onChange={() => nights[0] && choose(nights[0].round)}
            title="Una sola velada"
            disabledReason={
              calendar.isPending || isImporting(calendar.data)
                ? 'Cargando el calendario…'
                : nights.length === 0
                  ? 'No hay veladas anunciadas.'
                  : null
            }
          />
        </div>
        <p className="create-league-hint">Desde hoy. Las peleas que se añadan entran solas.</p>
      </fieldset>
      <CalendarImportNotice calendar={calendar.data} />
      {single && nights.length > 0 && (
        <Field id="cl-night" label="Velada">
          {(control) => (
            <SelectMenu
              id={control.id}
              className="glass-input"
              label="Velada"
              placeholder="Elige una velada"
              value={chosen}
              onChange={choose}
              items={nights.map((night) => ({
                value: night.round,
                label: `${night.round}${night.date ? ` · ${formatMatchDate(night.date)}` : ''}`,
              }))}
            />
          )}
        </Field>
      )}
      <FieldError fieldId={FIELD_IDS.matches} message={errors.matches} />
      <CardSegmentsField draft={draft} update={update} errors={errors} ctx={ctx} />
    </StepSection>
  );
}

const TENNIS_SCOPES: TennisScope[] = ['ALL', 'GRAND_SLAMS', 'MASTERS_1000'];

/**
 * Tenis con toda la temporada: qué torneos y qué circuito sigue la liga, como las veladas de UFC. Los
 * torneos que entran desde hoy se suman solos a medida que ESPN los publica.
 */
function TennisSeasonSection({ draft, update, ctx }: StepProps) {
  const scope = draft.tennisScope ?? 'ALL';
  const tours = tennisScopeDrawChoices(ctx, scope);
  return (
    <StepSection id="cl-matches" title="Torneos">
      <fieldset className="create-league-fieldset">
        <legend className="sr-only">Qué torneos sigue la liga</legend>
        <div className="create-league-options">
          {TENNIS_SCOPES.map((item) => (
            <OptionCard
              key={item}
              name="cl-tennis-scope"
              value={item}
              checked={scope === item}
              onChange={() => update({ tennisScope: item })}
              title={TENNIS_SCOPE_LABELS[item]}
            />
          ))}
        </div>
        <p className="create-league-hint">Desde hoy. Los torneos nuevos entran solos.</p>
      </fieldset>
      {tours.length > 1 && (
        <fieldset className="create-league-fieldset">
          <legend className="create-league-section-title">Circuito</legend>
          <div className="create-league-options is-row">
            {(['BOTH', 'MEN', 'WOMEN'] as const)
              .filter((tour) => tours.includes(tour))
              .map((tour) => (
                <OptionCard
                  key={tour}
                  name="cl-tennis-tour"
                  value={tour}
                  checked={draft.tennisDraw === tour}
                  onChange={() => update({ tennisDraw: tour })}
                  title={TENNIS_TOUR_LABELS[tour]}
                />
              ))}
          </div>
        </fieldset>
      )}
    </StepSection>
  );
}

/**
 * Paso 2: el modo de juego. Los que no encajan con la competición se ven, con el motivo. Por
 * jornadas sobre una competición oficial, además, qué partidos entran.
 */
export default function FormatStep(props: StepProps) {
  const { draft, update, errors, ctx } = props;
  return (
    <>
      <fieldset
        id={FIELD_IDS.poolFormat}
        className="create-league-fieldset"
        aria-describedby={errors.poolFormat ? errorId(FIELD_IDS.poolFormat) : undefined}
      >
        <legend className="sr-only">Modo de juego</legend>
        <div className="create-league-options">
          {formatsOffered(draft, ctx).map((format) => (
            <OptionCard
              key={format}
              name="cl-format"
              value={format}
              checked={draft.poolFormat === format}
              onChange={() => update({ poolFormat: format })}
              title={formatCopy(format, draft, ctx).title}
              description={formatCopy(format, draft, ctx).text}
              disabledReason={formatUnavailableReason(format, draft, ctx)}
            />
          ))}
        </div>
        <FieldError fieldId={FIELD_IDS.poolFormat} message={errors.poolFormat} />
      </fieldset>
      {draft.custom && draft.poolFormat && (
        <p className="create-league-note">
          {draft.poolFormat === 'MATCH_DAY'
            ? 'Los partidos los añades después de crearla.'
            : 'Los equipos y los cruces los añades después de crearla.'}
        </p>
      )}
      {draft.poolFormat === 'SEASON' && <SeasonPhasesField {...props} />}
      {draft.sport === 'TENNIS' && draft.tennisScope && !draft.custom && (
        <TennisSeasonSection {...props} />
      )}
      {matchSelectionApplies(draft, ctx) &&
        (isFightNights(draft, ctx) ? (
          <FightNightsSection {...props} />
        ) : (
          <MatchesSection {...props} />
        ))}
    </>
  );
}
