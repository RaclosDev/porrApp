import { useState } from 'react';
import FixtureCard from '../matchday/FixtureCard';
import type { MatchdayFixture } from '../../types/api';
import type { DraftPrediction } from '../../utils/matchday';

/** El partido de la demo (Athletic - Espanyol, jornada 13), abierto y sin predecir. */
const FIXTURE: MatchdayFixture = {
  matchId: 1,
  homeTeam: 'Athletic Club',
  awayTeam: 'Espanyol',
  homeTeamId: 51,
  awayTeamId: 57,
  homeTeamLogo: 'https://a.espncdn.com/i/teamlogos/soccer/500/93.png',
  awayTeamLogo: 'https://a.espncdn.com/i/teamlogos/soccer/500/88.png',
  matchDate: '2026-11-20T21:00:00+01:00',
  round: 'Jornada 13',
  groupName: null,
  competitionName: null,
  sport: 'FOOTBALL',
  finished: false,
  status: 'SCHEDULED',
  actualHomeScore: null,
  actualAwayScore: null,
  displayClock: null,
  predHomeScore: null,
  predAwayScore: null,
  predSign: null,
  locked: false,
  lockReason: null,
  pointsAwarded: null,
  isExactScore: null,
  isCorrectSign: null,
  scoringDetails: null,
};

/**
 * La tarjeta de partido de la app, la misma de la jornada, para que se pruebe en la portada: se pulsa
 * 1, X o 2 y queda marcado. No guarda nada.
 */
export default function ExampleFixture() {
  const [prediction, setPrediction] = useState<DraftPrediction>({
    homeScore: '',
    awayScore: '',
    sign: '1',
  });
  return (
    <FixtureCard
      fixture={FIXTURE}
      prediction={prediction}
      locked={false}
      onQuickSign={(_, sign) => setPrediction((current) => ({ ...current, sign }))}
    />
  );
}
