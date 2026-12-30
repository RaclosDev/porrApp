import SelectMenu from '../SelectMenu';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { boardMatchLink } from './boardRoutes';
import { useFlip } from '../../hooks/useFlip';
import { useNavigate } from 'react-router-dom';
import {
  addBoardGame,
  addBoardPlayer,
  createMatch,
  type BoardGame,
  type BoardLeague,
} from '../../services/endpoints/board';
import type { useBoardLeague } from '../../hooks/useBoardLeague';
import GameArt from './GameArt';
import GamePicker from './GamePicker';
import GameSettings from './GameSettings';
import { rulesHint } from './boardFormat';
import { forgetSetup, readSetup, useKeepSetup } from './keptSetup';
import { chooseWithArrows, focusOnMount } from './radioKeys';
import { RosterAvatar } from '../RosterFaces';
import FieldInput from './FieldInput';
import { useNameQueue } from '../../hooks/useNameQueue';
import { newRequestId } from '../../utils/requestId';

type Board = ReturnType<typeof useBoardLeague>;

interface Props {
  board: Board;
  league: BoardLeague;
}

/**
 * Jugadores que salen marcados, y de dónde salen: los de la última partida de hoy; en la primera, quienes
 * dijeron que venían; si no, quien soy yo.
 */
function initialPlayers(league: BoardLeague): { players: number[]; from: string | null } {
  const last = [...(league.tonight?.matches ?? [])].pop();
  if (last)
    return {
      players: last.sides.flatMap((side) => side.playerIds),
      from: 'Los de la última partida',
    };
  const me = league.myPlayerId;
  const answers = new Map(
    league.tonight?.attendance.map(({ playerId, answer }) => [playerId, answer]),
  );
  const coming = league.players.map(({ id }) => id).filter((id) => answers.get(id) === 'YES');
  if (coming.length === 0) return { players: me ? [me] : [], from: null };
  const mine = me && !['YES', 'NO'].includes(answers.get(me) ?? '') ? [me] : [];
  return { players: [...mine, ...coming], from: 'Los que vienen' };
}

interface Teams {
  of: Record<number, number>;
  names: Record<number, string>;
  count: number;
}

/** Quién juega y en qué equipos. */
interface People {
  players: number[];
  prefilled: boolean;
  teamsBy: { TEAMS: Teams; FACTIONS: Teams };
}

/** Lo elegido en la pantalla, que se conserva si se sale sin empezar. */
interface Setup {
  /** El que alguien ha tocado; sin tocar ninguno, sale el último jugado, que puede ser ya otro. */
  gameId?: number;
  fields: Record<number, Record<string, string>>;
  /** Solo si se ha tocado, con el juego que había a la vista, y para la `night` del último toque. */
  people?: People & { night: string; gameId?: number };
}

const NO_TEAMS: Teams = { of: {}, names: {}, count: 2 };
const MAX_TEAMS = 4;

/** Los equipos de la última partida de hoy, si fue por equipos: en la siguiente siguen las parejas. */
function lastTeams(league: BoardLeague): Teams {
  const last = [...(league.tonight?.matches ?? [])].pop();
  const rules = league.games.find((item) => item.id === last?.gameId)?.rules;
  if (!last || last.sheet === 'COOP' || rules?.teams !== 'TEAMS') return NO_TEAMS;
  const { sides } = last;
  if (sides.length < 2 || sides.length > MAX_TEAMS) return NO_TEAMS;
  return {
    of: Object.fromEntries(
      sides.flatMap(({ playerIds }, index) => playerIds.map((id) => [id, index])),
    ),
    // «Equipo 1» lo pone la app: no es un nombre elegido.
    names: Object.fromEntries(
      sides.flatMap(({ name }, index) =>
        name && !/^Equipo \d+$/.test(name) ? [[index, name]] : [],
      ),
    ),
    count: sides.length,
  };
}

