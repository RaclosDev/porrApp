import { useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useBackToClose } from '../../hooks/useBackToClose';
import { useSlideDirection } from '../../hooks/useSlideDirection';
import { confirmAction } from '../../utils/confirmAction';
import { leaveDialog, useUnsavedChanges } from '../../utils/unsavedChanges';
import { FormDirty, UNSAVED_FORMAT } from './leaveDraft';
import type { PokerPlace, PokerSession, PokerSettings } from '../../services/endpoints/poker';
import toast from 'react-hot-toast';
import { FormError } from '../Field';
import { sharesTotal } from './PokerPrizeShares';
import { placeFrom } from './pokerPlace';
import BlindsStep from './settings/BlindsStep';
import PrizesStep from './settings/PrizesStep';
import { clearDraft, loadDraft, saveDraft } from './settings/draftStorage';
import { CLASH } from './settings/saveOpenedSession';
import {
  draftFrom,
  hasAnte,
  levelsError,
  mergeChanges,
  newFormat,
  scheduleOf,
  settingsToSave,
  type Schedule,
  type TournamentFormat,
} from './settings/settingsDraft';
import TournamentStep from './settings/TournamentStep';

/** Pasos del formulario, para no enseñarlo todo de golpe. */
const STEPS = ['Torneo', 'Ciegas', 'Premios'];

const SHARES_ERROR = 'El reparto de premios debe sumar el 100 %.';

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
  /** Con ella, lo escrito sobrevive a recargar la página hasta guardarlo o salir con «Volver». */
  draftKey?: string;
  /** Torneos cerrados de los que copiar el formato, del más reciente al más antiguo. */
  templates?: PokerSession[];
  /** Con el torneo en juego: sin fecha, y en el primer paso van los jugadores de la mesa. */
  live?: ReactNode;
  /** Mesa en juego sin el bloque de jugadores (los lleva el modo edición): sin fecha y con el reparto fijo. */
  inPlay?: boolean;
  busy: boolean;
  onCancel: () => void;
  /** Si otra persona lo cambió mientras tanto, devuelve cómo ha quedado; si falla, por qué. */
  onSave: (
    date: string,
    settings: PokerSettings,
    place: PokerPlace | null,
    time: string | null,
    /** Al editar, cómo estaba el torneo al abrir el formulario. */
    opened?: TournamentFormat,
  ) => Promise<boolean | TournamentFormat | string>;
}

