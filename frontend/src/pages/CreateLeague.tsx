import LoadError from '../components/LoadError';
import { FormError } from '../components/Field';
import { useEffect, useEffectEvent, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createGroup, fetchCompetitions, uploadGroupImage } from '../services/api';
import { queryKeys } from '../services/queryKeys';
import { useSession } from '../context/leagueData';
import PaperLoading from '../components/PaperLoading';
import { undoToast } from '../utils/undoToast';
import { celebrate } from '../utils/celebrate';
import { errorMessage } from '../utils/errors';
import { ignoreDoubleTap } from '../utils/ignoreDoubleTap';
import { useSlideDirection } from '../hooks/useSlideDirection';
import type { Group } from '../types/api';
import type { DraftContext } from '../components/createLeague/draft/competitions';
import { emptyDraft, type LeagueDraft } from '../components/createLeague/draft/leagueDraft';
import { hasUsualRules } from '../components/createLeague/draft/lock';
import {
  buildCreateRequest,
  dataUrlToBlob,
  newCreationKey,
} from '../components/createLeague/draft/request';
import {
  FIELD_IDS,
  firstIncompleteStep,
  LEAGUE_STEPS,
  validateStep,
  type LeagueStepId,
  type StepErrors,
} from '../components/createLeague/draft/validation';
import { useLeagueDraft } from '../components/createLeague/useLeagueDraft';
import WizardSteps from '../components/createLeague/WizardSteps';
import SportStep from '../components/createLeague/SportStep';
import LeagueKindPicker from '../components/createLeague/LeagueKindPicker';
import CompetitionStep from '../components/createLeague/CompetitionStep';
import FormatStep from '../components/createLeague/FormatStep';
import RulesStep from '../components/createLeague/RulesStep';
import IdentityStep from '../components/createLeague/IdentityStep';
import SummaryStep from '../components/createLeague/SummaryStep';
import LeagueCreated from '../components/createLeague/LeagueCreated';

const STEP_TITLES: Record<LeagueStepId, string> = {
  sport: 'Elige deporte',
  competition: 'Elige la competición',
  format: 'Elige el modo de juego',
  rules: 'Ajusta las reglas',
  identity: 'Ponle nombre',
  summary: 'Revisa y crea',
};

/** El título del paso; la competición cambia con el tenis (un torneo) y con otro deporte (la tuya). */
function stepTitle(id: LeagueStepId, sport: string | null) {
  if (id === 'competition' && sport === 'TENNIS') return 'Elige el torneo';
  if (id === 'competition' && sport === 'OTHER') return 'Nombra tu competición';
  return STEP_TITLES[id];
}

const FORMAT_STEP = LEAGUE_STEPS.findIndex((item) => item.id === 'format');
const IDENTITY_STEP = LEAGUE_STEPS.findIndex((item) => item.id === 'identity');
const SUMMARY_STEP = LEAGUE_STEPS.length - 1;

/** Cuánto se ve la ficha marcada antes de pasar, y cuánto se ignoran los toques después. */
const PICK_SHOWN_MS = 150;
const DOUBLE_TAP_MS = 350;

/** El paso en la URL, y si se está cambiando desde el resumen: así vale con recargar o ir atrás. */
const stepParams = (index: number, changing: boolean) => ({
  paso: String(index + 1),
  ...(changing ? { cambiar: '1' } : {}),
});

const EMPTY = JSON.stringify(emptyDraft());

/** Lleva el foco al primer campo con error; el mensaje ya está enlazado a él. */
function focusFirstError(errors: StepErrors) {
  const key = Object.keys(errors)[0] as keyof StepErrors | undefined;
  if (!key) return;
  requestAnimationFrame(() => {
    const element = document.getElementById(FIELD_IDS[key]);
    if (!element) return;
    const target =
      element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
        ? element
        : element.querySelector<HTMLElement>(
            '[aria-invalid="true"], input:not([disabled]), textarea, select',
          );
    target?.focus();
  });
}

/**
 * Crear liga, paso a paso y en su propia pantalla: deporte, competición, modo de juego, reglas,
 * identidad y resumen. El paso va en la URL (?paso=) y lo elegido se guarda en el dispositivo hasta crearla.
 */
