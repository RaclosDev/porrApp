import LoadError from './LoadError';
import { useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Trophy, X } from 'lucide-react';
import {
  useActiveLeague,
  useLeagueMatches,
  useLeagueRanking,
  useSession,
} from '../context/leagueData';
import { fetchCustomTeams, fetchPrediction } from '../services/api';
import { seasonStandingsQuery } from '../services/queries';
import { queryKeys } from '../services/queryKeys';
import { isApiError } from '../services/apiError';
import { errorMessage } from '../utils/errors';
import { getCustomRoundTitle } from '../utils/customBracket';
import { teamsByGroup } from '../utils/customBracketPrediction';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { useCustomLock } from '../hooks/useCustomLock';
import { tableComplete } from '../utils/seasonStandings';
import { knockoutRoundTitle } from '../utils/knockoutDraw';
import { isSeriesRound, seriesScore } from '../utils/nbaPlayoffs';
import Flag from './Flag';
import { ViewerModal } from './prediction/ViewerFrame';
import '../styles/custom-prediction-viewer.css';

export default function CustomPredictionViewer({
  predictionId,
  onClose,
}: {
  predictionId: string | number;
  onClose: () => void;
}) {
  const { activeGroupId, userId } = useSession();
  const {
    activeGroupCustomCompetition,
    activeGroupPoolFormat,
    activeGroupSeasonPhases,
    activeGroupIsLocked,
    activeGroupAdminIds,
    leagueKind,
  } = useActiveLeague();
  const { allGames } = useLeagueMatches();
  const { leaderboardData } = useLeagueRanking();
  // Temporada completa: sus eliminatorias son también sorteadas, y sus zonas van aparte.
  const knockoutDraw =
    leagueKind === 'knockoutDraw' ||
    (leagueKind === 'season' && activeGroupSeasonPhases.includes('KNOCKOUTS'));
  const seasonZones = leagueKind === 'season' && activeGroupSeasonPhases.includes('STANDINGS');
  const lock = useCustomLock(activeGroupId);
  // En unas eliminatorias sorteadas ronda a ronda cada lista es una ronda real con sus cruces.
  const knockoutRounds = knockoutDraw ? (lock.state?.knockoutRounds ?? []) : null;
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, { active: true, onEscape: onClose });

  const {
    data: prediction,
    isPending,
    error,
    refetch,
  } = useQuery({
    queryKey: queryKeys.predictionViewer(predictionId),
    queryFn: () => fetchPrediction(predictionId),
    retry: false,
    gcTime: 0,
  });
  // El nombre se sabe por la clasificación aunque la porra no haya llegado o siga oculta.
  const owner = leaderboardData.find((row) => String(row.id) === String(predictionId));
  const name = prediction?.user || owner?.name;
  // En la propia no hay nada oculto: lo que falta es que no se ha elegido.
  const mine = owner?.userId != null && String(owner.userId) === String(userId);
  const { data: teams = [] } = useQuery({
    queryKey: queryKeys.customTeams(activeGroupId),
    queryFn: () => fetchCustomTeams(Number(activeGroupId)),
    enabled: Boolean(activeGroupId) && activeGroupCustomCompetition,
  });
  const logos: Record<string, string | null | undefined> = activeGroupCustomCompetition
    ? Object.fromEntries(teams.map((team) => [team.name, team.logoUrl]))
    : Object.fromEntries(
        allGames.flatMap((match) => [
          [match.home, match.homeLogo || match.homeTeamLogo],
          [match.away, match.awayLogo || match.awayTeamLogo],
        ]),
      );
  const { data: season } = useQuery({
    ...seasonStandingsQuery(activeGroupId),
    enabled: Boolean(activeGroupId) && seasonZones,
  });
  const saved = prediction?.customRounds ?? [];
  // Las rondas ya cerradas en las que no se eligió nada no vienen al final de la lista.
  const closedRounds =
    prediction && knockoutRounds
      ? knockoutRounds.reduce(
          (last, round, index) =>
            round.ties.some((_, position) => lock.pickLocked(index, position)) ? index + 1 : last,
          0,
        )
      : 0;
  const rounds: (string | null)[][] = Array.from(
    { length: Math.max(saved.length, closedRounds) },
    (_, index) => {
      const round = saved[index] ?? [];
      // Se eligió con la ronda a medias: los cruces que salieron después no están en lo guardado.
      const later = round.length ? (knockoutRounds?.[index]?.ties.length ?? 0) - round.length : 0;
      return later > 0 ? [...round, ...Array<null>(later).fill(null)] : round;
    },
  );

  // Al administrador que movió un cruce se le cierra a él, pero lo de los demás sigue oculto.
  const mayDiffer =
    !knockoutDraw && activeGroupAdminIds?.some((id) => String(id) === String(userId));
  /** Por qué no hay nada en un cruce o un grupo: con él cerrado, es que no se eligió. */
  const emptyText = (closed: boolean) => {
    if (mine || activeGroupIsLocked || lock.fullyLocked) return 'Sin elegir';
    if (!closed) return 'Aún oculto';
    return mayDiffer ? 'Sin elegir u oculto' : 'Sin elegir';
  };

  // Los grupos que aún no se enseñan no llegan: se sabe cuáles hay por los equipos.
  const allGroups =
    activeGroupPoolFormat === 'FULL_BRACKET' ? Object.keys(teamsByGroup(teams)) : [];
  const groups = [...new Set([...allGroups, ...Object.keys(prediction?.groups ?? {})])].map(
    (group) => [group, prediction?.groups?.[group] ?? []] as const,
  );

  const teamName = (name: string | null | undefined, hidden = 'Sin elegir') =>
    name ? (
      <span className="custom-viewer-team">
        <Flag team={name} logo={logos[name]} />
        <span>{name}</span>
      </span>
    ) : (
      <span className="custom-viewer-hidden">{hidden}</span>
    );

  return (
    <ViewerModal dialogRef={dialogRef} onClose={onClose} className="modal-content custom-viewer">
      <div className="custom-viewer-header">
        <div className="custom-viewer-heading">
          <span className="custom-viewer-eyebrow">Predicción</span>
          <h2 className="poster-title">{name ? `Porra de ${name}` : 'Porra'}</h2>
        </div>
        <button type="button" className="custom-viewer-close" onClick={onClose} aria-label="Cerrar">
          <X size={20} aria-hidden="true" />
        </button>
      </div>

      <div className="custom-viewer-body">
        {isPending && <p role="status">Cargando predicción…</p>}
        {error && isApiError(error, 403) && (
          <p className="custom-viewer-hidden">Se verán cuando se cierre</p>
        )}
        {error && !prediction && !isApiError(error, 403) && (
          <LoadError
            message={errorMessage(error, 'No se pudo cargar la predicción.')}
            onRetry={refetch}
          />
        )}

        {prediction && (
          <>
            {seasonZones && season && (
              <section
                className="custom-viewer-section"
                aria-labelledby="custom-viewer-zones-title"
              >
                <h3 id="custom-viewer-zones-title" className="poster-title">
                  Clasificación
                </h3>
                {prediction.standings == null ? (
                  <p className="custom-viewer-hidden">Se verá cuando empiece la competición.</p>
                ) : (
                  <div className="custom-viewer-grid">
                    {season.tables.flatMap((table) => {
                      const picks = prediction.standings ?? {};
                      const placed = Object.values(picks[table.key] ?? {}).flat();
                      // Terminada la fase regular también puntúa la zona que se deduce con el resto.
                      const deduced =
                        season.locked &&
                        table.teams.some((team) => team.finalZone) &&
                        tableComplete(picks, table)
                          ? table.deducedZone
                          : null;
                      return [...table.zones, ...(deduced ? [deduced] : [])].map((zone) => {
                        const chosen =
                          zone === deduced
                            ? table.teams.map(({ id }) => id).filter((id) => !placed.includes(id))
                            : (picks[table.key]?.[zone.key] ?? []);
                        const names = new Map(table.teams.map((team) => [team.id, team]));
                        return (
                          <section key={`${table.key}:${zone.key}`} className="custom-viewer-card">
                            <h4 className="album-sheet-title">
                              {season.tables.length > 1 ? `${table.title ?? table.key} · ` : ''}
                              {zone.label} ({chosen.length}/{zone.places})
                            </h4>
                            {chosen.length ? (
                              <ul className="custom-viewer-list">
                                {chosen.map((id) => {
                                  const team = names.get(id);
                                  const hit =
                                    season.locked && team?.finalZone
                                      ? team.finalZone === zone.key
                                      : null;
                                  return (
                                    <li key={id}>
                                      <span className="custom-viewer-team">
                                        <Flag team={team?.name} logo={team?.logo} />
                                        <span>{team?.name ?? 'Equipo'}</span>
                                      </span>
                                      {hit != null && (
                                        <span
                                          className={
                                            hit ? 'ml-auto' : 'custom-viewer-hidden ml-auto'
                                          }
                                        >
                                          <span className="sr-only">
                                            {hit ? 'Acertado' : 'Fallado'}
                                          </span>
                                          {hit ? (
                                            <Check size={16} aria-hidden="true" />
                                          ) : (
                                            <X size={16} aria-hidden="true" />
                                          )}
                                        </span>
                                      )}
                                    </li>
                                  );
                                })}
                              </ul>
                            ) : (
                              <p className="custom-viewer-hidden">Sin elegir</p>
                            )}
                          </section>
                        );
                      });
                    })}
                  </div>
                )}
              </section>
            )}

            {prediction.champion && (
              <div className="custom-viewer-champion">
                <Trophy size={24} aria-hidden="true" />
                <div>
                  <span>Campeón elegido</span>
                  <strong>{teamName(prediction.champion)}</strong>
                </div>
              </div>
            )}

            {groups.length > 0 && (
              <section
                className="custom-viewer-section"
                aria-labelledby="custom-viewer-groups-title"
              >
                <h3 id="custom-viewer-groups-title" className="poster-title">
                  Fase de grupos
                </h3>
                <div className="custom-viewer-grid">
                  {groups.map(([group, order]) => (
                    <section key={group} className="custom-viewer-card">
                      <h4 className="album-sheet-title">Grupo {group}</h4>
                      {order.length ? (
                        <ol className="custom-viewer-list">
                          {order.map((team, index) => (
                            <li key={`${group}-${index}`}>
                              <span className="custom-viewer-index">{index + 1}.º</span>
                              {teamName(team)}
                            </li>
                          ))}
                        </ol>
                      ) : (
                        <p className="custom-viewer-hidden">{emptyText(lock.groupLocked(group))}</p>
                      )}
                    </section>
                  ))}
                </div>
              </section>
            )}

            {rounds.length === 0 && groups.length === 0 && !prediction.champion && !seasonZones && (
              <p className="custom-viewer-hidden">{emptyText(lock.anyLocked)}</p>
            )}

            {rounds.length > 0 && (
              <section
                className="custom-viewer-section"
                aria-labelledby="custom-viewer-rounds-title"
              >
                <h3 id="custom-viewer-rounds-title" className="poster-title">
                  Eliminatorias
                </h3>
                <div className="custom-viewer-grid">
                  {rounds.map((round, index) => (
                    <section key={index} className="custom-viewer-card">
                      <h4 className="album-sheet-title">
                        {knockoutRounds
                          ? knockoutRoundTitle(
                              knockoutRounds[index]?.round ?? '',
                              isSeriesRound(knockoutRounds[index]),
                            )
                          : getCustomRoundTitle(index, rounds.length)}
                      </h4>
                      {round.length === 0 && (
                        <p className="custom-viewer-hidden">
                          {emptyText(
                            knockoutRounds?.[index]?.ties.every((_, position) =>
                              lock.pickLocked(index, position),
                            ) ?? false,
                          )}
                        </p>
                      )}
                      <ol className="custom-viewer-list">
                        {round.map((winner, position) => {
                          const tie = knockoutRounds?.[index]?.ties[position];
                          const bestOf = knockoutRounds?.[index]?.bestOf ?? 0;
                          const games = prediction.customSeriesGames?.[index]?.[position] ?? null;
                          // En unas eliminatorias sorteadas se dice de qué cruce es cada elección.
                          return tie ? (
                            <li key={position} className="custom-viewer-tie">
                              <span className="custom-viewer-tie-label">
                                {tie.home ?? '?'} – {tie.away ?? '?'}
                              </span>
                              {teamName(winner, emptyText(lock.pickLocked(index, position)))}
                              {winner && games != null && bestOf > 1 && (
                                <span className="custom-viewer-series">
                                  {seriesScore(games, bestOf)}
                                </span>
                              )}
                            </li>
                          ) : (
                            <li key={position}>
                              <span className="custom-viewer-index">C{position + 1}</span>
                              {teamName(winner, emptyText(lock.pickLocked(index, position)))}
                            </li>
                          );
                        })}
                      </ol>
                    </section>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </ViewerModal>
  );
}
