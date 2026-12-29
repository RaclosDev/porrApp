import type { ComponentProps } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import FixtureCard from '../../../components/matchday/FixtureCard';
import MatchdayHeader from '../../../components/matchday/MatchdayHeader';
import { matchdayFixture } from '../../context/fixtures';
import type { MatchdayFixture } from '../../../types/api';

const renderCard = (fixture: Partial<MatchdayFixture>, sign = '') =>
  render(
    <FixtureCard
      fixture={matchdayFixture({ homeTeam: 'Sevilla', awayTeam: 'Betis', ...fixture })}
      prediction={{ homeScore: '', awayScore: '', sign }}
      locked
      onQuickSign={vi.fn()}
      onShowFriends={vi.fn()}
    />,
  );

describe('FixtureCard', () => {
  it('el signo tocado se pinta al momento y su marca espera a que esté guardado', () => {
    const card = (sign: string, pending: boolean) => (
      <FixtureCard
        fixture={matchdayFixture({ homeTeam: 'Sevilla', awayTeam: 'Betis' })}
        prediction={{ homeScore: '', awayScore: '', sign }}
        locked={false}
        pending={pending}
        notSent={pending}
        onQuickSign={vi.fn()}
      />
    );
    const view = render(card('', false));
    const one = screen.getByRole('button', { name: 'Predecir 1 en Sevilla - Betis' });
    fireEvent.click(one);
    view.rerender(card('1', true));
    expect(one).toHaveClass('is-active');
    expect(one).not.toHaveClass('is-just-picked');
    expect(screen.getByText('Sin enviar')).toBeInTheDocument();

    view.rerender(card('1', false));
    expect(one).toHaveClass('is-just-picked');
    expect(screen.queryByText('Sin enviar')).toBeNull();
  });

  it('marca el signo real y los puntos de un acierto', () => {
    renderCard({ finished: true, actualHomeScore: 2, actualAwayScore: 0, pointsAwarded: 3 }, '1');

    const result = screen.getByRole('button', {
      name: 'Predecir 1 en Sevilla - Betis (resultado final)',
    });
    expect(result).toHaveClass('is-result', 'is-active');
    expect(screen.getByText('+3 pts')).toBeInTheDocument();
  });

  it('tacha la predicción fallada y muestra 0 pts', () => {
    renderCard({ finished: true, actualHomeScore: 0, actualAwayScore: 0, pointsAwarded: 0 }, '2');

    expect(screen.getByRole('button', { name: 'Predecir 2 en Sevilla - Betis' })).toHaveClass(
      'is-miss',
    );
    expect(screen.getByRole('button', { name: /Predecir X .*resultado final/ })).toHaveClass(
      'is-result',
    );
    expect(screen.getByText('0 pts')).toBeInTheDocument();
  });

  it('en la NFL se elige quién gana, sin X', () => {
    renderCard({ homeTeam: 'Ravens', awayTeam: 'Jaguars', sport: 'AMERICAN_FOOTBALL' }, '2');

    expect(screen.queryByRole('button', { name: /Predecir X/ })).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Predecir que gana Jaguars en Ravens - Jaguars' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByText('Ravens').at(-1)).toBeInTheDocument();
  });

  it('dice que un partido terminado sin predicción no suma', () => {
    renderCard({ finished: true, actualHomeScore: 1, actualAwayScore: 2, pointsAwarded: null });

    expect(screen.getByText(/Sin predicción/)).toBeInTheDocument();
    expect(screen.getByText('0 pts')).toBeInTheDocument();
  });

  it('enseña el reloj de un partido en juego', () => {
    renderCard({ status: 'LIVE', displayClock: '3.er cuarto · 5:00', sport: 'BASKETBALL' });

    expect(screen.getByText('En juego · 3.er cuarto · 5:00')).toBeInTheDocument();
  });

  it('en juego dice cómo van y el minuto', () => {
    renderCard({
      status: 'LIVE',
      displayClock: "67'",
      actualHomeScore: 0,
      actualAwayScore: 2,
    });

    expect(screen.getByText("0 - 2 · 67'")).toBeInTheDocument();
  });

  it('dice a la vista por qué está cerrado solo para quien movió el partido', () => {
    renderCard({
      locked: true,
      ownMove: true,
      lockReason: 'Cerrado para ti: cambiaste un partido de este día',
    });
    expect(
      screen.getByText('Cerrado para ti: cambiaste un partido de este día.'),
    ).toBeInTheDocument();
  });

  it('deja cerrado hasta conocer los dos equipos un partido con un rival por definir', () => {
    renderCard({
      awayTeam: 'Por definir',
      locked: true,
      awaitingTeams: true,
      lockReason: 'Se abre cuando se conozcan los dos equipos',
    });

    expect(screen.getByText('Por definir', { selector: '.md-badge' })).toBeInTheDocument();
    expect(screen.getByText('Se abre cuando se conozcan los dos equipos')).toBeInTheDocument();
    expect(screen.queryByText('Cerrado')).not.toBeInTheDocument();
  });
});

