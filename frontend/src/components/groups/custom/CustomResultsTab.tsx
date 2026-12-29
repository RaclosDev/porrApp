import { useState } from 'react';
import { useSectionDraft } from '../../league/sectionDraft';
import { Check, Trophy, Undo2 } from 'lucide-react';
import { clearCustomResult, fetchMatchChangeEffect, setCustomResult } from '../../../services/api';
import type { CustomTeam } from '../../../services/api';
import type { Group, Match } from '../../../types/api';
import Flag from '../../Flag';
import {
  changeEffectText,
  focusSoon,
  formatMatchDate,
  groupByPhase,
  isBye,
  isKnockout,
  LOSES_POINTS,
  roundToCreate,
  type CustomTab,
  type SaveAction,
} from './customCompetition';
import SelectMenu from '../../SelectMenu';
import AnimatedNumber from '../../AnimatedNumber';
import { nextCustomRound, qualifierChanges } from '../../../utils/customBracket';
import { confirmAction } from '../../../utils/confirmAction';
import { useFlip } from '../../../hooks/useFlip';

type ResultFilter = 'PENDING' | 'DONE' | 'ALL';

const FILTERS: { id: ResultFilter; label: string }[] = [
  { id: 'PENDING', label: 'Pendientes' },
  { id: 'DONE', label: 'Con resultado' },
  { id: 'ALL', label: 'Todos' },
];

/** Lo tecleado en un partido y aún sin guardar. */
interface TypedResult {
  home?: string;
  away?: string;
  winnerId?: string;
}
const NOTHING_TYPED: TypedResult = {};
/** El resultado que hay guardado, para saber si ha cambiado desde que se empezó a teclear. */
const savedResult = ({ finished, homeScore, awayScore, winner }: Match) =>
  JSON.stringify([finished, homeScore, awayScore, winner]);

