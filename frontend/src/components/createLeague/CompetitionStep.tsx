import type { Competition } from '../../types/api';
import Field from '../Field';
import {
  allowsCustomCompetition,
  competitionSport,
  competitionsOfSport,
  competitionUnavailableReason,
} from './draft/competitions';
import { competitionTile } from './draft/footballRegions';
import { CUSTOM_NAME_MAX, errorId, FIELD_IDS } from './draft/validation';
import CompetitionMark from './CompetitionMark';
import FootballCompetitions from './FootballCompetitions';
import { FieldError, OptionCard } from './parts';
import { SportArt } from './SportArt';
import TennisTournamentPicker from './TennisTournamentPicker';
import type { StepProps } from './useLeagueDraft';

const NAME = 'cl-competition';

/**
 * Paso 2: sobre qué se juega. Las oficiales del deporte elegido se agrupan por tipo (las de fútbol, por zonas del
 * mundo); la personalizada, aparte. Con «otro deporte» solo hay personalizada: se pide su nombre.
 */
export default function CompetitionStep({ draft, update, pick, errors, ctx }: StepProps) {
  const official = competitionsOfSport(ctx, draft.sport);
  // La NFL y la NBA no tienen jornadas: tienen semanas.
  const basketball = draft.sport === 'BASKETBALL';
  const weeks = draft.sport === 'AMERICAN_FOOTBALL' || basketball;
  const groups = [
    {
      id: 'leagues',
      title: weeks ? 'Por semanas' : 'Por jornadas',
      items: official.filter((item) => item.formatType === 'LEAGUE'),
    },
    {
      id: 'tournaments',
      title: basketball ? 'Playoffs' : 'Con cuadro',
      items: official.filter((item) => item.formatType === 'TOURNAMENT'),
    },
    {
      id: 'events',
      title: 'Por veladas',
      items: official.filter((item) => item.formatType === 'EVENTS'),
    },
    {
      id: 'races',
      title: 'Gran Premio a Gran Premio',
      items: official.filter((item) => item.formatType === 'RACE'),
    },
  ].filter((group) => group.items.length > 0);
  // Con un solo grupo y sin competición propia (la F1, la UFC), su título sobra.
  const showTitles = groups.length > 1 || allowsCustomCompetition(draft.sport);

  const card = (competition: Competition, tile?: { title: string; detail: string | null }) => (
    <OptionCard
      key={competition.id}
      name={NAME}
      value={String(competition.id)}
      checked={!draft.custom && draft.competitionId === competition.id}
      onChange={() => update({ custom: false, competitionId: competition.id })}
      onTap={pick && (() => pick({ custom: false, competitionId: competition.id }))}
      title={tile?.title ?? competition.name}
      description={tile ? tile.detail : competition.tournament}
      icon={<CompetitionMark competition={competition} />}
      disabledReason={competitionUnavailableReason(competition)}
    />
  );

  const nameField = (
    <Field id={FIELD_IDS.customName} label="Nombre de la competición" error={errors.customName}>
      {(control) => (
        <input
          {...control}
          className="glass-input"
          value={draft.customName}
          maxLength={CUSTOM_NAME_MAX}
          autoComplete="off"
          placeholder="Ej.: Torneo de verano del barrio"
          onChange={(event) => update({ customName: event.target.value })}
        />
      )}
    </Field>
  );

  if (draft.sport === 'TENNIS') {
    return <TennisTournamentPicker draft={draft} update={update} errors={errors} ctx={ctx} />;
  }

  if (draft.sport === 'OTHER') return nameField;

  return (
    <>
      <fieldset
        id={FIELD_IDS.competition}
        className="create-league-fieldset"
        aria-describedby={errors.competition ? errorId(FIELD_IDS.competition) : undefined}
      >
        <legend className="sr-only">Competición</legend>
        {draft.sport === 'FOOTBALL' ? (
          <FootballCompetitions
            competitions={ctx.competitions.filter((item) => competitionSport(item) === 'FOOTBALL')}
            selectedId={draft.competitionId}
            renderCard={(competition) => card(competition, competitionTile(competition))}
          />
        ) : (
          groups.map((group) => (
            <div key={group.id} className="create-league-group">
              {showTitles && <h3 className="create-league-section-title">{group.title}</h3>}
              <div className="create-league-options is-two">
                {group.items.map((item) => card(item))}
              </div>
            </div>
          ))
        )}
        {allowsCustomCompetition(draft.sport) && (
          <div className="create-league-group">
            <h3 className="create-league-section-title">Tu propia competición</h3>
            <div className="create-league-options">
              <OptionCard
                name={NAME}
                value="custom"
                checked={draft.custom}
                onChange={() => update({ custom: true })}
                title="Competición personalizada"
                icon={
                  draft.sport && (
                    <span className="create-league-option-mark">
                      <SportArt sport={draft.sport} size={28} />
                    </span>
                  )
                }
                description="Tú pones los equipos, los partidos y los resultados."
              />
            </div>
          </div>
        )}
        <FieldError fieldId={FIELD_IDS.competition} message={errors.competition} />
      </fieldset>

      {draft.custom && nameField}
    </>
  );
}
