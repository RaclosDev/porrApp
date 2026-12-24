import type { BoardMatch, BoardSide } from '../../../services/endpoints/board';
import { PlaceBadge } from '../../PlaceBadge';
import { RosterAvatar } from '../../RosterFaces';
import RosterPodium from '../../RosterPodium';
import { pointsLabel, shownTotal, winnerText } from '../boardFormat';

interface Props {
  match: BoardMatch;
  names: Map<number, string>;
  label: (side: BoardSide) => string;
}

/** El podio de la partida terminada y, debajo, el resto de puestos. */
export default function SheetResult({ match, names, label }: Props) {
  const mode = match.rules.mode ?? null;
  const ranked = [...match.sides].sort((a, b) => (a.placement ?? 99) - (b.placement ?? 99));
  // En el cromo del podio: lo que hizo en la partida y los puntos de liga que se lleva.
  const resultValue = (side: BoardSide) => {
    const points = `${(side.leaguePoints ?? 0) > 0 ? '+' : ''}${pointsLabel(side.leaguePoints ?? 0)}`;
    if (match.sheet === 'WINNER') return side.leaguePoints ? points : '';
    if (match.sheet === 'COOP') return side.placement === 1 ? `Ganado · ${points}` : 'Perdido';
    if (mode === 'ELIMINATION') return side.leaguePoints ? points : '';
    const total = shownTotal(
      match.rules,
      match.state.sides.find((item) => item.sideId === side.id)?.total ?? 0,
    );
    // Quien no suma en la liga solo enseña lo que hizo en la partida.
    return side.leaguePoints ? `${total} · ${points}` : total;
  };

  return (
    <section className="board-result" aria-label="Resultado">
      <p className="marker-ink board-result-headline">{winnerText(match, names)}</p>
      <RosterPodium
        label="Podio de la partida"
        places={ranked.slice(0, 3).map((side) => ({
          playerId: side.playerIds[0],
          place: side.placement ?? undefined,
          name: label(side),
          value: resultValue(side),
          faces: side.playerIds.map((id, index) => ({
            playerId: id,
            name: side.playerNames[index] ?? '?',
          })),
        }))}
      />
      {ranked.length > 3 && (
        <ol className="board-rest" start={4}>
          {ranked.slice(3).map((side) => (
            <li key={side.id}>
              <span className="poker-player">
                <PlaceBadge place={side.placement ?? 0} />
                <RosterAvatar playerId={side.playerIds[0]} name={label(side)} size={28} zoomable />
                {label(side)}
              </span>
              <span>{resultValue(side)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
