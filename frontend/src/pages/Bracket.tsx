import LeagueLoadState from '../components/LeagueLoadState';
import LoadError from '../components/LoadError';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate } from 'react-router-dom';
import GroupStage from '../components/GroupStage';
import { BracketFinalMatch } from '../components/BracketFinale';
import BracketCanvas, { TeamSlot, type SlotContext } from '../components/BracketCanvas';
import { firstRoundIndex } from '../utils/bracketTransitions';
import { firstRoundTeams } from '../utils/bracketEditor';
import { roundLabelsOf, roundsOf } from '../utils/firstKnockoutRound';
import type { BracketTeam } from '../store/useAppStore';
import PredictionViewer from '../components/PredictionViewer';
import { useBracket } from '../hooks/useBracket';
import { useCompetitionPlayers } from '../hooks/useScorerPick';
import ScorerInput from '../components/matchday/ScorerInput';
import { useActiveLeague, useSession } from '../context/leagueData';
import { nextLockText, useCustomLock } from '../hooks/useCustomLock';
import { useMyLeaguePrediction } from '../hooks/useLeaguePredictions';
import { hasBracketEdits } from '../utils/bracketEdits';
import { isMathematicallyQualified } from '../utils/groupStatus';
import InkStamp from '../components/InkStamp';
import CustomBracket from './CustomBracket';
import KnockoutDrawPredictor from './KnockoutDrawPredictor';
import SeasonPredictor from './SeasonPredictor';
import { NoLeagueState, UnsupportedLeagueState } from '../components/NoLeagueState';
import type { LeagueKind } from '../context/leagueKind';
import { useUnsavedChanges } from '../utils/unsavedChanges';
import SelectMenu from '../components/SelectMenu';
import Tabs from '../components/Tabs';
import { useSlideDirection } from '../hooks/useSlideDirection';