/** Con quién se abre la pantalla siempre. */
function usualPeople(league: BoardLeague): People {
  const { players, from } = initialPlayers(league);
  return {
    players,
    // Vienen marcados: se dice quiénes son, y se pueden quitar de golpe.
    prefilled: from !== null,
    // Aparte los bandos, que pueden ser secretos: ahí no pasa nada de los equipos.
    teamsBy: { TEAMS: lastTeams(league), FACTIONS: NO_TEAMS },
  };
}

/** Cambia al jugarse otra partida o al decir alguien si viene: la gente elegida antes ya no vale. */
const nightOf = (league: BoardLeague) =>
  JSON.stringify([
    league.tonight?.matches.at(-1)?.id,
    league.tonight?.attendance.filter(({ answer }) => answer === 'YES').map((one) => one.playerId),
    usualPeople(league),
  ]);

/** Cada uno en el equipo elegido; quien no lo tiene, o tenía uno que ya no está, va al que menos gente tiene. */
function assignTeams(players: number[], chosen: Record<number, number>, count: number) {
  const teams = new Map(players.filter((id) => chosen[id] < count).map((id) => [id, chosen[id]]));
  const sizes = Array.from(
    { length: count },
    (_, index) => [...teams.values()].filter((team) => team === index).length,
  );
  for (const id of players) {
    if (teams.has(id)) continue;
    const smallest = sizes.indexOf(Math.min(...sizes));
    teams.set(id, smallest);
    sizes[smallest] += 1;
  }
  return teams;
}

/**
 * Nueva partida en una sola pantalla: juego, quién juega (y en qué equipo) y empezar. Sin días de
 * juego ni segundas confirmaciones: la quedada de hoy se crea sola.
 */
