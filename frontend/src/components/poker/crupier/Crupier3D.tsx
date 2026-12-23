import { useEffect, useRef, useState } from 'react';
import type { CrupierAction, CrupierCue } from './crupierCue';
import { warmCrupierStill } from './CrupierStill';
import './crupier.css';

type Clip =
  'Deal' | 'Wink' | 'Cheer' | 'Bell' | 'Gun' | 'Out' | 'Watch' | 'Coffee' | 'Till' | 'Wake';

/** El gesto de cada aviso del torneo, con su objeto. */
const CLIP: Record<CrupierAction, Clip> = {
  aviso: 'Watch',
  pausa: 'Coffee',
  gracias: 'Cheer',
  campana: 'Bell',
  revolver: 'Gun',
  caja: 'Till',
  despertar: 'Wake',
  eliminado: 'Out',
};
/** Segundo de cada gesto en el que suena el primer golpe del aviso. */
const AUDIO_AT: Partial<Record<Clip, number>> = {
  Bell: 0.8,
  Gun: 0.7,
  Out: 0.6,
  Watch: 0.75,
  Coffee: 0.8,
  Till: 0.8,
};
const RANDOM: Clip[] = ['Deal', 'Wink', 'Deal'];

interface Handle {
  play: (clip: Clip) => void;
  /** Postura de fondo: despierto, dormido en los descansos o sujetando un cartel; con `now`, sin transición. */
  mode: (base: 'Idle' | 'Sleep' | 'Hold', now?: boolean) => void;
  /** Coloca al crupier en una caja del lienzo, en fracciones de su ancho y su alto. */
  fit: (box: { x: number; y: number; w: number; h: number }) => void;
  /** Saca el lienzo de su caja sin soltar la escena, y lo vuelve a poner en otra. */
  detach: () => void;
  attach: (host: HTMLElement) => void;
  /** Deja de pintar (o vuelve a hacerlo) sin soltar nada. */
  pause: (on: boolean) => void;
  dispose: () => void;
}

const MODEL_URL = '/poker/crupier.glb';
/** Cuánto se guarda una escena sin usar antes de soltar su memoria gráfica. */
const KEEP_MS = 3 * 60_000;

let scenePromise: Promise<typeof import('./crupier3dScene')> | undefined;
let modelPromise: Promise<ArrayBuffer> | undefined;
const loadScene = () => (scenePromise ??= import('./crupier3dScene'));
/** El modelo se baja una sola vez por sesión; si falla, el siguiente intento vuelve a pedirlo. */
const loadModel = () =>
  (modelPromise ??= fetch(MODEL_URL)
    .then((response) => {
      if (!response.ok) throw new Error(`crupier.glb: ${response.status}`);
      return response.arrayBuffer();
    })
    .catch((error: unknown) => {
      modelPromise = undefined;
      throw error;
    }));

/** La escena ya montada que nadie está usando: al volver a la mesa se reutiliza al instante. */
let idle: { handle: Handle; timer: number } | undefined;

function takeIdle(): Handle | null {
  if (!idle) return null;
  window.clearTimeout(idle.timer);
  const { handle } = idle;
  idle = undefined;
  return handle;
}

function keepIdle(handle: Handle) {
  handle.detach();
  takeIdle()?.dispose();
  const timer = window.setTimeout(() => {
    if (idle?.handle !== handle) return;
    idle = undefined;
    handle.dispose();
  }, KEEP_MS);
  idle = { handle, timer };
}

/** Adelanta la descarga de three.js y del modelo al entrar en la liga de póker, antes de llegar a la mesa. */
export function warmCrupier3d() {
  warmCrupierStill();
  if (!canRender3d()) return;
  void loadScene().catch(() => undefined);
  void loadModel().catch(() => undefined);
}

let webgl: boolean | undefined;
/**
 * ¿Puede este navegador pintar la escena con soltura? Se mira una sola vez. Sin WebGL2, o con un
 * WebGL emulado por programa (sin tarjeta gráfica), se queda la imagen fija: la escena iría a tirones. También si se ha
 * pedido menos movimiento.
 */
export function canRender3d(): boolean {
  if (webgl === undefined) {
    try {
      const gl =
        typeof WebGL2RenderingContext === 'undefined'
          ? null
          : document.createElement('canvas').getContext('webgl2');
      const info = gl?.getExtension('WEBGL_debug_renderer_info');
      const renderer = String(
        gl?.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '',
      );
      webgl = gl !== null && !/swiftshader|llvmpipe|software|basic render/i.test(renderer);
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      webgl = false;
    }
  }
  return webgl && !window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
}

