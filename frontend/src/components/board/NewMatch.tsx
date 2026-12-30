import { SlidersHorizontal, UserPlus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { boardMatchLink } from './boardRoutes';
import { useNavigate } from 'react-router-dom';
import {
  addBoardGame,
  addBoardPlayer,
  createMatch,
  type BoardGame,
  type BoardLeague,
} from '../../services/endpoints/board';
import type { useBoardLeague } from '../../hooks/useBoardLeague';
import { confirmAction } from '../../utils/confirmAction';
import {
  leaveDialog,
  unsavedChangesMessage,
  useUnsavedChangesStore,
} from '../../utils/unsavedChanges';
import AnimatedNumber from '../AnimatedNumber';
import SheetDialog from '../SheetDialog';
import BoardFelt from './BoardFelt';
import GamePicker from './GamePicker';
import GameStrip from './GameStrip';
import PlayersSheet from './PlayersSheet';
import TableSeats, { TeamSeats } from './TableSeats';
import { winFact } from './wallFacts';
import GameSettings from './GameSettings';
import { forgetSetup, readSetup, useKeepSetup } from './keptSetup';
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
  const [picking, setPicking] = useState(false);
  // El juego cuyas reglas se están cambiando.
  const [settings, setSettings] = useState<BoardGame | null>(null);
  // Al cerrar el catálogo, el foco va al juego elegido.
  const [picked, setPicked] = useState(false);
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
  // La hoja abierta: quién juega, el catálogo o las reglas del juego.
  const [peopleOpen, setPeopleOpen] = useState(false);
  const chosen: People = { players: selected, prefilled, teamsBy };
  const setup: Setup = { gameId: ownGame };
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
    // Si falta alguien por añadir (sin red), no se empieza sin él: se vuelve a su nombre.
    if (!(await newcomer.submit())) setPeopleOpen(true);
    else if (sides(players.current).length >= minSides) await create(game);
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
  const ready = game && sides(selected).length >= minSides;
  const factions = kind === 'FACTIONS';
  const noun = factions ? 'bando' : 'equipo';

  const closeRules = async () => {
    const written = unsavedChangesMessage(useUnsavedChangesStore.getState());
    if (!written || (await confirmAction(leaveDialog(written)))) closeSettings();
  };

  // La primera vez no hay mesa que poner: antes hace falta un juego.
  if (league.games.length === 0)
    return (
      <section className="paper-panel album-sheet poker-panel" aria-labelledby="board-first-game">
        <h3 id="board-first-game" className="board-round-title">
          ¿A qué jugáis?
        </h3>
        <GamePicker busy={board.busy} taken={[]} onPick={(draft) => void addGame(draft)} />
      </section>
    );

  return (
    <>
      <GameStrip
        games={league.games}
        value={game?.id}
        onChange={setOwnGame}
        onAdd={() => {
          setPicking(true);
          setPicked(true);
        }}
        focusChosen={picked && !picking && !settings}
      />
      <BoardFelt
        game={game?.name}
        heading={game?.name ?? 'Elige juego'}
        facts={
          game && [
            { label: 'Jugadores', value: <AnimatedNumber value={selected.length} /> },
            winFact(game.sheet, game.rules),
          ]
        }
        corner={
          game && (
            <button
              type="button"
              className="poker-corner-btn"
              aria-haspopup="dialog"
              aria-label="Cambiar reglas"
              title="Cambiar reglas"
              onClick={() => setSettings(game)}
            >
              <SlidersHorizontal size={18} strokeWidth={2.25} aria-hidden="true" />
            </button>
          )
        }
      >
        {!game ? (
          <p className="board-felt-hint" role="status">
            Ese juego ya no está en la liga: elige otro.
          </p>
        ) : (
          <>
            {teams && selected.length > 1 ? (
              <TeamSeats
                players={selected}
                names={names}
                onOpen={() => setPeopleOpen(true)}
                teamOf={team}
                count={teamCount}
                max={MAX_TEAMS}
                noun={noun}
                title={(index) =>
                  factions ? (
                    <p className="board-side-name">Bando {index + 1}</p>
                  ) : (
                    <input
                      className="board-side-name"
                      value={teamNames[index] ?? ''}
                      maxLength={30}
                      placeholder={`Equipo ${index + 1}`}
                      aria-label={`Nombre del equipo ${index + 1}`}
                      onChange={(event) =>
                        editTeams({ names: { ...teamNames, [index]: event.target.value } })
                      }
                    />
                  )
                }
                onCount={(count) => editTeams({ count })}
                onMove={(id, to) =>
                  editTeams({ of: { ...Object.fromEntries(assigned), [id]: to } })
                }
                onShuffle={shuffleTeams}
              />
            ) : (
              <TableSeats
                players={selected}
                names={names}
                onOpen={() => setPeopleOpen(true)}
                free={!!ready}
              />
            )}
            {teams && selected.length > 1 && (
              <p className="board-felt-hint">
                Toca una cara para cambiarla de {noun}.{factions && ' Si son secretos, al acabar.'}
              </p>
            )}
            {ready ? (
              <button
                type="button"
                className="glass-btn primary-btn board-start"
                disabled={starting || (board.busy && !newcomer.pending)}
                onClick={() => void start()}
              >
                Empezar
              </button>
            ) : (
              <button
                type="button"
                className="glass-btn primary-btn board-start"
                aria-haspopup="dialog"
                onClick={() => setPeopleOpen(true)}
              >
                <UserPlus size={22} aria-hidden="true" />
                Añadir jugadores
              </button>
            )}
            {ready && game.sheet !== 'COOP' && sides(selected).length === 1 && (
              <p className="board-felt-hint">En solitario no cuenta en el ranking.</p>
            )}
          </>
        )}
      </BoardFelt>

      {peopleOpen && (
        <PlayersSheet
          league={league}
          selected={selected}
          from={
            prefilled && selected.length > 1 && nightOf(league) === opened
              ? initialPlayers(league).from
              : null
          }
          newcomer={newcomer}
          busy={board.busy}
          onToggle={toggle}
          onClear={() => {
            setNight(nightOf(league));
            choose(() => []);
            setTeamsBy({ TEAMS: NO_TEAMS, FACTIONS: NO_TEAMS });
            setPrefilled(false);
          }}
          onClose={() => setPeopleOpen(false)}
        />
      )}
      {picking && (
        <SheetDialog
          title="Otro juego"
          className="board-form-sheet"
          onClose={() => setPicking(false)}
        >
          <div className="sheet-dialog-body board">
            <GamePicker
              busy={board.busy}
              taken={league.games.map((item) => item.name)}
              onPick={(draft) => void addGame(draft)}
            />
          </div>
        </SheetDialog>
      )}
      {settings && (
        <SheetDialog
          title={`Reglas de ${settings.name}`}
          className="board-form-sheet"
          onClose={() => void closeRules()}
        >
          <div className="sheet-dialog-body board">
            <GameSettings board={board} league={league} game={settings} onDone={closeSettings} />
          </div>
        </SheetDialog>
      )}
    </>
  );
}
