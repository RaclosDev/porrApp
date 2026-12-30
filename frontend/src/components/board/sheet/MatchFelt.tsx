import { Check, Eye, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { useCopiedFlag } from '../../../hooks/useCopiedFlag';
import type { BoardMatch } from '../../../services/endpoints/board';
import AnimatedNumber from '../../AnimatedNumber';
import BoardFelt, { type WallFact } from '../BoardFelt';
import { isSingleShot, rulesHint } from '../boardFormat';
import type { SheetActions } from './sheetTypes';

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
  if (rules.mode === 'COUNTDOWN' && rules.start) return { label: 'Desde', value: rules.start };
  if (rules.target && !isSingleShot(match.sheet, rules) && rules.mode !== 'ELIMINATION') {
    return { label: rules.atTarget === 'OUT' ? 'Tope' : 'Meta', value: rules.target };
  }
  return {
    label: 'Jugadores',
    value: match.sides.reduce((sum, side) => sum + side.playerIds.length, 0),
  };
}

/** La mesa de una partida en juego: el juego, por dónde va y, sobre el tapete, cómo va cada uno o quién gana. */
export default function MatchFelt({
  match,
  watchLink,
  remove,
  busy,
  children,
}: {
  match: BoardMatch;
  watchLink?: SheetActions['watchLink'];
  /** Quitar la partida, si se puede. */
  remove?: () => void;
  busy?: boolean;
  children?: ReactNode;
}) {
  const [copied, copiedFlag] = useCopiedFlag<'watch'>();
  // Lo que ya dicen la pared (desde, meta) y las caras (parejas, bandos) no se repite.
  const hint = rulesHint(match.sheet, match.rules)
    .split(' · ')
    .filter((part) => !/^(desde|gana quien llega a \d|fuera al pasar|juegos a \d|por )/i.test(part))
    .join(' · ');
  const text = copied === 'watch' ? 'Copiado' : 'Enlace para mirar';
  return (
    <BoardFelt
      game={match.gameName}
      heading={match.gameName}
      facts={[progress(match), goal(match)]}
      corner={
        <>
          {watchLink && match.watchToken && (
            <button
              type="button"
              className="poker-corner-btn"
              aria-label={text}
              title={text}
              onClick={async () => {
                if ((await watchLink()) === true) copiedFlag('watch');
              }}
            >
              {copied === 'watch' ? (
                <Check size={18} strokeWidth={2.25} aria-hidden="true" />
              ) : (
                <Eye size={18} strokeWidth={2.25} aria-hidden="true" />
              )}
            </button>
          )}
          {remove && (
            <button
              type="button"
              className="poker-corner-btn board-corner-end"
              aria-label="Quitar partida"
              title="Quitar partida"
              disabled={busy}
              onClick={remove}
            >
              <Trash2 size={18} aria-hidden="true" />
            </button>
          )}
        </>
      }
    >
      {children}
      {hint && <p className="board-felt-hint">{hint.charAt(0).toUpperCase() + hint.slice(1)}</p>}
    </BoardFelt>
  );
}
