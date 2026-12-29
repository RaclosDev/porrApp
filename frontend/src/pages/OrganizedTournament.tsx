import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  changeTournament,
  fetchOrganizedTournament,
  tournamentKey,
} from '../services/endpoints/organizedTournaments';
import type {
  OrganizedTournament as OrganizedTournamentData,
  TournamentMatch,
} from '../services/endpoints/organizedTournaments';
import LeagueUnavailable from '../components/LeagueUnavailable';
import PaperLoading from '../components/PaperLoading';
import InviteQr from '../components/InviteQr';
import TournamentSetup from '../components/tournament/TournamentSetup';
import MatchEditor, { type TournamentUpdate } from '../components/tournament/MatchEditor';
import { isApiError } from '../services/apiError';
import { errorMessage } from '../utils/errors';
import { resultAlreadySaved, tournamentConflict } from '../utils/tournamentConflict';
import SelectMenu from '../components/SelectMenu';
import Tabs from '../components/Tabs';
import AnimatedNumber from '../components/AnimatedNumber';
import { useSlideDirection } from '../hooks/useSlideDirection';
import { useFlip } from '../hooks/useFlip';
import { useCopiedFlag } from '../hooks/useCopiedFlag';
import { celebrate } from '../utils/celebrate';
import { ignoreDoubleTap } from '../utils/ignoreDoubleTap';
import { confirmAction } from '../utils/confirmAction';
import { keepRound, keptRound } from '../utils/keptRound';
import {
  leaveDialog,
  unsavedChangesMessage,
  useUnsavedChangesStore,
} from '../utils/unsavedChanges';
import '../styles/organized-tournament.css';
import Field from '../components/Field';

type TournamentTab = 'results' | 'setup';

/** Reintentos si otro organizador guarda a la vez. */
const MAX_RETRIES = 3;

const roundKey = (id: string) => `torneo-${id}`;

const editButtonId = (matchId: string) => `edit-match-${matchId}`;

/** Ganador de la final de una eliminatoria, o null si aún no hay. */
function knockoutWinner(t: OrganizedTournamentData) {
  const lastRound = Math.max(...t.matches.map((m) => m.round));
  const final = t.matches.find((m) => m.round === lastRound);
  return final?.outcome === 'HOME' ? final.homeId : final?.outcome === 'AWAY' ? final.awayId : null;
}

/** Cabecera de la tabla: corta en el móvil, para que quepa el nombre de cada participante. */
function ShortHead({ full, short }: { full: string; short: string }) {
  return (
    <th scope="col" aria-label={full}>
      <span className="tournament-head-full">{full}</span>
      <span className="tournament-head-short">{short}</span>
    </th>
  );
}