export default function PokerSettingsForm({
  date,
  settings,
  place,
  time,
  places = [],
  editing,
  draftKey,
  templates = [],
  live,
  inPlay = false,
  busy,
  onCancel,
  onSave,
}: Props) {
  const playing = Boolean(live) || inPlay;
  const [saved] = useState(() => loadDraft(draftKey));
  /** Un borrador de otro día no deja puesta una fecha ya pasada: se cambia y se abre por ella. */
  const [expired] = useState(() => saved !== null && saved.schedule.day < date);
  const [schedule, setSchedule] = useState<Schedule>(() =>
    saved
      ? { ...saved.schedule, day: expired ? date : saved.schedule.day }
      : scheduleOf({ date, settings, place, time }),
  );
  const [opened, setOpened] = useState<TournamentFormat>({ date, settings, place, time });
  const [draft, setDraft] = useState(
    // Al editar, los niveles son los que hay: un descanso de más cambiaría de nivel al reloj en marcha.
    () => saved?.draft ?? (editing ? settings : draftFrom(newFormat(settings))),
  );
  const [anteEnabled, setAnteEnabled] = useState(() => saved?.anteEnabled ?? hasAnte(settings));
  /** El torneo del que salen los ajustes con los que se abre el formulario. */
  const [templateId, setTemplateId] = useState(() =>
    saved ? saved.templateId : templates.find((session) => session.settings === settings)?.id,
  );
  const [error, setError] = useState('');
  const [step, setStep] = useState(() => (saved && !expired && STEPS[saved.step] ? saved.step : 0));
  const [showPoints, setShowPoints] = useState(saved?.showPoints ?? Boolean(settings.prizePoints));
  const [levelsOpen, setLevelsOpen] = useState(false);
  /** Pasos que se dejaron con alguna casilla mal: al guardar se vuelve al primero. */
  const [wrong, setWrong] = useState(saved?.wrong ?? []);
  // Se guarda al cambiar algo, no por abrir el formulario.
  const untouched = useRef(true);
  useEffect(() => {
    if (untouched.current) {
      untouched.current = false;
      return;
    }
    if (draftKey)
      saveDraft(draftKey, { schedule, draft, anteEnabled, templateId, showPoints, step, wrong });
  }, [draftKey, schedule, draft, anteEnabled, templateId, showPoints, step, wrong]);
  const stepRef = useRef<HTMLDivElement>(null);
  const inputs = () => [...(stepRef.current?.querySelectorAll('input') ?? [])];
  /** Al volver a un paso con algo mal, se señala la casilla. */
  const pointOut = useRef(false);
  useEffect(() => {
    if (!pointOut.current) return;
    const input = inputs().find((item) => !item.checkValidity());
    // En los niveles plegados: se despliegan y, ya a la vista, se señala.
    if (input?.closest('details:not([open])')) return;
    pointOut.current = false;
    input?.reportValidity();
  }, [step, levelsOpen]);
  // Al pasar de paso, el contenido entra desde el lado hacia el que se avanza.
  const slide = useSlideDirection(step);
  /** Sustituye todos los ajustes por los de un torneo jugado; la fecha elegida se queda. */
  function copyFormat(source: PokerSession) {
    setTemplateId(source.id);
    setDraft(draftFrom(newFormat(source.settings)));
    setAnteEnabled(hasAnte(source.settings));
    setShowPoints(Boolean(source.settings.prizePoints));
    setWrong([]);
    setError('');
  }
  const patch = (changes: Partial<PokerSettings>) =>
    setDraft((previous) => ({ ...previous, ...changes }));
  const badLevels = levelsError(draft.levels);
  /** Según las entradas, el reparto no se ve ni cuenta. */
  const badShares = !draft.prizesByEntries && sharesTotal(draft.prizeShares) !== 100;

  /** Cambia de paso; para avanzar, el paso actual tiene que estar bien. */
  function goTo(target: number) {
    if (target > step) {
      if (!inputs().every((input) => input.reportValidity())) return;
      if (step === 1 && badLevels) {
        setLevelsOpen(true);
        return setError(badLevels);
      }
    }
    const right = inputs().every((input) => input.validity.valid);
    setWrong((steps) =>
      [...steps.filter((item) => item !== step), ...(right ? [] : [step])].sort(),
    );
    setError('');
    setStep(target);
    // El paso de ciegas es largo: al cambiar, se vuelve al principio del formulario.
    stepRef.current?.closest('form')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }

  const dirty =
    editing &&
    JSON.stringify([schedule, draft, anteEnabled, showPoints]) !==
      JSON.stringify([
        scheduleOf(opened),
        opened.settings,
        hasAnte(opened.settings),
        Boolean(opened.settings.prizePoints),
      ]);
  useUnsavedChanges(dirty, UNSAVED_FORMAT);
  const onDirty = useContext(FormDirty);
  useEffect(() => onDirty?.(dirty), [onDirty, dirty]);
  const asking = useRef(false);
  /** Sale del formulario; al editar, con cambios sin guardar, pregunta antes. */
  async function leave() {
    if (asking.current) return;
    asking.current = dirty;
    const go = !dirty || (await confirmAction(leaveDialog(UNSAVED_FORMAT)));
    asking.current = false;
    if (go) onCancel();
  }

  // «Atrás» vuelve al paso anterior o, al editar, cierra el formulario, en vez de salir de la pantalla.
  useBackToClose(() => (step > 0 ? goTo(step - 1) : void leave()), step > 0 || editing);

  /** Suma a lo escrito lo que otra persona guardó mientras tanto. */
  function takeIn(theirs: TournamentFormat) {
    setSchedule((mine) => mergeChanges(scheduleOf(opened), mine, scheduleOf(theirs)));
    setDraft((mine) => mergeChanges(opened.settings, mine, theirs.settings));
    if (anteEnabled === hasAnte(opened.settings)) setAnteEnabled(hasAnte(theirs.settings));
    if (showPoints === Boolean(opened.settings.prizePoints))
      setShowPoints(Boolean(theirs.settings.prizePoints));
    setOpened(theirs);
  }

  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  /** Junto al botón o, si al llegar la respuesta ya no se ve el formulario, en un aviso. */
  const tell = (message: string) => {
    if (!shown.current) return toast.error(message);
    told.current = true;
    return setError(message);
  };
  const told = useRef(false);
  const actionsRef = useRef<HTMLDivElement>(null);
  // El mensaje empuja el botón bajo la barra del menú: se acerca para poder repetir el toque.
  useEffect(() => {
    if (error && told.current) {
      actionsRef.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    }
    told.current = false;
  }, [error]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!editing && step < STEPS.length - 1) return goTo(step + 1);
    const other = wrong.find((item) => item !== step);
    if (other !== undefined) {
      pointOut.current = true;
      setError('');
      return setStep(other);
    }
    if (badLevels) {
      setStep(1);
      setLevelsOpen(true);
      return setError(badLevels);
    }
    if (badShares) {
      setStep(2);
      return setError(SHARES_ERROR);
    }
    setError('');
    const source = templates.find(({ id }) => id === templateId)?.settings ?? opened.settings;
    const toSave = settingsToSave(draft, {
      anteEnabled,
      showPoints,
      playing,
      shares: source.prizeShares,
    });
    const { day, hour, placeName, placeAddress } = schedule;
    const where = placeFrom(placeName, placeAddress);
    const done = await (editing
      ? onSave(day, toSave, where, hour || null, opened)
      : onSave(day, toSave, where, hour || null));
    if (typeof done === 'string') tell(done);
    else if (typeof done === 'object') {
      takeIn(done);
      tell(CLASH);
    } else if (done) clearDraft(draftKey);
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
      {/* El del reparto se va en cuanto suma 100 o deja de verse. */}
      {error && (error !== SHARES_ERROR || badShares) && <FormError>{error}</FormError>}
      <div ref={actionsRef} className="poker-actions poker-form-actions">
        {step > 0 ? (
          <button type="button" className="glass-btn" onClick={() => goTo(step - 1)}>
            Atrás
          </button>
        ) : (
          <button
            type="button"
            className="glass-btn"
            onClick={() => {
              clearDraft(draftKey);
              void leave();
            }}
            disabled={busy}
          >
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
