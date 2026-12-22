import { act, fireEvent, render } from '@testing-library/react';
import { useEffect } from 'react';
import { MemoryRouter, useNavigate, type NavigateFunction } from 'react-router-dom';
import PwaUpdater from '../../components/PwaUpdater';

let navigate: NavigateFunction;
function Screen() {
  const go = useNavigate();
  useEffect(() => {
    navigate = go;
  }, [go]);
  return <input aria-label="nombre" />;
}

const reload = vi.fn();
let workers: EventTarget & { controller: object | null; register: ReturnType<typeof vi.fn> };
const original = window.location;

function setup(controller: object | null) {
  workers = Object.assign(new EventTarget(), {
    controller,
    register: vi.fn().mockResolvedValue({}),
    getRegistration: vi.fn().mockResolvedValue(undefined),
  });
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: workers });
  return render(
    <MemoryRouter>
      <PwaUpdater />
      <Screen />
    </MemoryRouter>,
  );
}
const newWorker = () => act(() => void workers.dispatchEvent(new Event('controllerchange')));
const setVisibility = (value: string) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value });
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
};

beforeEach(() => {
  reload.mockClear();
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...original, reload },
  });
});
afterEach(() => {
  setVisibility('visible');
  Object.defineProperty(window, 'location', { configurable: true, value: original });
  Reflect.deleteProperty(navigator, 'serviceWorker');
  vi.useRealTimers();
});

describe('PwaUpdater', () => {
  it('no recarga la primera visita cuando el worker termina de instalarse', () => {
    vi.useFakeTimers();
    setup(null);
    // Se instala con la página ya cargada, para no quitarle red.
    expect(workers.register).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(3000));
    newWorker();
    act(() => void navigate('/otra'));
    setVisibility('hidden');
    expect(workers.register).toHaveBeenCalledWith('/sw.js', { scope: '/' });
    expect(reload).not.toHaveBeenCalled();
  });

  it('en las visitas siguientes busca la versión nueva al momento', () => {
    setup({});
    expect(workers.register).toHaveBeenCalledWith('/sw.js', { scope: '/' });
  });

  it('con una versión nueva espera al cambio de pantalla y recarga una sola vez', () => {
    setup({});
    newWorker();
    expect(reload).not.toHaveBeenCalled();
    act(() => void navigate('/otra'));
    act(() => void navigate('/otra-mas'));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('no borra lo escrito al salir a mirar otra app; renueva al cambiar de pantalla', () => {
    const { getByLabelText } = setup({});
    fireEvent.input(getByLabelText('nombre'), { target: { value: 'Ana' } });
    newWorker();
    setVisibility('hidden');
    expect(reload).not.toHaveBeenCalled();
    setVisibility('visible');
    act(() => void navigate('/otra'));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('sin nada a medias renueva al pasar a segundo plano', () => {
    setup({});
    newWorker();
    setVisibility('hidden');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('renueva una pantalla quieta que nadie toca', () => {
    vi.useFakeTimers();
    setup({});
    newWorker();
    act(() => void vi.advanceTimersByTime(5 * 60 * 1000));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
