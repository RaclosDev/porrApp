import { act, cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CustomCompetitionEditor from '../../components/groups/CustomCompetitionEditor';
import type { Group, Match, PoolFormat } from '../../types/api';
import { confirmAction } from '../../utils/confirmAction';
import { chooseOption, getSelectMenu, optionLabels } from '../selectMenu';

vi.mock('../../utils/confirmAction', () => ({ confirmAction: vi.fn() }));

const api = vi.hoisted(() => ({
  fetchCustomTeams: vi.fn(),
  fetchCustomMatches: vi.fn(),
  addCustomTeam: vi.fn(),
  setCustomTeamLogo: vi.fn(),
  deleteCustomTeam: vi.fn(),
  addCustomMatch: vi.fn(),
  setCustomResult: vi.fn(),
  clearCustomResult: vi.fn(),
  fetchPredictions: vi.fn(),
  setCustomMatchDate: vi.fn(),
  deleteCustomMatch: vi.fn(),
  fetchMatchChangeEffect: vi.fn(),
  fetchCustomLockState: vi.fn(),
  setCustomLockConfig: vi.fn(),
  fetchLockClosing: vi.fn(),
  fetchCompetitions: vi.fn(),
  linkOfficialCompetition: vi.fn(),
  fetchLinkOfficialClosing: vi.fn(),
}));

const LOCK_STATE = {
  mode: 'FIXED_DATE',
  offsetMinutes: 0,
  lockDate: null,
  lockedGroups: [],
  lockedPicks: [],
  anyLocked: false,
  fullyLocked: false,
  nextLockAt: null,
};

vi.mock('../../services/api', () => api);

const TEAMS = [
  { id: 1, name: 'Leones', groupName: 'A', logoUrl: null },
  { id: 2, name: 'Tigres', groupName: 'A', logoUrl: 'https://example.com/tigres.png' },
  { id: 3, name: 'Osos', groupName: 'B', logoUrl: null },
];

const match = (overrides: Partial<Match>): Match => ({
  id: 10,
  home: 'Leones',
  away: 'Tigres',
  home_team_id: 1,
  away_team_id: 2,
  homeLogo: null,
  awayLogo: null,
  homeTeamLogo: null,
  awayTeamLogo: null,
  homeScore: null,
  awayScore: null,
  home_score: null,
  away_score: null,
  date: '2026-12-01T18:00:00',
  finished: false,
  round: 'group',
  groupName: 'A',
  winner: null,
  displayClock: null,
  isStartingSoon: false,
  status: 'SCHEDULED',
  ...overrides,
});

const group = (poolFormat: PoolFormat, lockDate: string | null = null): Group => ({
  id: 7,
  name: 'Torneo del barrio',
  joinCode: 'ABC',
  adminParticipantName: 'Raclos',
  adminUserId: 1,
  createdAt: null,
  competitionId: 99,
  customCompetition: true,
  competitionName: 'Copa del barrio',
  formatType: null,
  poolFormat,
  pichichi: false,
  lockDate,
  isLocked: false,
  rules: null,
  imageUrl: null,
});

describe('CustomCompetitionEditor', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    window.history.replaceState(null, '');
    vi.mocked(confirmAction).mockReset();
    Object.values(api).forEach((fn) => fn.mockReset().mockResolvedValue(undefined));
    api.fetchCustomTeams.mockResolvedValue(TEAMS);
    api.fetchCustomMatches.mockResolvedValue([]);
    api.fetchPredictions.mockResolvedValue([]);
    api.fetchCustomLockState.mockResolvedValue(LOCK_STATE);
    api.fetchCompetitions.mockResolvedValue([
      { id: 4, name: 'LaLiga EA Sports', externalId: 'esp.1', formatType: 'LEAGUE' },
      {
        id: 10,
        name: 'Copa del Rey',
        externalId: 'esp.copa_del_rey',
        formatType: 'TOURNAMENT',
        knockoutDraw: true,
      },
      {
        id: 19,
        name: 'Worlds de League of Legends',
        externalId: 'lol.worlds',
        formatType: 'TOURNAMENT',
        bracketClosesAt: { KNOCKOUTS_ONLY: '2026-11-07T00:00:00+01:00' },
      },
    ]);
    api.fetchLockClosing.mockResolvedValue({ matches: 0, ties: 0, groups: 0, standings: false });
    api.fetchMatchChangeEffect.mockResolvedValue({ closes: false, reopens: false });
    api.setCustomLockConfig.mockImplementation((_id: number, config: object) => {
      const state = { ...LOCK_STATE, ...config };
      api.fetchCustomLockState.mockResolvedValue(state);
      return Promise.resolve(state);
    });
  });

  const setup = (poolFormat: PoolFormat = 'FULL_BRACKET', lockDate: string | null = null) => {
    const onClose = vi.fn();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    render(
      <QueryClientProvider client={queryClient}>
        <CustomCompetitionEditor group={group(poolFormat, lockDate)} onClose={onClose} />
      </QueryClientProvider>,
    );
    return { onClose, invalidate };
  };

  const openTab = async (name: RegExp) => {
    fireEvent.click(await screen.findByRole('tab', { name }));
  };

  it('abre un diálogo por secciones con el resumen de lo que falta', async () => {
    setup();

    expect(screen.getByRole('dialog', { name: 'Copa del barrio' })).toBeInTheDocument();
    expect(await screen.findByText('Elige cuándo se cierran las predicciones')).toBeInTheDocument();
    expect(screen.getByText('Crea los partidos de grupos')).toBeInTheDocument();
    expect(screen.getByText('Faltan 3 pasos')).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Resumen',
      'Equipos 3',
      'Partidos 0',
      'Resultados 0',
    ]);
  });

  it('«Resultados» cuenta los puestos y solo va en verde con todos', async () => {
    const done = match({ id: 10, finished: true, homeScore: 1, awayScore: 0 });
    const open = match({ id: 11, finished: false, date: '2099-01-01T18:00:00' });
    const tone = async (matches: Match[]) => {
      api.fetchCustomMatches.mockResolvedValue(matches);
      queryClient.clear();
      setup();
      const score = await screen.findByText(
        `${matches.filter((m) => m.finished).length}/${matches.length}`,
      );
      const tab = screen.getByRole('tab', { name: /Resultados/ }).textContent;
      const className = score.parentElement!.className;
      cleanup();
      return [tab, className.includes('is-paid')];
    };
    expect(await tone([open])).toEqual(['Resultados 0', false]);
    expect(await tone([done, open])).toEqual(['Resultados 1', false]);
    expect(await tone([done])).toEqual(['Resultados 1', true]);
  });

  it('cambia de sección con las flechas y cierra con Escape', async () => {
    const { onClose } = setup();
    const summary = await screen.findByRole('tab', { name: /Resumen/ });

    fireEvent.keyDown(summary, { key: 'ArrowRight' });
    const teams = screen.getByRole('tab', { name: /Equipos/ });
    expect(teams).toHaveAttribute('aria-selected', 'true');
    expect(teams).toHaveFocus();
    fireEvent.keyDown(teams, { key: 'End' });
    expect(screen.getByRole('tab', { name: /Resultados/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('con algo a medias pregunta antes de cerrar o de cambiar de pestaña', async () => {
    vi.mocked(confirmAction).mockResolvedValue(false);
    const { onClose } = setup();
    fireEvent.click(await screen.findByRole('radio', { name: 'Por partidos' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    await openTab(/Equipos/);
    await waitFor(() => expect(confirmAction).toHaveBeenCalledTimes(2));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('tab', { name: /Resumen/ })).toHaveAttribute('aria-selected', 'true');

    vi.mocked(confirmAction).mockResolvedValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar gestión de la competición' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it('con un marcador escrito sin guardar también pregunta, y al borrarlo ya no', async () => {
    vi.mocked(confirmAction).mockResolvedValue(false);
    api.fetchCustomMatches.mockResolvedValue([match({ id: 10 })]);
    const { onClose } = setup();
    await openTab(/Resultados/);
    const goals = await screen.findByLabelText('Goles de Leones');
    fireEvent.change(goals, { target: { value: '2' } });
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(confirmAction).toHaveBeenCalledOnce());
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.change(goals, { target: { value: '' } });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
    expect(confirmAction).toHaveBeenCalledOnce();
  });

  it('un equipo a medio escribir pregunta al cambiar de pestaña y al recargar; el grupo conservado, no', async () => {
    vi.mocked(confirmAction).mockResolvedValue(false);
    const reloadAsks = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    setup();
    await openTab(/Equipos/);
    fireEvent.change(await screen.findByLabelText('Nombre'), { target: { value: 'Lobos' } });
    fireEvent.change(screen.getByLabelText('Grupo'), { target: { value: 'B' } });
    expect(reloadAsks()).toBe(true);
    await openTab(/Partidos/);
    await waitFor(() => expect(confirmAction).toHaveBeenCalledOnce());
    expect(screen.getByRole('tab', { name: /Equipos/ })).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Añadir equipo' }));
    await waitFor(() => expect(screen.getByLabelText('Nombre')).toHaveValue(''));
    expect(screen.getByLabelText('Grupo')).toHaveValue('B');
    await waitFor(() => expect(reloadAsks()).toBe(false));
    await openTab(/Partidos/);
    expect(screen.getByRole('tab', { name: /Partidos/ })).toHaveAttribute('aria-selected', 'true');
    expect(confirmAction).toHaveBeenCalledOnce();
  });

  it('un escudo a medio cambiar pregunta, y al cancelarlo ya no', async () => {
    vi.mocked(confirmAction).mockResolvedValue(false);
    const { onClose } = setup();
    await openTab(/Equipos/);
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar el escudo de Tigres' }));
    fireEvent.change(screen.getByLabelText('Dirección del escudo de Tigres'), {
      target: { value: 'https://example.com/otro.png' },
    });
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(confirmAction).toHaveBeenCalledOnce());
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('un partido o una fecha a medias preguntan; la fecha conservada entre altas, no', async () => {
    vi.mocked(confirmAction).mockResolvedValue(false);
    api.fetchCustomMatches.mockResolvedValue([match({ id: 10 })]);
    const { onClose } = setup('MATCH_DAY');
    await openTab(/Partidos/);
    fireEvent.change(await screen.findByLabelText('Fecha y hora'), {
      target: { value: '2027-03-01T20:00' },
    });
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(confirmAction).toHaveBeenCalledTimes(1));

    chooseOption(getSelectMenu('Local'), '1');
    chooseOption(getSelectMenu('Visitante'), '2');
    fireEvent.click(screen.getByRole('button', { name: 'Añadir partido' }));
    await waitFor(() => expect(api.addCustomMatch).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.getByRole('tabpanel')).toBeEnabled());
    expect(screen.getByLabelText('Fecha y hora')).toHaveValue('2027-03-01T20:00');

    fireEvent.click(screen.getByRole('button', { name: 'Cambiar fecha de Leones – Tigres' }));
    fireEvent.change(screen.getByLabelText('Fecha de Leones – Tigres'), {
      target: { value: '2027-04-01T20:00' },
    });
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(confirmAction).toHaveBeenCalledTimes(2));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
    expect(confirmAction).toHaveBeenCalledTimes(2);
  });

  it('un marcador escrito sigue al cambiar el filtro y volver', async () => {
    api.fetchCustomMatches.mockResolvedValue([match({ id: 10 })]);
    setup();
    await openTab(/Resultados/);
    fireEvent.change(await screen.findByLabelText('Goles de Leones'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Con resultado' }));
    expect(screen.queryByLabelText('Goles de Leones')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Pendientes/ }));
    expect(screen.getByLabelText('Goles de Leones')).toHaveValue(2);
  });

  it('al recargar sigue en la misma pestaña, y al volver a abrirla empieza por «Resumen»', async () => {
    setup();
    await openTab(/Partidos/);
    cleanup();
    setup();
    expect(await screen.findByRole('tab', { name: /Partidos/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    cleanup();
    setup();
    expect(await screen.findByRole('tab', { name: /Resumen/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('guarda el cierre de pronósticos y refresca la liga', async () => {
    const { invalidate } = setup();

    fireEvent.change(await screen.findByLabelText('Fecha y hora de cierre'), {
      target: { value: '2026-12-01T12:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cierre' }));

    await waitFor(() =>
      expect(api.setCustomLockConfig).toHaveBeenCalledWith(7, {
        mode: 'FIXED_DATE',
        offsetMinutes: 0,
        lockDate: '2026-12-01T11:00:00.000Z',
      }),
    );
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['group', '7'] }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['myGroups'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['customTeams', '7'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['customMatches', '7'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['customLockState', '7'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['leaderboard', '7'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['leaderboardMatchdays', '7'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['predictionScore'] });
    // Jornadas, Partidos y la tabla de equipos leen los mismos partidos y resultados.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['matchdayFixtures', '7'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['competitionStandings', 99] });
  });

  it('cierra por partidos con un margen en horas', async () => {
    setup();

    expect(
      await screen.findByText(/Lo ya cerrado con predicciones no se vuelve a abrir/),
    ).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('radio', { name: 'Por partidos' }));
    fireEvent.change(screen.getByLabelText('Margen antes del partido'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cierre' }));

    await waitFor(() =>
      expect(api.setCustomLockConfig).toHaveBeenCalledWith(7, {
        mode: 'PER_MATCH',
        offsetMinutes: 120,
        lockDate: null,
      }),
    );
    expect(await screen.findByText(/Por partidos · 2 horas antes/)).toBeInTheDocument();
  });

  it('no pide cierre en las ligas por jornadas', async () => {
    api.fetchCustomLockState.mockResolvedValue({ ...LOCK_STATE, mode: 'PER_MATCH' });
    setup('MATCH_DAY');

    expect(await screen.findByText('Crea los partidos de cada jornada')).toBeInTheDocument();
    expect(screen.queryByLabelText('Fecha y hora de cierre')).not.toBeInTheDocument();
  });

  it('añade equipos con grupo y escudo y muestra el error del servidor', async () => {
    setup();
    await openTab(/Equipos/);

    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: ' Lobos ' } });
    fireEvent.change(screen.getByLabelText('Grupo'), { target: { value: 'B' } });
    fireEvent.change(screen.getByLabelText('Escudo (opcional)'), {
      target: { value: 'https://example.com/lobos.png' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Añadir equipo' }));
    await waitFor(() =>
      expect(api.addCustomTeam).toHaveBeenCalledWith(
        7,
        'Lobos',
        'B',
        'https://example.com/lobos.png',
      ),
    );
    await waitFor(() => expect(screen.getByLabelText('Nombre')).toHaveValue(''));
    expect(screen.getByLabelText('Grupo')).toHaveValue('B');

    api.addCustomTeam.mockRejectedValueOnce(
      new Error('No se pueden cambiar los equipos después de la primera predicción'),
    );
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Linces' } });
    fireEvent.click(screen.getByRole('button', { name: 'Añadir equipo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pueden cambiar los equipos después de la primera predicción',
    );
    expect(screen.getByLabelText('Nombre')).toHaveValue('Linces');
  });

  it('agrupa los equipos y permite cambiar el escudo o borrarlos', async () => {
    setup();
    await openTab(/Equipos/);

    expect(screen.getByRole('heading', { name: 'Grupo A' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Grupo B' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cambiar el escudo de Tigres' }));
    const logo = screen.getByLabelText('Dirección del escudo de Tigres');
    expect(logo).toHaveValue('https://example.com/tigres.png');
    fireEvent.change(logo, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar escudo' }));
    await waitFor(() => expect(api.setCustomTeamLogo).toHaveBeenCalledWith(7, 2, null));

    fireEvent.click(screen.getByRole('button', { name: 'Eliminar equipo Osos' }));
    expect(api.deleteCustomTeam).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Sí' }));
    await waitFor(() => expect(api.deleteCustomTeam).toHaveBeenCalledWith(7, 3));
  });

  it('en grupos solo ofrece rivales del mismo grupo', async () => {
    setup();
    await openTab(/Partidos/);

    chooseOption(screen.getByLabelText('Local'), '1');
    const away = screen.getByLabelText('Visitante');
    expect(optionLabels(away)).toEqual(['Elige equipo', 'Tigres']);
    chooseOption(away, '2');
    fireEvent.change(screen.getByLabelText('Fecha y hora'), {
      target: { value: '2026-12-01T18:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Añadir partido' }));

    await waitFor(() =>
      expect(api.addCustomMatch).toHaveBeenCalledWith(7, 1, 2, '2026-12-01T17:00:00.000Z', 'group'),
    );
  });

  it('crea cruces con descanso en el cuadro', async () => {
    setup('KNOCKOUTS_ONLY');
    await openTab(/Partidos/);

    expect(screen.queryByLabelText('Fase')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Ronda')).toHaveAttribute('max', '1');
    chooseOption(screen.getByLabelText('Local'), '3');
    // El descanso hay que elegirlo: olvidar el visitante no crea un pase directo.
    const away = screen.getByLabelText('Visitante');
    expect(away).toHaveTextContent('Elige equipo');
    expect(away.closest('form')!.checkValidity()).toBe(false);
    chooseOption(away, 'bye');
    expect(away).toHaveTextContent('Descanso (pasa directo)');
    fireEvent.click(screen.getByRole('button', { name: 'Añadir partido' }));

    await waitFor(() =>
      expect(api.addCustomMatch).toHaveBeenCalledWith(7, 3, null, null, 'bracket-1'),
    );
  });

  it('lista los partidos por fase y los borra tras confirmar', async () => {
    api.fetchCustomMatches.mockResolvedValue([
      match({ id: 11 }),
      match({
        id: 12,
        round: 'bracket-1',
        groupName: null,
        away: '',
        away_team_id: null,
        date: null,
      }),
    ]);
    setup();
    await openTab(/Partidos/);

    expect(screen.getByRole('heading', { name: 'Grupo A' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Final' })).toBeInTheDocument();
    expect(screen.getByText('Descanso')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Eliminar el partido Leones – descanso' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sí' }));
    await waitFor(() => expect(api.deleteCustomMatch).toHaveBeenCalledWith(7, 12));
  });

  it('al borrar un partido jugado con predicciones avisa de que se van sus puntos', async () => {
    api.fetchPredictions.mockResolvedValue([{ id: 1 }]);
    api.fetchCustomMatches.mockResolvedValue([
      match({ id: 10, finished: true, homeScore: 2, awayScore: 1 }),
      match({ id: 11, home: 'Tigres', away: 'Leones' }),
    ]);
    setup();
    fireEvent.click(await screen.findByRole('tab', { name: /Partidos/ }));

    fireEvent.click(
      await screen.findByRole('button', { name: 'Eliminar el partido Leones – Tigres' }),
    );
    expect(await screen.findByText('¿Quitar el resultado y sus puntos?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'No' }));
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar el partido Tigres – Leones' }));
    expect(screen.getByText('¿Eliminar?')).toBeInTheDocument();
  });

  it('al borrar un cruce de la primera ronda con predicciones dice que también se borran', async () => {
    api.fetchPredictions.mockResolvedValue([{ id: 1 }]);
    api.fetchCustomMatches.mockResolvedValue([match({ id: 10, round: 'bracket-1' })]);
    setup();
    fireEvent.click(await screen.findByRole('tab', { name: /Partidos/ }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Eliminar el partido Leones – Tigres' }),
    );
    expect(
      await screen.findByText('¿Eliminar? Se borra lo que se haya predicho.'),
    ).toBeInTheDocument();
  });

  it('si otro administrador ya ha borrado el equipo, tras el error desaparece de la lista', async () => {
    setup();
    fireEvent.click(await screen.findByRole('tab', { name: /Equipos/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Eliminar equipo Osos' }));
    api.fetchCustomTeams.mockResolvedValue(TEAMS.slice(0, 2));
    api.deleteCustomTeam.mockRejectedValue(new Error('El equipo no pertenece a esta competición'));
    fireEvent.click(screen.getByRole('button', { name: 'Sí' }));

    expect(await screen.findByText(/no pertenece a esta competición/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Osos')).not.toBeInTheDocument());
  });

  it('permite poner fecha a un cruce ya creado sin cambiar sus equipos', async () => {
    api.fetchCustomMatches.mockResolvedValue([
      match({ id: 20, round: 'bracket-1', groupName: null, date: null }),
    ]);
    setup('KNOCKOUTS_ONLY');
    await openTab(/Partidos/);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Cambiar fecha de Leones – Tigres' }),
    );
    fireEvent.change(screen.getByLabelText('Fecha de Leones – Tigres'), {
      target: { value: '2026-12-02T20:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() =>
      expect(api.setCustomMatchDate).toHaveBeenCalledWith(7, 20, '2026-12-02T19:00:00.000Z'),
    );
  });

  it('pregunta antes de una fecha que cierra predicciones, y solo entonces', async () => {
    api.fetchCustomMatches.mockResolvedValue([
      match({ id: 20, round: 'bracket-1', groupName: null }),
    ]);
    api.fetchMatchChangeEffect.mockResolvedValue({ closes: true, reopens: false });
    setup('KNOCKOUTS_ONLY');
    await openTab(/Partidos/);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Cambiar fecha de Leones – Tigres' }),
    );
    const date = () => screen.getByLabelText('Fecha de Leones – Tigres');
    fireEvent.change(date(), { target: { value: '2026-01-02T20:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() =>
      expect(confirmAction).toHaveBeenCalledWith({
        title: '¿Guardar la fecha?',
        message:
          'Se cerrarán predicciones y tú no podrás cambiar las tuyas, aunque corrijas la fecha.',
        confirmLabel: 'Guardar fecha',
      }),
    );
    // Al decir que no, la fecha escrita sigue ahí para corregirla.
    expect(api.setCustomMatchDate).not.toHaveBeenCalled();
    expect(date()).toHaveValue('2026-01-02T20:00');

    vi.mocked(confirmAction).mockResolvedValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(api.setCustomMatchDate).toHaveBeenCalledWith(7, 20, '2026-01-02T19:00:00.000Z'),
    );
  });

  it('pregunta antes de añadir un partido que cierra predicciones', async () => {
    api.fetchMatchChangeEffect.mockResolvedValue({ closes: true, reopens: false });
    vi.mocked(confirmAction).mockResolvedValue(false);
    setup('MATCH_DAY');
    await openTab(/Partidos/);
    fireEvent.change(await screen.findByLabelText('Fecha y hora'), {
      target: { value: '2026-01-02T20:00' },
    });
    chooseOption(getSelectMenu('Local'), '1');
    chooseOption(getSelectMenu('Visitante'), '2');
    const add = screen.getByRole('button', { name: 'Añadir partido' });
    fireEvent.click(add);
    fireEvent.click(add);

    await waitFor(() => expect(confirmAction).toHaveBeenCalledOnce());
    expect(vi.mocked(confirmAction).mock.calls[0][0]).toMatchObject({
      title: '¿Añadir el partido?',
      message:
        'Se cerrarán predicciones y tú no podrás cambiar las tuyas, aunque corrijas la fecha.',
    });
    expect(api.fetchMatchChangeEffect).toHaveBeenCalledExactlyOnceWith(7, null, {
      homeTeamId: 1,
      awayTeamId: 2,
      matchDate: '2026-01-02T19:00:00.000Z',
      round: undefined,
    });
    expect(api.addCustomMatch).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Fecha y hora')).toHaveValue('2026-01-02T20:00');

    vi.mocked(confirmAction).mockResolvedValue(true);
    fireEvent.click(add);
    await waitFor(() =>
      expect(api.addCustomMatch).toHaveBeenCalledWith(
        7,
        1,
        2,
        '2026-01-02T19:00:00.000Z',
        undefined,
      ),
    );
  });

  it.each([
    ['añadir un partido', /Partidos/, 'Añadir partido'],
    ['adelantar un resultado', /Resultados/, 'Guardar resultado de Leones – Tigres'],
    ['quitar un resultado', /Resultados/, 'Quitar resultado de Leones – Tigres'],
  ])('al %s se apaga mientras pregunta qué se cierra', async (what, tab, name) => {
    const finished = what.startsWith('quitar');
    api.fetchCustomMatches.mockResolvedValue([
      match({ id: 20, date: '2099-01-01T18:00:00Z', finished, homeScore: 1, awayScore: 0 }),
    ]);
    api.fetchPredictions.mockResolvedValue([{ key: '1', data: null }]);
    let answer = (_: object) => {};
    api.fetchMatchChangeEffect.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    vi.mocked(confirmAction).mockReset().mockResolvedValue(false);
    setup('MATCH_DAY');
    await openTab(tab);
    if (name === 'Añadir partido') {
      fireEvent.change(await screen.findByLabelText('Fecha y hora'), {
        target: { value: '2026-01-02T20:00' },
      });
      chooseOption(getSelectMenu('Local'), '1');
      chooseOption(getSelectMenu('Visitante'), '2');
    } else if (finished) {
      fireEvent.click(await screen.findByRole('button', { name: 'Todos' }));
    }
    const button = await screen.findByRole('button', { name });
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());

    await act(async () => answer({ closes: true, reopens: false }));
    await waitFor(() => expect(confirmAction).toHaveBeenCalledOnce());
    await waitFor(() => expect(button).toBeEnabled());
    expect(api.addCustomMatch).not.toHaveBeenCalled();
    expect(api.setCustomResult).not.toHaveBeenCalled();
    expect(api.clearCustomResult).not.toHaveBeenCalled();
  });

  it('pide el ganador del desempate en una eliminatoria empatada', async () => {
    api.fetchCustomMatches.mockResolvedValue([
      match({ id: 20, round: 'bracket-1', groupName: null }),
      match({ id: 21, round: 'bracket-1', groupName: null, away: '', away_team_id: null }),
    ]);
    setup('KNOCKOUTS_ONLY');
    await openTab(/Resultados/);

    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Goles de Leones'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Goles de Tigres'), { target: { value: '1' } });
    chooseOption(screen.getByLabelText('Ganador del desempate'), '2');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar resultado de Leones – Tigres' }));

    await waitFor(() => expect(api.setCustomResult).toHaveBeenCalledWith(7, 20, 1, 1, 2));
  });

  it('con las predicciones abiertas, avisa antes de guardar el primer resultado', async () => {
    api.fetchCustomMatches.mockResolvedValue([
      match({ id: 20, round: 'bracket-1', groupName: null }),
      match({ id: 21, round: 'bracket-1', groupName: null }),
    ]);
    api.fetchCustomLockState.mockResolvedValue({ ...LOCK_STATE, lockDate: '2099-01-01T18:00:00Z' });
    setup('KNOCKOUTS_ONLY');
    await openTab(/Resultados/);
    fireEvent.change(screen.getAllByLabelText('Goles de Leones')[0], { target: { value: '1' } });
    fireEvent.change(screen.getAllByLabelText('Goles de Tigres')[0], { target: { value: '0' } });
    const submit = screen.getAllByRole('button', { name: /^Guardar resultado de/ })[0];

    const confirm = vi
      .mocked(confirmAction)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    fireEvent.click(submit);
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(api.setCustomResult).not.toHaveBeenCalled();
    fireEvent.click(submit);
    await waitFor(() => expect(api.setCustomResult).toHaveBeenCalledTimes(1));
  });

  it('pregunta antes de poner resultado a un partido que aún no ha empezado', async () => {
    api.fetchCustomMatches.mockResolvedValue([
      match({ id: 20, round: 'bracket-1', groupName: null, date: '2099-01-01T18:00:00Z' }),
    ]);
    api.fetchMatchChangeEffect.mockResolvedValue({ closes: true, reopens: false });
    setup('KNOCKOUTS_ONLY');
    await openTab(/Resultados/);
    fireEvent.change(screen.getByLabelText('Goles de Leones'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Goles de Tigres'), { target: { value: '0' } });
    const confirm = vi.mocked(confirmAction).mockReset().mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: /^Guardar resultado de/ }));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0][0].title).toBe('Ese partido aún no ha empezado');
    expect(confirm.mock.calls[0][0].message).toMatch(
      /^Se juega el .+ Se cerrarán predicciones .+ aunque quites el resultado\.$/,
    );
    expect(api.setCustomResult).not.toHaveBeenCalled();
  });

  it('separa los resultados pendientes de los ya metidos', async () => {
    api.fetchCustomMatches.mockResolvedValue([
      match({ id: 30 }),
      match({ id: 31, home: 'Osos', finished: true, homeScore: 2, awayScore: 0 }),
    ]);
    setup();
    await openTab(/Resultados/);

    expect(screen.getByRole('button', { name: 'Pendientes (1)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByText('Leones')).toBeInTheDocument();
    expect(screen.queryByText('Osos')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Con resultado' }));
    expect(screen.getByLabelText('Goles de Osos')).toHaveValue(2);
    expect(
      screen.getByRole('button', { name: 'Guardar resultado de Osos – Tigres' }),
    ).toBeDisabled();
  });

  it('avisa de que falta la final y la crea de un toque', async () => {
    const semi = { round: 'bracket-1', groupName: null, finished: true };
    api.fetchCustomTeams.mockResolvedValue([
      ...TEAMS,
      { id: 4, name: 'Lobos', groupName: 'B', logoUrl: null },
    ]);
    api.fetchCustomMatches.mockResolvedValue([
      match({ ...semi, id: 20, homeScore: 0, awayScore: 1, winner: 'Tigres' }),
      match({
        ...semi,
        id: 21,
        home: 'Osos',
        away: 'Lobos',
        home_team_id: 3,
        away_team_id: 4,
        homeScore: 2,
        awayScore: 0,
        winner: 'Osos',
      }),
    ]);
    setup('KNOCKOUTS_ONLY');
    await openTab(/Resultados/);
    fireEvent.click(screen.getByRole('button', { name: /Pendientes/ }));
    expect(screen.getByText('Falta crear la final')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ir a Resumen' }));
    expect(screen.getByText('Tigres – Osos')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Crear' }));
    await waitFor(() =>
      expect(api.addCustomMatch).toHaveBeenCalledWith(7, 2, 3, null, 'bracket-2'),
    );
    expect(api.addCustomMatch).toHaveBeenCalledTimes(1);
  });

  it('al corregir un grupo con los cruces creados avisa de que pasa otro', async () => {
    const done = { finished: true, homeScore: 2, awayScore: 0 };
    api.fetchCustomMatches.mockResolvedValue([
      match(done),
      match({ id: 20, round: 'bracket-1', groupName: null, away: 'Osos', away_team_id: 3 }),
    ]);
    setup();
    await openTab(/Resultados/);
    fireEvent.click(screen.getByRole('button', { name: 'Con resultado' }));
    fireEvent.change(screen.getByLabelText('Goles de Tigres'), { target: { value: '5' } });
    const confirm = vi.mocked(confirmAction).mockReset().mockResolvedValue(true);
    fireEvent.click(screen.getByRole('button', { name: /^Guardar resultado de/ }));
    await waitFor(() => expect(api.setCustomResult).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0][0].message).toBe(
      'Pasaría Tigres. Los cruces ya creados no cambian.',
    );
  });

  it('avisa con el cierre recién fijado en la misma ventana', async () => {
    api.fetchCustomMatches.mockResolvedValue([
      match({ id: 20, round: 'bracket-1', groupName: null }),
    ]);
    // La liga llegó sin cierre: lo ha puesto después el primer partido con fecha.
    api.fetchCustomLockState.mockResolvedValue({
      ...LOCK_STATE,
      mode: 'FIRST_MATCH',
      lockDate: '2099-01-01T18:00:00Z',
    });
    setup('KNOCKOUTS_ONLY', null);
    await openTab(/Resultados/);
    fireEvent.change(screen.getByLabelText('Goles de Leones'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Goles de Tigres'), { target: { value: '0' } });
    const confirm = vi.mocked(confirmAction).mockReset().mockResolvedValue(false);
    fireEvent.click(screen.getByRole('button', { name: /^Guardar resultado de/ }));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(api.setCustomResult).not.toHaveBeenCalled();
  });

  it('pasa la liga a una competición oficial tras confirmarlo', async () => {
    const confirm = vi.mocked(confirmAction).mockReset().mockResolvedValue(true);
    api.fetchLinkOfficialClosing.mockResolvedValue({ all: false, ties: 0 });
    const { invalidate } = setup('KNOCKOUTS_ONLY');

    fireEvent.click(
      await screen.findByRole('button', { name: 'Pasar a Worlds de League of Legends' }),
    );

    await waitFor(() => expect(api.linkOfficialCompetition).toHaveBeenCalledWith(7, 19));
    expect(confirm).toHaveBeenCalled();
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith());
    expect(confirm.mock.calls[0][0].message).toBe(
      'Usará los cruces y resultados reales. No se puede deshacer.',
    );
  });

  it.each([
    [{ all: true, ties: 4 }, 'Se cierran ya las predicciones.'],
    [{ all: false, ties: 1 }, 'Se cierra ya 1 cruce.'],
    [{ all: false, ties: 2 }, 'Se cierran ya 2 cruces.'],
  ])('al pasar a una oficial empezada dice lo que se cierra: %o', async (closing, text) => {
    const confirm = vi.mocked(confirmAction).mockReset().mockResolvedValue(false);
    api.fetchLinkOfficialClosing.mockResolvedValue(closing);
    setup('KNOCKOUTS_ONLY');

    fireEvent.click(
      await screen.findByRole('button', { name: 'Pasar a Worlds de League of Legends' }),
    );

    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(confirm.mock.calls[0][0].message).toBe(
      `Usará los cruces y resultados reales. ${text} No se puede deshacer.`,
    );
    expect(api.linkOfficialCompetition).not.toHaveBeenCalled();
  });

  it('con solo un descanso siguen faltando los cruces', async () => {
    api.fetchCustomMatches.mockResolvedValue([
      match({ id: 1, round: 'bracket-1', away: '', away_team_id: null, date: null }),
    ]);
    api.fetchCustomLockState.mockResolvedValue({ ...LOCK_STATE, mode: 'PER_ROUND' });
    setup('KNOCKOUTS_ONLY');
    expect(await screen.findByText('Falta 1 paso')).toBeInTheDocument();
    expect(screen.queryByText('Lista para jugar')).toBeNull();
  });

  describe('fecha de los cruces', () => {
    const semis = [
      match({ id: 1, round: 'bracket-1', finished: true, winner: 'Leones' }),
      match({ id: 2, round: 'bracket-1', home: 'Osos', away: '', away_team_id: null, date: null }),
    ];
    const final = match({ id: 3, round: 'bracket-2', away: 'Osos', date: null });
    const pending = async (mode: string, matches: Match[], lockDate: string | null = null) => {
      api.fetchCustomMatches.mockResolvedValue(matches);
      api.fetchCustomLockState.mockResolvedValue({ ...LOCK_STATE, mode, lockDate });
      setup('KNOCKOUTS_ONLY');
      await screen.findByText('Crea los cruces de la primera ronda');
      await screen.findByRole('radio', { checked: true });
      return screen.queryAllByText(/^Pon fecha a /).map((item) => item.textContent);
    };

    it.each(['PER_ROUND', 'PER_MATCH'])(
      'con cierre %s la pide y lleva a Partidos',
      async (mode) => {
        expect(await pending(mode, [...semis, final])).toEqual(['Pon fecha a la final']);
        expect(screen.getByText('Falta 1 paso')).toBeInTheDocument();
        expect(screen.getByText('Leones – Osos')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Ir' }));
        expect(screen.getByRole('tab', { name: /Partidos/ })).toHaveAttribute(
          'aria-selected',
          'true',
        );
      },
    );

    it('con fecha fija, en el primer partido con fecha o ya con fecha no sale', async () => {
      const soon = '2099-01-01T18:00:00';
      expect(await pending('FIXED_DATE', [...semis, final], soon)).toEqual([]);
      cleanup();
      queryClient.clear();
      expect(await pending('FIRST_MATCH', [...semis, final], soon)).toEqual([]);
      cleanup();
      queryClient.clear();
      expect(await pending('PER_ROUND', [...semis, { ...final, date: soon }])).toEqual([]);
    });

    it('por rondas basta con la de un cruce; por partidos, no; en el primero, con una', async () => {
      const first = [
        match({ id: 1, round: 'bracket-1' }),
        match({ id: 2, round: 'bracket-1', home: 'Osos', away: 'Lobos', date: null }),
      ];
      expect(await pending('PER_ROUND', first)).toEqual([]);
      cleanup();
      queryClient.clear();
      expect(await pending('PER_MATCH', first)).toEqual(['Pon fecha a los cruces de semifinales']);
      cleanup();
      queryClient.clear();
      const none = first.map((item) => ({ ...item, date: null }));
      expect(await pending('FIRST_MATCH', [...none, final])).toEqual([
        'Pon fecha a los cruces de semifinales',
      ]);
      // Cuándo se cierra ya está elegido: solo falta la fecha.
      expect(screen.getByText('Falta 1 paso')).toBeInTheDocument();
    });
  });

  const done = (fields: Partial<Match> = {}) =>
    match({ finished: true, homeScore: 2, awayScore: 1, ...fields });

  it('si falla al releer, sigue el formulario con lo tecleado', async () => {
    api.fetchCustomMatches.mockResolvedValue([match({})]);
    setup();
    await openTab(/Resultados/);
    fireEvent.change(screen.getByLabelText('Goles de Leones'), { target: { value: '3' } });
    api.fetchCustomMatches.mockRejectedValue(new Error('Servidor ocupado'));
    api.fetchCustomTeams.mockRejectedValue(new Error('Servidor ocupado'));
    await act(() => queryClient.invalidateQueries());
    expect(screen.queryByText('No se pudo cargar la competición.')).toBeNull();
    expect(screen.getByLabelText('Goles de Leones')).toHaveValue(3);
  });

  it('si falla la primera carga, se reintenta desde el aviso', async () => {
    api.fetchCustomMatches.mockRejectedValue(new Error('Servidor ocupado'));
    setup();
    expect(await screen.findByText('No se pudo cargar la competición.')).toBeInTheDocument();
    api.fetchCustomMatches.mockResolvedValue([match({})]);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await openTab(/Resultados/);
    expect(screen.getByLabelText('Goles de Leones')).toBeInTheDocument();
  });

  it('la fila enseña el resultado de otro administrador, salvo si se está cambiando', async () => {
    api.fetchCustomMatches.mockResolvedValue([done()]);
    setup();
    await openTab(/Resultados/);
    expect(screen.getByLabelText('Goles de Leones')).toHaveValue(2);

    const reload = (homeScore: number) => {
      api.fetchCustomMatches.mockResolvedValue([done({ homeScore })]);
      return queryClient.invalidateQueries({ queryKey: ['customMatches', '7'] });
    };
    await act(() => reload(4));
    await waitFor(() => expect(screen.getByLabelText('Goles de Leones')).toHaveValue(4));

    // Una recarga que no trae cambios no toca lo escrito.
    fireEvent.change(screen.getByLabelText('Goles de Tigres'), { target: { value: '3' } });
    await act(() => reload(4));
    expect(screen.getByLabelText('Goles de Leones')).toHaveValue(4);
    expect(screen.getByLabelText('Goles de Tigres')).toHaveValue(3);
  });

  it('si otro administrador corrige el marcador a la vez, manda el suyo entero', async () => {
    api.fetchCustomMatches.mockResolvedValue([done({ homeScore: 2, awayScore: 2 })]);
    const { onClose } = setup();
    await openTab(/Resultados/);
    fireEvent.change(await screen.findByLabelText('Goles de Leones'), { target: { value: '5' } });

    api.fetchCustomMatches.mockResolvedValue([done({ homeScore: 0, awayScore: 1 })]);
    await act(() => queryClient.invalidateQueries({ queryKey: ['customMatches', '7'] }));
    await waitFor(() => expect(screen.getByLabelText('Goles de Leones')).toHaveValue(0));
    expect(screen.getByLabelText('Goles de Tigres')).toHaveValue(1);
    expect(screen.getByRole('button', { name: /^Guardar resultado de/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar gestión de la competición' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(confirmAction).not.toHaveBeenCalled();
  });

  it('si otro administrador cambia solo quién pasa, se ve el suyo', async () => {
    const tie = (winner: string) =>
      done({ round: 'bracket-1', groupName: null, homeScore: 1, awayScore: 1, winner });
    api.fetchCustomMatches.mockResolvedValue([tie('Leones')]);
    setup('KNOCKOUTS_ONLY');
    await openTab(/Resultados/);
    fireEvent.change(await screen.findByLabelText('Goles de Leones'), { target: { value: '3' } });

    api.fetchCustomMatches.mockResolvedValue([tie('Tigres')]);
    await act(() => queryClient.invalidateQueries({ queryKey: ['customMatches', '7'] }));
    await waitFor(() => expect(screen.getByLabelText('Goles de Leones')).toHaveValue(1));
    expect(getSelectMenu('Ganador del desempate')).toHaveTextContent('Tigres');
  });

  it('si otro administrador pone el resultado antes, manda el suyo y no se pregunta al cerrar', async () => {
    api.fetchCustomMatches.mockResolvedValue([match({ id: 10 }), match({ id: 11 })]);
    const { onClose } = setup();
    await openTab(/Resultados/);
    fireEvent.change((await screen.findAllByLabelText('Goles de Leones'))[0], {
      target: { value: '6' },
    });

    api.fetchCustomMatches.mockResolvedValue([done({ id: 10 }), match({ id: 11 })]);
    await act(() => queryClient.invalidateQueries({ queryKey: ['customMatches', '7'] }));
    fireEvent.click(screen.getByRole('button', { name: 'Con resultado' }));
    await waitFor(() => expect(screen.getByLabelText('Goles de Leones')).toHaveValue(2));
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar gestión de la competición' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(confirmAction).not.toHaveBeenCalled();
  });

  it('quita un resultado y, con predicciones hechas, lo confirma antes', async () => {
    api.fetchCustomMatches.mockResolvedValue([done(), match({ id: 11, home: 'Osos' })]);
    setup();
    await openTab(/Resultados/);
    fireEvent.click(screen.getByRole('button', { name: 'Todos' }));
    const name = 'Quitar resultado de Leones – Tigres';
    expect(screen.getAllByRole('button', { name: /^Quitar resultado/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name }));
    await waitFor(() => expect(api.clearCustomResult).toHaveBeenCalledWith(7, 10));

    cleanup();
    queryClient.clear();
    window.history.replaceState(null, '');
    api.fetchPredictions.mockResolvedValue([{ key: '1' }]);
    setup();
    await openTab(/Resultados/);
    fireEvent.click(screen.getByRole('button', { name: 'Todos' }));
    fireEvent.click(screen.getByRole('button', { name }));
    expect(await screen.findByText('¿Quitar el resultado y sus puntos?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'No' }));
    await waitFor(() => expect(screen.getByRole('button', { name })).toHaveFocus());
    expect(api.clearCustomResult).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name }));
    fireEvent.click(await screen.findByRole('button', { name: 'Sí' }));
    await waitFor(() => expect(api.clearCustomResult).toHaveBeenCalledTimes(2));
  });

  it('si quitar un resultado reabre predicciones, dice antes que uno se queda fuera', async () => {
    api.fetchCustomMatches.mockResolvedValue([done()]);
    api.fetchPredictions.mockResolvedValue([{ key: '1' }]);
    api.fetchMatchChangeEffect.mockResolvedValue({ closes: false, reopens: true });
    setup();
    await openTab(/Resultados/);
    fireEvent.click(await screen.findByRole('button', { name: /^Quitar resultado/ }));
    await waitFor(() =>
      expect(confirmAction).toHaveBeenCalledWith({
        title: '¿Quitar el resultado y sus puntos?',
        message: 'Se volverán a abrir predicciones, pero tú no podrás cambiar las tuyas.',
        confirmLabel: 'Quitar resultado',
      }),
    );
    expect(api.fetchMatchChangeEffect).toHaveBeenCalledWith(7, 10, { clearResult: true });
    expect(api.clearCustomResult).not.toHaveBeenCalled();

    vi.mocked(confirmAction).mockResolvedValue(true);
    fireEvent.click(screen.getByRole('button', { name: /^Quitar resultado/ }));
    await waitFor(() => expect(api.clearCustomResult).toHaveBeenCalledWith(7, 10));
  });

  it('con predicciones hechas no deja añadir ni quitar equipos', async () => {
    api.fetchPredictions.mockResolvedValue([{ key: '1' }]);
    setup();
    await openTab(/Equipos/);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Añadir equipo' })).toBeDisabled(),
    );
    expect(screen.getByRole('button', { name: 'Eliminar equipo Osos' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cambiar el escudo de Osos' })).toBeEnabled();
    expect(screen.getAllByText(/Con predicciones hechas/)).toHaveLength(1);

    cleanup();
    setup('MATCH_DAY');
    await openTab(/Equipos/);
    expect(screen.getByRole('button', { name: 'Añadir equipo' })).toBeEnabled();
    expect(await screen.findByText('Solo se quitan equipos sin partidos.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Eliminar equipo Osos' })).toBeEnabled();
  });

  it('llama a cada ronda por su nombre, también con parte de los partidos filtrados', async () => {
    const tie = (id: number, round: string, finished = false) =>
      match({ id, round, groupName: null, finished, homeScore: 1, awayScore: 0 });
    api.fetchCustomMatches.mockResolvedValue([
      ...[1, 2, 3, 4].map((id) => tie(id, 'bracket-1', true)),
      tie(5, 'bracket-2'),
      tie(6, 'bracket-3'),
    ]);
    setup('KNOCKOUTS_ONLY');
    await openTab(/Partidos/);
    const titles = () =>
      screen.getAllByRole('heading', { level: 3 }).map((title) => title.textContent);
    expect(titles()).toEqual(expect.arrayContaining(['Cuartos de final', 'Semifinales', 'Final']));
    await openTab(/Resultados/);
    expect(titles()).toEqual(expect.arrayContaining(['Semifinales', 'Final']));
    expect(titles()).not.toContain('Cuartos de final');
  });

  it('solo propone las competiciones oficiales que ya tienen cruces', async () => {
    const tennis = { formatType: 'TOURNAMENT', tennis: {} };
    const without = [
      { id: 18, name: 'MSI', externalId: 'lol.msi', formatType: 'TOURNAMENT' },
      { id: 20, name: 'ATP Finals', externalId: 'tennis.atp.605', ...tennis, groupStage: null },
    ];
    api.fetchCompetitions.mockResolvedValue(without);
    setup('KNOCKOUTS_ONLY');
    await screen.findByText('Qué falta configurar');
    await waitFor(() => expect(api.fetchCompetitions).toHaveBeenCalled());
    expect(screen.queryByText('Pasar a competición oficial')).not.toBeInTheDocument();
    cleanup();
    queryClient.clear();
    api.fetchCompetitions.mockResolvedValue([
      ...without,
      { id: 21, name: 'Wimbledon', externalId: 'tennis.atp.188', ...tennis, groupStage: false },
      {
        id: 19,
        name: 'Worlds',
        externalId: 'lol.worlds',
        formatType: 'TOURNAMENT',
        bracketClosesAt: { KNOCKOUTS_ONLY: '2026-11-07T00:00:00+01:00' },
      },
    ]);
    setup('KNOCKOUTS_ONLY');
    await screen.findByRole('button', { name: 'Pasar a Wimbledon' });
    expect(optionLabels(getSelectMenu('Competición'))).toEqual(['Wimbledon', 'Worlds']);
  });

  it('el equipo elegido que otro administrador borra vuelve a quedar por elegir', async () => {
    api.addCustomMatch.mockRejectedValue(new Error('El equipo no pertenece a esta competición'));
    setup('KNOCKOUTS_ONLY');
    await openTab(/Partidos/);
    chooseOption(getSelectMenu('Local'), '1');
    chooseOption(getSelectMenu('Visitante'), '3');
    api.fetchCustomTeams.mockResolvedValue(TEAMS.slice(0, 2));
    const add = screen.getByRole('button', { name: 'Añadir partido' });
    fireEvent.click(add);
    expect(
      await screen.findByRole('button', { name: 'Visitante: Elige equipo' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Local: Leones' })).toBeInTheDocument();
    expect(api.addCustomMatch).toHaveBeenCalledTimes(1);
  });

  it('por jornadas dice que cada fecha es una jornada y qué equipos se pueden quitar', async () => {
    api.fetchCustomLockState.mockResolvedValue({ ...LOCK_STATE, mode: 'PER_ROUND' });
    setup('MATCH_DAY');
    expect(
      await screen.findByText('Cada fecha es una jornada: cierra igual que por días.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Un equipo con partidos no se puede quitar.')).toBeInTheDocument();
  });

  it('el foco vuelve a la fila al guardar un resultado y a la siguiente al borrar', async () => {
    api.fetchCustomMatches.mockResolvedValue([match({}), match({ id: 11, home: 'Osos' })]);
    setup();
    await openTab(/Resultados/);
    fireEvent.change(screen.getByLabelText('Goles de Leones'), { target: { value: '2' } });
    fireEvent.change(
      screen.getByLabelText('Goles de Tigres', { selector: '#custom-admin-result-10-away' }),
      {
        target: { value: '1' },
      },
    );
    const button = screen.getByRole('button', { name: 'Guardar resultado de Leones – Tigres' });
    button.focus();
    api.fetchCustomMatches.mockResolvedValue([done(), match({ id: 11, home: 'Osos' })]);
    fireEvent.click(button);
    await waitFor(() => expect(document.activeElement!.tagName).toBe('LI'));
    expect(document.activeElement).toHaveTextContent('Osos');

    await openTab(/Partidos/);
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar el partido Leones – Tigres' }));
    api.fetchCustomMatches.mockResolvedValue([match({ id: 11, home: 'Osos' })]);
    fireEvent.click(screen.getByRole('button', { name: 'Sí' }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /^Eliminar el partido Leones/ })).toBeNull(),
    );
    await waitFor(() => expect(document.activeElement).toHaveTextContent('Osos'));
  });
});
