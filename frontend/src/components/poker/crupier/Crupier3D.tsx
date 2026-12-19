import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { CrupierCue } from './Crupier';
import type { CrupierAction } from './crupierEngine';
import './crupier.css';

type Clip =
  'Deal' | 'Wink' | 'Cheer' | 'Bell' | 'Gun' | 'Out' | 'Watch' | 'Coffee' | 'Till' | 'Wake';

/** Cada acción del crupier dibujado y su gesto en 3D; los avisos del torneo tienen el suyo, con su objeto. */
const CLIP: Record<CrupierAction, Clip> = {
  barajar: 'Deal',
  repartir: 'Deal',
  ficha: 'Deal',
  saludar: 'Wink',
  guino: 'Wink',
  aviso: 'Watch',
  pausa: 'Coffee',
  gracias: 'Cheer',
  campana: 'Bell',
  revolver: 'Gun',
  caja: 'Till',
  despertar: 'Wake',
  eliminado: 'Out',
};
/** Segundo de cada gesto en el que suena el primer golpe del aviso, como en el crupier dibujado. */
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
  /** Postura de fondo: despierto, dormido en los descansos o sujetando un cartel. */
  mode: (base: 'Idle' | 'Sleep' | 'Hold') => void;
  /** Coloca al crupier en una caja del lienzo, en fracciones de su ancho y su alto. */
  fit: (box: { x: number; y: number; w: number; h: number }) => void;
  /** Saca el lienzo de su caja sin soltar la escena, y lo vuelve a poner en otra. */
  detach: () => void;
  attach: (host: HTMLElement) => void;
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

/** Escenas ya montadas que nadie está usando, una por tipo: al volver a la mesa se reutilizan al instante. */
const idle = new Map<boolean, { handle: Handle; timer: number }>();

function takeIdle(fill: boolean): Handle | null {
  const kept = idle.get(fill);
  if (!kept) return null;
  window.clearTimeout(kept.timer);
  idle.delete(fill);
  return kept.handle;
}

function keepIdle(fill: boolean, handle: Handle) {
  handle.detach();
  const old = takeIdle(fill);
  old?.dispose();
  const timer = window.setTimeout(() => {
    if (idle.get(fill)?.handle !== handle) return;
    idle.delete(fill);
    handle.dispose();
  }, KEEP_MS);
  idle.set(fill, { handle, timer });
}

/** Adelanta la descarga de three.js y del modelo al entrar en la liga de póker, antes de llegar a la mesa. */
export function warmCrupier3d() {
  if (!crupier3dEnabled()) return;
  void loadScene().catch(() => undefined);
  void loadModel().catch(() => undefined);
}

let webgl: boolean | undefined;
/**
 * ¿Puede este navegador pintar la escena con soltura? Se mira una sola vez. Sin WebGL2, o con un
 * WebGL emulado por programa (sin tarjeta gráfica), se queda el crupier dibujado: la escena iría a tirones.
 */
function canRender3d(): boolean {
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
  return webgl;
}

/** El crupier 3D va de serie donde el navegador puede pintarlo; `?crupier3d=0` vuelve al dibujado y `?crupier3d=1` lo repone. */
export function crupier3dEnabled(): boolean {
  try {
    const asked = new URLSearchParams(window.location.search).get('crupier3d');
    if (asked === '0') localStorage.setItem('crupier3d', '0');
    if (asked === '1') localStorage.removeItem('crupier3d');
    return localStorage.getItem('crupier3d') !== '0' && canRender3d();
  } catch {
    return false;
  }
}

/**
 * El crupier en 3D. three.js y el modelo se cargan aparte, solo aquí; mientras llegan, o si el navegador no puede
 * pintarlo, se ve `fallback` (el crupier dibujado).
 */
export function Crupier3D({
  cue = null,
  auto = true,
  className,
  fallback = null,
  fill = false,
  asleep = false,
  holding = false,
  onFail,
}: {
  cue?: CrupierCue | null;
  auto?: boolean;
  className?: string;
  fallback?: ReactNode;
  /** Escena entera (mesa, fichas, cartas y silla) llenando a quien lo contiene, en vez del crupier solo en su caja. */
  fill?: boolean;
  asleep?: boolean;
  holding?: boolean;
  onFail?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const handle = useRef<Handle | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const onFailRef = useRef(onFail);
  useEffect(() => {
    onFailRef.current = onFail;
  });

  useEffect(() => {
    const node = box.current;
    if (!node) return;
    let gone = false;
    let mounted: Handle | null = takeIdle(fill);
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
            // En su caja, la mesa la pinta la tarjeta de canto: van solo el crupier y su silla, cortados a ras de mesa.
            ...(fill
              ? { target: [0, 2.08, 0], dist: 12, flatTable: true, halo: false }
              : { hide: /^(table|chips|card)/, target: [0, 2.12, 0], dist: 8.5 }),
          }),
        )
        .then((next: Handle | null) => {
          if (!next) return;
          if (gone) {
            // Se fue de la pantalla mientras cargaba: la escena queda lista para la próxima vez.
            keepIdle(fill, next);
            return;
          }
          mounted = next;
          handle.current = next;
          setStatus('ready');
        })
        .catch(() => {
          if (gone) return;
          setStatus('failed');
          onFailRef.current?.();
        });
    }
    return () => {
      gone = true;
      handle.current = null;
      if (mounted) keepIdle(fill, mounted);
    };
  }, [fill]);

  // La escena llena el escenario, pero el crupier va justo en el hueco que la tarjeta le reserva.
  useEffect(() => {
    const node = box.current;
    const stage = node?.closest('.poker-empty-stage');
    const space = stage?.querySelector('.poker-empty-3dspace');
    if (status !== 'ready' || !fill || !node || !stage || !space) return;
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
    return () => observer.disconnect();
  }, [status, fill]);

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
    handle.current?.mode(asleep ? 'Sleep' : holding ? 'Hold' : 'Idle');
  }, [status, asleep, holding]);

  useEffect(() => {
    if (status !== 'ready' || !auto || asleep || holding) return;
    let turn = 0;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      handle.current?.play(RANDOM[turn++ % RANDOM.length] ?? 'Wink');
    }, 7000);
    return () => window.clearInterval(timer);
  }, [status, auto, asleep, holding]);

  if (status === 'failed') return <>{fallback}</>;
  return (
    <div
      className={[fill ? 'crupier-3d-fill' : 'crupier crupier-bare crupier-3d', className]
        .filter(Boolean)
        .join(' ')}
      aria-hidden="true"
    >
      <div ref={box} className="crupier-3d-stage" />
      {status === 'loading' && <div className="crupier-3d-wait">{fallback}</div>}
    </div>
  );
}
