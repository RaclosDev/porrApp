import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CompetitionStep from '../../components/createLeague/CompetitionStep';
import { sportChoices } from '../../components/createLeague/draft/competitions';
import {
  competitionTile,
  regionOfTimeZone,
} from '../../components/createLeague/draft/footballRegions';
import { emptyDraft } from '../../components/createLeague/draft/leagueDraft';
import type { Competition, FootballInfo } from '../../types/api';
import * as deviceTime from '../../utils/deviceTime';

const football = (
  id: number,
  name: string,
  externalId: string,
  country: string | null,
  region: FootballInfo['region'],
  extra: Partial<Competition> & { cup?: boolean } = {},
): Competition => {
  const { cup = false, ...rest } = extra;
  return {
    id,
    name,
    externalId,
    formatType: cup ? 'TOURNAMENT' : 'LEAGUE',
    sport: 'FOOTBALL',
    football: { country, region, cup, scorers: true },
    ...rest,
  };
};

const competitions: Competition[] = [
  football(9, 'Mundial 2030', 'fifa.world', null, null, { cup: true }),
  football(1, 'LaLiga', 'esp.1', 'España', 'EUROPE'),
  football(2, 'UEFA Champions League', 'uefa.champions', 'Europa', 'EUROPE', { cup: true }),
  football(3, 'Liga Profesional Argentina', 'arg.1', 'Argentina', 'SOUTH_AMERICA', {
    finished: true,
    tournament: 'Clausura 2026',
  }),
  football(4, 'Liga FUTVE', 'ven.1', 'Venezuela', 'SOUTH_AMERICA', { tournament: 'Apertura 2027' }),
  football(90, 'Liga BBVA MX', 'mex.1', 'México', 'NORTH_CENTRAL_AMERICA', {
    tournament: 'Clausura 2027',
  }),
  { id: 46, name: 'Fórmula 1', externalId: 'f1', formatType: 'RACE', sport: 'FORMULA_1' },
];
const ctx = { competitions };

const show = (draft: Partial<ReturnType<typeof emptyDraft>> = {}) => {
  const update = vi.fn();
  render(
    <CompetitionStep
      draft={{ ...emptyDraft(), sport: 'FOOTBALL', ...draft }}
      update={update}
      errors={{}}
      ctx={ctx}
    />,
  );
  return update;
};
const names = () =>
  screen
    .getAllByRole('radio')
    .map((radio) => document.getElementById(radio.getAttribute('aria-labelledby')!)?.textContent);
const panelOf = (name: string) => screen.getByRole('tabpanel', { name });
const search = (text: string) =>
  fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar país o competición' }), {
    target: { value: text },
  });

afterEach(() => vi.restoreAllMocks());

