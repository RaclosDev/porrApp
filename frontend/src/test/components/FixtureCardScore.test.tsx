import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import FixtureCard from '../../components/matchday/FixtureCard';
import type { MatchdayFixture } from '../../types/api';
import { EMPTY_PREDICTION, withSign, type DraftPrediction } from '../../utils/matchday';

const FIXTURE = {
  matchId: 1,
  homeTeam: 'Betis',
  awayTeam: 'Girona',
  homeTeamLogo: null,
  awayTeamLogo: null,
  matchDate: '2030-01-01T20:00:00Z',
  round: 'Jornada 1',
  sport: 'FOOTBALL',
  status: 'SCHEDULED',
  finished: false,
  locked: false,
  scorePick: true,
} as MatchdayFixture;

function setup(
  fixture: Partial<MatchdayFixture> = {},
  initial: DraftPrediction = EMPTY_PREDICTION,
) {
  const saved = vi.fn();
  const full = { ...FIXTURE, ...fixture };
  function Card() {
    const [prediction, setPrediction] = useState(initial);
    const save = (next: DraftPrediction) => {
      saved(next);
      setPrediction(next);
    };
    return (
      <FixtureCard
        fixture={full}
        prediction={prediction}
        locked={full.locked}
        onQuickSign={(_, sign) => save(withSign(sign))}
        onScorePick={(_, next) => save(next)}
      />
    );
  }
  render(<Card />);
  return saved;
}

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const goals = (team: string) => screen.getByLabelText(`Goles de ${team} en tu predicción`);
const sign = (value: string) =>
  screen.getByRole('button', { name: new RegExp(`Predecir ${value} `) });

describe('FixtureCard con marcador', () => {
  it('el marcador se elige con − y +, y el signo sale de él', () => {
    const saved = setup();
    expect(goals('Betis')).toHaveTextContent('–');

    press('Sumar un gol a Betis');
    expect(saved).toHaveBeenLastCalledWith({ homeScore: '1', awayScore: '0', sign: '1' });
    expect(sign('1')).toHaveAttribute('aria-pressed', 'true');

    press('Sumar un gol a Girona');
    expect(saved).toHaveBeenLastCalledWith({ homeScore: '1', awayScore: '1', sign: 'X' });
    press('Quitar un gol a Betis');
    expect(saved).toHaveBeenLastCalledWith({ homeScore: '0', awayScore: '1', sign: '2' });
    expect(screen.getByRole('button', { name: 'Quitar un gol a Betis' })).toBeDisabled();
  });

  it('el primer − deja un 0-0', () => {
    const saved = setup();
    press('Quitar un gol a Girona');
    expect(saved).toHaveBeenLastCalledWith({ homeScore: '0', awayScore: '0', sign: 'X' });
  });

  it('pulsar el signo del marcador no lo borra; pulsar otro deja solo el signo', () => {
    const saved = setup({}, { homeScore: '2', awayScore: '0', sign: '1' });
    fireEvent.click(sign('1'));
    expect(saved).not.toHaveBeenCalled();
    fireEvent.click(sign('X'));
    expect(saved).toHaveBeenLastCalledWith({ homeScore: '', awayScore: '', sign: 'X' });
    expect(goals('Betis')).toHaveTextContent('–');
  });

  it('en una liga a 1X2 solo hay signos', () => {
    setup({ scorePick: false }, { homeScore: '2', awayScore: '0', sign: '1' });
    expect(screen.queryByRole('button', { name: /un gol/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Goles de/)).not.toBeInTheDocument();
  });

  it('cerrado enseña tu marcador sin botones', () => {
    setup({ locked: true }, { homeScore: '2', awayScore: '0', sign: '1' });
    expect(screen.getByText(/Tu marcador:/)).toHaveTextContent('Tu marcador: 2-0');
    expect(screen.queryByRole('button', { name: /un gol/ })).not.toBeInTheDocument();
  });
});