/** Marcador de cada partido y, en eliminatorias empatadas, el ganador del desempate. */
export default function CustomResultsTab({
  group,
  teams,
  matches,
  predicted,
  lockMode,
  lockDate,
  save,
  goTo,
}: {
  group: Group;
  teams: CustomTeam[];
  matches: Match[];
  /** Ya hay predicciones: quitar un resultado puede quitar puntos. */
  predicted: boolean;
  lockMode: Group['lockMode'];
  lockDate: string | null;
  save: SaveAction;
  goTo: (tab: CustomTab) => void;
}) {
  const playable = matches.filter((match) => !isBye(match));
  const pending = playable.filter((match) => !match.finished).length;
  const next = pending ? null : nextCustomRound(matches);
  // Con una sola fecha de cierre, quien prediga después del primer cruce jugado ya lo sabría. Los grupos
  // se cierran solos al empezar y, con fecha fija, el cuadro que va con ellos también.
  const stillOpen =
    !lockMode?.startsWith('PER_') &&
    !(group.poolFormat === 'FULL_BRACKET' && lockMode === 'FIXED_DATE') &&
    lockDate !== null &&
    new Date(lockDate) > new Date() &&
    !matches.some((match) => isKnockout(match) && match.finished);
  const beforeSaving = (match: Match, home: number, away: number) => {
    const ask = (title: string, message: string) =>
      confirmAction({ title, message, confirmLabel: 'Guardar resultado', tone: 'neutral' });
    if (isKnockout(match) && stillOpen)
      return ask(
        'Las predicciones siguen abiertas',
        `Cierran el ${formatMatchDate(lockDate)}. Quien prediga después sabrá este resultado.`,
      );
    // Suele ser el partido equivocado, y el resultado puede cerrar predicciones.
    if (!match.finished && match.date && new Date(match.date) > new Date())
      return fetchMatchChangeEffect(group.id, match.id, { setResult: true })
        .then((effect) => changeEffectText(effect, 'quites el resultado'))
        .catch(() => '') // Si no se puede saber, se pregunta igual por la hora.
        .then((closing) =>
          ask(
            'Ese partido aún no ha empezado',
            `Se juega el ${formatMatchDate(match.date)}. ${closing}`.trim(),
          ),
        );
    if (isKnockout(match)) return null;
    const changed = qualifierChanges(teams, matches, match, home, away);
    return changed
      ? ask(
          `Cambia quién pasa del grupo ${match.groupName}`,
          `${changed.length > 1 ? 'Pasarían' : 'Pasaría'} ${new Intl.ListFormat('es', { type: 'conjunction' }).format(changed)}. Los cruces ya creados no cambian.`,
        )
      : null;
  };
  const [filter, setFilter] = useState<ResultFilter>(pending ? 'PENDING' : 'ALL');
  // Aquí y no en cada fila: al cambiar el filtro, la fila se va y lo escrito tiene que seguir.
  const [typed, setTyped] = useState<Record<number, { result: TypedResult; over: string }>>({});
  /** Si entre tanto otro administrador ha puesto, corregido o quitado el resultado, manda lo suyo. */
  const typedIn = (match: Match) =>
    typed[match.id]?.over === savedResult(match) ? typed[match.id].result : NOTHING_TYPED;
  useSectionDraft(
    'results',
    playable.some((match) => Object.keys(typedIn(match)).length > 0),
  );
  const visible = playable.filter((match) =>
    filter === 'ALL' ? true : filter === 'DONE' ? match.finished : !match.finished,
  );
  // Al cambiar el filtro, los partidos que siguen a la vista se deslizan a su nuevo sitio.
  const listRef = useFlip<HTMLDivElement>(filter);

  return (
    <>
      <div className="league-admin-toolbar">
        <div className="league-admin-filter" role="group" aria-label="Filtrar partidos">
          {FILTERS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className={filter === id ? 'is-active' : ''}
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
            >
              {label}
              {id === 'PENDING' && (
                <>
                  {' ('}
                  <AnimatedNumber value={pending} />
                  {')'}
                </>
              )}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="league-admin-empty">
          <Trophy size={20} aria-hidden="true" />
          <strong>
            {playable.length === 0
              ? 'Aún no hay partidos'
              : filter === 'PENDING'
                ? next
                  ? `Falta crear ${roundToCreate(next.title)}`
                  : 'Todos los resultados están al día'
                : 'Ningún partido con resultado'}
          </strong>
          {next && filter === 'PENDING' ? (
            <button type="button" className="league-admin-text-btn" onClick={() => goTo('summary')}>
              Ir a Resumen
            </button>
          ) : (
            <span>
              {playable.length === 0
                ? 'Crea partidos en la sección Partidos para poder meter sus resultados.'
                : 'Cambia el filtro para ver el resto de partidos.'}
            </span>
          )}
        </div>
      ) : (
        <div ref={listRef} className="flex flex-col gap-3.5">
          {groupByPhase(visible, matches).map((section) => (
            <section key={section.label} className="league-admin-card">
              <div className="league-admin-card-head">
                <h3>{section.label}</h3>
                <span className="league-admin-card-meta">{section.matches.length}</span>
              </div>
              <ul className="league-admin-member-list custom-admin-list">
                {section.matches.map((match) => (
                  <ResultRow
                    key={match.id}
                    group={group}
                    match={match}
                    typed={typedIn(match)}
                    setTyped={(result) =>
                      setTyped((all) => ({
                        ...all,
                        [match.id]: { result, over: savedResult(match) },
                      }))
                    }
                    predicted={predicted}
                    beforeSaving={beforeSaving}
                    save={save}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

function ResultRow({
  group,
  match,
  typed,
  setTyped,
  predicted,
  beforeSaving,
  save,
}: {
  group: Group;
  match: Match;
  /** Solo lo tecleado aquí: lo demás es lo del servidor, que puede cambiar otro administrador. */
  typed: TypedResult;
  setTyped: (typed: TypedResult) => void;
  predicted: boolean;
  /** Pregunta de lo que no se ve al guardar ese resultado, o null si no hay nada que avisar. */
  beforeSaving: (match: Match, home: number, away: number) => Promise<boolean> | null;
  save: SaveAction;
}) {
  const savedWinner =
    match.winner && match.winner === match.away ? match.away_team_id : match.home_team_id;
  const [confirming, setConfirming] = useState(false);
  const saved = {
    home: match.homeScore?.toString() ?? '',
    away: match.awayScore?.toString() ?? '',
    winnerId:
      match.finished && match.homeScore === match.awayScore && savedWinner
        ? String(savedWinner)
        : '',
  };
  const { home, away, winnerId } = { ...saved, ...typed };
  const edit = (change: TypedResult) => {
    const next = { ...typed, ...change };
    for (const field of Object.keys(saved) as (keyof typeof saved)[])
      if (next[field] === saved[field]) delete next[field];
    setTyped(next);
  };
  const tie = home !== '' && away !== '' && Number(home) === Number(away);
  const needsWinner = isKnockout(match) && tie;
  const unchanged =
    match.finished &&
    home === String(match.homeScore) &&
    away === String(match.awayScore) &&
    (!needsWinner || winnerId === String(savedWinner));
  const prefix = `custom-admin-result-${match.id}`;
  const clear = (ask?: () => Promise<boolean>) =>
    save(
      () => clearCustomResult(group.id, match.id),
      `Resultado quitado: ${match.home} – ${match.away}`,
      ask,
    ).then((ok) => {
      setConfirming(false);
      if (ok) setTyped({});
      else if (!ask) focusSoon(`${prefix}-clear`);
    });
  const askClear = async () => {
    let plain = false;
    await clear(async () => {
      const message = changeEffectText(
        await fetchMatchChangeEffect(group.id, match.id, { clearResult: true }),
      );
      plain = !message;
      return (
        !plain && confirmAction({ title: LOSES_POINTS, message, confirmLabel: 'Quitar resultado' })
      );
    });
    if (plain) setConfirming(true);
  };

  return (
    <li
      tabIndex={-1}
      className={`league-admin-member custom-admin-result ${confirming ? 'is-confirming' : ''}`}
      data-flip-key={match.id}
    >
      <div className="league-admin-member-main">
        <div className="league-admin-member-info">
          <div className="league-admin-member-name custom-admin-fixture">
            <Flag team={match.home} logo={match.homeTeamLogo ?? match.homeLogo} />
            <span>{match.home}</span>
            <span className="text-muted">–</span>
            <Flag team={match.away} logo={match.awayTeamLogo ?? match.awayLogo} />
            <span>{match.away}</span>
          </div>
          <span
            className={`league-admin-member-status ${match.finished ? 'is-paid' : 'is-pending'}`}
          >
            {formatMatchDate(match.date)} · {match.finished ? 'Finalizado' : 'Sin resultado'}
          </span>
        </div>
      </div>
      <form
        className="custom-admin-score"
        onSubmit={(event) => {
          event.preventDefault();
          void save(
            () =>
              setCustomResult(
                group.id,
                match.id,
                Number(home),
                Number(away),
                needsWinner && winnerId ? Number(winnerId) : undefined,
              ),
            `Resultado guardado: ${match.home} ${home}–${away} ${match.away}`,
            async () => (await beforeSaving(match, Number(home), Number(away))) ?? true,
          ).then((ok) => {
            if (ok) setTyped({});
          });
        }}
      >
        <label htmlFor={`${prefix}-home`} className="sr-only">
          Goles de {match.home}
        </label>
        <input
          id={`${prefix}-home`}
          className="glass-input custom-admin-goals"
          type="number"
          inputMode="numeric"
          min="0"
          max="99"
          required
          value={home}
          onChange={(event) => edit({ home: event.target.value })}
        />
        <span aria-hidden="true">–</span>
        <label htmlFor={`${prefix}-away`} className="sr-only">
          Goles de {match.away}
        </label>
        <input
          id={`${prefix}-away`}
          className="glass-input custom-admin-goals"
          type="number"
          inputMode="numeric"
          min="0"
          max="99"
          required
          value={away}
          onChange={(event) => edit({ away: event.target.value })}
        />
        {needsWinner && (
          <>
            <label htmlFor={`${prefix}-winner`} className="sr-only">
              Ganador del desempate
            </label>
            <SelectMenu
              id={`${prefix}-winner`}
              className="glass-input custom-admin-winner"
              label="Ganador del desempate"
              required
              value={winnerId}
              onChange={(value) => edit({ winnerId: value })}
              items={[
                { value: '', label: '¿Quién pasa?' },
                { value: String(match.home_team_id ?? ''), label: match.home },
                { value: String(match.away_team_id ?? ''), label: match.away },
              ]}
            />
          </>
        )}
        <button
          type="submit"
          className="league-admin-btn is-primary"
          disabled={home === '' || away === '' || unchanged}
          aria-label={`Guardar resultado de ${match.home} – ${match.away}`}
        >
          <Check size={15} aria-hidden="true" />
          {match.finished ? 'Actualizar' : 'Guardar'}
        </button>
        {match.finished && !confirming && (
          <button
            type="button"
            id={`${prefix}-clear`}
            className="league-admin-icon-btn disabled:opacity-35"
            aria-label={`Quitar resultado de ${match.home} – ${match.away}`}
            title="Quitar resultado"
            onClick={() => void (predicted ? askClear() : clear())}
          >
            <Undo2 size={16} aria-hidden="true" />
          </button>
        )}
      </form>
      {confirming && (
        <div className="league-admin-member-actions">
          <span className="league-admin-inline-confirm">
            <span>{LOSES_POINTS}</span>
            <button
              type="button"
              className="league-admin-mini-btn is-danger"
              onClick={() => void clear()}
            >
              Sí
            </button>
            <button
              type="button"
              className="league-admin-mini-btn"
              onClick={() => {
                setConfirming(false);
                focusSoon(`${prefix}-clear`);
              }}
              autoFocus
            >
              No
            </button>
          </span>
        </div>
      )}
    </li>
  );
}
