/**
 * Medidas de carga de visitas reales: LCP, CLS, INP y TTFB (Core Web Vitals) de cada visita, enviadas
 * a Umami como un evento más (`metrica_web`).
 *
 * Privacidad: sigue exactamente las mismas reglas que el resto de eventos de Umami (`trackEvent`):
 * solo en el dominio público, nunca en la demo, y solo si el script de Umami está cargado. No va a
 * Google Analytics ni a ningún dominio nuevo. El evento lleva el nombre de la métrica, su valor, su
 * valoración y la plantilla de la ruta (`/join/:code`, nunca el código). Ni identificadores, ni
 * consulta, ni fragmento, ni datos de la cuenta.
 *
 * La biblioteca `web-vitals` se carga con `import()` cuando la página ya ha cargado y el navegador
 * está libre, para que no entre en el JavaScript inicial ni compita con el primer pintado. Los
 * observadores de rendimiento guardan lo ocurrido antes (`buffered`), así que no se pierde nada.
 */
import { matchPath } from 'react-router-dom';
import type { Metric } from 'web-vitals';
import { DEMO } from '../demo/mode';
import { APP_PATHS, INDEXABLE_PATHS } from '../seo/pages';
import { isAnalyticsAvailable } from './analytics';

/** Nombre del evento en Umami. */
export const WEB_VITAL_EVENT = 'metrica_web';

/** Rutas con parte variable (un código, un identificador, un token): se cuentan por su plantilla. */
export const PARAM_ROUTES = [
  '/join/:code',
  '/t/:publicId',
  '/torneos/:id',
  '/ver/:token',
  '/resumen/:token',
  '/marcador/unirse/:code',
  '/marcador/:id',
] as const;

/** La ruta del panel de administración no se publica: cuenta como «otra». */
const PRIVATE_PATHS = new Set(['/gestion-7k2q']);

const STATIC_PATHS = new Set(
  [...INDEXABLE_PATHS, ...APP_PATHS].filter((path) => !PRIVATE_PATHS.has(path)),
);

/** Lo que se envía cuando la dirección no es ninguna ruta declarada (la app la redirige a `/`). */
export const OTHER_ROUTE = '/*';

/**
 * La plantilla de la ruta declarada a la que corresponde una dirección. Solo salen rutas de la app:
 * una dirección desconocida se cuenta como `/*`, así que nada de lo que escriba el visitante llega al
 * evento. Las rutas fijas van antes que las de parámetros (`/marcador/nuevo` frente a `/marcador/:id`).
 */
export function routeTemplate(pathname: string): string {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (STATIC_PATHS.has(path)) return path;
  return (
    PARAM_ROUTES.find((pattern) => matchPath({ path: pattern, end: true }, path)) ?? OTHER_ROUTE
  );
}

const sent = new Set<Metric['name']>();

/** El valor que se envía: milisegundos enteros; el CLS no tiene unidad y va con tres decimales. */
function roundValue(name: Metric['name'], value: number): number {
  return name === 'CLS' ? Math.round(value * 1000) / 1000 : Math.round(value);
}

/**
 * Envía una métrica a Umami, una sola vez por métrica y visita (la biblioteca puede volver a avisar
 * al ocultar y mostrar la pestaña o al volver con atrás/adelante). Devuelve si se envió.
 */
export function reportWebVital(
  metric: { name: Metric['name']; value: number; rating: Metric['rating'] },
  route: string,
): boolean {
  if (sent.has(metric.name)) return false;
  if (DEMO || !isAnalyticsAvailable() || !window.umami) return false;
  sent.add(metric.name);
  try {
    window.umami.track(WEB_VITAL_EVENT, {
      metrica: metric.name,
      valor: roundValue(metric.name, metric.value),
      valoracion: metric.rating,
      ruta: route,
    });
  } catch {
    // La analítica nunca debe romper la app.
  }
  return true;
}

/** Empieza a medir esta visita. No hace nada (ni descarga la biblioteca) donde no se enviaría. */
export function initWebVitals(): void {
  if (DEMO || !isAnalyticsAvailable()) return;
  // La ruta de entrada, antes de que la app redirija: las métricas son de la carga de la página.
  const route = routeTemplate(window.location.pathname);

  const start = () => {
    import('web-vitals')
      .then(({ onCLS, onINP, onLCP, onTTFB }) => {
        const report = (metric: Metric) => reportWebVital(metric, route);
        onTTFB(report);
        onLCP(report);
        onCLS(report);
        onINP(report);
      })
      .catch(() => {
        // Sin la biblioteca (sin conexión, versión nueva desplegada) simplemente no se mide.
      });
  };
  const whenIdle = () => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(start, { timeout: 5000 });
    else setTimeout(start, 2000);
  };

  if (document.readyState === 'complete') whenIdle();
  else window.addEventListener('load', whenIdle, { once: true });
}
