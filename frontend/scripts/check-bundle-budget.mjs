/**
 * Comprueba el peso del build (gzip) contra `scripts/bundle-budget.config.mjs`.
 * Se ejecuta tras `npm run build` (`npm run check:bundle-budget`) y sale con código 1 si algo se pasa.
 *
 * El JavaScript y el CSS iniciales salen de `dist/index.html`, no de los nombres de los archivos: el
 * script de entrada, los `modulepreload` y las hojas enlazadas, más los imports estáticos de cada
 * trozo (`import x from "./a.js"`, `export … from "./a.js"`, `import "./a.js"`). Los `import()` son
 * carga diferida y no cuentan.
 *
 * Uso: node scripts/check-bundle-budget.mjs [carpeta-del-build]   (por defecto `dist`)
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, resolve, posix, relative } from 'node:path';
import { budgets } from './bundle-budget.config.mjs';

const root = resolve(process.argv[2] ?? 'dist');
const assetsDir = join(root, 'assets');
const htmlPath = join(root, 'index.html');

if (!existsSync(htmlPath) || !existsSync(assetsDir)) {
  console.error(`No hay build en ${root}: ejecuta "npm run build" antes.`);
  process.exit(1);
}

const gzipCache = new Map();
/** Bytes gzip (nivel 9, como el informe de Vite) de un archivo del build, por ruta absoluta. */
function gzipSize(file) {
  if (!gzipCache.has(file)) gzipCache.set(file, gzipSync(readFileSync(file), { level: 9 }).length);
  return gzipCache.get(file);
}

/** Todos los archivos de una carpeta, de forma recursiva. */
function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

/** `/assets/x.js` (URL del HTML) → ruta absoluta dentro del build. */
const fromUrl = (url) => join(root, url.replace(/^\//, ''));

const html = readFileSync(htmlPath, 'utf8');
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}=["']([^"']+)["']`))?.[1];
const tags = (name) => html.match(new RegExp(`<${name}\\b[^>]*>`, 'g')) ?? [];

const entryScripts = tags('script')
  .filter((tag) => attr(tag, 'type') === 'module' && attr(tag, 'src'))
  .map((tag) => attr(tag, 'src'));
const preloads = tags('link')
  .filter((tag) => attr(tag, 'rel') === 'modulepreload')
  .map((tag) => attr(tag, 'href'));
const stylesheets = tags('link')
  .filter((tag) => attr(tag, 'rel') === 'stylesheet' && attr(tag, 'href')?.startsWith('/assets/'))
  .map((tag) => attr(tag, 'href'));

if (entryScripts.length === 0) {
  console.error(
    'No se encontró el script de entrada en dist/index.html: el formato del build cambió.',
  );
  process.exit(1);
}

// Imports estáticos de un trozo. En el código minificado van como `from"./x.js"` o `import"./x.js"`;
// `import("./x.js")` (dinámico) lleva paréntesis y no coincide.
const STATIC_IMPORT = /(?:\bfrom|\bimport)\s*["'](\.{1,2}\/[^"']+\.js)["']/g;

const initialJs = new Set();
function addWithStaticImports(file) {
  if (initialJs.has(file)) return;
  if (!existsSync(file)) {
    console.error(`dist/index.html enlaza ${relative(root, file)}, que no existe en el build.`);
    process.exit(1);
  }
  initialJs.add(file);
  const code = readFileSync(file, 'utf8');
  for (const match of code.matchAll(STATIC_IMPORT)) {
    addWithStaticImports(resolve(file, '..', match[1]));
  }
}
[...entryScripts, ...preloads].forEach((url) => addWithStaticImports(fromUrl(url)));

const initialCss = new Set(stylesheets.map(fromUrl));
const allAssets = walk(assetsDir);

const groups = {
  initialJs: [...initialJs],
  initialCss: [...initialCss],
  totalAssets: allAssets,
};

const fmt = (bytes) => `${(bytes / 1000).toFixed(1)} KB`;
const name = (file) => posix.join('assets', relative(assetsDir, file).split('\\').join('/'));

const failures = [];
const rows = [];
for (const [key, files] of Object.entries(groups)) {
  const budget = budgets[key];
  const sizes = files.map((file) => ({ file, bytes: gzipSize(file) }));
  const total = sizes.reduce((sum, item) => sum + item.bytes, 0);
  const margin = budget.maxBytes - total;
  rows.push({ label: budget.label, total, max: budget.maxBytes, files: sizes.length });
  if (margin < 0) failures.push({ key, budget, total, sizes });
}

console.log('Peso del build (gzip) frente a su presupuesto:');
for (const row of rows) {
  const pct = ((row.total / row.max) * 100).toFixed(1);
  console.log(
    `  ${row.label.padEnd(20)} ${fmt(row.total).padStart(10)} de ${fmt(row.max).padStart(9)}` +
      `  (${pct} %, ${row.files} archivos)`,
  );
}

if (failures.length > 0) {
  console.error('\nPresupuesto superado:');
  for (const { budget, total, sizes } of failures) {
    const over = total - budget.maxBytes;
    console.error(
      `\n  ${budget.label}: ${fmt(total)} gzip, presupuesto ${fmt(budget.maxBytes)} ` +
        `(+${fmt(over)}, +${((over / budget.maxBytes) * 100).toFixed(1)} %).`,
    );
    console.error('  Los archivos que más pesan:');
    sizes
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, 5)
      .forEach((item) => console.error(`    ${fmt(item.bytes).padStart(10)}  ${name(item.file)}`));
  }
  console.error(
    '\nSi el aumento es intencionado, sube el presupuesto en scripts/bundle-budget.config.mjs ' +
      '(las instrucciones están en ese archivo). Si no, carga lo nuevo con import() o quita lo que sobre.',
  );
  process.exit(1);
}
