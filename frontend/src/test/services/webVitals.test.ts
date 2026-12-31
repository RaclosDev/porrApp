import type { Mock } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const flags = vi.hoisted(() => ({ available: true, demo: false }));
const vitals = vi.hoisted(() => ({
  onLCP: vi.fn(),
  onCLS: vi.fn(),
  onINP: vi.fn(),
  onTTFB: vi.fn(),
}));

vi.mock('../../services/analytics', () => ({ isAnalyticsAvailable: () => flags.available }));
vi.mock('../../demo/mode', () => ({
  get DEMO() {
    return flags.demo;
  },
}));
vi.mock('web-vitals', () => vitals);

/** El módulo se importa en cada test: guarda qué métricas ya se enviaron. */
async function load() {
  vi.resetModules();
  return import('../../services/webVitals');
}

type Reported = { name: 'LCP' | 'CLS' | 'INP' | 'TTFB'; value: number; rating: Rating };
type Rating = 'good' | 'needs-improvement' | 'poor';
const lcp = (value: number, rating: Rating = 'good'): Reported => ({ name: 'LCP', value, rating });

describe('webVitals', () => {
  let track: Mock<(event: string, data?: Record<string, string | number>) => void>;

  beforeEach(() => {
    flags.available = true;
    flags.demo = false;
    track = vi.fn<(event: string, data?: Record<string, string | number>) => void>();
    window.umami = { track };
    Object.values(vitals).forEach((fn) => fn.mockReset());
  });

  afterEach(() => {
    delete window.umami;
    vi.useRealTimers();
    window.history.replaceState(null, '', '/');
  });

  describe('routeTemplate', () => {
    it('cuenta las rutas con parámetro por su plantilla, nunca por el valor', async () => {
      const { routeTemplate } = await load();
      expect(routeTemplate('/join/ABC123')).toBe('/join/:code');
      expect(routeTemplate('/t/9f8e7d')).toBe('/t/:publicId');
      expect(routeTemplate('/ver/s3cr3t-token')).toBe('/ver/:token');
      expect(routeTemplate('/torneos/42')).toBe('/torneos/:id');
      expect(routeTemplate('/marcador/unirse/XYZ789')).toBe('/marcador/unirse/:code');
      expect(routeTemplate('/marcador/77')).toBe('/marcador/:id');
    });

    it('deja tal cual las rutas fijas y prefiere la fija a la de parámetro', async () => {
      const { routeTemplate } = await load();
      expect(routeTemplate('/')).toBe('/');
      expect(routeTemplate('/porra-laliga')).toBe('/porra-laliga');
      expect(routeTemplate('/ranking')).toBe('/ranking');
      expect(routeTemplate('/torneos/nuevo')).toBe('/torneos/nuevo');
      expect(routeTemplate('/marcador/nuevo')).toBe('/marcador/nuevo');
      expect(routeTemplate('/join/ABC123/')).toBe('/join/:code');
    });

    it('una dirección desconocida o privada se cuenta como otra, sin repetirla', async () => {
      const { routeTemplate, OTHER_ROUTE } = await load();
      expect(routeTemplate('/algo/que/no/existe')).toBe(OTHER_ROUTE);
      expect(routeTemplate('/join/ABC/extra')).toBe(OTHER_ROUTE);
      expect(routeTemplate('/gestion-7k2q')).toBe(OTHER_ROUTE);
    });

    it('conoce todas las rutas declaradas en App.tsx', async () => {
      const { routeTemplate, PARAM_ROUTES } = await load();
      const app = readFileSync(resolve(__dirname, '../../App.tsx'), 'utf8');
      const declared = [...app.matchAll(/\bpath(?:=|: )["'](\/[^"']*)["']/g)].map(
        (match) => match[1],
      );
      expect(declared.length).toBeGreaterThan(20);
      for (const path of declared) {
        if (path === '/gestion-7k2q') continue;
        const sample = path.replace(/:\w+/g, 'VALOR');
        expect(routeTemplate(sample), `ruta ${path} sin plantilla en webVitals.ts`).toBe(path);
      }
      for (const pattern of PARAM_ROUTES) expect(declared).toContain(pattern);
    });
  });

  describe('reportWebVital', () => {
    it('envía a Umami el nombre, el valor redondeado, la valoración y la ruta', async () => {
      const { reportWebVital, WEB_VITAL_EVENT } = await load();

      expect(reportWebVital(lcp(2345.678, 'needs-improvement'), '/join/:code')).toBe(true);

      expect(track).toHaveBeenCalledTimes(1);
      expect(track).toHaveBeenCalledWith(WEB_VITAL_EVENT, {
        metrica: 'LCP',
        valor: 2346,
        valoracion: 'needs-improvement',
        ruta: '/join/:code',
      });
    });

    it('el CLS no tiene unidad: tres decimales', async () => {
      const { reportWebVital } = await load();
      reportWebVital({ name: 'CLS', value: 0.123456, rating: 'needs-improvement' }, '/');
      expect(track).toHaveBeenCalledWith(
        'metrica_web',
        expect.objectContaining({ metrica: 'CLS', valor: 0.123 }),
      );
    });

    it('solo manda cada métrica una vez, aunque la biblioteca vuelva a avisar', async () => {
      const { reportWebVital } = await load();
      expect(reportWebVital(lcp(1000), '/')).toBe(true);
      expect(reportWebVital(lcp(1200), '/')).toBe(false);
      reportWebVital({ name: 'INP', value: 80, rating: 'good' }, '/');
      expect(track).toHaveBeenCalledTimes(2);
    });

    it('no manda nada fuera del dominio público o con la analítica apagada', async () => {
      flags.available = false;
      const { reportWebVital } = await load();
      expect(reportWebVital(lcp(1000), '/')).toBe(false);
      expect(track).not.toHaveBeenCalled();
    });

    it('no manda nada en la demo', async () => {
      flags.demo = true;
      const { reportWebVital } = await load();
      expect(reportWebVital(lcp(1000), '/')).toBe(false);
      expect(track).not.toHaveBeenCalled();
    });

    it('no manda nada si el script de Umami no está cargado, y puede enviar más tarde', async () => {
      delete window.umami;
      const { reportWebVital } = await load();
      expect(reportWebVital(lcp(1000), '/')).toBe(false);

      window.umami = { track };
      expect(reportWebVital(lcp(1000), '/')).toBe(true);
    });

    it('un fallo de Umami no rompe la app', async () => {
      track.mockImplementation(() => {
        throw new Error('umami');
      });
      const { reportWebVital } = await load();
      expect(() => reportWebVital(lcp(1000), '/')).not.toThrow();
    });
  });

  describe('initWebVitals', () => {
    /** Deja pasar el tiempo de espera y la carga diferida de la biblioteca. */
    async function settle() {
      await vi.advanceTimersByTimeAsync(6000);
    }

    it('descarga la biblioteca tras la carga y manda cada métrica con la ruta de entrada', async () => {
      vi.useFakeTimers();
      window.history.replaceState(null, '', '/ver/token-secreto?x=1#abc');
      const { initWebVitals } = await load();

      initWebVitals();
      expect(vitals.onLCP).not.toHaveBeenCalled();
      await settle();

      for (const fn of [vitals.onLCP, vitals.onCLS, vitals.onINP, vitals.onTTFB]) {
        expect(fn).toHaveBeenCalledTimes(1);
      }
      const report = vitals.onLCP.mock.calls[0][0] as (metric: Reported) => void;
      report(lcp(1800));
      report(lcp(1900));

      expect(track).toHaveBeenCalledTimes(1);
      expect(track).toHaveBeenCalledWith('metrica_web', {
        metrica: 'LCP',
        valor: 1800,
        valoracion: 'good',
        ruta: '/ver/:token',
      });
      expect(JSON.stringify(track.mock.calls)).not.toMatch(/token-secreto|x=1|abc/);
    });

    it('no descarga la biblioteca fuera del dominio público', async () => {
      vi.useFakeTimers();
      flags.available = false;
      const { initWebVitals } = await load();

      initWebVitals();
      await settle();

      expect(vitals.onLCP).not.toHaveBeenCalled();
    });

    it('no descarga la biblioteca en la demo', async () => {
      vi.useFakeTimers();
      flags.demo = true;
      const { initWebVitals } = await load();

      initWebVitals();
      await settle();

      expect(vitals.onLCP).not.toHaveBeenCalled();
    });
  });
});
