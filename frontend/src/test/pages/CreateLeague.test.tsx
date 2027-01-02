import { appState } from '../context/leagueDataMock';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CreateLeague from '../../pages/CreateLeague';
import {
  createGroup,
  fetchCompetitions,
  fetchMyGroups,
  uploadGroupImage,
} from '../../services/api';
import { emptyDraft } from '../../components/createLeague/draft/leagueDraft';
import { readStoredDraft, storeDraft } from '../../components/createLeague/draft/storage';
import { appStateWith, group } from '../context/fixtures';

vi.mock('../../context/leagueData', () => import('../context/leagueDataMock'));
vi.mock('../../services/api', async (original) => ({
  ...(await original<typeof import('../../services/api')>()),
  fetchCompetitions: vi.fn(),
  createGroup: vi.fn(),
  uploadGroupImage: vi.fn(),
  fetchMyGroups: vi.fn(),
}));

const changeGroup = vi.fn();

beforeEach(() => {
  appState.mockReturnValue(
    appStateWith({ isAuthenticated: true, userId: '1', userName: 'Ana', changeGroup }),
  );
  vi.mocked(fetchCompetitions).mockResolvedValue([
    { id: 1, name: 'LaLiga', externalId: 'esp.1', formatType: 'LEAGUE' },
    { id: 2, name: 'Champions', externalId: 'uefa.champions', formatType: 'TOURNAMENT' },
    {
      id: 3,
      name: 'Worlds',
      externalId: 'lol.worlds',
      formatType: 'TOURNAMENT',
      sport: 'LEAGUE_OF_LEGENDS',
    },
  ]);
});

afterEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

const renderAt = (path = '/crear-liga?paso=1') =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[path]}>
        <CreateLeague />
      </MemoryRouter>
    </QueryClientProvider>,
  );

const next = () => fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
/** Las reglas habituales no paran a nadie: se entra desde la barra de pasos o el resumen. */
const openRules = () => fireEvent.click(screen.getByRole('button', { name: /^Paso 4: Reglas/ }));

it('empieza eligiendo el tipo de liga y solo la porra sigue a los deportes', async () => {
  renderAt('/crear-liga');

  const kinds = screen.getByRole('list', { name: 'Tipo de liga' });
  expect(within(kinds).getByRole('link', { name: /Póker/ })).toHaveAttribute(
    'href',
    '/poker/nueva',
  );
  expect(within(kinds).getByRole('link', { name: /Juegos de mesa/ })).toHaveAttribute(
    'href',
    '/marcador/nuevo',
  );
  expect(screen.queryByRole('radio', { name: 'Fútbol' })).not.toBeInTheDocument();

  fireEvent.click(within(kinds).getByRole('button', { name: /Porra/ }));
  expect(await screen.findByRole('radio', { name: 'Fútbol' })).toBeInTheDocument();
  expect(screen.queryByRole('list', { name: 'Tipo de liga' })).not.toBeInTheDocument();
  // Desde el primer paso se vuelve a elegir el tipo.
  expect(screen.getByRole('link', { name: 'Atrás' })).toHaveAttribute('href', '/crear-liga');
});

