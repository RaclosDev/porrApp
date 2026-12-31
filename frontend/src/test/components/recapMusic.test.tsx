import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import RecapMusicButton from '../../components/recap/RecapMusicButton';
import { useRecapMusic } from '../../components/recap/useRecapMusic';

const songs: FakeAudio[] = [];
let failure: Error | null = null;

class FakeAudio extends EventTarget {
  preload = 'auto';
  src = '';
  loop = false;
  volume = 1;
  paused = true;
  constructor() {
    super();
    songs.push(this);
  }
  play = vi.fn(() => {
    if (failure) return Promise.reject(failure);
    this.paused = false;
    this.dispatchEvent(new Event('play'));
    return Promise.resolve();
  });
  pause = vi.fn(() => {
    if (this.paused) return;
    this.paused = true;
    this.dispatchEvent(new Event('pause'));
  });
  removeAttribute = vi.fn();
  load = vi.fn();
}

function Demo() {
  const { playing, toggle, start } = useRecapMusic();
  return (
    <>
      <button type="button" onClick={start}>
        Siguiente
      </button>
      <RecapMusicButton playing={playing} onToggle={toggle} />
    </>
  );
}

const next = () => fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
const music = () => screen.getByRole('button', { name: /la música$/ });
const isOn = () => music().getAttribute('aria-pressed') === 'true';
const setHidden = (hidden: boolean) => {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
};

describe('la música del resumen', () => {
  beforeEach(() => {
    songs.length = 0;
    failure = null;
    vi.stubGlobal('Audio', FakeAudio);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('no pide nada hasta el primer toque, y entonces suena en bucle sin duplicarse', () => {
    render(<Demo />);
    expect(songs).toHaveLength(0);
    expect(music()).toHaveAccessibleName('Poner la música');
    next();
    // Sin esperas: `play()` ya se ha llamado dentro del propio toque.
    expect(songs[0].play).toHaveBeenCalledTimes(1);
    expect(songs[0]).toMatchObject({
      src: '/sounds/resumen/cancion.mp3',
      preload: 'none',
      loop: true,
      volume: 0.6,
    });
    expect(isOn()).toBe(true);
    expect(music()).toHaveAccessibleName('Quitar la música');
    next();
    expect(songs).toHaveLength(1);
    expect(songs[0].play).toHaveBeenCalledTimes(1);
  });

  it('si la quita, seguir pasando tarjetas no la enciende; el botón sí', () => {
    render(<Demo />);
    next();
    fireEvent.click(music());
    expect(songs[0].paused).toBe(true);
    next();
    expect(songs[0].paused).toBe(true);
    expect(isOn()).toBe(false);
    fireEvent.click(music());
    expect(songs[0].paused).toBe(false);
    expect(isOn()).toBe(true);
  });

  it('si no puede sonar, el botón queda apagado y el siguiente toque lo reintenta', async () => {
    failure = new DOMException('no', 'NotAllowedError');
    render(<Demo />);
    next();
    await act(async () => {});
    expect(isOn()).toBe(false);
    failure = null;
    next();
    await act(async () => {});
    expect(isOn()).toBe(true);
  });

  it('se pausa al ocultar la pestaña y vuelve solo si estaba sonando', () => {
    render(<Demo />);
    next();
    setHidden(true);
    expect(songs[0].paused).toBe(true);
    setHidden(false);
    expect(songs[0].paused).toBe(false);
    expect(isOn()).toBe(true);
    fireEvent.click(music());
    setHidden(true);
    setHidden(false);
    expect(songs[0].paused).toBe(true);
  });

  it('si la para el sistema, el botón lo refleja', () => {
    render(<Demo />);
    next();
    act(() => songs[0].pause());
    expect(isOn()).toBe(false);
  });

  it('al salir se para, suelta el archivo y no vuelve', () => {
    const { unmount } = render(<Demo />);
    next();
    unmount();
    expect(songs[0].paused).toBe(true);
    expect(songs[0].removeAttribute).toHaveBeenCalledWith('src');
    expect(songs[0].load).toHaveBeenCalled();
    setHidden(true);
    setHidden(false);
    expect(songs[0].play).toHaveBeenCalledTimes(1);
  });
});
