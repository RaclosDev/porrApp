import LoadError from '../LoadError';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Check, ChevronRight, Lock } from 'lucide-react';
import { useActiveLeague, useLeagueRanking, useSession } from '../../context/leagueData';
import { fetchFormulaOneStandings, fetchGrandPrixBoard } from '../../services/api';
import { queryKeys } from '../../services/queryKeys';
import type { GrandPrix, RaceDriver } from '../../types/api';
import LeagueHero from '../league/LeagueHero';
import PaperLoading from '../PaperLoading';
import PredictButton from '../Home/dashboard/PredictButton';
import MiniRow from '../Home/dashboard/MiniRow';
import PanelHeader from '../Home/dashboard/PanelHeader';
import RaceClassificationSheet from './RaceClassificationSheet';
import { DriverFace } from './DriverFace';
import AnimatedNumber from '../AnimatedNumber';
import { rankByTotal } from '../../utils/leaderboardRank';
import { pointsUnit } from '../../utils/points';
import { celebrate } from '../../utils/celebrate';
import {
  driverShortName,
  formatWhen,
  isIncomplete,
  pendingLabel,
  placeLabel,
  splitGrandsPrix,
} from './grandPrix';

type Drivers = Map<number, RaceDriver>;

/** Puntos ganados con su «+» dentro del número animado. */
const signed = (value: number) => (value > 0 ? `+${Math.round(value)}` : '0');

/** Próximas carreras en el inicio: la que está en juego y las dos siguientes. */
const NEXT_COUNT = 2;
/** Disputadas a la vista antes de «Ver todas». */
const DONE_COUNT = 4;
const TOP_COUNT = 5;

/**
 * Inicio de una liga de carreras, como el de las ligas por jornadas: las dos próximas carreras con tu
 * predicción, el ranking de la liga, el Mundial y las ya disputadas con su podio.
 */
