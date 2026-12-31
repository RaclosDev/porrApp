import { useCallback, useEffect, useRef, useState } from 'react';

const SONG = '/sounds/resumen/cancion.mp3';
const VOLUME = 0.6;

/**
 * La canción del resumen, en bucle. `start` y `toggle` se llaman dentro de un toque: el iPhone solo
 * deja sonar si `play()` se ejecuta ahí mismo, sin esperas de por medio.
 */
export function useRecapMusic() {
  const [playing, setPlaying] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  /** Debe sonar, aunque ahora esté en pausa por tener la pestaña oculta. */
  const wanted = useRef(false);
  /** La ha quitado a mano: `start` ya no la enciende en esta visita. */
  const muted = useRef(false);

  const set = useCallback((on: boolean) => {
    wanted.current = on;
    setPlaying(on);
  }, []);

  /** Si la para o la reanuda el sistema (auriculares, una llamada), el botón lo refleja. */
  const sync = useCallback(() => {
    if (audio.current && !document.hidden) set(!audio.current.paused);
  }, [set]);

  const play = useCallback(() => {
    let song = audio.current;
    if (!song) {
      song = new Audio();
      // Antes que `src`, para que no se descargue hasta que se pida.
      song.preload = 'none';
      song.src = SONG;
      song.loop = true;
      song.volume = VOLUME;
      song.addEventListener('play', sync);
      song.addEventListener('pause', sync);
      audio.current = song;
    }
    set(true);
    song.play().catch((error: unknown) => {
      // AbortError: se ha pausado antes de arrancar, y quien la pausa ya deja el estado puesto.
      if (error instanceof DOMException && error.name === 'AbortError') return;
      if (audio.current !== song) return;
      set(false);
      song.pause();
    });
  }, [set, sync]);

  const start = useCallback(() => {
    if (!muted.current && !wanted.current) play();
  }, [play]);

  const toggle = useCallback(() => {
    muted.current = wanted.current;
    if (!wanted.current) {
      play();
      return;
    }
    set(false);
    audio.current?.pause();
  }, [play, set]);

  useEffect(() => {
    const onVisibility = () => {
      if (!wanted.current) return;
      if (document.hidden) audio.current?.pause();
      else play();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      const song = audio.current;
      audio.current = null;
      wanted.current = false;
      if (!song) return;
      song.removeEventListener('play', sync);
      song.removeEventListener('pause', sync);
      song.pause();
      // Sin `src` el navegador suelta el archivo y corta la descarga.
      song.removeAttribute('src');
      song.load();
    };
  }, [play, sync]);

  return { playing, toggle, start };
}
