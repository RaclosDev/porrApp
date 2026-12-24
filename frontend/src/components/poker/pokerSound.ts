/** Avisos del reloj de póker: archivos MP3 y, si faltan o no cargan, sonidos de Web Audio. */
export type PokerSoundKind = 'level' | 'warning' | 'break' | 'rebuy' | 'addOn' | 'out';

/** Efectos grabados, servidos desde `public/sounds/poker`; el resto de avisos se sintetizan. */
interface SoundFile {
  src: string;
  /** Duración máxima de cada golpe. */
  seconds: number;
  /** Segundos en los que arranca cada golpe: la bala suena dos veces, pam, pam. */
  hits?: number[];
  /** Segundo del archivo donde empieza el golpe que se usa. */
  from?: number;
}

const POKER_SOUND_FILES: Partial<Record<PokerSoundKind, SoundFile>> = {
  rebuy: { src: '/sounds/poker/rebuy.mp3', seconds: 3, hits: [0, 0.45] },
  addOn: { src: '/sounds/poker/addon.mp3', seconds: 4 },
  // De la campana de boxeo solo se usa el último golpe, el más limpio: ding, ding, ding.
  level: { src: '/sounds/poker/level.mp3', seconds: 2.5, hits: [0, 0.5, 1], from: 0.5 },
};

/** Tiempo que la música se queda baja para que se oiga cada aviso. */
const DUCK_MS: Record<PokerSoundKind, number> = {
  level: 4000,
  break: 3500,
  warning: 1500,
  rebuy: 2500,
  addOn: 6000,
  out: 3500,
};

/** Volumen de la música mientras suena un aviso, sobre el que tenía: casi en silencio. */
export const POKER_DUCK_LEVEL = 0.15;

/**
 * El aviso suena siempre este rato después de aparecer: le da tiempo a la música a bajar
 * y al crupier de la TV a prepararse para que su gesto caiga con el golpe.
 */
export const POKER_DUCK_FADE_MS = 1000;

/** Segundos, desde que arranca el sonido, en que cae cada golpe. */
const POKER_SOUND_HITS: Record<PokerSoundKind, number[]> = {
  level: POKER_SOUND_FILES.level?.hits ?? [0],
  rebuy: POKER_SOUND_FILES.rebuy?.hits ?? [0],
  // El ¡ching! de la caja registradora llega un poco después del arranque del archivo.
  addOn: [0.37],
  break: [0, 0.45, 0.9],
  warning: [0, 0.25],
  // Trombón triste: wah, wah, wah, waaah.
  out: [0, 0.45, 0.9, 1.35],
};

type DuckListener = (ms: number) => void;
const duckListeners = new Set<DuckListener>();

/** El reproductor de música se apunta aquí para bajar el volumen mientras suena un aviso. */
export function onPokerDuck(listener: DuckListener) {
  duckListeners.add(listener);
  return () => {
    duckListeners.delete(listener);
  };
}

const STORAGE_KEY = 'porrapp.poker.sound';

let context: AudioContext | null = null;
let output: AudioNode | null = null;

/** Los efectos suenan más fuerte que la música; un compresor evita que saturen los altavoces. */
function speakers(ctx: AudioContext): AudioNode {
  if (output) return output;
  if (typeof ctx.createDynamicsCompressor !== 'function') return ctx.destination;
  const boost = ctx.createGain();
  boost.gain.value = 1.8;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -6;
  limiter.ratio.value = 12;
  boost.connect(limiter).connect(ctx.destination);
  output = boost;
  return output;
}

function audioContext(): AudioContext | null {
  if (context) return context;
  const Ctor =
    typeof window === 'undefined'
      ? undefined
      : (window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
  if (!Ctor) return null;
  context = new Ctor();
  return context;
}

/** Los navegadores solo permiten sonar tras un gesto del usuario: se llama desde un clic o toque. */
export function unlockAudio() {
  const ctx = audioContext();
  // El iPhone lo deja «interrupted» tras una llamada o al bloquearse, no «suspended».
  if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
  if (ctx && typeof fetch !== 'undefined') {
    Object.values(POKER_SOUND_FILES).forEach((file) => void loadBuffer(ctx, file.src));
  }
}

/** Apagado mientras no se active a mano: en la mesa casi todos miran el torneo desde su móvil. */
export function soundEnabled() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'on';
  } catch {
    return false;
  }
}

export function storeSoundEnabled(enabled: boolean) {
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off');
  } catch {
    // Sin almacenamiento: la preferencia vale solo para esta visita.
  }
}

/** Campana: parciales inarmónicos con caída exponencial, más graves cuanto más largos. */
function bell(ctx: AudioContext, start: number, frequency: number, seconds: number, gain: number) {
  const partials: [number, number][] = [
    [1, 1],
    [2.76, 0.5],
    [5.4, 0.25],
    [8.93, 0.12],
  ];
  const master = ctx.createGain();
  master.gain.value = gain;
  master.connect(speakers(ctx));
  for (const [ratio, level] of partials) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = frequency * ratio;
    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(level, start + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, start + seconds / (1 + ratio * 0.15));
    osc.connect(env).connect(master);
    osc.start(start);
    osc.stop(start + seconds);
  }
}

function beep(ctx: AudioContext, start: number, frequency: number) {
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = frequency;
  env.gain.setValueAtTime(0.0001, start);
  env.gain.exponentialRampToValueAtTime(0.25, start + 0.01);
  env.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
  osc.connect(env).connect(speakers(ctx));
  osc.start(start);
  osc.stop(start + 0.2);
}