it('crea una liga por jornadas paso a paso y deja el código para invitar', async () => {
  vi.mocked(createGroup).mockResolvedValue(
    group({
      id: 7,
      name: 'Amigos',
      joinCode: 'AMIGOS7',
      poolFormat: 'MATCH_DAY',
      entryFee: true,
    }),
  );
  renderAt();

  fireEvent.click(await screen.findByRole('radio', { name: 'Fútbol' }));
  next();
  // Solo las del deporte elegido.
  expect(screen.queryByRole('radio', { name: 'Worlds' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('radio', { name: 'LaLiga' }));
  next();

  expect(screen.getByRole('heading', { level: 2, name: 'Elige el modo de juego' })).toHaveFocus();
  // En una liga regular no hay cuadro que rellenar: ni se ofrece.
  expect(screen.queryByRole('radio', { name: 'Cuadro completo' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('radio', { name: 'Por jornadas' }));
  openRules();

  fireEvent.click(screen.getByRole('radio', { name: 'Por días' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Pago único' }));
  next();

  fireEvent.change(screen.getByLabelText('Nombre de la liga'), { target: { value: 'Amigos' } });
  next();

  expect(screen.getByText('LaLiga')).toBeInTheDocument();
  expect(screen.getByText('Por días')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Crear liga' }));

  expect(await screen.findByRole('heading', { name: 'Liga creada' })).toBeInTheDocument();
  // El foco se mueve justo después de pintar la pantalla.
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Liga creada' })).toHaveFocus());
  expect(screen.getByRole('link', { name: 'Poner el importe de la cuota' })).toHaveAttribute(
    'href',
    '/mis-ligas?administrar=7',
  );
  // Invitar abre la misma hoja que la portada de la liga, con su código.
  fireEvent.click(screen.getByRole('button', { name: 'Invitar' }));
  expect(
    await screen.findByRole('button', { name: 'Copiar el código AMIGOS7' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Hacer mis predicciones' })).toHaveAttribute(
    'href',
    '/jornadas',
  );
  const [request, key] = vi.mocked(createGroup).mock.calls[0];
  expect(request).toEqual({
    name: 'Amigos',
    competitionId: 1,
    poolFormat: 'MATCH_DAY',
    pichichi: false,
    entryFee: true,
    lockMode: 'PER_DAY',
    lockOffsetMinutes: 0,
  });
  expect(key).toEqual(expect.any(String));
  expect(changeGroup).toHaveBeenCalledWith('7');
  expect(uploadGroupImage).not.toHaveBeenCalled();
  // El borrador se borra al crear la liga.
  expect(localStorage.getItem('createLeagueDraft')).toBeNull();
});

const setName = (value: string) =>
  fireEvent.change(screen.getByLabelText('Nombre de la liga'), { target: { value } });

it('con la liga creada, «Atrás» vuelve a ella y luego a la pantalla de antes, y recargar la conserva', async () => {
  const league = group({ id: 7, name: 'Amigos', joinCode: 'AMIGOS7', poolFormat: 'MATCH_DAY' });
  vi.mocked(createGroup).mockResolvedValue(league);
  vi.mocked(fetchMyGroups).mockResolvedValue([league]);
  const app = () =>
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <BrowserRouter>
          <Routes>
            <Route path="/crear-liga" element={<CreateLeague />} />
            <Route path="/jornadas" element={<p>Jornadas</p>} />
            <Route path="*" element={<Link to="/crear-liga">Crear</Link>} />
          </Routes>
        </BrowserRouter>
      </QueryClientProvider>,
    );
  // La hoja «Invitar» de la prueba anterior aún puede estar quitando su entrada del historial.
  await waitFor(() => expect(window.history.state?.porrappDialog).toBeUndefined());
  window.history.replaceState(null, '', '/mis-ligas');
  const view = app();
  fireEvent.click(screen.getByRole('link', { name: 'Crear' }));
  fireEvent.click(screen.getByRole('button', { name: /Porra/ }));
  fireEvent.click(await screen.findByRole('radio', { name: 'Fútbol' }));
  next();
  fireEvent.click(screen.getByRole('radio', { name: 'LaLiga' }));
  next();
  next();
  setName('Amigos');
  next();
  fireEvent.click(screen.getByRole('button', { name: 'Crear liga' }));
  await waitFor(() => expect(window.location.search).toBe('?creada=7'));

  fireEvent.click(await screen.findByRole('link', { name: 'Hacer mis predicciones' }));
  expect(screen.getByText('Jornadas')).toBeInTheDocument();
  window.history.back();
  expect(await screen.findByRole('heading', { name: 'Liga creada' })).toBeInTheDocument();

  view.unmount();
  app();
  expect(await screen.findByRole('heading', { name: 'Liga creada' })).toBeInTheDocument();
  window.history.back();
  expect(await screen.findByRole('link', { name: 'Crear' })).toBeInTheDocument();
});

it('una liga creada que ya no existe lleva a Mis ligas', async () => {
  vi.mocked(fetchMyGroups).mockResolvedValue([]);
  renderAt('/crear-liga?creada=99');
  await waitFor(() => expect(screen.queryByText('Cargando la liga')).not.toBeInTheDocument());
  expect(screen.queryByRole('heading', { name: 'Liga creada' })).not.toBeInTheDocument();
});

it('la cuota por jornadas pide cuánto cuesta cada una y crea la liga con ella', async () => {
  vi.mocked(createGroup).mockResolvedValue(
    group({ id: 7, name: 'Amigos', entryFee: true, roundPayments: true }),
  );
  renderAt();
  fireEvent.click(await screen.findByRole('radio', { name: 'Fútbol' }));
  next();
  fireEvent.click(screen.getByRole('radio', { name: 'LaLiga' }));
  next();
  openRules();
  const howToPay = screen.getByRole('group', { name: 'Cómo se paga la cuota' });
  fireEvent.click(within(howToPay).getByRole('radio', { name: 'Por jornadas' }));
  const fee = screen.getByLabelText('Cuota por jornada, en euros');
  fireEvent.change(fee, { target: { value: '0' } });
  next();
  expect(screen.getByText(/Entre 0,01 € y 10.000 €/)).toBeInTheDocument();
  fireEvent.change(fee, { target: { value: '1,50' } });
  next();
  setName('Amigos');
  next();
  expect(screen.getByText(/^1,50?\s€ por jornada$/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Crear liga' }));
  await waitFor(() => expect(createGroup).toHaveBeenCalled());
  expect(vi.mocked(createGroup).mock.calls[0][0]).toMatchObject({
    entryFee: true,
    roundFeeCents: 150,
  });
});

it('un valor a medias que un interruptor oculta no impide seguir', async () => {
  renderAt();
  fireEvent.click(await screen.findByRole('radio', { name: 'Fútbol' }));
  next();
  fireEvent.click(screen.getByRole('radio', { name: 'LaLiga' }));
  next();
  openRules();
  fireEvent.click(screen.getByRole('radio', { name: 'Personalizar' }));
  fireEvent.change(screen.getByLabelText('Resultado exacto'), { target: { value: '' } });
  next();
  expect(screen.getByText(/hay valores no válidos/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole('checkbox', { name: 'Predecir el marcador' }));
  next();
  setName('Amigos');
  next();
  vi.mocked(createGroup).mockResolvedValue(group({ id: 7, name: 'Amigos' }));
  fireEvent.click(screen.getByRole('button', { name: 'Crear liga' }));
  await waitFor(() => expect(createGroup).toHaveBeenCalled());
  expect(vi.mocked(createGroup).mock.calls[0][0].scoring).toMatchObject({
    scorePrediction: 0,
    exactScorePoints: 5,
  });
});

it('un doble toque en «Siguiente» se queda en el resumen y no crea la liga', async () => {
  renderAt();
  fireEvent.click(await screen.findByRole('radio', { name: 'Fútbol' }));
  next();
  fireEvent.click(screen.getByRole('radio', { name: 'LaLiga' }));
  next();
  fireEvent.click(screen.getByRole('radio', { name: 'Por jornadas' }));
  next();
  fireEvent.change(screen.getByLabelText('Nombre de la liga'), { target: { value: 'Amigos' } });
  const button = screen.getByRole('button', { name: 'Siguiente' });
  for (let i = 0; i < 2; i++) {
    fireEvent.pointerDown(button);
    fireEvent.click(button, { detail: 1 });
  }
  expect(screen.getByRole('heading', { level: 2, name: 'Revisa y crea' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Crear liga' })).toBeEnabled();
  expect(createGroup).not.toHaveBeenCalled();
});

describe('crear con pocos toques', () => {
  /** Un toque de verdad (`detail` 1); las flechas del teclado mandan 0. */
  const tap = (name: string) => fireEvent.click(screen.getByRole('radio', { name }), { detail: 1 });

  it('tocar el deporte y la competición sigue solo, y al volver también vale tocar la marcada', async () => {
    renderAt();
    await screen.findByRole('radio', { name: 'Fútbol' });
    tap('Fútbol');
    const laLiga = await screen.findByRole('radio', { name: 'LaLiga' });
    // Un doble toque no elige en el paso siguiente.
    expect(laLiga.closest('.pointer-events-none')).not.toBeNull();
    await waitFor(() => expect(laLiga.closest('.pointer-events-none')).toBeNull());
    tap('LaLiga');
    const mode = await screen.findByRole('heading', { level: 2, name: 'Elige el modo de juego' });
    await waitFor(() => expect(mode).toHaveFocus());

    fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));
    expect(screen.getByRole('radio', { name: 'LaLiga' })).toBeChecked();
    tap('LaLiga');
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Elige el modo de juego' }),
    ).toBeInTheDocument();
  });

  it('el cierre que nadie ha elegido sigue al modo y no para en las reglas', async () => {
    renderAt();
    fireEvent.click(await screen.findByRole('radio', { name: 'Fútbol' }));
    next();
    fireEvent.click(screen.getByRole('radio', { name: 'Champions League' }));
    next();
    screen.getAllByRole('radio').forEach((mode) => {
      if ((mode as HTMLInputElement).name !== 'cl-format') return;
      fireEvent.click(mode);
      expect(screen.getByRole('button', { name: /^Paso 5/, hidden: true })).toBeInTheDocument();
      next();
      expect(screen.getByRole('heading', { level: 2, name: 'Ponle nombre' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));
    });
  });

  it('con el teclado solo elige', async () => {
    renderAt();
    fireEvent.click(await screen.findByRole('radio', { name: 'Fútbol' }));
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(screen.getByRole('heading', { level: 2, name: 'Elige deporte' })).toBeInTheDocument();
  });

  it('del modo se pasa al nombre, y «Cambiar» vuelve al resumen', async () => {
    renderAt();
    fireEvent.click(await screen.findByRole('radio', { name: 'Fútbol' }));
    next();
    fireEvent.click(screen.getByRole('radio', { name: 'LaLiga' }));
    next();
    next();
    fireEvent.change(screen.getByLabelText('Nombre de la liga'), { target: { value: 'Amigos' } });
    expect(
      screen.getByRole('button', { name: 'Paso 4: Reglas (las habituales)' }),
    ).toBeInTheDocument();
    // «Atrás» tampoco pasa por las reglas.
    fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));
    expect(
      screen.getByRole('heading', { level: 2, name: 'Elige el modo de juego' }),
    ).toBeInTheDocument();
    next();
    next();

    expect(screen.getByText('Por defecto, sin pichichi')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar cierre (paso Reglas)' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Por días' }));
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Revisa y crea' })).toBeInTheDocument();
    expect(screen.getByText('Por días')).toBeInTheDocument();
    // «Atrás» deshace el «Cambiar», también desde el primer paso.
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar deporte (paso Deporte)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Revisa y crea' })).toBeInTheDocument();
    // Si el cambio deja algo a medias, «Atrás» va al paso anterior.
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar deporte (paso Deporte)' }));
    fireEvent.click(screen.getByRole('radio', { name: 'League of Legends' }));
    next();
    fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Elige deporte' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Fútbol' }));
    next();
    fireEvent.click(screen.getByRole('radio', { name: 'LaLiga' }));
    next();
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Revisa y crea' })).toBeInTheDocument();
    expect(screen.getByText('Por días')).toBeInTheDocument();
    // Con las reglas tocadas ya no se saltan.
    fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));
    fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));
    expect(
      screen.getByRole('heading', { level: 2, name: 'Ajusta las reglas' }),
    ).toBeInTheDocument();
  });
});

it('en un deporte con una sola competición y sin propia, ya sale elegida', async () => {
  vi.mocked(fetchCompetitions).mockResolvedValue([
    { id: 1, name: 'LaLiga', externalId: 'esp.1', formatType: 'LEAGUE' },
    { id: 9, name: 'Mundial de F1', externalId: 'f1', formatType: 'RACE', sport: 'FORMULA_1' },
  ]);
  renderAt();
  fireEvent.click(await screen.findByRole('radio', { name: 'Fórmula 1' }));
  next();
  expect(await screen.findByRole('radio', { name: 'Mundial de F1' })).toBeChecked();
});

it('no avanza sin elegir deporte y lleva el foco al campo', async () => {
  renderAt();
  await screen.findByRole('radio', { name: 'Fútbol' });
  next();

  expect(screen.getByText('Elige un deporte.')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Elige deporte');
  await waitFor(() => expect(screen.getByRole('radio', { name: 'Fútbol' })).toHaveFocus());
});

it('recupera el borrador al recargar y no deja saltarse pasos pendientes', async () => {
  storeDraft({
    ...emptyDraft(),
    competitionId: 2,
    poolFormat: 'FULL_BRACKET',
    lockMode: 'PER_ROUND',
  });
  // Pide el resumen, pero falta el nombre: se queda en Identidad. El borrador es de antes del paso de
  // deporte: lo toma de su competición.
  renderAt('/crear-liga?paso=6');

  expect(
    await screen.findByRole('heading', { level: 2, name: 'Ponle nombre' }),
  ).toBeInTheDocument();
  expect(screen.getByLabelText(/^Paso 5: /)).toBeInTheDocument();
  openRules();
  expect(screen.getByRole('radio', { name: 'Por rondas' })).toBeChecked();
  // El pichichi se juega con los goleadores del Mundial: la Champions no lo ofrece.
  expect(screen.queryByRole('checkbox', { name: /pichichi/ })).not.toBeInTheDocument();
});

it('enseña el error del servidor y conserva el borrador para reintentar con la misma clave', async () => {
  vi.mocked(createGroup).mockRejectedValueOnce(
    new Error('Con ese margen el cierre ya habría pasado'),
  );
  storeDraft({
    ...emptyDraft(),
    sport: 'OTHER',
    custom: true,
    customName: 'Torneo',
    poolFormat: 'KNOCKOUTS_ONLY',
    lockMode: 'FIRST_MATCH',
    name: 'Barrio',
  });
  renderAt('/crear-liga?paso=6');

  fireEvent.click(await screen.findByRole('button', { name: 'Crear liga' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('ya habría pasado');
  fireEvent.click(screen.getByRole('button', { name: 'Crear liga' }));
  await waitFor(() => expect(createGroup).toHaveBeenCalledTimes(2));
  const keys = vi.mocked(createGroup).mock.calls.map(([, key]) => key);
  expect(keys[0]).toBe(keys[1]);
  expect(vi.mocked(createGroup).mock.calls[0][0]).toMatchObject({
    competitionId: null,
    customCompetitionName: 'Torneo',
  });
});

it('tras un corte, cambiar solo el nombre repite la clave; cambiar otra cosa crea otra liga', async () => {
  const draft = {
    ...emptyDraft(),
    sport: 'OTHER' as const,
    custom: true,
    customName: 'Torneo',
    poolFormat: 'KNOCKOUTS_ONLY' as const,
    lockMode: 'FIRST_MATCH' as const,
    name: 'Barrio',
  };
  const send = async (times: number) => {
    vi.mocked(createGroup).mockRejectedValueOnce(new Error('Sin conexión'));
    const view = renderAt('/crear-liga?paso=6');
    fireEvent.click(await screen.findByRole('button', { name: 'Crear liga' }));
    await waitFor(() => expect(createGroup).toHaveBeenCalledTimes(times));
    await screen.findByRole('alert');
    view.unmount();
  };
  storeDraft(draft);
  await send(1);
  storeDraft({ ...readStoredDraft(), name: 'Los del barrio' });
  await send(2);
  storeDraft({ ...readStoredDraft(), rules: 'Paga quien pierde' });
  await send(3);

  const keys = vi.mocked(createGroup).mock.calls.map(([, key]) => key);
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
});

it('una competición propia de LoL enseña sus reglas, no las series oficiales ni el 1X2', async () => {
  renderAt();

  fireEvent.click(await screen.findByRole('radio', { name: 'League of Legends' }));
  next();
  fireEvent.click(screen.getByRole('radio', { name: /Competición personalizada/ }));
  fireEvent.change(screen.getByLabelText('Nombre de la competición'), {
    target: { value: 'Liga del barrio' },
  });
  next();

  const matchday = screen.getByRole('radio', { name: /Por jornadas/ });
  expect(matchday).toHaveAccessibleDescription(
    'Predices quién gana cada partido, jornada a jornada.',
  );
  fireEvent.click(matchday);
  next();

  expect(screen.getByRole('heading', { level: 4, name: 'Cada partido' })).toBeInTheDocument();
  expect(screen.getByText('Ganador acertado')).toBeInTheDocument();
  expect(screen.queryByText(/serie|1X2|goles|NFL/i)).not.toBeInTheDocument();
});

it('una liga oficial de LoL sí explica sus series', async () => {
  vi.mocked(fetchCompetitions).mockResolvedValue([
    {
      id: 5,
      name: 'LEC',
      externalId: 'lol.lec',
      formatType: 'LEAGUE',
      sport: 'LEAGUE_OF_LEGENDS',
    },
  ]);
  renderAt();

  fireEvent.click(await screen.findByRole('radio', { name: 'League of Legends' }));
  next();
  fireEvent.click(screen.getByRole('radio', { name: 'LEC' }));
  next();
  fireEvent.click(screen.getByRole('radio', { name: /Por jornadas/ }));
  openRules();

  expect(screen.getByRole('heading', { level: 4, name: 'Cada serie' })).toBeInTheDocument();
  expect(screen.getByText('Resultado de la serie')).toBeInTheDocument();
});

it('el resumen de un superviviente de LoL no habla del empate', async () => {
  vi.mocked(fetchCompetitions).mockResolvedValue([
    {
      id: 5,
      name: 'LEC',
      externalId: 'lol.lec',
      formatType: 'LEAGUE',
      sport: 'LEAGUE_OF_LEGENDS',
    },
    { id: 1, name: 'LaLiga', externalId: 'esp.1', formatType: 'LEAGUE' },
  ]);
  storeDraft({ ...emptyDraft(), competitionId: 5, poolFormat: 'SURVIVOR', name: 'Vivos' });
  const { unmount } = renderAt('/crear-liga?paso=6');
  expect(
    await screen.findByText('1 punto por jornada superada, eliminado al primer fallo'),
  ).toBeInTheDocument();
  unmount();

  // En fútbol el empate sí cuenta.
  storeDraft({ ...emptyDraft(), competitionId: 1, poolFormat: 'SURVIVOR', name: 'Vivos' });
  renderAt('/crear-liga?paso=6');
  expect(
    await screen.findByText(
      '1 punto por jornada superada, eliminado al primer fallo, el empate elimina',
    ),
  ).toBeInTheDocument();
});