export default function NewMatch({ board, league }: Props) {
  const navigate = useNavigate();
  const [usual] = useState(() => usualPeople(league));
  const [opened] = useState(() => nightOf(league));
  // La de cuando se tocó la gente por última vez: lo que cambie después la deja sin valor.
  const [night, setNight] = useState(opened);
  // Lo que quedó a medias la otra vez.
  const [kept] = useState(() => readSetup<Setup>('boardmatch', league.id));
  const [people] = useState<People & { gameId?: number }>(
    kept?.people?.night === opened ? kept.people : usual,
  );
  const inLeague = (id?: number) => league.games.find((item) => item.id === id)?.id;
  const [ownGame, setOwnGame] = useState(inLeague(kept?.gameId));
  const [shownGame] = useState(inLeague(people.gameId) ?? league.games[0]?.id);
  const gameId = ownGame ?? shownGame;
  const [wantsPicker, setPicking] = useState(false);
  // Sin juegos no hay otra cosa que hacer: el catálogo.
  const picking = wantsPicker || league.games.length === 0;
  // El juego cuyas reglas se están cambiando.
  const [settings, setSettings] = useState<BoardGame | null>(null);
  // Al cerrar el catálogo, el foco va al juego elegido.
  const [picked, setPicked] = useState(picking);
  const closeSettings = useCallback(() => {
    setSettings(null);
    setPicked(true);
  }, []);
  const [selected, setSelected] = useState(people.players);
  // Los mismos, al día también mientras se añade a alguien.
  const players = useRef(selected);
  const choose = (update: (current: number[]) => number[]) => {
    players.current = update(players.current);
    setSelected(players.current);
  };
  const [prefilled, setPrefilled] = useState(people.prefilled);
  const [teamsBy, setTeamsBy] = useState(people.teamsBy);
  const [starting, setStarting] = useState(false);
  // Por juego: al cambiar de uno a otro no se cuelan los datos del anterior.
  const [fields, setFields] = useState(kept?.fields ?? {});
  const chosen: People = { players: selected, prefilled, teamsBy };
  const setup: Setup = { gameId: ownGame, fields };
  if (JSON.stringify(chosen) !== JSON.stringify(usual)) setup.people = { ...chosen, night, gameId };
  useKeepSetup('boardmatch', league.id, setup.people || ownGame ? setup : null);
  // A quien ya no está en la liga no se le ve para quitarlo: sale solo.
  useEffect(() => {
    const here = new Set(league.players.map(({ id }) => id));
    if (players.current.some((id) => !here.has(id)))
      choose((current) => current.filter((id) => here.has(id)));
  }, [league.players]);
  const requestRef = useRef<{ content: string; id: string } | null>(null);
  const game: BoardGame | undefined = league.games.find((item) => item.id === gameId);
  const teams =
    game &&
    (game.rules.teams === 'TEAMS' || game.rules.teams === 'FACTIONS') &&
    game.sheet !== 'COOP';
  const kind = game?.rules.teams === 'FACTIONS' ? 'FACTIONS' : 'TEAMS';
  const { of: teamOf, names: teamNames, count: teamCount } = teamsBy[kind];
  const editTeams = (change: Partial<Teams>) => {
    setNight(nightOf(league));
    setTeamsBy((current) => ({ ...current, [kind]: { ...current[kind], ...change } }));
  };
  const matchFields = (game?.rules.fields ?? []).filter((field) => field.scope === 'MATCH');
  const names = useMemo(
    () => new Map(league.players.map((player) => [player.id, player.name])),
    [league.players],
  );

  const toggle = (id: number) => {
    setNight(nightOf(league));
    setPrefilled(false);
    choose((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const teamListRef = useFlip<HTMLUListElement>(selected.join(','));
  const assigned = assignTeams(selected, teamOf, teamCount);
  const team = (id: number) => assigned.get(id) ?? 0;

  const shuffleTeams = () => {
    const order = [...selected].sort(() => Math.random() - 0.5);
    editTeams({ of: Object.fromEntries(order.map((id, index) => [id, index % teamCount])) });
    // Las filas se agrupan por equipo y se deslizan a su sitio (useFlip); el orden de los
    // lados en la partida sigue siendo cosa de quien apunta.
    choose(() =>
      order
        .map((id, index) => ({ id, team: index % teamCount }))
        .sort((a, b) => a.team - b.team)
        .map((item) => item.id),
    );
  };

  /** Equipos con gente, cada uno con el número que tiene en pantalla. */
  const filledTeams = (who: number[]) => {
    const assigned = assignTeams(who, teamOf, teamCount);
    const groups: number[][] = Array.from({ length: teamCount }, () => []);
    who.forEach((id) => groups[assigned.get(id) ?? 0].push(id));
    return groups.map((ids, index) => ({ players: ids, index })).filter((g) => g.players.length);
  };

  const sides = (who: number[]): number[][] =>
    teams ? filledTeams(who).map((group) => group.players) : who.map((id) => [id]);

  const addGame = async (draft: Parameters<typeof addBoardGame>[1]) => {
    const created = await board.run(async () => {
      const added = await addBoardGame(league.id, draft);
      // Dentro: hasta que la liga lo trae, el catálogo no vuelve a admitir otro toque.
      await board.refresh();
      return added;
    }, 'No se pudo añadir el juego');
    if (!created) return;
    setOwnGame(created.id);
    setPicking(false);
  };

  const newcomer = useNameQueue(async (name) => {
    const called = (player: BoardLeague['players'][number]) =>
      player.name.toLowerCase() === name.toLowerCase();
    // Escribir a quien ya está en la liga es elegirlo.
    let now = league;
    let added = now.players.find(called);
    if (!added) {
      const next = await board.change(() => addBoardPlayer(league.id, name), 'No se pudo añadir');
      if (!next) return false;
      now = next;
      added = now.players.find(called);
    }
    const id = added?.id;
    if (id) {
      setNight(nightOf(now));
      choose((current) => (current.includes(id) ? current : [...current, id]));
    }
    return true;
  });

  const start = async () => {
    if (!game || starting) return;
    setStarting(true);
    // Un nombre escrito sin pulsar «Añadir» también juega; si no se puede añadir, no se empieza sin él.
    if ((await newcomer.submit()) && sides(players.current).length >= minSides) await create(game);
    setStarting(false);
  };

  const create = async (game: BoardGame) => {
    const draft = {
      gameId: game.id,
      sides: sides(players.current),
      sideNames:
        teams && game.rules.teams === 'TEAMS'
          ? filledTeams(players.current).map(
              (group, index) => teamNames[group.index]?.trim() || `Equipo ${index + 1}`,
            )
          : undefined,
      fields: fields[game.id] ?? {},
    };
    // Si se pierde la respuesta y se vuelve a pulsar, la misma partida lleva la misma clave y no se duplica.
    const content = JSON.stringify(draft);
    if (requestRef.current?.content !== content)
      requestRef.current = { content, id: newRequestId() };
    const clientRequestId = requestRef.current.id;
    const match = await board.changeMatch(
      () => createMatch(league.id, { ...draft, clientRequestId }),
      'No se pudo empezar la partida',
    );
    if (!match) return;
    forgetSetup('boardmatch', league.id);
    navigate(boardMatchLink(match.id), { replace: true });
  };

  const minSides =
    game?.sheet === 'COOP' || game?.sheet === 'FINAL' || game?.sheet === 'ROUND_POINTS' ? 1 : 2;
  // El nombre a medio añadir cuenta como uno más.
  const playing = newcomer.name.trim() ? [...selected, -1] : selected;
  const ready = game && sides(playing).length >= minSides;

  return (
    <div className="board-new">
      <section aria-labelledby="board-new-game">
        <h3 id="board-new-game" className="field-label">
          {settings ? `Reglas de ${settings.name}` : '¿A qué jugáis?'}
        </h3>
        {settings ? (
          <GameSettings board={board} league={league} game={settings} onDone={closeSettings} />
        ) : picking ? (
          <GamePicker
            busy={board.busy}
            taken={league.games.map((item) => item.name)}
            onPick={(draft) => void addGame(draft)}
            onCancel={league.games.length > 0 ? () => setPicking(false) : undefined}
          />
        ) : (
          <>
            <div className="board-game-tiles" role="radiogroup" aria-label="Juego">
              {league.games.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={item.id === gameId}
                  tabIndex={item.id === (game?.id ?? league.games[0].id) ? 0 : -1}
                  ref={picked && item.id === gameId ? focusOnMount : undefined}
                  onKeyDown={chooseWithArrows}
                  aria-label={item.name}
                  className={`board-game-tile${item.id === gameId ? ' is-on' : ''}`}
                  onClick={() => setOwnGame(item.id)}
                >
                  <GameArt name={item.name} size={56} />
                  <strong>{item.name}</strong>
                </button>
              ))}
              <button
                type="button"
                className="board-game-tile is-add"
                onClick={() => {
                  setPicking(true);
                  setPicked(true);
                }}
              >
                <span className="board-art" aria-hidden="true">
                  +
                </span>
                <strong>Otro juego</strong>
              </button>
            </div>
            <p className="poker-note board-rules-line" role={game ? undefined : 'status'}>
              {game
                ? rulesHint(game.sheet, game.rules)
                : 'Ese juego ya no está en la liga: elige otro.'}
              {game && (
                <button type="button" onClick={() => setSettings(game)}>
                  Cambiar reglas
                </button>
              )}
            </p>
          </>
        )}
      </section>

      {!picking && !settings && game && (
        <section aria-labelledby="board-new-players">
          <h3 id="board-new-players" className="field-label">
            ¿Quién juega?
          </h3>
          <div className="board-face-grid" role="group" aria-label="Jugadores">
            {league.players.map((player) => (
              <button
                key={player.id}
                type="button"
                aria-pressed={selected.includes(player.id)}
                aria-label={player.name}
                className={`board-face-toggle${selected.includes(player.id) ? ' is-on' : ''}`}
                onClick={() => toggle(player.id)}
              >
                <RosterAvatar playerId={player.id} name={player.name} size={48} />
                <span>{player.name}</span>
              </button>
            ))}
          </div>
          {prefilled && selected.length > 1 && nightOf(league) === opened && (
            <p className="poker-note board-prefilled">
              {initialPlayers(league).from}
              <button
                type="button"
                onClick={() => {
                  setNight(nightOf(league));
                  choose(() => []);
                  setTeamsBy({ TEAMS: NO_TEAMS, FACTIONS: NO_TEAMS });
                  setPrefilled(false);
                }}
              >
                Vaciar
              </button>
            </p>
          )}
          <form
            className="board-inline-form"
            onSubmit={(event) => {
              event.preventDefault();
              void newcomer.submit();
            }}
          >
            <input
              className="glass-input"
              value={newcomer.name}
              maxLength={40}
              onChange={(event) => newcomer.write(event.target.value)}
              placeholder="Alguien nuevo"
              aria-label="Nombre de alguien nuevo"
            />
            <button
              type="submit"
              className="glass-btn create-league-small-btn"
              disabled={(board.busy && !newcomer.pending) || !newcomer.name.trim()}
            >
              Añadir
            </button>
          </form>

          {teams && selected.length > 1 && (
            <div className="board-teams">
              <div className="board-teams-head">
                <span className="field-label">
                  {game.rules.teams === 'FACTIONS' ? 'Bandos' : 'Equipos'}
                </span>
                <SelectMenu
                  className="glass-input board-inline"
                  label="Cuántos equipos"
                  value={String(teamCount)}
                  onChange={(value) => editTeams({ count: Number(value) })}
                  items={[2, 3, 4].map((count) => ({ value: String(count), label: String(count) }))}
                />
                <button
                  type="button"
                  className="glass-btn create-league-small-btn"
                  onClick={shuffleTeams}
                >
                  Al azar
                </button>
              </div>
              {game.rules.teams === 'FACTIONS' && (
                <p className="poker-note">¿Bandos secretos? Cámbialos al acabar.</p>
              )}
              <ul ref={teamListRef} className="board-team-list">
                {selected.map((id) => (
                  <li key={id} data-flip-key={id}>
                    <span className="poker-player">
                      <RosterAvatar playerId={id} name={names.get(id) ?? '?'} size={28} />
                      {names.get(id)}
                    </span>
                    <div
                      className="board-team-buttons"
                      role="radiogroup"
                      aria-label={`Equipo de ${names.get(id)}`}
                    >
                      {Array.from({ length: teamCount }, (_, index) => (
                        <button
                          key={index}
                          type="button"
                          role="radio"
                          aria-checked={team(id) === index}
                          tabIndex={team(id) === index ? 0 : -1}
                          onKeyDown={chooseWithArrows}
                          className={`board-team-btn team-${index}${team(id) === index ? ' is-on' : ''}`}
                          onClick={() =>
                            editTeams({ of: { ...Object.fromEntries(assigned), [id]: index } })
                          }
                        >
                          {index + 1}
                        </button>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
              {game.rules.teams === 'TEAMS' && (
                <div className="board-team-names">
                  {Array.from({ length: teamCount }, (_, index) => (
                    <input
                      key={index}
                      className="glass-input"
                      value={teamNames[index] ?? ''}
                      maxLength={30}
                      placeholder={`Nombre del equipo ${index + 1} `}
                      aria-label={`Nombre del equipo ${index + 1}`}
                      onChange={(event) =>
                        editTeams({ names: { ...teamNames, [index]: event.target.value } })
                      }
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {matchFields.length > 0 && (
            <div className="board-grid-2">
              {matchFields.map((field) => (
                <FieldInput
                  key={field.key}
                  field={field}
                  value={fields[game.id]?.[field.key] ?? ''}
                  onChange={(value) => {
                    // Escribir los datos de un juego también es elegirlo.
                    setOwnGame(game.id);
                    setFields((current) => ({
                      ...current,
                      [game.id]: { ...current[game.id], [field.key]: value },
                    }));
                  }}
                />
              ))}
            </div>
          )}

          {ready && game.sheet !== 'COOP' && sides(playing).length === 1 && (
            <p className="poker-note">En solitario: se guarda, pero no cuenta en el ranking.</p>
          )}
          <button
            type="button"
            className="glass-btn primary-btn board-start"
            disabled={starting || (board.busy && !newcomer.pending) || !ready}
            onClick={() => void start()}
          >
            Empezar
          </button>
          {!ready && (
            <p className="poker-note">
              {minSides > 1 ? 'Elige al menos dos jugadores o equipos.' : 'Elige quién juega.'}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