/** Hueco de 16avos: si al elegir desaparece el control que tenía el foco, el foco se queda en el hueco. */
function FirstRoundSlot({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const picked = useRef(false);
  useEffect(() => {
    if (!picked.current) return;
    picked.current = false;
    if (!box.current?.contains(document.activeElement))
      box.current?.querySelector('button')?.focus({ preventScroll: true });
  });
  return (
    <div
      ref={box}
      className="first-round-slot flex items-center"
      onClickCapture={(e) => {
        // Una opción distinta de la que ya estaba.
        picked.current = Boolean(
          (e.target as Element).closest('[role="menuitemradio"][aria-checked="false"]'),
        );
      }}
    >
      {children}
    </div>
  );
}

/** «Mi porra»: dónde se rellena la predicción de cada clase de liga. */
function Bracket() {
  const { leagueKind, groupError } = useActiveLeague();
  const views: Record<LeagueKind, ReactNode> = {
    loading: <LeagueLoadState />,
    error: <LeagueLoadState error={groupError} />,
    none: <NoLeagueState title="Mi porra" what="las predicciones" />,
    unknown: <UnsupportedLeagueState />,
    // Liga de juegos de mesa: no hay predicciones; su inicio es el marcador.
    scoreboard: <Navigate to="/" replace />,
    tournament: <Navigate to="/" replace />,
    poker: <Navigate to="/" replace />,
    groupStage: <GroupStageBracket />,
    // Los cuadros propios (personalizadas, Worlds de LoL…) se pronostican sobre sus cruces.
    customBracket: <CustomBracket />,
    ownBracket: <CustomBracket />,
    // Champions, Copa del Rey, NBA…: los cruces se sortean y se pronostican ronda a ronda.
    knockoutDraw: <KnockoutDrawPredictor />,
    // Temporada completa: una pestaña por fase (zonas, jornadas y eliminatorias).
    season: <SeasonPredictor />,
    matchday: <Navigate to="/jornadas" replace />,
    fightCard: <Navigate to="/jornadas" replace />,
    tennisDraw: <Navigate to="/jornadas" replace />,
    // Fórmula 1: las predicciones de cada Gran Premio están en el inicio.
    grandPrix: <Navigate to="/jornadas" replace />,
  };
  return views[leagueKind];
}

/**
 * Porra del Mundial de la liga activa: si ya hay una guardada muestra el visor (con opción de editar);
 * si no, o al editar, el asistente de grupos y cruces.
 */
function GroupStageBracket() {
  const { userId, isDemoMode } = useSession();
  const { activeCompetitionId, activeGroupLockDate } = useActiveLeague();
  const myPred = useMyLeaguePrediction();
  const {
    bracketState,
    format,
    shapePending,
    userName,
    setUserName,
    topScorer,
    setTopScorer,
    predictionName,
    setPredictionName,
    isKnockoutsOnly,
    allTeams,
    isInitialState,
    isAuthenticated,
    activeGroupId,
    groupOdds,
    activeGroupPichichi,
    activeGroupIsLocked,
    setR32Team,
    firstRoundSlot,
    misplaced,
    advanceTeam,
    handleGroupStageComplete,
    generatePredictionData,
    getTeamStatus,
    handleResetToGroupStage,
    savedGroupsDraft,
    savedThirdsDraft,
    savedPredictionId,
    hasUnsavedChanges,
    saving,
    missing,
    hydrationFailed,
    hydrationPending,
    unsent,
    retryHydration,
    markEdited,
  } = useBracket(myPred);
  const { players: scorerPlayers } = useCompetitionPlayers(
    activeCompetitionId,
    activeGroupPichichi && !activeGroupIsLocked,
  );
  useUnsavedChanges(
    hasUnsavedChanges && !activeGroupIsLocked,
    'Tu porra tiene cambios sin guardar. El borrador se queda en este dispositivo hasta que la guardes.',
  );

  const [mobileStep, setMobileStep] = useState<'bracket' | 'save'>('bracket');
  const [isEditing, setIsEditing] = useState(false);
  // El paso que se muestra entra por el lado hacia el que se avanza (Cuadro → Guardar y al revés).
  const stepSlide = useSlideDirection(mobileStep === 'bracket' ? 0 : 1);

  const effectivePredictionId = savedPredictionId || myPred?.key;
  const lock = useCustomLock(isDemoMode ? null : activeGroupId).state;
  const closes = !activeGroupIsLocked && nextLockText(lock, myPred, activeGroupLockDate);
  const closesLine = closes && (
    <p className="text-center text-muted text-[0.875rem] mt-0 mb-2">{closes}</p>
  );
  const misplacedLine = !activeGroupIsLocked && misplaced.length > 0 && (
    <p className="text-center text-[0.875rem] mt-0 mb-2" role="status">
      {misplaced.length > 1 ? 'No juegan ese cruce' : 'No juega ese cruce'}: {misplaced.join(', ')}.
    </p>
  );

  if (effectivePredictionId && (!isEditing || activeGroupIsLocked)) {
    return (
      <>
        {closesLine}
        {misplacedLine}
        {unsent && (
          <p className="text-center text-muted mt-0 mb-5">Cuenta esta, sin los últimos cambios.</p>
        )}
        <PredictionViewer
          inline={true}
          predictionId={effectivePredictionId}
          onEdit={!activeGroupIsLocked ? () => setIsEditing(true) : undefined}
        />
      </>
    );
  }

  // Sin saber qué hay guardado, el editor saldría vacío y guardarlo pisaría la porra.
  if (hydrationFailed) {
    return <LoadError message="No se pudo cargar tu porra guardada." onRetry={retryHydration} />;
  }

  if (shapePending || hydrationPending) return <LeagueLoadState />;

  // Cerrada y sin enviar: rellenarla no serviría. El borrador se queda guardado por si la liga reabre.
  if (activeGroupIsLocked) {
    return (
      <section id="view-bracket" className="view-section block text-center">
        <h1 className="sr-only">Mi porra</h1>
        <p className="mb-[15px]">
          <InkStamp>Predicción cerrada</InkStamp>
        </p>
        {(hasUnsavedChanges || hasBracketEdits(activeGroupId, userId)) && (
          <p>No se guardó a tiempo: no cuenta.</p>
        )}
        {activeGroupLockDate && (
          <p className="text-muted mt-0 mb-5">
            Se cerró el{' '}
            {new Date(activeGroupLockDate).toLocaleString('es-ES', {
              day: 'numeric',
              month: 'long',
              hour: '2-digit',
              minute: '2-digit',
            })}
            .
          </p>
        )}
        <Link to="/bracket" className="glass-btn py-2.5 px-5 font-bold">
          Ver resultados
        </Link>
      </section>
    );
  }

  // El lienzo numera las rondas desde la primera del torneo; el cuadro guardado, desde dieciseisavos.
  const firstRound = firstRoundIndex(bracketState);
  const advance = (
    team: BracketTeam | null | undefined,
    side: SlotContext['side'],
    canvasRound: number,
    matchIndex: number,
  ) => advanceTeam(team, side, canvasRound + firstRound, matchIndex);

  /** Si el equipo ya está elegido para pasar de ronda desde esa casilla. */
  const isPicked = (
    team: BracketTeam | null | undefined,
    side: SlotContext['side'] | 'center',
    canvasRound: number,
    matchIndex: number,
  ) => {
    if (!team?.name) return false;
    const roundIndex = side === 'center' ? canvasRound : canvasRound + firstRound;
    let picked: BracketTeam | null | undefined;
    if (side === 'center') {
      picked = roundIndex === 4 ? bracketState.champion : bracketState.thirdPlaceWinner;
    } else if (roundIndex < 3) {
      const next = [bracketState.r16, bracketState.qf, bracketState.sf][roundIndex][side][
        Math.floor(matchIndex / 2)
      ];
      picked = matchIndex % 2 === 0 ? next?.home : next?.away;
    } else {
      picked = side === 'left' ? bracketState.final?.home : bracketState.final?.away;
    }
    return picked?.name === team.name;
  };

  const qualifiedStamp = (name: string | undefined, known = false) =>
    name && !name.includes('º') && (known || isMathematicallyQualified(getTeamStatus(name))) ? (
      <InkStamp
        tone="ink"
        size="sm"
        label="Clasificado matemáticamente"
        className="team-slot-sticker ml-1"
      >
        Clas.
      </InkStamp>
    ) : null;

  const renderSlot = (
    team: BracketTeam | null | undefined,
    { side, roundIndex, matchIndex, isHome }: SlotContext,
  ) => {
    // En «Solo eliminatorias», los huecos que aún no son seguros los elige el usuario, y los puede cambiar.
    if (roundIndex === 0 && isKnockoutsOnly) {
      const { label, official } = firstRoundSlot(side, matchIndex, isHome);
      const name = team?.name && !team.name.includes('º') ? team.name : '';
      const placed = firstRoundTeams(bracketState);
      return (
        <FirstRoundSlot>
          {name && (
            <div key="team" className="flex-1 min-w-0">
              <TeamSlot
                name={name}
                rightContent={name === official ? qualifiedStamp(name, true) : null}
                pressed={isPicked(team, side, roundIndex, matchIndex)}
                onClick={() => advance(team, side, roundIndex, matchIndex)}
              />
            </div>
          )}
          {name !== official && (
            <SelectMenu
              key="menu"
              label={name ? 'Cambiar equipo' : 'Seleccionar equipo clasificado'}
              className={`glass-input h-10.5 py-0 px-2.5 text-[0.875rem] ${name ? 'w-10 [&>span]:hidden' : 'w-full'}`}
              placeholder="Seleccionar…"
              value={name}
              onChange={(next) => next && setR32Team(next, side, matchIndex, isHome)}
              items={[
                ...(name ? [{ value: label, label: 'Quitar' }] : []),
                ...allTeams
                  .filter((t) => t === name || !placed.includes(t))
                  .map((t) => ({ value: t, label: t })),
              ]}
            />
          )}
        </FirstRoundSlot>
      );
    }
    if (roundIndex === 0) {
      const name = team?.name;
      return (
        <TeamSlot
          name={name}
          rightContent={qualifiedStamp(name)}
          pressed={isPicked(team, side, roundIndex, matchIndex)}
          onClick={() => advance(team, side, roundIndex, matchIndex)}
        />
      );
    }
    return (
      <TeamSlot
        name={team?.name}
        pressed={isPicked(team, side, roundIndex, matchIndex)}
        onClick={() => advance(team, side, roundIndex, matchIndex)}
      />
    );
  };

  return (
    <section id="view-bracket" className="view-section block">
      <h1 className="sr-only">Mi porra</h1>
      {effectivePredictionId && (
        <div className="flex justify-end mb-4 py-0 px-2">
          <button
            type="button"
            onClick={() => setIsEditing(false)}
            className="glass-btn py-2 px-4 text-[0.875rem] font-bold cursor-pointer flex items-center gap-1.5"
          >
            Ver mi porra
          </button>
        </div>
      )}
      {isInitialState && closesLine}
      {isInitialState ? (
        <GroupStage
          groupOdds={groupOdds}
          onComplete={handleGroupStageComplete}
          onEdit={markEdited}
          activeGroupId={activeGroupId}
          userId={userId}
          initialSelections={savedGroupsDraft}
          initialThirds={savedThirdsDraft}
          bestThirds={format.bestThirds}
        />
      ) : (
        <>
          {missing && (
            <p className="custom-bracket-missing is-aside content-in" role="status">
              {missing}
            </p>
          )}
          <div className="section-header mb-7.5 text-center">
            <h2 className="m-0 poster-title">Paso 2: Eliminatorias</h2>
            <p className="text-muted mt-2 text-[0.9375rem]">
              Pulsa un equipo para pasarlo a la siguiente ronda
            </p>
            {/* Aquí y no arriba: lo que falta va fijo bajo la cabecera y lo taparía. */}
            {closesLine}
            {misplacedLine}
            {!isKnockoutsOnly && (
              <button
                type="button"
                onClick={handleResetToGroupStage}
                className="glass-btn mt-2.5 text-[0.875rem] py-1.5 px-3.5 rounded-[20px] text-cyan border border-[rgba(0,_210,_211,_0.4)] cursor-pointer"
              >
                ← Editar fase de grupos
              </button>
            )}
          </div>

          <Tabs
            className="hide-on-desktop mb-4"
            aria-label="Pasos del cuadro"
            fill
            items={[
              { id: 'bracket', label: 'Cuadro' },
              { id: 'save', label: activeGroupPichichi ? 'Guardar y pichichi' : 'Guardar porra' },
            ]}
            value={mobileStep}
            onChange={setMobileStep}
          />

          <div className={mobileStep === 'bracket' ? stepSlide : 'mobile-step-hidden'}>
            <BracketCanvas
              roundLabels={roundLabelsOf(format)}
              leftRounds={roundsOf(format).map((round) => bracketState[round].left)}
              rightRounds={roundsOf(format).map((round) => bracketState[round].right)}
              renderSlot={renderSlot}
              renderFinal={(expandedThirdPlace) => (
                <BracketFinalMatch
                  expandedThirdPlace={expandedThirdPlace}
                  editable
                  home={
                    <TeamSlot
                      name={bracketState.final?.home?.name}
                      pressed={isPicked(bracketState.final?.home, 'center', 4, 0)}
                      onClick={() =>
                        bracketState.final?.home &&
                        advanceTeam(bracketState.final.home, 'center', 4, 0)
                      }
                    />
                  }
                  away={
                    <TeamSlot
                      name={bracketState.final?.away?.name}
                      pressed={isPicked(bracketState.final?.away, 'center', 4, 0)}
                      onClick={() =>
                        bracketState.final?.away &&
                        advanceTeam(bracketState.final.away, 'center', 4, 0)
                      }
                    />
                  }
                  champion={<TeamSlot name={bracketState.champion?.name} />}
                  thirdWinner={bracketState.thirdPlaceWinner?.name}
                  thirdPlace={
                    format.thirdPlaceMatch ? (
                      <>
                        <TeamSlot
                          name={bracketState.thirdPlaceMatch?.home?.name}
                          pressed={isPicked(bracketState.thirdPlaceMatch?.home, 'center', 5, 0)}
                          onClick={() =>
                            bracketState.thirdPlaceMatch?.home &&
                            advanceTeam(bracketState.thirdPlaceMatch.home, 'center', 5, 0)
                          }
                        />
                        <TeamSlot
                          name={bracketState.thirdPlaceMatch?.away?.name}
                          pressed={isPicked(bracketState.thirdPlaceMatch?.away, 'center', 5, 0)}
                          onClick={() =>
                            bracketState.thirdPlaceMatch?.away &&
                            advanceTeam(bracketState.thirdPlaceMatch.away, 'center', 5, 0)
                          }
                        />
                      </>
                    ) : undefined
                  }
                />
              )}
            />

            <div
              className={`hide-on-desktop ${mobileStep === 'bracket' ? '' : 'mobile-step-hidden'}`}
              style={{ textAlign: 'center', marginTop: '20px' }}
            >
              <button
                className="glass-btn primary-btn"
                onClick={() => {
                  window.scrollTo({ top: 0 });
                  setMobileStep('save');
                }}
              >
                Continuar
              </button>
            </div>
          </div>

          <div
            id="controls-section"
            className={`paper-panel album-sheet mt-7.5 p-5 ${mobileStep === 'save' ? stepSlide : 'mobile-step-hidden'}`}
          >
            <h3 className="mt-0 text-accent-text">Guardar porra</h3>
            <div className="flex gap-[15px] flex-wrap mb-[15px]">
              <input
                type="text"
                placeholder="Tu nombre"
                aria-label="Tu nombre"
                value={userName}
                onChange={(e) => setUserName(e.target.value)}
                className="glass-input flex-1 min-w-50"
                disabled={isAuthenticated}
              />
              <input
                type="text"
                placeholder="Nombre de la porra (p. ej.: Mi porra 1)"
                aria-label="Nombre de la porra"
                value={predictionName}
                onChange={(e) => setPredictionName(e.target.value)}
                className="glass-input flex-1 min-w-50"
              />
              {activeGroupPichichi && (
                <ScorerInput value={topScorer} onChange={setTopScorer} players={scorerPlayers} />
              )}
            </div>
            {!isAuthenticated && (
              <p className="text-muted mt-0 mb-[15px] text-[0.9375rem]">
                Inicia sesión para guardar.
              </p>
            )}
            <button
              className="glass-btn primary-btn"
              onClick={generatePredictionData}
              disabled={saving}
              aria-busy={saving}
            >
              {saving ? 'Guardando…' : 'Guardar porra'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

export default Bracket;