export default function CreateLeague() {
  const queryClient = useQueryClient();
  const { changeGroup } = useSession();
  const navigate = useNavigate();
  const competitions = useQuery({
    queryKey: queryKeys.competitions(),
    queryFn: fetchCompetitions,
    staleTime: 5 * 60_000,
    retry: 1,
  });
  // Sin la lista de competiciones (error) aún se puede crear una personalizada.
  const ctx = useMemo<DraftContext | null>(() => {
    if (competitions.data) return { competitions: competitions.data };
    return competitions.isError ? { competitions: [] } : null;
  }, [competitions.data, competitions.isError]);

  const { draft, update, reset, restore } = useLeagueDraft(ctx);
  const [params, setParams] = useSearchParams();
  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [created, setCreated] = useState<{ group: Group; imageFailed: boolean } | null>(null);
  // Se acaba de tocar una ficha: un instante sin más toques, que un doble no elija en el paso siguiente.
  const [settling, setSettling] = useState<{ step: number } | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const createdRef = useRef<HTMLHeadingElement>(null);

  // No se puede saltar a un paso con otro anterior pendiente.
  const reachable = ctx ? firstIncompleteStep(draft, ctx) : 0;
  const requested = Math.max(1, Math.trunc(Number(params.get('paso'))) || 1) - 1;
  const current = Math.min(requested, reachable, LEAGUE_STEPS.length - 1);
  const step = LEAGUE_STEPS[current];
  // Siguiente entra desde la derecha y Atrás desde la izquierda (T09).
  const slide = useSlideDirection(current);
  const isLast = current === SUMMARY_STEP;
  // Se ha entrado con «Cambiar» desde el resumen: al terminar se vuelve a él.
  const fixing = params.has('cambiar') && !isLast;
  const complete = reachable === SUMMARY_STEP;
  const usualRules = Boolean(ctx && hasUsualRules(draft, ctx));
  const errors: StepErrors = attempted && ctx ? validateStep(step.id, draft, ctx) : {};

  useEffect(() => {
    if (ctx && !created && requested !== current) {
      setParams(stepParams(current, fixing), { replace: true });
    }
  }, [ctx, created, requested, current, fixing, setParams]);

  // Con la liga ya creada, «Atrás» sale a las ligas en vez de volver a un paso del formulario.
  const createdParams = useRef<URLSearchParams | null>(null);
  useEffect(() => {
    if (!created) return;
    createdParams.current ??= params;
    if (createdParams.current !== params) navigate('/mis-ligas', { replace: true });
  }, [created, params, navigate]);

  // Al cambiar de paso, el foco va a su título para que el lector anuncie dónde se está.
  const shownStep = useRef(current);
  useEffect(() => {
    if (shownStep.current === current) return;
    shownStep.current = current;
    // Arriba del todo, para ver también en qué paso se está.
    window.scrollTo({ top: 0 });
    headingRef.current?.focus({ preventScroll: true });
  }, [current]);

  const goTo = (index: number, changing = false) => {
    setAttempted(false);
    setSubmitError('');
    setParams(stepParams(index, changing));
  };

  const goNext = () => {
    if (fixing && current >= FORMAT_STEP) goTo(reachable, !complete);
    else goTo(current === FORMAT_STEP && usualRules ? IDENTITY_STEP : current + 1, fixing);
  };

  /** «Atrás» deshace el «Cambiar»; si el cambio ha dejado algo a medias, va al paso anterior. */
  const backToSummary = fixing && complete;
  const goBack = () => {
    if (backToSummary) goTo(SUMMARY_STEP);
    else goTo(current === IDENTITY_STEP && usualRules ? FORMAT_STEP : current - 1, fixing);
  };

  const pick = (patch: Partial<LeagueDraft>) => {
    update(patch);
    setSettling({ step: current });
  };
  const followPick = useEffectEvent((from: number) => {
    if (ctx && from === current && !Object.keys(validateStep(step.id, draft, ctx)).length) goNext();
  });
  useEffect(() => {
    if (!settling) return;
    const follow = setTimeout(() => followPick(settling.step), PICK_SHOWN_MS);
    const settle = setTimeout(() => setSettling(null), PICK_SHOWN_MS + DOUBLE_TAP_MS);
    return () => {
      clearTimeout(follow);
      clearTimeout(settle);
    };
  }, [settling]);

  const submit = async () => {
    if (!ctx || submitting) return;
    if (reachable < SUMMARY_STEP) {
      goTo(reachable);
      return;
    }
    setSubmitting(true);
    setSubmitError('');
    // La clave se guarda con el borrador: si se pierde la respuesta, reintentar no duplica la liga.
    // Si ha cambiado algo más que el nombre es otra liga: con la misma clave solo se renombraría la anterior.
    const request = buildCreateRequest(draft, ctx);
    const sentRequest = JSON.stringify({ ...request, name: '' });
    const same = draft.sentRequest === null || draft.sentRequest === sentRequest;
    const key = (same && draft.creationKey) || newCreationKey();
    update({ creationKey: key, sentRequest });
    try {
      const group = await createGroup(request, key);
      let imageFailed = false;
      if (draft.image) {
        try {
          await uploadGroupImage(group.id, dataUrlToBlob(draft.image));
        } catch {
          imageFailed = true;
        }
      }
      changeGroup(String(group.id));
      await queryClient.invalidateQueries({ queryKey: queryKeys.myGroups() });
      // Juntos: el borrador vacío no debe devolver la URL al paso 1 antes de enseñar la liga.
      setCreated({ group, imageFailed });
      reset();
    } catch (reason) {
      setSubmitError(errorMessage(reason, 'No se pudo crear la liga'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!ctx) return;
    if (isLast) {
      void submit();
      return;
    }
    const stepErrors = validateStep(step.id, draft, ctx);
    if (Object.keys(stepErrors).length > 0) {
      setAttempted(true);
      focusFirstError(stepErrors);
      return;
    }
    goNext();
  };

  // Se hace al momento y el aviso deja volver al borrador anterior y al paso en que se estaba (T13).
  const startOver = () => {
    const previous = draft;
    const previousStep = current;
    reset();
    goTo(0);
    undoToast('Borrador borrado', () => {
      restore(previous);
      goTo(previousStep);
    });
  };

  // Hito: la liga recién creada se celebra una vez.
  const createdId = created?.group.id;
  useEffect(() => {
    if (createdId === undefined) return;
    createdRef.current?.focus();
    celebrate({ key: `created-${createdId}` });
  }, [createdId]);

  if (created) {
    return (
      <section className="view-section active create-league">
        <div className="paper-panel album-sheet create-league-sheet">
          <h1
            ref={createdRef}
            tabIndex={-1}
            className="poster-title create-league-title outline-none"
          >
            Liga creada
          </h1>
          <LeagueCreated group={created.group} imageFailed={created.imageFailed} />
        </div>
      </section>
    );
  }

  // Sin paso en la URL, lo primero es elegir el tipo de liga: porra, póker o juegos de mesa.
  if (!params.has('paso')) {
    return (
      <section className="view-section active create-league">
        <header className="create-league-header">
          <h1 className="m-0 poster-title text-[1.75rem] text-[var(--text-main)]">Crear liga</h1>
        </header>
        <LeagueKindPicker onPorra={() => goTo(0)} />
      </section>
    );
  }

  const stepProps = { draft, update, pick, errors, ctx: ctx ?? { competitions: [] } };

  return (
    <section
      className={`view-section active create-league${settling ? ' pointer-events-none' : ''}`}
    >
      {/* Unirse con código va por su lado (selector de liga y Mis ligas): aquí solo se crea. */}
      <header className="create-league-header">
        <h1 className="m-0 poster-title text-[1.75rem] text-[var(--text-main)]">Crear liga</h1>
      </header>

      <WizardSteps
        current={current}
        reachable={reachable}
        usualRules={usualRules}
        onSelect={(index) => goTo(index)}
      />

      <form
        className="paper-panel album-sheet create-league-sheet"
        onSubmit={handleSubmit}
        noValidate
        aria-labelledby="create-league-step-title"
      >
        <h2
          id="create-league-step-title"
          ref={headingRef}
          tabIndex={-1}
          className="poster-title create-league-title"
        >
          {stepTitle(step.id, draft.sport)}
        </h2>

        {!ctx ? (
          <PaperLoading label="Cargando competiciones" embedded />
        ) : (
          <div key={step.id} className={`flex flex-col gap-[18px] ${slide}`}>
            {competitions.isError && step.id === 'sport' && (
              <LoadError
                message="No se pudieron cargar las competiciones."
                onRetry={competitions.refetch}
              />
            )}
            {step.id === 'sport' && <SportStep {...stepProps} />}
            {step.id === 'competition' && <CompetitionStep {...stepProps} />}
            {step.id === 'format' && <FormatStep {...stepProps} />}
            {step.id === 'rules' && <RulesStep {...stepProps} />}
            {step.id === 'identity' && <IdentityStep {...stepProps} />}
            {step.id === 'summary' && (
              <SummaryStep
                draft={draft}
                ctx={stepProps.ctx}
                goTo={(id) => {
                  goTo(
                    LEAGUE_STEPS.findIndex((item) => item.id === id),
                    true,
                  );
                }}
              />
            )}
          </div>
        )}

        <div className="create-league-nav flex-wrap">
          {submitError && <FormError className="basis-full">{submitError}</FormError>}
          {current === 0 && !backToSummary ? (
            // Vuelve a elegir el tipo de liga (porra, póker o juegos de mesa).
            <Link to="/crear-liga" className="glass-btn create-league-nav-btn">
              Atrás
            </Link>
          ) : (
            <button
              type="button"
              className="glass-btn create-league-nav-btn"
              onClick={(event) => {
                ignoreDoubleTap(event);
                goBack();
              }}
              disabled={submitting}
            >
              Atrás
            </button>
          )}
          <button
            type="submit"
            className="glass-btn primary-btn create-league-nav-btn is-primary"
            disabled={!ctx || submitting}
            // Es el mismo botón en todos los pasos: el segundo toque saltaría otro o crearía la liga.
            onClick={ignoreDoubleTap}
          >
            {isLast
              ? submitting
                ? 'Creando liga…'
                : 'Crear liga'
              : fixing && current >= FORMAT_STEP
                ? 'Listo'
                : 'Siguiente'}
          </button>
        </div>
        {JSON.stringify(draft) !== EMPTY && (
          <button
            type="button"
            className="create-league-link create-league-restart"
            onClick={startOver}
            disabled={submitting}
          >
            Empezar de nuevo
          </button>
        )}
      </form>
    </section>
  );
}
