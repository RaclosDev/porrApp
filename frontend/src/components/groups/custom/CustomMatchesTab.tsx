import { useState } from 'react';
import { CalendarClock, Plus, Trash2 } from 'lucide-react';
import {
  addCustomMatch,
  deleteCustomMatch,
  fetchMatchChangeEffect,
  setCustomMatchDate,
} from '../../../services/api';
import type { CustomTeam } from '../../../services/api';
import type { Group, Match } from '../../../types/api';
import Flag from '../../Flag';
import { getTotalRounds } from '../../../utils/customBracket';
import { confirmAction } from '../../../utils/confirmAction';
import { localToIso, toLocalInput } from '../../../utils/deviceTime';
import {
  changeEffectText,
  focusSoon,
  formatMatchDate,
  groupByPhase,
  isBye,
  isKnockout,
  LOSES_POINTS,
  type SaveAction,
} from './customCompetition';
import SelectMenu from '../../SelectMenu';
import { useSectionDraft } from '../../league/sectionDraft';
import Field from '../../Field';

/** Visitante de un cruce sin rival; hay que elegirlo a propósito. */
const BYE = 'bye';

/** Alta y borrado de partidos: grupos, rondas del cuadro (con descansos) o jornadas. */
export default function CustomMatchesTab({
  group,
  teams,
  matches,
  predicted,
  save,
}: {
  group: Group;
  teams: CustomTeam[];
  matches: Match[];
  /** Ya hay predicciones: borrar un partido jugado quita sus puntos. */
  predicted: boolean;
  save: SaveAction;
}) {
  const matchDay = group.poolFormat === 'MATCH_DAY';
  const withGroups = group.poolFormat === 'FULL_BRACKET';
  const [phase, setPhase] = useState<'group' | 'bracket'>(withGroups ? 'group' : 'bracket');
  const [round, setRound] = useState('1');
  const [chosenHome, setHomeId] = useState('');
  const [chosenAway, setAwayId] = useState('');
  // Si otro administrador borra el equipo elegido, vuelve a quedar por elegir.
  const existing = (id: string) =>
    id === BYE || teams.some((team) => String(team.id) === id) ? id : '';
  const homeId = existing(chosenHome);
  const awayId = existing(chosenAway);
  const [date, setDate] = useState('');
  /** La fecha del último partido añadido, que se conserva a propósito entre altas. */
  const [addedDate, setAddedDate] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<number | null>(null);
  const [editDateTarget, setEditDateTarget] = useState<number | null>(null);
  const [editDate, setEditDate] = useState('');
  const editedMatch = matches.find((match) => match.id === editDateTarget);
  useSectionDraft(
    'matches',
    Boolean(homeId || awayId) ||
      date !== addedDate ||
      (editedMatch !== undefined && editDate !== toLocalInput(editedMatch.date)),
  );

  const knockout = !matchDay && phase === 'bracket';
  /** Con el partido se va lo predicho en él: por jornadas, o el hueco de cada cuadro en la primera ronda. */
  const deleteQuestion = (match: Match) => {
    if (predicted && match.finished) return LOSES_POINTS;
    return !isBye(match) && (matchDay || (predicted && match.round === 'bracket-1'))
      ? '¿Eliminar? Se borra lo que se haya predicho.'
      : '¿Eliminar?';
  };
  const maxRound = Math.max(
    1,
    getTotalRounds(matches.filter((match) => match.round === 'bracket-1').length),
  );
  const home = teams.find((team) => String(team.id) === homeId);
  // En grupos solo se enfrentan equipos del mismo grupo.
  const awayOptions = teams.filter(
    (team) =>
      String(team.id) !== homeId &&
      (!withGroups || knockout || !home || team.groupName === home.groupName),
  );

  const changeHome = (value: string) => {
    setHomeId(value);
    const next = teams.find((team) => String(team.id) === value);
    const away = teams.find((team) => String(team.id) === awayId);
    if (
      away &&
      (away.id === next?.id || (withGroups && !knockout && away.groupName !== next?.groupName))
    )
      setAwayId('');
  };

  /** Si el cambio cierra o reabre predicciones, lo pregunta antes. */
  const confirmed = async (
    title: string,
    confirmLabel: string,
    ...change: [Parameters<typeof fetchMatchChangeEffect>[1], { matchDate: string | null }]
  ) => {
    const message = changeEffectText(await fetchMatchChangeEffect(group.id, ...change));
    return !message || confirmAction({ title, message, confirmLabel });
  };

  const add = async () => {
    const awayTeamId = awayId === BYE ? null : Number(awayId);
    const match = {
      homeTeamId: Number(homeId),
      awayTeamId,
      matchDate: localToIso(date),
      round: matchDay ? undefined : knockout ? `bracket-${round}` : 'group',
    };
    if (
      !(await save(
        () => addCustomMatch(group.id, match.homeTeamId, awayTeamId, match.matchDate, match.round),
        'Partido añadido',
        // Sin fecha no cierra nada.
        date ? () => confirmed('¿Añadir el partido?', 'Añadir partido', null, match) : undefined,
      ))
    )
      return;
    setHomeId('');
    setAwayId('');
    setAddedDate(date);
    focusSoon('custom-admin-match-home');
  };

  const saveDate = async (matchId: number) => {
    const matchDate = localToIso(editDate);
    if (
      !(await save(
        () => setCustomMatchDate(group.id, matchId, matchDate),
        'Fecha del partido guardada',
        () => confirmed('¿Guardar la fecha?', 'Guardar fecha', matchId, { matchDate }),
      ))
    )
      return;
    setEditDateTarget(null);
    focusSoon(`custom-admin-edit-date-${matchId}`);
  };

  return (
    <>
      <section className="league-admin-card">
        <div className="league-admin-card-head">
          <h3>
            <Plus size={14} aria-hidden="true" />
            Añadir partido
          </h3>
        </div>
        <p className="league-admin-muted">
          {matchDay
            ? 'Cada partido necesita fecha y hora; se agrupan por jornadas según la fecha.'
            : !knockout
              ? 'Cada partido de grupos enfrenta a dos equipos del mismo grupo y necesita fecha y hora.'
              : 'Crea los cruces del cuadro en el orden en que deben aparecer. Elige «Descanso» como visitante si un equipo pasa directo. Con predicciones hechas, la primera ronda no se puede tocar una vez empezado el cuadro.'}
        </p>
        {teams.length < 2 ? (
          <div className="league-admin-empty">
            <CalendarClock size={20} aria-hidden="true" />
            <strong>Primero añade equipos</strong>
            <span>Hacen falta al menos dos para crear un partido.</span>
          </div>
        ) : (
          <form
            className="custom-admin-form"
            onSubmit={(event) => {
              event.preventDefault();
              void add();
            }}
          >
            {withGroups && (
              <Field
                id="custom-admin-match-phase"
                label="Fase"
                className="league-admin-field custom-admin-field-short"
              >
                <SelectMenu
                  id="custom-admin-match-phase"
                  className="glass-input"
                  label="Fase"
                  value={phase}
                  onChange={(next) => {
                    setPhase(next as 'group' | 'bracket');
                    setAwayId('');
                  }}
                  items={[
                    { value: 'group', label: 'Grupos' },
                    { value: 'bracket', label: 'Cuadro' },
                  ]}
                />
              </Field>
            )}
            {knockout && (
              <Field
                id="custom-admin-match-round"
                label="Ronda"
                className="league-admin-field custom-admin-field-short"
              >
                <input
                  id="custom-admin-match-round"
                  className="glass-input"
                  type="number"
                  min="1"
                  max={maxRound}
                  step="1"
                  required
                  value={round}
                  onChange={(event) => setRound(event.target.value)}
                />
              </Field>
            )}
            <Field id="custom-admin-match-home" label="Local" className="league-admin-field">
              <SelectMenu
                id="custom-admin-match-home"
                className="glass-input"
                label="Local"
                required
                value={homeId}
                onChange={changeHome}
                items={[
                  { value: '', label: 'Elige equipo' },
                  ...teams.map((team) => ({
                    value: String(team.id),
                    label: `${team.name}${withGroups && !knockout && team.groupName ? ` (${team.groupName})` : ''}`,
                  })),
                ]}
              />
            </Field>
            <Field id="custom-admin-match-away" label="Visitante" className="league-admin-field">
              <SelectMenu
                id="custom-admin-match-away"
                className="glass-input"
                label="Visitante"
                required
                value={awayId}
                onChange={setAwayId}
                items={[
                  { value: '', label: 'Elige equipo' },
                  ...awayOptions.map((team) => ({ value: String(team.id), label: team.name })),
                  ...(knockout ? [{ value: BYE, label: 'Descanso (pasa directo)' }] : []),
                ]}
              />
            </Field>
            <Field
              id="custom-admin-match-date"
              label="Fecha y hora"
              optional={knockout}
              className="league-admin-field"
            >
              <input
                id="custom-admin-match-date"
                className="glass-input"
                type="datetime-local"
                required={!knockout}
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </Field>
            <button type="submit" className="league-admin-btn is-primary">
              <Plus size={15} aria-hidden="true" />
              Añadir partido
            </button>
          </form>
        )}
      </section>

      {matches.length === 0 ? (
        <div className="league-admin-empty">
          <CalendarClock size={20} aria-hidden="true" />
          <strong>Aún no hay partidos</strong>
          <span>Los que crees aparecerán aquí ordenados por fase.</span>
        </div>
      ) : (
        groupByPhase(matches).map((section) => (
          <section key={section.label} className="league-admin-card">
            <div className="league-admin-card-head">
              <h3>{section.label}</h3>
              <span className="league-admin-card-meta">{section.matches.length}</span>
            </div>
            <ul className="league-admin-member-list custom-admin-list">
              {section.matches.map((match) => (
                <li
                  key={match.id}
                  tabIndex={-1}
                  className={`league-admin-member ${deleteTarget === match.id ? 'is-confirming' : ''}`}
                >
                  <div className="league-admin-member-main">
                    <div className="league-admin-member-info">
                      <div className="league-admin-member-name custom-admin-fixture">
                        <Flag team={match.home} logo={match.homeTeamLogo ?? match.homeLogo} />
                        <span>{match.home}</span>
                        <span className="text-muted">–</span>
                        {isBye(match) ? (
                          <span className="league-admin-badge is-you">Descanso</span>
                        ) : (
                          <>
                            <Flag team={match.away} logo={match.awayTeamLogo ?? match.awayLogo} />
                            <span>{match.away}</span>
                          </>
                        )}
                      </div>
                      <span className="league-admin-member-status">
                        {formatMatchDate(match.date)}
                        {match.finished ? ` · ${match.homeScore}–${match.awayScore}` : ''}
                      </span>
                    </div>
                  </div>
                  <div className="league-admin-member-actions">
                    {editDateTarget === match.id ? (
                      <form
                        className="flex max-w-full flex-wrap items-center justify-end gap-1.5"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void saveDate(match.id);
                        }}
                      >
                        <label className="sr-only" htmlFor={`custom-admin-date-${match.id}`}>
                          Fecha de {match.home} – {match.away}
                        </label>
                        <input
                          id={`custom-admin-date-${match.id}`}
                          className="glass-input w-46 min-w-0"
                          type="datetime-local"
                          required={!isKnockout(match)}
                          value={editDate}
                          onChange={(event) => setEditDate(event.target.value)}
                        />
                        <button type="submit" className="league-admin-mini-btn">
                          Guardar
                        </button>
                        <button
                          type="button"
                          className="league-admin-mini-btn"
                          onClick={() => {
                            setEditDateTarget(null);
                            focusSoon(`custom-admin-edit-date-${match.id}`);
                          }}
                        >
                          Cancelar
                        </button>
                      </form>
                    ) : deleteTarget === match.id ? (
                      <span className="league-admin-inline-confirm">
                        <span>{deleteQuestion(match)}</span>
                        <button
                          type="button"
                          className="league-admin-mini-btn is-danger"
                          onClick={() =>
                            void save(
                              () => deleteCustomMatch(group.id, match.id),
                              'Partido eliminado',
                            ).then((ok) => {
                              setDeleteTarget(null);
                              if (!ok) focusSoon(`custom-admin-delete-${match.id}`);
                            })
                          }
                        >
                          Sí
                        </button>
                        <button
                          type="button"
                          className="league-admin-mini-btn"
                          onClick={() => {
                            setDeleteTarget(null);
                            focusSoon(`custom-admin-delete-${match.id}`);
                          }}
                          autoFocus
                        >
                          No
                        </button>
                      </span>
                    ) : (
                      <>
                        {!match.finished && !isBye(match) && (
                          <button
                            type="button"
                            id={`custom-admin-edit-date-${match.id}`}
                            className="league-admin-icon-btn disabled:opacity-35"
                            aria-label={`Cambiar fecha de ${match.home} – ${match.away}`}
                            title="Cambiar fecha"
                            onClick={() => {
                              setEditDateTarget(match.id);
                              setEditDate(toLocalInput(match.date));
                            }}
                          >
                            <CalendarClock size={16} aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          id={`custom-admin-delete-${match.id}`}
                          className="league-admin-icon-btn is-danger disabled:opacity-35"
                          aria-label={`Eliminar el partido ${match.home} – ${isBye(match) ? 'descanso' : match.away}`}
                          title="Eliminar partido"
                          onClick={() => setDeleteTarget(match.id)}
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </>
  );
}
