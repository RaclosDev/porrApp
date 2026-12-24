import SelectMenu from '../SelectMenu';
import { useMemo, useRef, useState } from 'react';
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
import GamePicker from './GamePicker';
import { formOf, rulesSummary } from './boardFormat';
import { RosterAvatar } from '../RosterFaces';
import FieldInput from './FieldInput';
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

/**
 * Nueva partida en una sola pantalla: juego, quién juega (y en qué equipo) y empezar. Sin días de
 * juego ni segundas confirmaciones: la quedada de hoy se crea sola.
 */
export default function NewMatch({ board, league }: Props) {
  const navigate = useNavigate();
  const [gameId, setGameId] = useState<number | null>(league.games[0]?.id ?? null);
  const [picking, setPicking] = useState(league.games.length === 0);
  const [initial] = useState(() => initialPlayers(league));
  const [selected, setSelected] = useState<number[]>(initial.players);
  // Vienen marcados: se dice quiénes son, y se pueden quitar de golpe.
  const [prefilled, setPrefilled] = useState(initial.from !== null);
  const [teamNames, setTeamNames] = useState<Record<number, string>>({});
  const [teamOf, setTeamOf] = useState<Record<number, number>>({});
  const [teamCount, setTeamCount] = useState(2);
  const [newName, setNewName] = useState('');
  // Por juego: al cambiar de uno a otro no se cuelan los datos del anterior.
  const [fields, setFields] = useState<Record<number, Record<string, string>>>({});
  const requestRef = useRef<{ content: string; id: string } | null>(null);
  const game: BoardGame | undefined = league.games.find((item) => item.id === gameId);
  const teams =
    game &&
    (game.rules.teams === 'TEAMS' || game.rules.teams === 'FACTIONS') &&
    game.sheet !== 'COOP';
  const matchFields = (game?.rules.fields ?? []).filter((field) => field.scope === 'MATCH');
  const names = useMemo(
    () => new Map(league.players.map((player) => [player.id, player.name])),
    [league.players],
  );

  const toggle = (id: number) => {
    setPrefilled(false);
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const teamListRef = useFlip<HTMLUListElement>(selected.join(','));
  const team = (id: number) => teamOf[id] ?? selected.indexOf(id) % teamCount;

  const shuffleTeams = () => {
    const order = [...selected].sort(() => Math.random() - 0.5);
    setTeamOf(Object.fromEntries(order.map((id, index) => [id, index % teamCount])));
    // Las filas se agrupan por equipo y se deslizan a su sitio (useFlip); el orden de los
    // lados en la partida sigue siendo cosa de quien apunta.
    setSelected(
      order
        .map((id, index) => ({ id, team: index % teamCount }))
        .sort((a, b) => a.team - b.team)
        .map((item) => item.id),
    );
  };

  /** Equipos con gente, cada uno con el número que tiene en pantalla. */
  const filledTeams = () => {
    const groups: number[][] = Array.from({ length: teamCount }, () => []);
    selected.forEach((id) => groups[team(id)].push(id));
    return groups.map((players, index) => ({ players, index })).filter((g) => g.players.length);
  };

  const sides = (): number[][] =>
    teams ? filledTeams().map((group) => group.players) : selected.map((id) => [id]);

  const addGame = async (draft: Parameters<typeof addBoardGame>[1]) => {
    const created = await board.run(
      () => addBoardGame(league.id, draft),
      'No se pudo añadir el juego',
    );
    if (!created) return;
    await board.refresh();
    setGameId(created.id);
    setPicking(false);
  };

  const addPlayer = async () => {
    const name = newName.trim();
    if (!name) return;
    const next = await board.change(() => addBoardPlayer(league.id, name), 'No se pudo añadir');
    if (!next) return;
    const added = next.players.find((player) => player.name.toLowerCase() === name.toLowerCase());
    if (added) setSelected((current) => [...current, added.id]);
    setNewName('');
  };

  const start = async () => {
    if (!game) return;
    const draft = {
      gameId: game.id,
      sides: sides(),
      sideNames:
        teams && game.rules.teams === 'TEAMS'
          ? filledTeams().map(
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
    if (match) navigate(`/partida?m=${match.id}`, { replace: true });
  };

  const minSides =
    game?.sheet === 'COOP' || game?.sheet === 'FINAL' || game?.sheet === 'ROUND_POINTS' ? 1 : 2;
  const ready = game && sides().length >= minSides;

  return (
    <div className="board-new">
      <section className="paper-panel album-sheet poker-panel" aria-labelledby="board-new-game">
        <h2 id="board-new-game">¿A qué jugáis?</h2>
        {picking ? (
          <GamePicker
            busy={board.busy}
            taken={league.games.map((item) => item.name)}
            onPick={(draft) => void addGame(draft)}
            onCancel={() => setPicking(false)}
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
                  aria-label={item.name}
                  className={`board-game-tile${item.id === gameId ? ' is-on' : ''}`}
                  onClick={() => setGameId(item.id)}
                >
                  <strong>{item.name}</strong>
                  <small>{formOf(item.sheet, item.rules).label}</small>
                </button>
              ))}
              <button
                type="button"
                className="board-game-tile is-add"
                onClick={() => setPicking(true)}
              >
                <strong>+ Otro juego</strong>
                <small>Del catálogo o propio</small>
              </button>
            </div>
            {game && <p className="poker-note">{rulesSummary(game.sheet, game.rules)}</p>}
          </>
        )}
      </section>

      {!picking && game && (
        <section
          className="paper-panel album-sheet poker-panel"
          aria-labelledby="board-new-players"
        >
          <h2 id="board-new-players">¿Quién juega?</h2>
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
          {prefilled && selected.length > 1 && (
            <p className="poker-note board-prefilled">
              {initial.from}
              <button
                type="button"
                onClick={() => {
                  setSelected([]);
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
              void addPlayer();
            }}
          >
            <input
              className="glass-input"
              value={newName}
              maxLength={40}
              onChange={(event) => setNewName(event.target.value)}
              placeholder="Alguien nuevo"
              aria-label="Nombre de alguien nuevo"
            />
            <button
              type="submit"
              className="glass-btn create-league-small-btn"
              disabled={board.busy || !newName.trim()}
            >
              + Añadir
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
                  onChange={(value) => setTeamCount(Number(value))}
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
                          className={`board-team-btn team-${index}${team(id) === index ? ' is-on' : ''}`}
                          onClick={() => setTeamOf((current) => ({ ...current, [id]: index }))}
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
                        setTeamNames((current) => ({ ...current, [index]: event.target.value }))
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
                  onChange={(value) =>
                    setFields((current) => ({
                      ...current,
                      [game.id]: { ...current[game.id], [field.key]: value },
                    }))
                  }
                />
              ))}
            </div>
          )}

          {ready && game.sheet !== 'COOP' && sides().length === 1 && (
            <p className="poker-note">En solitario: se guarda, pero no cuenta en el ranking.</p>
          )}
          <button
            type="button"
            className="glass-btn primary-btn board-start"
            disabled={board.busy || !ready}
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
