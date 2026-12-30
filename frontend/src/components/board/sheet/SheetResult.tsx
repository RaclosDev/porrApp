import type { BoardMatch, BoardSide } from '../../../services/endpoints/board';
import { PlaceBadge } from '../../PlaceBadge';
import { RosterAvatar } from '../../RosterFaces';
import { hasScore, isSolo, pointsLabel, shownTotal, signed, winnerText } from '../boardFormat';
import { gameLook } from '../gameLook';
import Crown from './Crown';
import SideFaces from './SideFaces';

interface Props {
  match: BoardMatch;
  names: Map<number, string>;
  label: (side: BoardSide) => string;
}

/** Quién ha ganado, a lo grande y con el color del juego, y debajo cómo ha quedado cada uno. */
export default function SheetResult({ match, names, label }: Props) {
  const ranked = [...match.sides].sort((a, b) => (a.placement ?? 99) - (b.placement ?? 99));
  const winners = ranked.filter((side) => side.placement === 1);
  const crowned = winners.length > 0 && !isSolo(match);
  const shown = winners.length > 0 ? winners : ranked;
  const people = shown.flatMap((side) => side.playerIds);
  const prizes = new Set(winners.map((side) => side.leaguePoints ?? 0));
  const [prize] = prizes;
  const counted = hasScore(match);
  const totalOf = (side: BoardSide) =>
    shownTotal(match.rules, match.state.sides.find((item) => item.sideId === side.id)?.total ?? 0);

  return (
    <section className="board-result" aria-label="Resultado">
      <div
        className={`board-winner${crowned ? '' : ' is-plain'}`}
        style={crowned ? { backgroundColor: gameLook(match.gameName).color } : undefined}
      >
        <span className="board-winner-faces">
          {crowned && winners.length === 1 && <Crown />}
          {people.slice(0, 5).map((id) => (
            <RosterAvatar
              key={id}
              playerId={id}
              name={names.get(id) ?? '?'}
              size={people.length > 2 ? 56 : 88}
              zoomable
            />
          ))}
        </span>
        <p className="marker-ink board-result-headline">{winnerText(match, names)}</p>
        {/* Con puntos repartidos a mano, cada ganador puede llevarse los suyos: se ven en la lista. */}
        {crowned && prizes.size === 1 && prize !== 0 && (
          <p className="board-winner-prize">
            {signed(prize)} {pointsLabel(prize).split(' ')[1]}
          </p>
        )}
      </div>
      {ranked.length > 1 && (
        <ol className="board-rest" aria-label="Cómo ha quedado la partida">
          {ranked.map((side) => (
            <li key={side.id}>
              <PlaceBadge place={side.placement ?? 0} />
              <SideFaces side={side} size={32} />
              <span className="board-rest-name">{label(side)}</span>
              {counted && <span className="board-rest-total">{totalOf(side)}</span>}
              <strong>{signed(side.leaguePoints ?? 0)}</strong>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
