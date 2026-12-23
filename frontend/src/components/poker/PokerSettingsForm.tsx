import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useBackToClose } from '../../hooks/useBackToClose';
import { useSlideDirection } from '../../hooks/useSlideDirection';
import type { PokerPlace, PokerSession, PokerSettings } from '../../services/endpoints/poker';
import { FormError } from '../Field';
import { sharesTotal } from './PokerPrizeShares';
import { placeFrom } from './pokerPlace';
import BlindsStep from './settings/BlindsStep';
import PrizesStep from './settings/PrizesStep';
import { draftFrom, hasAnte, levelsAreValid, type Schedule } from './settings/settingsDraft';
import TournamentStep from './settings/TournamentStep';

/** Pasos del formulario, para no enseñarlo todo de golpe. */
const STEPS = ['Torneo', 'Ciegas', 'Premios'];

const LEVELS_ERROR =
  'Pon un nivel de ciegas al principio y al final. La ciega grande debe superar a la pequeña.';

interface Props {
  date: string;
  settings: PokerSettings;
  /** Dónde se juega el torneo que se edita. */
  place?: PokerPlace | null;
  /** Hora de empezar del torneo que se edita («21:00»). */
  time?: string | null;
  /** Sitios donde ya se ha jugado, para elegirlos de un toque. */
  places?: PokerPlace[];
  editing: boolean;
  /** Torneos cerrados de los que copiar el formato, del más reciente al más antiguo. */
  templates?: PokerSession[];
  /** Con el torneo en juego: sin fecha, y en el primer paso van los jugadores de la mesa. */
  live?: ReactNode;
  /** Mesa en juego sin el bloque de jugadores (los lleva el modo edición): sin fecha y con el reparto fijo. */
  inPlay?: boolean;
  busy: boolean;
  onCancel: () => void;
  onSave: (
    date: string,
    settings: PokerSettings,
    place: PokerPlace | null,
    time: string | null,
  ) => Promise<boolean>;
}