/** Disparo del oeste: golpe de ruido filtrado con un eco corto. */
function shot(ctx: AudioContext, start: number) {
  const seconds = 0.45;
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.06));
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(3200, start);
  filter.frequency.exponentialRampToValueAtTime(400, start + seconds);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.9, start);
  env.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
  source.connect(filter).connect(env).connect(speakers(ctx));
  source.start(start);
  // Golpe grave que da cuerpo al disparo.
  const thump = ctx.createOscillator();
  const thumpEnv = ctx.createGain();
  thump.frequency.setValueAtTime(140, start);
  thump.frequency.exponentialRampToValueAtTime(45, start + 0.15);
  thumpEnv.gain.setValueAtTime(0.6, start);
  thumpEnv.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
  thump.connect(thumpEnv).connect(speakers(ctx));
  thump.start(start);
  thump.stop(start + 0.2);
}

/** Nota de trombón con sordina: diente de sierra filtrado que abre y cierra; la última, con vibrato. */
function trombone(
  ctx: AudioContext,
  start: number,
  frequency: number,
  seconds: number,
  wobble: boolean,
) {
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(frequency * 1.03, start);
  osc.frequency.exponentialRampToValueAtTime(frequency, start + 0.08);
  if (wobble) {
    const lfo = ctx.createOscillator();
    const depth = ctx.createGain();
    lfo.frequency.value = 5.5;
    depth.gain.setValueAtTime(0, start);
    depth.gain.linearRampToValueAtTime(frequency * 0.03, start + 0.4);
    lfo.connect(depth).connect(osc.frequency);
    lfo.start(start);
    lfo.stop(start + seconds);
  }
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 6;
  filter.frequency.setValueAtTime(400, start);
  filter.frequency.linearRampToValueAtTime(1500, start + 0.12);
  filter.frequency.linearRampToValueAtTime(600, start + seconds);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, start);
  env.gain.exponentialRampToValueAtTime(0.3, start + 0.04);
  env.gain.setValueAtTime(0.3, start + seconds * 0.7);
  env.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
  osc.connect(filter).connect(env).connect(speakers(ctx));
  osc.start(start);
  osc.stop(start + seconds + 0.05);
}

/** Monedas cayendo: tintineos agudos que se aceleran, como una caja registradora. */
function coins(ctx: AudioContext, start: number) {
  for (let i = 0; i < 9; i++) {
    const offset = i * 0.11 - i * i * 0.004;
    bell(ctx, start + offset, 1800 + ((i * 337) % 900), 0.5, 0.12);
  }
  bell(ctx, start + 0.85, 1046, 1.6, 0.25);
}

const buffers = new Map<string, Promise<AudioBuffer | null>>();

/** Descarga y decodifica un efecto una sola vez; `null` si no se puede, y a la próxima se reintenta. */
function loadBuffer(ctx: AudioContext, src: string) {
  let buffer = buffers.get(src);
  if (!buffer) {
    buffer = fetch(src)
      .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(src))))
      .then((data) => ctx.decodeAudioData(data))
      .catch(() => {
        buffers.delete(src);
        return null;
      });
    buffers.set(src, buffer);
  }
  return buffer;
}

export function playPokerSound(kind: PokerSoundKind) {
  const ctx = audioContext();
  if (!ctx || ctx.state !== 'running') return;
  // El aviso arranca cuando ya ha bajado la música, y el crupier cuenta con ese margen.
  const lead = POKER_DUCK_FADE_MS;
  const duck = (ms: number) => duckListeners.forEach((listener) => listener(lead + ms));
  const file = POKER_SOUND_FILES[kind];
  if (!file || typeof fetch === 'undefined') {
    duck(DUCK_MS[kind]);
    synth(ctx, kind, lead);
    return;
  }
  void loadBuffer(ctx, file.src).then((buffer) => {
    if (!buffer) {
      duck(DUCK_MS[kind]);
      synth(ctx, kind, lead);
      return;
    }
    const hits = file.hits ?? [0];
    const from = file.from ?? 0;
    const length = Math.min(buffer.duration - from, file.seconds);
    duck((Math.max(...hits) + length) * 1000);
    const start = ctx.currentTime + 0.02 + lead / 1000;
    hits.forEach((offset) => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(speakers(ctx));
      source.start(start + offset, from, length);
    });
  });
}

function synth(ctx: AudioContext, kind: PokerSoundKind, lead: number) {
  const t = ctx.currentTime + 0.02 + lead / 1000;
  if (kind === 'rebuy') {
    // Pam, pam, pam: una bala más en la mesa.
    [0, 0.32, 0.64].forEach((offset) => shot(ctx, t + offset));
  } else if (kind === 'addOn') {
    coins(ctx, t);
  } else if (kind === 'out') {
    // Alguien se queda sin fichas: trombón triste que baja nota a nota y se arrastra al final.
    POKER_SOUND_HITS.out.forEach((offset, i) =>
      trombone(ctx, t + offset, [311, 294, 277, 262][i], i === 3 ? 1.4 : 0.4, i === 3),
    );
  } else if (kind === 'level') {
    // Dos golpes de campana: suben las ciegas.
    bell(ctx, t, 520, 2.4, 0.35);
    bell(ctx, t + 0.9, 520, 2.8, 0.35);
  } else if (kind === 'break') {
    // Carillón descendente, más suave: descanso.
    POKER_SOUND_HITS.break.forEach((offset, i) =>
      bell(ctx, t + offset, [784, 659, 523][i], 1.8, 0.22),
    );
  } else {
    beep(ctx, t, 880);
    beep(ctx, t + 0.25, 880);
  }
}