export default function GrandPrixHome({ afterHero }: { afterHero?: ReactNode }) {
  const { activeGroupId, isAuthenticated, userId, userName } = useSession();
  const { activeCompetitionName } = useActiveLeague();
  const { leaderboardData, leaderboardError, retryLeaderboard } = useLeagueRanking();
  const navigate = useNavigate();
  const board = useQuery({
    queryKey: queryKeys.grandPrix(activeGroupId, userId),
    queryFn: () => fetchGrandPrixBoard(activeGroupId as string | number),
    enabled: Boolean(activeGroupId && isAuthenticated),
    staleTime: 60_000,
  });
  const standings = useQuery({
    queryKey: queryKeys.formulaOneStandings(activeGroupId),
    queryFn: () => fetchFormulaOneStandings(activeGroupId as string | number),
    enabled: Boolean(activeGroupId && isAuthenticated),
    staleTime: 5 * 60_000,
  });
  const [showAllDone, setShowAllDone] = useState(false);
  const [classificationOf, setClassificationOf] = useState<GrandPrix | null>(null);

  const drivers: Drivers = useMemo(
    () => new Map((board.data?.drivers ?? []).map((driver) => [driver.id, driver])),
    [board.data],
  );
  const { live, next, upcoming, done } = useMemo(
    () => splitGrandsPrix(board.data?.grandsPrix ?? []),
    [board.data],
  );

  if (!isAuthenticated) {
    return (
      <section className="gp-page md-page paper-panel album-sheet">
        <p className="gp-empty">Inicia sesión para ver las carreras y hacer tu predicción.</p>
      </section>
    );
  }
  if (board.isPending) return <PaperLoading label="Cargando las carreras" />;
  if (board.isLoadingError) {
    return (
      <section className="gp-page md-page paper-panel album-sheet">
        <LoadError message="No se pudieron cargar las carreras." onRetry={board.refetch} />
      </section>
    );
  }

  const coming = [...live, ...(next ? [next] : []), ...upcoming].slice(
    0,
    Math.max(NEXT_COUNT, live.length),
  );
  const missing = [next, ...upcoming].filter(
    (gp): gp is GrandPrix =>
      gp != null && !gp.locked && (!gp.pick || isIncomplete(gp)) && coming.includes(gp),
  );
  const season = (live[0] ?? next ?? done[0])?.raceAt?.slice(0, 4);
  const shownDone = showAllDone ? done : done.slice(0, DONE_COUNT);
  // Quien debe la cuota va detrás, sin puesto ni puntos, como en el ranking.
  const ranks = rankByTotal(leaderboardData ?? []);
  const ranking = [...ranks.keys()]
    .sort((a, b) => Number(Boolean(a.pending)) - Number(Boolean(b.pending)))
    .slice(0, TOP_COUNT);
  const topDrivers = (standings.data?.drivers ?? []).slice(0, TOP_COUNT);

  /** Las predicciones, con esa carrera ya abierta. */
  const openRace = (gp: number) => navigate('/jornadas', { state: { gp } });

  return (
    <section className="view-section active max-w-270 my-0 mx-auto pt-1 pb-6 px-0">
      <LeagueHero fallbackName="Carreras">
        <span className="home-hero-pill">
          {activeCompetitionName || 'Fórmula 1'}
          {season ? ` ${season}` : ''}
        </span>
        <span className="home-hero-pill muted shrink-0">
          {done.filter((gp) => gp.status === 'FINISHED').length}/
          {board.data.grandsPrix.filter((gp) => gp.status !== 'CANCELLED').length}
          <span className="sr-only"> carreras</span>
        </span>
      </LeagueHero>
      {afterHero}

      {missing.length > 0 && (
        <div className="flat-panel gp-missing">
          <strong>{missing[0].name}</strong>
          <PredictButton pending={missing.length} onClick={() => openRace(missing[0].id)} />
        </div>
      )}

      <div className="grid grid-cols-[repeat(auto-fit,_minmax(min(100%,300px),_1fr))] gap-4.5">
        <div className="flex flex-col gap-4.5 min-w-0">
          <div className="flat-panel flex flex-col gap-2 min-w-0 p-4">
            <PanelHeader title="Próximas carreras" onSeeAll={() => navigate('/jornadas')} />
            {coming.length > 0 ? (
              coming.map((gp) => (
                <NextRaceCard
                  key={gp.id}
                  gp={gp}
                  drivers={drivers}
                  onOpen={() => openRace(gp.id)}
                />
              ))
            ) : (
              <p className="gp-empty">
                {board.data.grandsPrix.length === 0
                  ? 'Aún no hay carreras cargadas. El calendario llega solo.'
                  : 'No quedan carreras por disputar esta temporada.'}
              </p>
            )}
          </div>

          {done.length > 0 && (
            <div className="flat-panel flex flex-col gap-2 min-w-0 p-4">
              <PanelHeader title="Disputadas" onSeeAll={() => navigate('/jornadas')} />
              <ul className="gp-done-list">
                {shownDone.map((gp, index) => (
                  <DoneRaceRow
                    key={gp.id}
                    // Las que aparecen al pulsar «Ver las N disputadas» entran con un fundido.
                    enter={index >= DONE_COUNT}
                    gp={gp}
                    drivers={drivers}
                    onOpen={gp.status === 'FINISHED' ? () => setClassificationOf(gp) : undefined}
                  />
                ))}
              </ul>
              {done.length > DONE_COUNT && (
                <button
                  type="button"
                  className="home-link-btn self-center"
                  aria-expanded={showAllDone}
                  onClick={() => setShowAllDone((value) => !value)}
                >
                  {showAllDone ? 'Ver menos' : `Ver las ${done.length} disputadas`}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-4.5 min-w-0">
          <div className="flat-panel p-4">
            <PanelHeader title="Ranking" onSeeAll={() => navigate('/ranking')} />
            {ranking.length > 0 ? (
              <ol className="flex flex-col gap-1.5 m-0 p-0 list-none" aria-label="Top del ranking">
                {ranking.map((p, index) => {
                  const isMe = p.userId?.toString() === userId?.toString() || p.name === userName;
                  return (
                    <MiniRow
                      key={p.id ?? `member-${p.userId ?? index}`}
                      rank={ranks.get(p) ?? '-'}
                      name={`${p.name}${isMe ? ' (Tú)' : ''}`}
                      value={p.pending ? '-' : `${p.total || 0} ${pointsUnit(p.total || 0)}`}
                      highlighted={isMe}
                      player={{
                        name: p.name,
                        userId: p.userId,
                        avatarUrl: p.avatarUrl,
                        predictionId: p.id,
                      }}
                    />
                  );
                })}
              </ol>
            ) : leaderboardError ? (
              <LoadError message="No se pudo cargar la clasificación." onRetry={retryLeaderboard} />
            ) : (
              <div className="text-center text-muted text-[0.875rem] p-3">
                Aún no hay puntuaciones en esta liga.
              </div>
            )}
          </div>

          {topDrivers.length > 0 && (
            <div className="flat-panel p-4">
              <PanelHeader title="Mundial de pilotos" onSeeAll={() => navigate('/tabla')} />
              <ol
                className="flex flex-col gap-1.5 m-0 p-0 list-none"
                aria-label="Mundial de pilotos"
              >
                {topDrivers.map((driver) => (
                  <MiniRow
                    key={`${driver.rank}-${driver.name}`}
                    rank={driver.rank}
                    name={driver.name}
                    detail={driver.team ?? undefined}
                    value={`${driver.points} ${pointsUnit(driver.points)}`}
                    crest={
                      <DriverFace
                        name={driver.name}
                        url={driver.headshotUrl}
                        color={driver.teamColor}
                        size={26}
                      />
                    }
                  />
                ))}
              </ol>
            </div>
          )}
        </div>
      </div>

      {classificationOf && activeGroupId && (
        <RaceClassificationSheet
          gp={classificationOf}
          groupId={activeGroupId}
          onClose={() => setClassificationOf(null)}
        />
      )}
    </section>
  );
}

const PODIUM = ['first', 'second', 'third'] as const;

/** Tus tres del podio, en pequeño, o lo que falta por hacer. */
function NextRaceCard({
  gp,
  drivers,
  onOpen,
}: {
  gp: GrandPrix;
  drivers: Drivers;
  onOpen: () => void;
}) {
  const place = placeLabel(gp);
  const pick = gp.pick;
  return (
    <button type="button" className="gp-next" onClick={onOpen}>
      <span className="gp-next-copy">
        <strong>{gp.name}</strong>
        <span className="gp-card-meta">
          {gp.raceAt ? formatWhen(gp.raceAt) : 'Fecha por confirmar'}
          {place ? ` · ${place}` : ''}
          {gp.sprint ? ' · Sprint' : ''}
        </span>
        <span className="gp-card-status">
          {gp.locked && <Lock size={12} aria-hidden="true" />}
          {pendingLabel(gp)}
        </span>
      </span>
      <span className="gp-next-side">
        {pick ? (
          <>
            <span className="gp-face-stack" aria-label="Tu podio">
              {PODIUM.map((slot) => {
                const driver = pick[slot] != null ? drivers.get(pick[slot]) : undefined;
                return driver ? (
                  <DriverFace
                    key={slot}
                    name={driverShortName(driver)}
                    url={driver.headshotUrl}
                    color={driver.teamColor}
                    size={30}
                  />
                ) : null;
              })}
            </span>
            {isIncomplete(gp) ? (
              <span className="gp-badge is-pending">Incompleta</span>
            ) : (
              <span className="gp-badge">
                <Check size={12} aria-hidden="true" /> Predicho
              </span>
            )}
          </>
        ) : !gp.locked ? (
          <span className="gp-badge is-pending">Predecir</span>
        ) : null}
        <ChevronRight size={18} aria-hidden="true" />
      </span>
    </button>
  );
}

/** Carrera disputada: el podio con sus caras y tus puntos. */
function DoneRaceRow({
  gp,
  drivers,
  onOpen,
  enter = false,
}: {
  gp: GrandPrix;
  drivers: Drivers;
  onOpen?: () => void;
  enter?: boolean;
}) {
  const podium = PODIUM.map((slot) => {
    const id = gp.result?.[slot];
    return id != null ? drivers.get(id) : undefined;
  });
  // Podio exacto (los tres pilotos en su puesto): hito raro, se celebra una vez por carrera.
  const row = useRef<HTMLLIElement>(null);
  const exactPodium =
    gp.status !== 'CANCELLED' &&
    gp.pick != null &&
    gp.result != null &&
    PODIUM.every((slot) => gp.pick?.[slot] != null && gp.pick[slot] === gp.result?.[slot]);
  useEffect(() => {
    if (exactPodium) celebrate({ key: `grand-prix:${gp.id}:exact-podium`, from: row.current });
  }, [exactPodium, gp.id]);
  const body = (
    <>
      <span className="gp-done-copy">
        <strong>{gp.name}</strong>
        <span className="gp-card-meta">
          {gp.status === 'CANCELLED' ? 'Cancelada' : gp.raceAt ? formatWhen(gp.raceAt) : ''}
        </span>
      </span>
      {gp.status !== 'CANCELLED' && (
        <span className="gp-done-podium">
          {podium.map((driver, index) =>
            driver ? (
              <span key={driver.id} className="gp-done-driver">
                <DriverFace
                  name={driverShortName(driver)}
                  url={driver.headshotUrl}
                  color={driver.teamColor}
                  size={index === 0 ? 34 : 28}
                />
                <span>
                  <span className="sr-only">{index + 1}.º </span>
                  {driverShortName(driver)}
                </span>
              </span>
            ) : null,
          )}
        </span>
      )}
      {gp.points != null && (
        <span className={`gp-points${gp.points ? '' : ' text-muted'}`}>
          <AnimatedNumber value={gp.points} format={signed} />
        </span>
      )}
    </>
  );
  return (
    <li ref={row} className={enter ? 'panel-in' : undefined}>
      {onOpen ? (
        <button type="button" className="gp-done" onClick={onOpen}>
          {body}
          <span className="sr-only">Ver la clasificación completa</span>
        </button>
      ) : (
        <div className="gp-done">{body}</div>
      )}
    </li>
  );
}