export default function PokerSettingsForm({
  date,
  settings,
  place,
  time,
  places = [],
  editing,
  templates = [],
  live,
  inPlay = false,
  busy,
  onCancel,
  onSave,
}: Props) {
  const playing = Boolean(live) || inPlay;
  const [schedule, setSchedule] = useState<Schedule>(() => ({
    day: date,
    hour: time ?? '',
    placeName: place?.name ?? '',
    placeAddress: place?.address ?? '',
  }));
  const [draft, setDraft] = useState(() => draftFrom(settings));
  const [anteEnabled, setAnteEnabled] = useState(() => hasAnte(settings));
  /** El torneo del que salen los ajustes con los que se abre el formulario. */
  const [templateId, setTemplateId] = useState(
    () => templates.find((session) => session.settings === settings)?.id,
  );
  const [error, setError] = useState('');
  const [step, setStep] = useState(0);
  const [showPoints, setShowPoints] = useState(Boolean(settings.prizePoints));
  const [levelsOpen, setLevelsOpen] = useState(false);
  const stepRef = useRef<HTMLDivElement>(null);
  // Al pasar de paso, el contenido entra desde el lado hacia el que se avanza.
  const slide = useSlideDirection(step);
  /** Sustituye todos los ajustes por los de un torneo jugado; la fecha elegida se queda. */
  function copyFormat(source: PokerSession) {
    setTemplateId(source.id);
    setDraft(draftFrom(source.settings));
    setAnteEnabled(hasAnte(source.settings));
    setShowPoints(Boolean(source.settings.prizePoints));
    setError('');
  }
  const patch = (changes: Partial<PokerSettings>) =>
    setDraft((previous) => ({ ...previous, ...changes }));
  const levelsOk = levelsAreValid(draft.levels);

  /** Cambia de paso; para avanzar, el paso actual tiene que estar bien. */
  function goTo(target: number) {
    if (target > step) {
      const inputs = [...(stepRef.current?.querySelectorAll('input') ?? [])];
      if (!inputs.every((input) => input.reportValidity())) return;
      if (step === 1 && !levelsOk) {
        setLevelsOpen(true);
        return setError(LEVELS_ERROR);
      }
    }
    setError('');
    setStep(target);
    // El paso de ciegas es largo: al cambiar, se vuelve al principio del formulario.
    stepRef.current?.closest('form')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }

  // «Atrás» vuelve al paso anterior en vez de salir y perder lo escrito.
  useBackToClose(() => goTo(step - 1), step > 0);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!editing && step < STEPS.length - 1) return goTo(step + 1);
    if (!levelsOk) {
      setStep(1);
      setLevelsOpen(true);
      return setError(LEVELS_ERROR);
    }
    if (sharesTotal(draft.prizeShares) !== 100) {
      setStep(2);
      return setError('El reparto de premios debe sumar el 100 %.');
    }
    setError('');
    const settingsToSave = {
      ...draft,
      // Aquí el reparto va por porcentajes; las cantidades fijas solo se fijan en juego y no
      // deben heredarse del torneo anterior, cuyo bote era otro. En juego se conservan.
      prizeAmounts: playing ? draft.prizeAmounts : null,
      levels: draft.levels.map((level) => ({
        ...level,
        ante: anteEnabled && level.big > 0 ? level.ante : 0,
      })),
    };
    const { day, hour, placeName, placeAddress } = schedule;
    await onSave(day, settingsToSave, placeFrom(placeName, placeAddress), hour || null);
  }

  return (
    <form
      className="paper-panel album-sheet poker-panel poker-form"
      onSubmit={(event) => void submit(event)}
    >
      <h2>{playing ? 'Editar torneo en juego' : editing ? 'Editar torneo' : 'Preparar torneo'}</h2>
      <ol className="poker-form-steps">
        {STEPS.map((label, index) => (
          <li key={label}>
            <button
              type="button"
              className={index < step ? 'is-done' : undefined}
              aria-current={index === step ? 'step' : undefined}
              onClick={() => goTo(index)}
            >
              <span aria-hidden="true">{index + 1}</span>
              {label}
            </button>
          </li>
        ))}
      </ol>
      <div
        key={step}
        ref={stepRef}
        className={`poker-form-step ${slide}`}
        // Un campo mal puesto dentro de los niveles plegados los despliega para verlo.
        onInvalidCapture={(event) => {
          if ((event.target as HTMLElement).closest('details')) setLevelsOpen(true);
        }}
      >
        {step === 0 && (
          <TournamentStep
            draft={draft}
            onPatch={patch}
            schedule={schedule}
            onSchedule={(changes) => setSchedule((previous) => ({ ...previous, ...changes }))}
            places={places}
            templates={templates}
            templateId={templateId}
            onCopyFormat={copyFormat}
            playing={playing}
            live={live}
          />
        )}
        {step === 1 && (
          <BlindsStep
            draft={draft}
            onChange={setDraft}
            anteEnabled={anteEnabled}
            onAnteEnabled={setAnteEnabled}
            levelsOpen={levelsOpen}
            onLevelsOpen={setLevelsOpen}
          />
        )}
        {step === 2 && (
          <PrizesStep
            draft={draft}
            onPatch={patch}
            showPoints={showPoints}
            onShowPoints={setShowPoints}
          />
        )}
      </div>
      {error && <FormError>{error}</FormError>}
      <div className="poker-actions poker-form-actions">
        {step > 0 ? (
          <button type="button" className="glass-btn" onClick={() => goTo(step - 1)}>
            Atrás
          </button>
        ) : (
          <button type="button" className="glass-btn" onClick={onCancel} disabled={busy}>
            Volver
          </button>
        )}
        {editing && step < STEPS.length - 1 && (
          <button type="button" className="glass-btn" onClick={() => goTo(step + 1)}>
            Siguiente
          </button>
        )}
        <button type="submit" className="glass-btn primary-btn" disabled={busy}>
          {busy
            ? 'Guardando…'
            : editing
              ? 'Guardar cambios'
              : step < STEPS.length - 1
                ? 'Siguiente'
                : 'Abrir inscripciones'}
        </button>
      </div>
    </form>
  );
}
