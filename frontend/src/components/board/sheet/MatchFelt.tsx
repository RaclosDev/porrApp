import type { ReactNode } from 'react';
import type { BoardMatch } from '../../../services/endpoints/board';
import AnimatedNumber from '../../AnimatedNumber';
import BoardFelt, { type WallFact } from '../BoardFelt';
import { isSingleShot, rulesHint } from '../boardFormat';
import { goalFact } from '../wallFacts';

/** Por dónde va la partida. */
function progress(match: BoardMatch): WallFact {
  if (match.rules.mode === 'ELIMINATION') {
    return {
      label: 'En pie',
      value: <AnimatedNumber value={match.state.sides.filter((side) => !side.eliminated).length} />,
    };
  }
  if (isSingleShot(match.sheet, match.rules)) return { label: 'Partida', value: match.number };
  if (match.sheet === 'SETS') return { label: 'Juego', value: match.state.currentSet ?? 1 };
  const round = match.entries.length + (match.state.finished ? 0 : 1);
  return {
    label: match.sheet === 'VERSUS' ? 'Partida' : 'Ronda',
    value: match.rules.rounds ? `${round} / ${match.rules.rounds}` : round,
  };
}

/** Hasta dónde se juega o, si no hay meta, cuántos son. */
function goal(match: BoardMatch): WallFact {
  const { rules } = match;
  if (match.tournamentRound) {
    return { label: 'Torneo', value: `Ronda ${match.tournamentRound}`, small: true };
  }
  const target = goalFact(match.sheet, rules);
  if (target) return target;
  return {
    label: 'Jugadores',
    value: match.sides.reduce((sum, side) => sum + side.playerIds.length, 0),
  };
}

/** La mesa de una partida en juego: el juego, por dónde va y, sobre el tapete, cómo va cada uno o quién gana. */
export default function MatchFelt({
  match,
  menu,
  children,
}: {
  match: BoardMatch;
  menu?: ReactNode;
  children?: ReactNode;
}) {
  // Lo que ya dicen la pared (desde, meta) y las caras (parejas, bandos) no se repite.
  const hint = rulesHint(match.sheet, match.rules)
    .split(' · ')
    .filter(
      (part) =>
        !/^(desde|gana quien llega (a \d|justo)|fuera al pasar|juegos a \d|por )/i.test(part),
    )
    .join(' · ');
  return (
    <BoardFelt
      game={match.gameName}
      heading={match.gameName}
      facts={[progress(match), goal(match)]}
      corner={menu}
    >
      {children}
      {hint && <p className="board-felt-hint">{hint.charAt(0).toUpperCase() + hint.slice(1)}</p>}
    </BoardFelt>
  );
}
