/**
 * Presupuestos de peso del build (gzip), que comprueba `scripts/check-bundle-budget.mjs` tras
 * `npm run build`. Si el build se pasa de alguno, la CI falla.
 *
 * Qué mide cada uno:
 *  - initialJs:  el JavaScript que descarga cualquier página al abrirse: el trozo de entrada y todo lo
 *                que `dist/index.html` precarga, más sus imports estáticos (los `import()` no cuentan).
 *  - initialCss: las hojas de estilo enlazadas desde `dist/index.html` (bloquean el primer pintado).
 *  - totalAssets: todo `dist/assets/` (carga inicial + trozos de cada pantalla + imágenes emitidas).
 *
 * Medida real de `origin/main` el 2026-12-15 (commit a43a5e24, gzip nivel 9) y presupuesto con ≈5 % de margen:
 *
 *                      medido       presupuesto
 *   initialJs          230,6 KB     242 KB      (27 archivos)
 *   initialCss          58,6 KB     59 KB       (1 archivo)
 *   totalAssets        709,1 KB     745 KB      (136 archivos)
 *
 * 2026-12-19: totalAssets sube a 934 KB (medido 889,3 KB, 141 archivos). Entra el crupier en 3D de la
 * mesa de póker: three.js y la escena pesan 164,6 KB y van en un trozo aparte que solo se pide con
 * `import()` al abrir esa tarjeta, así que la carga inicial no cambia.
 *
 * 2026-12-23: totalAssets sube a 1010 KB (medido 982,1 KB, 165 archivos). Las tres imágenes fijas del
 * crupier (70 KB en total) sustituyen al dibujado; cada tarjeta baja solo la de su postura.
 *
 * 2026-12-28: initialJs sube a 246 KB (medido 242,0 KB, 38 archivos). Con la pantalla /activar-avisos, que
 * se carga aparte, el empaquetador separa dos trozos compartidos más; main ya estaba al 99,8 %.
 *
 * 2026-12-29: totalAssets sube a 1060 KB (medido 1009,8 KB, 189 archivos) e initialJs a 250 KB (medido
 * 245,4 KB, 39 archivos). No entra nada grande: es la suma de los arreglos del 23 al 29 de diciembre, que
 * agotaron el margen.
 *
 * 2026-12-30: totalAssets sube a 1300 KB (medido 1238,2 KB, 191 archivos). Entran las letras Anton e Inter,
 * que antes se pedían a Google Fonts; `latin-ext` solo se descarga si aparece un nombre que lo necesita.
 *
 * El margen deja pasar los cambios pequeños y obliga a decidir los grandes. No se mide tiempo
 * (Lighthouse, etc.): en los runners compartidos de la CI varía demasiado y daría falsos fallos.
 *
 * Cómo subir un presupuesto A PROPÓSITO:
 *  1. Comprueba que el aumento es deseado (una dependencia nueva, una pantalla que entra en la
 *     carga inicial). Si se puede cargar con `import()` o con `React.lazy`, mejor hacerlo así.
 *  2. Ejecuta `npm run build && npm run check:bundle-budget`: la tabla de salida da la medida actual.
 *  3. Pon aquí el valor medido más un ≈5 % de margen, actualiza la fecha y las medidas de arriba,
 *     y explica en el mensaje del commit y en el PR por qué sube y cuánto.
 *  4. Para bajarlos tras una mejora, haz lo mismo: el presupuesto debe seguir a la medida real, o el
 *     margen se come la mejora.
 *
 * Los valores van en bytes gzip; `kb()` solo ayuda a escribirlos (1 KB = 1000 B, como Vite).
 */
const kb = (n) => Math.round(n * 1000);

export const budgets = {
  initialJs: { label: 'JavaScript inicial', maxBytes: kb(250) },
  initialCss: { label: 'CSS inicial', maxBytes: kb(59) },
  totalAssets: { label: 'Total de assets/', maxBytes: kb(1300) },
};
