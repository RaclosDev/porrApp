import { appState } from '../context/leagueDataMock';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MobileBottomNav from '../../components/MobileBottomNav';
import MainNav from '../../components/layout/MainNav';
import { leagueNavItems, showsFillBracketButton } from '../../components/layout/leagueNav';
import { LEAGUE_KINDS, type LeagueKind } from '../../context/leagueKind';

const mockContext = vi.hoisted(() => ({
  leagueKind: 'loading' as string,
  isAuthenticated: true,
  userGroups: [{ id: 1 }],
  userGroupsLoaded: true,
  isDemoMode: false,
}));

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
appState.mockImplementation(() => mockContext as never);

/** Secciones de cada clase de liga, en el orden de la barra. `null`: aún no se sabe. */
const EXPECTED: Record<LeagueKind, string[] | null> = {
  loading: null,
  error: ['Inicio', 'Mis Ligas'],
  none: ['Inicio', 'Mis Ligas'],
  unknown: ['Inicio', 'Ranking', 'Mis Ligas'],
  groupStage: ['Inicio', 'Mi Porra', 'Resultados', 'Ranking', 'Mis Ligas'],
  customBracket: ['Inicio', 'Mi Porra', 'Resultados', 'Ranking', 'Mis Ligas'],
  ownBracket: ['Inicio', 'Mi Porra', 'Resultados', 'Ranking', 'Mis Ligas'],
  knockoutDraw: ['Inicio', 'Mi Porra', 'Resultados', 'Ranking', 'Mis Ligas'],
  season: ['Inicio', 'Mi Porra', 'Resultados', 'Ranking', 'Mis Ligas'],
  matchday: ['Inicio', 'Jornadas', 'Ranking', 'Tabla', 'Mis Ligas'],
  fightCard: ['Inicio', 'Jornadas', 'Ranking', 'Cartelera', 'Mis Ligas'],
  tennisDraw: ['Inicio', 'Jornadas', 'Ranking', 'Cuadro', 'Mis Ligas'],
  grandPrix: ['Inicio', 'Predicciones', 'Ranking', 'Mundial', 'Mis Ligas'],
  scoreboard: ['Inicio', 'Liga', 'Historial', 'Ranking', 'Mis Ligas'],
  tournament: ['Inicio', 'Mis Ligas'],
  poker: ['Inicio', 'Mesa', 'Histórico', 'Estadísticas', 'Salón de la fama', 'Mis Ligas'],
};

/** En la barra del móvil el nombre va bajo el icono: los largos se acortan. */
const SHORT: Record<string, string> = {
  'Mis Ligas': 'Ligas',
  Predicciones: 'Predecir',
  Estadísticas: 'Datos',
  'Salón de la fama': 'Fama',
};

const renderMobile = () =>
  render(
    <MemoryRouter>
      <MobileBottomNav />
    </MemoryRouter>,
  );

describe('Navegación por clase de liga', () => {
  beforeEach(() => {
    Object.assign(mockContext, { leagueKind: 'loading', isDemoMode: false });
  });

  it.each(LEAGUE_KINDS)('la barra del móvil de una liga %s', (kind) => {
    mockContext.leagueKind = kind;
    renderMobile();
    const expected = EXPECTED[kind];
    const nav = screen.getByRole('navigation', { name: 'Navegación principal móvil' });
    if (!expected) {
      // Ni las pestañas del cuadro ni las de jornadas: aún no se sabe cuáles tocan.
      expect(nav).toHaveAttribute('aria-busy', 'true');
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
      expect(nav.querySelectorAll('.chrome-placeholder')).toHaveLength(5);
      return;
    }
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(
      expected.map((label) => SHORT[label] ?? label),
    );
  });

  it.each(LEAGUE_KINDS)('la de escritorio de una liga %s', (kind) => {
    const { container } = render(
      <MemoryRouter>
        <MainNav items={leagueNavItems(kind, false)} isNavLocked={false} />
      </MemoryRouter>,
    );
    const expected = EXPECTED[kind];
    if (!expected) {
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
      expect(container.querySelectorAll('.chrome-placeholder')).toHaveLength(5);
      return;
    }
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(expected);
  });

  it.each(LEAGUE_KINDS)('la demo de una liga %s no lleva Mis Ligas y empieza en /demo', (kind) => {
    const items = leagueNavItems(kind, true);
    if (!items) return;
    expect(items.some((item) => item.to === '/mis-ligas')).toBe(false);
    expect(items.some((item) => item.to === '/')).toBe(false);
    // Grupos es la fase de grupos del Mundial: solo en sus ligas.
    expect(items.some((item) => item.to === '/grupos')).toBe(kind === 'groupStage');
  });

  it('en la demo también espera a saber la liga', () => {
    Object.assign(mockContext, { isDemoMode: true, leagueKind: 'loading' });
    renderMobile();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it.each(LEAGUE_KINDS)('«Rellenar mi porra» en una liga %s', (kind) => {
    const bracket = [
      'groupStage',
      'customBracket',
      'ownBracket',
      'knockoutDraw',
      'season',
    ].includes(kind);
    expect(showsFillBracketButton(kind)).toBe(bracket);
  });
});

function CurrentPath() {
  return <output data-testid="path">{useLocation().pathname}</output>;
}

describe('Pulsar la pestaña activa', () => {
  const scrollTo = vi.fn();

  const renderAt = (path: string) =>
    render(
      <MemoryRouter initialEntries={[path]}>
        <MobileBottomNav />
        <CurrentPath />
      </MemoryRouter>,
    );

  const reduceMotion = (reduce: boolean) =>
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: reduce && query === '(prefers-reduced-motion: reduce)',
          media: query,
        }) as MediaQueryList,
    );

  beforeEach(() => {
    Object.assign(mockContext, { leagueKind: 'matchday', isDemoMode: false });
    vi.stubGlobal('scrollTo', scrollTo);
    scrollTo.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('sube al principio con scroll suave y no navega', () => {
    reduceMotion(false);
    renderAt('/ranking');
    fireEvent.click(screen.getByRole('link', { name: 'Ranking' }));
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    expect(screen.getByTestId('path')).toHaveTextContent('/ranking');
  });

  it('con movimiento reducido el salto es instantáneo', () => {
    reduceMotion(true);
    renderAt('/');
    fireEvent.click(screen.getByRole('link', { name: 'Inicio' }));
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
  });

  it('otra pestaña navega como siempre', () => {
    renderAt('/');
    fireEvent.click(screen.getByRole('link', { name: 'Ranking' }));
    expect(screen.getByTestId('path')).toHaveTextContent('/ranking');
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('desde una subpágina la pestaña vuelve a su raíz', () => {
    renderAt('/mis-ligas/5');
    fireEvent.click(screen.getByRole('link', { name: 'Ligas' }));
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/mis-ligas$/);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
