import { useState } from 'react';
import FixtureCard from '../matchday/FixtureCard';
import type { MatchdayFixture } from '../../types/api';
import type { DraftPrediction } from '../../utils/matchday';

/** Día en que se grabaron los datos de la demo (public/demo-data.json, `recordedAt`). */
const DEMO_RECORDED_AT = Date.parse('2026-11-17T03:38:57.983Z');
const DAY_MS = 24 * 3600 * 1000;
const MATCH_DATE = Date.parse('2026-11-20T21:00:00+01:00');

/**
 * La fecha del partido movida los mismos días que mueve la demo (demo/backend.ts, shiftDates), para que
 * la tarjeta y el móvil de «Pruébalo» enseñen el mismo día.
 */
function matchDate(now: number): string {
  const days = Math.max(0, Math.floor((now - DEMO_RECORDED_AT) / DAY_MS));
  return new Date(MATCH_DATE + days * DAY_MS).toISOString();
}

/** El partido de la demo (Athletic - Espanyol, jornada 13), abierto y sin predecir. */
const FIXTURE: MatchdayFixture = {
  matchId: 1,
  homeTeam: 'Athletic Club',
  awayTeam: 'Espanyol',
  homeTeamId: 51,
  awayTeamId: 57,
  homeTeamLogo: 'https://a.espncdn.com/i/teamlogos/soccer/500/93.png',
  awayTeamLogo: 'https://a.espncdn.com/i/teamlogos/soccer/500/88.png',
  matchDate: '',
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
  const [fixture] = useState(() => ({ ...FIXTURE, matchDate: matchDate(Date.now()) }));
  return (
    <FixtureCard
      fixture={fixture}
      prediction={prediction}
      locked={false}
      onQuickSign={(_, sign) => setPrediction((current) => ({ ...current, sign }))}
    />
  );
}