/**
 * La escena del crupier en 3D (él, su silla, la mesa, las fichas y las cartas) llenando a quien la contiene. three.js
 * y el modelo se cargan aparte, solo aquí. Avisa con `onLive` cuando ya está pintada en su sitio; si no llega a
 * pintarse, no avisa ni pinta nada.
 */
export function Crupier3D({
  cue = null,
  asleep = false,
  holding = false,
  paused = false,
  onLive,
}: {
  cue?: CrupierCue | null;
  asleep?: boolean;
  holding?: boolean;
  /** Otra vista tapa la escena: no se pinta. */
  paused?: boolean;
  onLive?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const handle = useRef<Handle | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const posed = useRef(false);
  const [onScreen, setOnScreen] = useState(true);
  const onLiveRef = useRef(onLive);
  useEffect(() => {
    onLiveRef.current = onLive;
  });

  useEffect(() => {
    const node = box.current;
    if (!node) return;
    let gone = false;
    let mounted: Handle | null = takeIdle();
    if (mounted) {
      mounted.attach(node);
      handle.current = mounted;
      setStatus('ready');
    } else {
      setStatus('loading');
      loadScene()
        .then((scene) =>
          scene.mountCrupier3D(node, {
            url: MODEL_URL,
            data: loadModel,
            scene: true,
            target: [0, 2.08, 0],
            dist: 12,
            flatTable: true,
            halo: false,
          }),
        )
        .then((next: Handle | null) => {
          if (!next) return;
          if (gone) {
            // Se fue de la pantalla mientras cargaba: la escena queda lista para la próxima vez.
            keepIdle(next);
            return;
          }
          mounted = next;
          handle.current = next;
          setStatus('ready');
        })
        .catch(() => {
          if (!gone) setStatus('failed');
        });
    }
    return () => {
      gone = true;
      handle.current = null;
      if (mounted) keepIdle(mounted);
    };
  }, []);

  // La escena llena el escenario, pero el crupier va justo en el hueco que la tarjeta le reserva.
  useEffect(() => {
    const node = box.current;
    const stage = node?.closest('.poker-empty-stage');
    const space = stage?.querySelector('.poker-empty-3dspace');
    if (status !== 'ready' || !node || !stage || !space) return;
    const place = () => {
      const all = node.getBoundingClientRect();
      const slot = space.getBoundingClientRect();
      if (!all.width || !all.height || !slot.height) return;
      handle.current?.fit({
        x: (slot.left - all.left) / all.width,
        y: (slot.top - all.top) / all.height,
        w: slot.width / all.width,
        h: slot.height / all.height,
      });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(stage);
    observer.observe(space);
    // La imagen fija se quita con la escena ya pintada en su sitio: dos fotogramas después de colocarla.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => onLiveRef.current?.());
    });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [status]);

  // Con la tarjeta fuera de pantalla o tapada no se pinta: ahorra batería y no cambia nada de lo que se ve.
  useEffect(() => {
    const node = box.current;
    if (status !== 'ready' || !node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) setOnScreen(entry.isIntersecting);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [status]);

  useEffect(() => {
    if (status === 'ready') handle.current?.pause(paused || !onScreen);
  }, [status, paused, onScreen]);

  const cueId = cue?.id;
  const cueAction = cue?.action;
  const cueDelay = cue?.audioDelay;
  useEffect(() => {
    if (status !== 'ready' || cueId === undefined || !cueAction) return;
    const clip = CLIP[cueAction];
    // El sonido arranca `audioDelay` después: el gesto espera lo justo para que su golpe caiga con él.
    const wait = cueDelay === undefined ? 0 : Math.max(0, cueDelay - (AUDIO_AT[clip] ?? 0));
    const timer = window.setTimeout(() => handle.current?.play(clip), wait * 1000);
    return () => window.clearTimeout(timer);
  }, [status, cueId, cueAction, cueDelay]);

  useEffect(() => {
    if (status !== 'ready') return;
    // La primera vez entra ya en su postura, que es la de la imagen fija a la que sustituye.
    handle.current?.mode(asleep ? 'Sleep' : holding ? 'Hold' : 'Idle', !posed.current);
    posed.current = true;
  }, [status, asleep, holding]);

  useEffect(() => {
    if (status !== 'ready' || asleep || holding) return;
    let turn = 0;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      handle.current?.play(RANDOM[turn++ % RANDOM.length] ?? 'Wink');
    }, 7000);
    return () => window.clearInterval(timer);
  }, [status, asleep, holding]);

  if (status === 'failed') return null;
  return (
    <div className="crupier-3d-fill" aria-hidden="true">
      <div ref={box} className="crupier-3d-stage" />
    </div>
  );
}