describe('paso de la competición del asistente', () => {
  it('la Fórmula 1 se puede elegir: antes no salía en ningún grupo y no había forma de crear la liga', () => {
    expect(sportChoices(ctx)).toContain('FORMULA_1');
    const update = show({ sport: 'FORMULA_1' });

    // Un solo grupo: su título sobra, y sin fútbol no hay zonas ni buscador.
    expect(screen.queryByText('Gran Premio a Gran Premio')).not.toBeInTheDocument();
    expect(screen.queryByText('LaLiga')).not.toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /Fórmula 1/ }));
    expect(update).toHaveBeenCalledWith({ custom: false, competitionId: 46 });
  });

  it('abre la zona del dispositivo, con los torneos de selecciones siempre a la vista', () => {
    vi.spyOn(deviceTime, 'deviceTimeZone').mockReturnValue('Europe/Madrid');
    show();

    expect(screen.getByRole('tab', { name: 'Europa' })).toHaveAttribute('aria-selected', 'true');
    expect(names()).toEqual([
      'Mundial 2030',
      'LaLiga',
      'Champions League',
      'Competición personalizada',
    ]);
    // El país, salvo en las copas de todo el continente.
    expect(screen.getByRole('radio', { name: 'LaLiga' })).toHaveAccessibleDescription('España');
    expect(
      within(panelOf('Europa')).getByRole('radio', { name: 'Champions League' }),
    ).not.toHaveAccessibleDescription();

    expect(screen.getByRole('heading', { name: 'Por países' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Competiciones europeas' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Sudamérica' }));
    const panel = panelOf('Sudamérica');
    // Las que no tienen partidos no se ofrecen.
    expect(within(panel).getAllByRole('radio')).toHaveLength(1);
    expect(within(panel).getByRole('radio', { name: 'Venezuela' })).toHaveAccessibleDescription(
      'Apertura 2027',
    );
  });

  it('en México abre la suya y dice qué torneo se juega', () => {
    vi.spyOn(deviceTime, 'deviceTimeZone').mockReturnValue('America/Mexico_City');
    const update = show();

    const ligaMx = screen.getByRole('radio', { name: 'Liga MX' });
    expect(ligaMx).toHaveAccessibleDescription('Clausura 2027');
    fireEvent.click(ligaMx);
    expect(update).toHaveBeenCalledWith({ custom: false, competitionId: 90 });
  });

  it('al volver con una competición elegida abre su zona, no la del dispositivo', () => {
    vi.spyOn(deviceTime, 'deviceTimeZone').mockReturnValue('Europe/Madrid');
    show({ competitionId: 4 });

    expect(screen.getByRole('radio', { name: 'Venezuela' })).toBeChecked();
  });

  it('busca en todas las zonas por país o nombre, sin tildes', () => {
    vi.spyOn(deviceTime, 'deviceTimeZone').mockReturnValue('Europe/Madrid');
    show();

    search('mexico');
    expect(names()).toEqual(['Liga MX', 'Competición personalizada']);
    expect(screen.getByRole('status')).toHaveTextContent('1 competición');

    // La que ahora no tiene partidos sale, pero no se puede elegir.
    search('argentina');
    expect(screen.getByRole('radio', { name: 'Argentina' })).toBeDisabled();
    expect(screen.getByText('Ahora no tiene partidos.')).toBeInTheDocument();

    search('atlantida');
    expect(screen.getByRole('status')).toHaveTextContent('No está');
    expect(names()).toEqual(['Competición personalizada']);

    search('');
    expect(screen.getByRole('tablist')).toBeInTheDocument();
  });

  it('las fichas llevan nombres cortos, sin repetir el país', () => {
    const tile = (name: string, externalId: string, country: string, tournament?: string) =>
      competitionTile(football(1, name, externalId, country, 'SOUTH_AMERICA', { tournament }));

    expect(tile('Primera A de Colombia', 'col.1', 'Colombia', 'Apertura 2027')).toEqual({
      title: 'Colombia',
      detail: 'Apertura 2027',
    });
    expect(tile('Primera División de Chile', 'chi.1', 'Chile').detail).toBe('Primera División');
    expect(tile('LigaPro Ecuador', 'ecu.1', 'Ecuador').detail).toBe('LigaPro');
    expect(tile('Brasileirão Serie A', 'bra.1', 'Brasil').detail).toBe('Brasileirão');
    expect(tile('Copa Libertadores', 'conmebol.libertadores', 'Sudamérica')).toEqual({
      title: 'Libertadores',
      detail: null,
    });
    expect(tile('MLS', 'usa.1', 'Estados Unidos y Canadá')).toEqual({
      title: 'MLS',
      detail: 'EE. UU.',
    });
  });

  it('Intro en el buscador no envía el formulario', () => {
    show();
    expect(fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' })).toBe(false);
  });

  it.each([
    ['Europe/Madrid', 'EUROPE'],
    ['Atlantic/Canary', 'EUROPE'],
    ['', 'EUROPE'],
    ['America/Argentina/Buenos_Aires', 'SOUTH_AMERICA'],
    ['America/Bogota', 'SOUTH_AMERICA'],
    ['America/Mexico_City', 'NORTH_CENTRAL_AMERICA'],
    ['America/New_York', 'NORTH_CENTRAL_AMERICA'],
  ])('la zona de %s es %s', (timeZone, region) => {
    expect(regionOfTimeZone(timeZone)).toBe(region);
  });
});