describe('MatchdayHeader', () => {
  const header = (
    isLoading: boolean,
    fields: Partial<ComponentProps<typeof MatchdayHeader>> = {},
  ) =>
    render(
      <MatchdayHeader
        title="Liga"
        isLocked={false}
        isLoading={isLoading}
        predicted={3}
        total={3}
        unsent={0}
        discardedNotice={null}
        onDismissDiscarded={vi.fn()}
        saveStatus="idle"
        errorMsg=""
        onRetry={vi.fn()}
        {...fields}
      />,
    );

  it('no muestra un «0/0» falso mientras cargan los partidos', () => {
    header(true);
    expect(screen.queryByText(/predicciones/)).not.toBeInTheDocument();
  });

  it('muestra el progreso y ningún botón de guardar fijo', () => {
    header(false);
    // Con todo predicho se dice: es el cierre que buscaba quien entra con prisa.
    expect(screen.getByText('✓ Todo completado (3/3)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Guardar/ })).not.toBeInTheDocument();
  });

  it('no dice «Todo completado» con algo sin confirmar ni tras perder una predicción', () => {
    const { unmount } = header(false, { unsent: 2, saveStatus: 'error' });
    expect(screen.getByText(/Sin enviar: 2/)).toBeInTheDocument();
    expect(screen.queryByText(/Todo completado/)).not.toBeInTheDocument();
    unmount();

    header(false, { discardedNotice: 'Una predicción no se guardó.' });
    // A la vista aunque se haya bajado por la lista.
    expect(screen.getByRole('alert')).toHaveClass('is-fixed');
    expect(screen.getByRole('alert')).toHaveTextContent('Una predicción no se guardó.');
    expect(screen.queryByText(/Todo completado/)).not.toBeInTheDocument();
  });

  describe('mirando lo que predijo otra persona', () => {
    const watch = (voters?: { home: number[]; draw: number[]; away: number[] }) =>
      render(
        <FixtureCard
          fixture={matchdayFixture({
            matchId: 9,
            homeTeam: 'Sevilla',
            awayTeam: 'Betis',
            finished: true,
            actualHomeScore: 2,
            actualAwayScore: 0,
            pointsAwarded: 3,
          })}
          prediction={{ homeScore: '', awayScore: '', sign: '1' }}
          locked
          onQuickSign={vi.fn()}
          focus={{ userId: 7, name: 'Dani' }}
          voters={
            voters && {
              matchId: 9,
              home: voters.home.map((userId) => ({ userId, name: 'x', avatarUrl: null })),
              draw: voters.draw.map((userId) => ({ userId, name: 'x', avatarUrl: null })),
              away: voters.away.map((userId) => ({ userId, name: 'x', avatarUrl: null })),
            }
          }
        />,
      );

    it('el botón marcado es el suyo y lo mío (mis puntos) no sale', () => {
      watch({ home: [1], draw: [], away: [7] });

      expect(screen.getByRole('button', { name: 'Predecir 2 en Sevilla - Betis' })).toHaveClass(
        'is-active',
        'is-miss',
      );
      expect(screen.getByRole('button', { name: /Predecir 1 / })).not.toHaveClass('is-active');
      expect(screen.getByTestId('focus-pick')).toHaveTextContent('✗ Dani predijo gana Betis (2)');
      expect(screen.queryByText('+3 pts')).not.toBeInTheDocument();
    });

    it('si no se sabe quién votó, no dice que no predijo', () => {
      watch();

      expect(screen.getByTestId('focus-pick')).toHaveTextContent('Dani sin datos');
    });

    it('dice que no predijo si nadie votó ese partido', () => {
      watch({ home: [], draw: [], away: [] });

      expect(screen.getByTestId('focus-pick')).toHaveTextContent('Dani no predijo este partido');
      // Nada en verde: parecería que eligió el resultado.
      expect(screen.getByRole('button', { name: /Predecir 1 / })).not.toHaveClass('is-result');
      expect(screen.getByRole('button', { name: /Predecir 1 / })).not.toHaveClass('is-active');
    });
  });

  it('la cabecera, mirando a otra persona, dice de quién son las predicciones', () => {
    render(
      <MatchdayHeader
        title="Porra"
        isLocked={false}
        isLoading={false}
        predicted={3}
        total={5}
        watching="Dani"
        unsent={0}
        discardedNotice={null}
        onDismissDiscarded={vi.fn()}
        saveStatus="idle"
        errorMsg=""
        onRetry={vi.fn()}
      />,
    );
    expect(screen.getByText('Predicciones de Dani')).toBeInTheDocument();
    expect(screen.queryByText(/3\/5/)).not.toBeInTheDocument();
  });
});
