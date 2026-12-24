import type { MatchVoter, MatchVoters } from '../../types/api';
import { EMPTY_PREDICTION, type DraftPrediction, type MatchSign } from '../../utils/matchday';

/** Lo que predijo otra persona en un partido cerrado; vacío si no predijo o no se sabe. */
export function watchedPrediction(
  voters: MatchVoters | undefined,
  userId: number,
): DraftPrediction & { sign: MatchSign | '' } {
  const sides: [MatchSign, MatchVoter[] | undefined][] = [
    ['1', voters?.home],
    ['X', voters?.draw],
    ['2', voters?.away],
  ];
  for (const [sign, list] of sides) {
    const voter = list?.find((entry) => entry.userId === userId);
    if (voter)
      return {
        sign,
        homeScore: String(voter.homeScore ?? ''),
        awayScore: String(voter.awayScore ?? ''),
        method: voter.method ?? '',
        round: String(voter.round ?? ''),
      };
  }
  return { ...EMPTY_PREDICTION, sign: '' };
}
