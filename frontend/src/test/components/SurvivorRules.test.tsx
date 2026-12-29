import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ScoringRulesPanel from '../../components/league/ScoringRulesPanel';
import SurvivorStatusBar from '../../components/matchday/SurvivorStatusBar';
import type { LeagueScoring } from '../../types/api';
import { draftToRules, toDraft } from '../../utils/scoringRules';
import { DEFAULT_SCORING } from '../fixtures';

const survivor = (rules = DEFAULT_SCORING): LeagueScoring => ({
  poolFormat: 'SURVIVOR',
  pichichi: false,
  editable: true,
  maxPoints: 1000,
  rules,
  defaults: DEFAULT_SCORING,
});

describe('reglas de superviviente', () => {
  it('se editan los puntos, las vidas y si el empate salva', () => {
    const onChange = vi.fn();
    const draft = toDraft(DEFAULT_SCORING);
    render(<ScoringRulesPanel scoring={survivor()} draft={draft} onChange={onChange} />);

    expect(screen.getByText(/Un fallo elimina/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Vidas'), { target: { value: '3' } });
    expect(onChange).toHaveBeenCalledWith('survivorLives', '3');
    fireEvent.click(screen.getByRole('checkbox', { name: 'El empate salva' }));
    expect(onChange).toHaveBeenCalledWith('survivorDrawSurvives', '1');
    expect(screen.getByLabelText('Jornada superada')).toHaveValue(1);
  });

  it('en la NFL se juega por semanas', () => {
    const draft = toDraft(DEFAULT_SCORING);
    render(
      <ScoringRulesPanel
        scoring={{ ...survivor(), sport: 'AMERICAN_FOOTBALL' }}
        draft={draft}
        onChange={vi.fn()}
      />,
    );

    expect(screen.getByText(/Un equipo por semana/)).toBeInTheDocument();
    expect(screen.getByLabelText('Semana superada')).toHaveValue(1);
  });

  it('explica las reglas de la liga y rechaza vidas fuera de rango', () => {
    const rules = { ...DEFAULT_SCORING, survivorLives: 3, survivorDrawSurvives: 1 };
    render(<ScoringRulesPanel scoring={survivor(rules)} />);

    expect(screen.getByText(/Si gana o empata, superas la jornada/)).toBeInTheDocument();
    expect(screen.getByText(/Empiezas con 3 vidas/)).toBeInTheDocument();
    expect(screen.getByText('Sí')).toBeInTheDocument();
    expect(draftToRules({ ...toDraft(DEFAULT_SCORING), survivorLives: '0' }, 1000)).toBeNull();
    expect(draftToRules({ ...toDraft(DEFAULT_SCORING), survivorLives: '11' }, 1000)).toBeNull();
  });

  it('la barra de la jornada cuenta las vidas que quedan', () => {
    render(
      <SurvivorStatusBar
        status={{
          eliminated: false,
          survived: 4,
          eliminatedRound: null,
          missed: false,
          picks: [],
          livesLeft: 2,
          lives: 3,
          drawSurvives: true,
        }}
      />,
    );

    expect(screen.getByText('2 de 3 vidas')).toBeInTheDocument();
    expect(screen.getByText(/Un ganador por jornada, sin repetir/)).toBeInTheDocument();
  });
});

it('avisa si clavar el marcador da menos que el signo, solo al editar y sin impedirlo', () => {
  const scoring: LeagueScoring = { ...survivor(), poolFormat: 'MATCH_DAY' };
  const draft = { ...toDraft(DEFAULT_SCORING), exactScorePoints: '2', correctSignPoints: '3' };
  const warning = 'Vale menos que acertar solo el signo.';
  const view = (value: typeof draft) => (
    <ScoringRulesPanel scoring={scoring} draft={value} onChange={vi.fn()} />
  );
  const { rerender } = render(view(draft));
  expect(screen.getByText(warning)).toBeInTheDocument();
  expect(draftToRules(draft, 1000)).not.toBeNull();

  rerender(view({ ...draft, exactScorePoints: '3' }));
  expect(screen.queryByText(warning)).toBeNull();
  // Solo a 1X2 el exacto no cuenta.
  rerender(view({ ...draft, scorePrediction: '0' }));
  expect(screen.queryByText(warning)).toBeNull();
  rerender(<ScoringRulesPanel scoring={{ ...scoring, rules: draftToRules(draft, 1000)! }} />);
  expect(screen.queryByText(warning)).toBeNull();
});