export default function OrganizedTournament({ publicView = false }: { publicView?: boolean }) {
  const params = useParams();
  const id = (publicView ? params.publicId : params.id) ?? '';
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [selection, setSelection] = useState<{ id: string; tab: TournamentTab } | null>(null);
  const query = useQuery({
    queryKey: tournamentKey(id, publicView),
    queryFn: () => fetchOrganizedTournament(id, publicView),
    retry: 1,
    // Lo que apunta otro organizador llega solo, salvo mientras se cambia algo aquí.
    refetchInterval: !publicView && (busy || editing || selection?.tab === 'setup') ? false : 30000,
  });
  const saving = useRef(false);
  /** La pregunta de «¿Salir sin guardar?» ya está en pantalla. */
  const asking = useRef(false);
  const [error, setError] = useState('');
  // El aviso cuenta un cambio de otro organizador y ya se está viendo lo último.
  const [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useState('');
  const [round, setRound] = useState(1);
  // Desde qué partido se abrió la edición y a qué altura estaba, para volver ahí al cerrarla.
  const openedFrom = useRef<{ matchId: string; top: number } | null>(null);
  useLayoutEffect(() => {
    const from = openedFrom.current;
    if (editing || !from) return;
    openedFrom.current = null;
    const button = document.getElementById(editButtonId(from.matchId));
    if (!button) return;
    window.scrollBy({ top: button.getBoundingClientRect().top - from.top, behavior: 'instant' });
    button.focus({ preventScroll: true });
  }, [editing]);
  const t = query.data;
  // Animaciones: la sección y la jornada entran por el lado hacia el que se navega, la tabla
  // reordena sus filas deslizándolas y el botón de copiar confirma con «Copiado».
  const sectionSlide = useSlideDirection(selection?.tab === 'setup' ? 1 : 0);
  const roundSlide = useSlideDirection(round);
  const standingsRef = useFlip<HTMLTableSectionElement>(
    `${selection?.tab}|${t?.standings.map((s) => s.participantId).join('|')}`,
  );
  const [copied, flagCopied] = useCopiedFlag<'link'>();
  const canEdit = !publicView && t?.canEdit === true;
  if (t && selection?.id !== id) {
    setSelection({ id, tab: t.matches.length ? 'results' : 'setup' });
    // Se abre en la que se dejó, en la primera jornada con algo por jugar o, si no queda nada, en la última.
    const kept = Number(keptRound(roundKey(id)));
    const pending = t.matches.filter((m) => !m.outcome && !m.bye).map((m) => m.round);
    setRound(
      t.matches.some((m) => m.round === kept)
        ? kept
        : pending.length
          ? Math.min(...pending)
          : Math.max(1, ...t.matches.map((m) => m.round)),
    );
  }
  const updateTournament: TournamentUpdate = async (path, method, data, seenMatch) => {
    if (!t || saving.current || !canEdit) return false;
    saving.current = true;
    setBusy(true);
    setError('');
    setConflict(false);
    setNotice('');
    const key = tournamentKey(id, false);
    // Una lectura a medias no puede dejar encima lo de antes de guardar.
    void client.cancelQueries({ queryKey: key });
    const finish = (result: OrganizedTournamentData) => {
      client.setQueryData(key, result);
      setNotice('Cambios guardados.');
      return true;
    };
    try {
      // Lo más reciente, para encadenar guardados (por ejemplo, deshacer) sin esperar al repintado.
      const seen = client.getQueryData<OrganizedTournamentData>(key) ?? t;
      let now = seen;
      for (let attempt = 0; ; attempt++) {
        const clash = tournamentConflict(path, seen, now, seenMatch);
        if (clash) {
          client.setQueryData(key, now);
          setConflict(true);
          setError(clash);
          return false;
        }
        const { revision } = now;
        try {
          return finish(
            await (method === 'DELETE'
              ? changeTournament(t.id, `${path}?revision=${revision}`, method)
              : changeTournament(t.id, path, method, { ...data, revision })),
          );
        } catch (reason) {
          if (!isApiError(reason, 409) || attempt === MAX_RETRIES) throw reason;
          now = await fetchOrganizedTournament(id, false);
          // Sin cambios de nadie, el rechazo es por otra cosa: repetirlo no sirve.
          if (now.revision === revision) throw reason;
          if (resultAlreadySaved(path, data, now)) return finish(now);
        }
      }
    } catch (reason) {
      setError(errorMessage(reason, 'No se pudieron guardar los cambios.'));
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  // Las acciones de deshacer se guardan al momento y se ejecutan segundos después: han de usar
  // siempre la versión más reciente de la función.
  const latestUpdate = useRef(updateTournament);
  useLayoutEffect(() => {
    latestUpdate.current = updateTournament;
  });
  const update = useCallback<TournamentUpdate>((...args) => latestUpdate.current(...args), []);
  const readLatest = useCallback(
    () => client.getQueryData<OrganizedTournamentData>(tournamentKey(id, false)),
    [client, id],
  );
  const winnerDecided = t?.format === 'KNOCKOUT' ? knockoutWinner(t) !== null : undefined;
  const wasDecided = useRef<boolean | undefined>(undefined);
  useEffect(() => {
    // Ganar el torneo es un hito: se celebra una vez, cuando el organizador lo decide en esta
    // sesión (no al abrir un torneo que ya estaba cerrado).
    if (winnerDecided === undefined) return;
    if (wasDecided.current === false && winnerDecided && canEdit && t) {
      celebrate({ key: `tournament:${t.id}:winner` });
    }
    wasDecided.current = winnerDecided;
  }, [winnerDecided, canEdit, t]);
  if (query.isPending) return <PaperLoading label="Cargando torneo" />;
  // Con el torneo a la vista, un fallo al releerlo no lo quita; que ya no esté publicado, sí.
  if (!t || isApiError(query.error, 404))
    return (
      <LeagueUnavailable
        title="Torneo no disponible"
        error={query.error}
        onRetry={() => query.refetch()}
      />
    );
  const link = `${window.location.origin}/t/${t.publicId}`;
  const activeTab = selection?.tab;
  const setTab = (tab: TournamentTab) => setSelection({ id, tab });
  /** Hace `next` cuando no queda nada escrito sin guardar en el encuentro abierto, o si se da por perdido. */
  const afterEditing = async (next: () => void) => {
    const unsaved = unsavedChangesMessage(useUnsavedChangesStore.getState());
    if (asking.current) return;
    if (unsaved) {
      asking.current = true;
      const leave = await confirmAction(leaveDialog(unsaved));
      asking.current = false;
      if (!leave) return;
    }
    if (editing) setError('');
    setEditing(null);
    next();
  };
  const name = (participantId: string | null) =>
    t.participants.find((p) => p.id === participantId)?.name ?? 'Por decidir';
  const rounds = [...new Set(t.matches.map((m) => m.round))].sort((a, b) => a - b);
  const selectedRound = rounds.includes(round) ? round : (rounds[0] ?? 1);
  const lastRound = rounds.at(-1) ?? 1;
  const final = t.format === 'KNOCKOUT' ? t.matches.find((m) => m.round === lastRound) : undefined;
  const winnerId =
    final?.outcome === 'HOME' ? final.homeId : final?.outcome === 'AWAY' ? final.awayId : null;
  const currentMatch = t.matches.find((m) => m.id === editing);
  const editingNow = canEdit && activeTab === 'results' && currentMatch !== undefined;
  const feedback = error && (
    <div className="tournament-feedback" role="alert">
      <p>{error}</p>
      {!(conflict && editingNow) && (
        <button
          className="glass-btn"
          type="button"
          disabled={busy}
          onClick={() =>
            void query.refetch().then(({ isSuccess }) => {
              if (isSuccess) setError('');
            })
          }
        >
          Actualizar datos
        </button>
      )}
    </div>
  );
  function roundTitle(number: number) {
    if (t?.format !== 'KNOCKOUT') return `Jornada ${number}`;
    const remaining = lastRound - number;
    return remaining === 0
      ? 'Final'
      : remaining === 1
        ? 'Semifinales'
        : remaining === 2
          ? 'Cuartos de final'
          : `Ronda ${number}`;
  }
  function matchCard(match: TournamentMatch) {
    return (
      <li key={match.id} className="tournament-match">
        <div className={match.outcome === 'HOME' ? 'tournament-winner' : ''}>
          <span>
            {match.homeId ? name(match.homeId) : match.bye ? 'Pase libre' : 'Por decidir'}
          </span>
          <strong>{match.homeScore ?? (match.outcome === 'HOME' ? '✓' : '—')}</strong>
        </div>
        <div className={match.outcome === 'AWAY' ? 'tournament-winner' : ''}>
          <span>
            {match.awayId ? name(match.awayId) : match.bye ? 'Pase libre' : 'Por decidir'}
          </span>
          <strong>{match.awayScore ?? (match.outcome === 'AWAY' ? '✓' : '—')}</strong>
        </div>
        <p className="text-muted">
          {match.bye
            ? 'Pase automático'
            : match.outcome === 'DRAW'
              ? 'Empate · Finalizado'
              : match.outcome
                ? 'Finalizado'
                : 'Pendiente'}
          {match.scheduledAt && (
            <>
              {' '}
              ·{' '}
              <time dateTime={match.scheduledAt}>
                {new Date(match.scheduledAt).toLocaleString('es-ES', {
                  dateStyle: 'short',
                  timeStyle: 'short',
                })}
              </time>
            </>
          )}
          {match.venue && <> · {match.venue}</>}
        </p>
        {canEdit && !match.bye && (
          <button
            className="glass-btn"
            disabled={busy}
            id={editButtonId(match.id)}
            aria-expanded={editing === match.id}
            onClick={(event) => {
              if (editing === match.id) return;
              const { top } = event.currentTarget.getBoundingClientRect();
              void afterEditing(() => {
                openedFrom.current = { matchId: match.id, top };
                setError('');
                setEditing(match.id);
              });
            }}
          >
            Editar encuentro
            <span className="sr-only">
              : {name(match.homeId)} contra {name(match.awayId)}
            </span>
          </button>
        )}
      </li>
    );
  }
  return (
    <section className="view-section active tournament-page">
      <Link to={publicView ? '/' : '/mis-ligas'}>{publicView ? 'PorrApp' : '← Mis ligas'}</Link>
      <header>
        <h1 className="poster-title">{t.name}</h1>
        <p>
          {t.activity} · {t.participants.length}{' '}
          {t.participantType === 'TEAM'
            ? 'equipos'
            : t.participantType === 'PAIR'
              ? 'parejas'
              : 'participantes'}{' '}
          ·{' '}
          {t.format === 'KNOCKOUT'
            ? 'Eliminatoria'
            : t.format === 'LEAGUE'
              ? 'Liga'
              : 'Calendario manual'}
        </p>
        {canEdit && <p>{t.published ? 'Publicado' : 'Borrador'}</p>}
      </header>
      {canEdit && (
        <section className="paper-panel album-sheet tournament-section">
          <div className="tournament-actions">
            <button
              className="glass-btn"
              disabled={busy}
              onClick={(event) => {
                // El segundo toque la dejaría como estaba.
                ignoreDoubleTap(event);
                void update('publication', 'PUT', { published: !t.published });
              }}
            >
              {t.published ? 'Retirar publicación' : 'Publicar torneo'}
            </button>
            {t.published && (
              <Link className="glass-btn" to={`/t/${t.publicId}`}>
                Ver página pública
              </Link>
            )}
          </div>
          {t.published && (
            <details>
              <summary>Compartir enlace y QR</summary>
              <Field label="Enlace público">
                <input
                  className="glass-input"
                  readOnly
                  value={link}
                  onFocus={(event) => event.target.select()}
                />
              </Field>
              <div className="tournament-actions">
                <button
                  className="glass-btn"
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(link)
                      .then(() => {
                        setNotice('Enlace copiado.');
                        flagCopied('link');
                      })
                      .catch(() => setError('No se pudo copiar. Selecciona el enlace y cópialo.'))
                  }
                >
                  {copied === 'link' ? (
                    <>
                      <span className="icon-swap inline-flex" aria-hidden="true">
                        <Check size={16} />
                      </span>{' '}
                      Copiado
                    </>
                  ) : (
                    'Copiar enlace'
                  )}
                </button>
                {typeof navigator.share === 'function' && (
                  <button
                    className="glass-btn"
                    onClick={() =>
                      void navigator.share({ title: t.name, url: link }).catch(() => undefined)
                    }
                  >
                    Compartir
                  </button>
                )}
              </div>
              <InviteQr link={link} name={t.name} label={`Código QR para consultar ${t.name}`} />
            </details>
          )}
        </section>
      )}
      {!editingNow && feedback}
      <p className="tournament-notice" role="status">
        {busy ? 'Guardando…' : notice}
      </p>
      {canEdit && (
        <Tabs
          className="mb-3 max-w-105"
          aria-label="Secciones del torneo"
          fill
          items={[
            { id: 'results', label: 'Resultados' },
            { id: 'setup', label: 'Participantes' },
          ]}
          value={activeTab ?? 'results'}
          onChange={(tab) => void afterEditing(() => setTab(tab))}
        />
      )}
      {canEdit && activeTab === 'setup' ? (
        <div key="setup" className={sectionSlide}>
          <TournamentSetup tournament={t} update={update} busy={busy} readLatest={readLatest} />
        </div>
      ) : (
        <div key="results" className={sectionSlide}>
          {winnerId && (
            <p className="paper-panel album-sheet tournament-champion">
              Ganador del torneo: <strong>{name(winnerId)}</strong>
            </p>
          )}
          {!t.matches.length && (
            <div className="paper-panel album-sheet tournament-section">
              <h2>Encuentros por anunciar</h2>
              {canEdit && (
                <button className="glass-btn primary-btn" onClick={() => setTab('setup')}>
                  Preparar torneo
                </button>
              )}
            </div>
          )}
          {editingNow && (
            <section
              className="paper-panel album-sheet tournament-section panel-in"
              aria-label="Editar encuentro"
            >
              <MatchEditor
                key={currentMatch.id}
                match={currentMatch}
                tournament={t}
                update={update}
                busy={busy}
                close={() => {
                  setError('');
                  setRound(currentMatch.round);
                  setEditing(null);
                }}
                leave={() => void afterEditing(() => setRound(currentMatch.round))}
                feedback={feedback}
              />
            </section>
          )}
          {!!t.matches.length &&
            (t.format === 'KNOCKOUT' ? (
              <div
                className="tournament-bracket"
                role="region"
                aria-label="Cuadro de eliminatorias"
                tabIndex={0}
              >
                {rounds.map((number) => (
                  <section key={number} className="tournament-bracket-round">
                    <h2>{roundTitle(number)}</h2>
                    <ol>{t.matches.filter((m) => m.round === number).map(matchCard)}</ol>
                  </section>
                ))}
              </div>
            ) : (
              <section className="paper-panel album-sheet tournament-section">
                <h2>Encuentros</h2>
                <Field label="Jornada">
                  <SelectMenu
                    className="glass-input"
                    label="Jornada"
                    value={String(selectedRound)}
                    onChange={(next) => {
                      setRound(Number(next));
                      keepRound(roundKey(id), next);
                    }}
                    items={rounds.map((number) => ({
                      value: String(number),
                      label: roundTitle(number),
                    }))}
                  />
                </Field>
                <ol key={selectedRound} className={`tournament-matches ${roundSlide}`.trim()}>
                  {t.matches.filter((m) => m.round === selectedRound).map(matchCard)}
                </ol>
              </section>
            ))}
          {t.format !== 'KNOCKOUT' && !!t.standings.length && (
            <section className="paper-panel album-sheet tournament-section">
              <h2>Clasificación</h2>
              <p className="text-muted">
                Victoria: {t.winPoints} · Empate: {t.drawPoints} · Derrota: {t.lossPoints}.
                Desempates por diferencia de marcador y después a favor; si persiste, comparten
                posición.
              </p>
              <div
                className="tournament-table"
                tabIndex={0}
                role="region"
                aria-label="Clasificación del torneo"
              >
                <table>
                  <thead>
                    <tr>
                      <ShortHead full="Pos." short="#" />
                      <th scope="col">Participante</th>
                      <th scope="col">PJ</th>
                      <th scope="col">G</th>
                      <th scope="col">E</th>
                      <th scope="col">P</th>
                      <ShortHead full="Favor" short="Fav" />
                      <ShortHead full="Contra" short="Con" />
                      <ShortHead full="Puntos" short="Pts" />
                    </tr>
                  </thead>
                  <tbody ref={standingsRef}>
                    {t.standings.map((s, i, rows) => {
                      const same = (a: typeof s) =>
                        a.points === s.points &&
                        a.scored - a.conceded === s.scored - s.conceded &&
                        a.scored === s.scored;
                      const rank = rows.findIndex(same) + 1;
                      return (
                        <tr key={s.participantId} data-flip-key={s.participantId}>
                          <td>{rank || i + 1}</td>
                          <th scope="row">{name(s.participantId)}</th>
                          <td>
                            <AnimatedNumber value={s.played} />
                          </td>
                          <td>
                            <AnimatedNumber value={s.won} />
                          </td>
                          <td>
                            <AnimatedNumber value={s.drawn} />
                          </td>
                          <td>
                            <AnimatedNumber value={s.lost} />
                          </td>
                          <td>
                            <AnimatedNumber value={s.scored} />
                          </td>
                          <td>
                            <AnimatedNumber value={s.conceded} />
                          </td>
                          <td>
                            <strong>
                              <AnimatedNumber value={s.points} />
                            </strong>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          {publicView && (
            <section className="paper-panel album-sheet tournament-section">
              <h2>Participantes</h2>
              <ol className="tournament-public-participants">
                {t.participants.map((p) => (
                  <li key={p.id}>{p.name}</li>
                ))}
              </ol>
            </section>
          )}
        </div>
      )}
    </section>
  );
}
