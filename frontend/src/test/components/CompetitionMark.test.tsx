import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import CompetitionMark from '../../components/createLeague/CompetitionMark';
import { competitionLogo } from '../../components/createLeague/competitionLogo';
import CompetitionStep from '../../components/createLeague/CompetitionStep';
import SportStep from '../../components/createLeague/SportStep';
import { emptyDraft } from '../../components/createLeague/draft/leagueDraft';
import type { Competition } from '../../types/api';

describe('logos de las competiciones al crear una liga', () => {
  it('las ligas sacan su logo del CDN de ESPN, con su variante para el tema oscuro', () => {
    expect(competitionLogo({ externalId: 'uefa.champions' })).toEqual({
      light: expect.stringContaining('/i/leaguelogos/soccer/500/2.png&w=64'),
      dark: expect.stringContaining('/i/leaguelogos/soccer/500-dark/2.png&w=64'),
      plate: false,
    });
    // La de México es la misma en los dos temas, de letras oscuras: va sobre una placa clara.
    expect(competitionLogo({ externalId: 'mex.1' })?.plate).toBe(true);
    // La UFC no tiene variante oscura: vale la misma.
    const ufc = competitionLogo({ externalId: 'mma.ufc' });
    expect(ufc?.light).toBe(ufc?.dark);
    for (const id of ['esp.1', 'eng.1', 'ger.1', 'fra.1', 'ita.1', 'nfl', 'nba.regular', 'f1']) {
      expect(competitionLogo({ externalId: id })).not.toBeNull();
    }
  });

  it('el tenis y el LoL no tienen logo en ESPN: llevan el icono del deporte', () => {
    expect(competitionLogo({ externalId: 'tennis.atp.172' })).toBeNull();
    expect(competitionLogo({ externalId: 'lol.worlds' })).toBeNull();
  });

  it('si el logo no carga, queda el icono del deporte', () => {
    const { container } = render(
      <CompetitionMark competition={{ externalId: 'esp.1', sport: 'FOOTBALL' }} />,
    );
    const images = container.querySelectorAll('img');
    expect(images).toHaveLength(2);
    fireEvent.error(images[0]);
    // Sin logo, solo queda el icono del deporte.
    expect(container.querySelectorAll('img')).toHaveLength(1);
    expect(container.querySelector('img.create-league-art')).not.toBeNull();
  });

  it('cada deporte y cada competición del asistente llevan su icono, sin cambiar su nombre accesible', () => {
    const competitions: Competition[] = [
      { id: 1, name: 'LaLiga', externalId: 'esp.1', formatType: 'LEAGUE', sport: 'FOOTBALL' },
      { id: 2, name: 'Worlds', externalId: 'lol.worlds', formatType: 'TOURNAMENT' },
    ];
    const ctx = { competitions };
    const { unmount } = render(
      <SportStep draft={emptyDraft()} update={() => {}} errors={{}} ctx={ctx} />,
    );
    for (const name of ['Fútbol', 'League of Legends', 'Otro deporte']) {
      const option = screen.getByRole('radio', { name }).closest('label');
      expect(option?.querySelector('.create-league-art')).not.toBeNull();
    }
    unmount();

    render(
      <CompetitionStep
        draft={{ ...emptyDraft(), sport: 'FOOTBALL' }}
        update={() => {}}
        errors={{}}
        ctx={ctx}
      />,
    );
    const laLiga = screen.getByRole('radio', { name: 'LaLiga' }).closest('label');
    expect(laLiga?.querySelector('.create-league-option-mark img')).not.toBeNull();
    const custom = screen
      .getByRole('radio', { name: 'Competición personalizada' })
      .closest('label');
    expect(custom?.querySelector('.create-league-option-mark .create-league-art')).not.toBeNull();
  });
});
