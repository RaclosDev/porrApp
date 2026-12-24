import { votersLoading } from '../../hooks/useMatchVoters';
import type { MatchdayFixture, MatchVoters } from '../../types/api';

interface FocusPickProps {
  name: string;
  fixture: MatchdayFixture;
  locked: boolean;
  voters: MatchVoters | undefined;
  /** Lo que predijo, ya en palabras; null si no predijo. */
  pick: string | null;
  /** Si acertó; null mientras no haya resultado. */
  hit: boolean | null;
  /** Superviviente: elige un equipo por jornada, así que en los demás partidos no hay nada que decir. */
  survivor?: boolean;
}

/** Mirando a otra persona: qué predijo en este partido, o que aún no se puede ver. */
export default function FocusPick({
  name,
  fixture,
  locked,
  voters,
  pick,
  hit,
  survivor = false,
}: FocusPickProps) {
  if (fixture.awaitingTeams && !fixture.finished) return null;
  const known = locked && voters && !votersLoading(voters);
  if (survivor && known && !pick) return null;
  const settled = pick !== null && hit !== null;
  let text;
  if (!locked) {
    const early = fixture.lockAt && fixture.lockAt !== fixture.matchDate;
    text = early ? 'oculta hasta que se cierre' : 'oculta hasta que empiece';
  } else if (!known) text = voters ? '…' : 'sin datos';
  else if (pick) text = `${survivor ? 'eligió' : 'predijo'} ${pick}`;
  else text = 'no predijo este partido';
  return (
    <p
      className={`md-focus-pick${settled ? (hit ? ' is-hit' : ' is-miss') : ''}`}
      data-testid="focus-pick"
    >
      {settled && (hit ? '✓ ' : '✗ ')}
      <strong>{name}</strong>
      {locked ? ' ' : ': '}
      {text}
    </p>
  );
}
