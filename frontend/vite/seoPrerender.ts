import { fileURLToPath } from 'url';
import { runnerImport, type Plugin, type Rolldown } from 'vite';
import {
  AFFILIATION_NOTICE,
  CONTENT_PAGES,
  HOME_FAQ,
  HOME_META,
  INDEXABLE_PATHS,
  LANDING_COPY,
  ROUTE_META,
  SITE_ORIGIN,
  type ContentPage,
  type FaqEntry,
  type PageMeta,
  type PageScreens,
} from '../src/seo/pages.ts';

/**
 * Prerender de las páginas públicas en la build. Una SPA sirve el mismo HTML vacío en todas las
 * rutas, así que un buscador sin JavaScript (y las previsualizaciones al compartir) no ve nada.
 * Este plugin escribe un HTML por página pública con su título, descripción, canonical, Open
 * Graph y el texto de la página dentro de #root, y genera el sitemap. React sustituye ese
 * contenido al montar; mientras tanto lo tapa la pantalla de arranque, así que no se ve doble.
 * El texto sale de src/seo/pages.ts, el mismo que pinta la app.
 */

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const replaceOrFail = (html: string, pattern: RegExp, replacement: string, what: string) => {
  if (!pattern.test(html)) {
    throw new Error(`seoPrerender: index.html no tiene ${what}`);
  }
  return html.replace(pattern, replacement);
};

const setMeta = (html: string, attribute: 'name' | 'property', key: string, value: string) =>
  replaceOrFail(
    html,
    new RegExp(`(<meta\\s+${attribute}="${key}"\\s+content=")[^"]*(")`),
    `$1${escapeHtml(value)}$2`,
    `<meta ${attribute}="${key}">`,
  );

const withHead = (html: string, meta: PageMeta, url: string | null, extraHead = '') => {
  let out = replaceOrFail(
    html,
    /<title>[^<]*<\/title>/,
    `<title>${escapeHtml(meta.title)}</title>`,
    '<title>',
  );
  out = setMeta(out, 'name', 'description', meta.description);
  out = setMeta(out, 'property', 'og:title', meta.title);
  out = setMeta(out, 'property', 'og:description', meta.description);
  out = setMeta(out, 'name', 'twitter:title', meta.title);
  out = setMeta(out, 'name', 'twitter:description', meta.description);
  if (url) {
    out = setMeta(out, 'property', 'og:url', url);
    extraHead = `    <link rel="canonical" href="${url}" />\n${extraHead}`;
  }
  return extraHead
    ? out.replace(
        '</head>',
        `
${extraHead}  </head>`,
      )
    : out;
};

const withRoot = (html: string, content: string) =>
  replaceOrFail(
    html,
    /<div id="root"><\/div>/,
    `<div id="root">${content}</div>`,
    '<div id="root"></div>',
  );

/**
 * La primera pantalla de la portada (cabecera y hero) renderizada con React desde los mismos
 * componentes que la app (src/seo/landingShell.tsx). Va fuera de #root: el script de index.html
 * la enseña solo en `/`, en el móvil y sin sesión, y la app la quita al montar la portada
 * (src/services/splash.ts), así que su captura y su texto se pintan sin esperar al JS.
 */
const landingShell = async () => {
  const { module } = await runnerImport<{ renderLandingShell: () => string }>(
    fileURLToPath(new URL('../src/seo/landingShell.tsx', import.meta.url)),
    {
      configFile: false,
      logLevel: 'error',
      oxc: { jsx: { runtime: 'automatic' } },
      resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    },
  );
  return `<div id="landing-prerender">${module.renderLandingShell()}</div>`;
};

/** El texto de las páginas legales, con el mismo componente que la app (src/seo/legalMarkup.tsx). */
const legalMarkup = async () => {
  const { module } = await runnerImport<{ renderLegal: (kind: 'privacy' | 'legal') => string }>(
    fileURLToPath(new URL('../src/seo/legalMarkup.tsx', import.meta.url)),
    {
      configFile: false,
      logLevel: 'error',
      oxc: { jsx: { runtime: 'automatic' } },
      resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    },
  );
  return module.renderLegal;
};

const withLandingShell = (html: string, shell: string) =>
  replaceOrFail(
    html,
    /<div id="root">/,
    `${shell}
    <div id="root">`,
    '<div id="root">',
  );

const jsonLd = (data: unknown) =>
  `    <script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>\n`;

const footerNav = () => {
  const links = [
    ...CONTENT_PAGES.map((page) => [page.path, page.navLabel]),
    ['/', 'PorrApp'],
    ['/privacidad', 'Privacidad'],
    ['/aviso-legal', 'Aviso legal'],
  ];
  return `<nav aria-label="Porras de PorrApp"><ul>${links
    .map(([href, label]) => `<li><a href="${href}">${escapeHtml(label)}</a></li>`)
    .join('')}</ul></nav><p>${escapeHtml(AFFILIATION_NOTICE)}</p>`;
};

/** Mismos srcset y sizes que AppScreens: el navegador pide la misma imagen antes y después de montar. */
const screensMarkup = (screens: PageScreens) =>
  `<h2>${escapeHtml(screens.title)}</h2><ul>${screens.shots
    .map(
      (shot) =>
        `<li><img src="${shot.src}-600.webp" srcset="${shot.src}-300.webp 300w, ${shot.src}-600.webp 600w" sizes="(min-width: 1024px) 260px, 64vw" width="600" height="1298" alt="${escapeHtml(shot.alt)}" loading="lazy" decoding="async"></li>`,
    )
    .join('')}</ul>`;

const paragraphs = (texts: readonly string[]) =>
  texts.map((text) => `<p>${escapeHtml(text)}</p>`).join('');

const faqMarkup = (faq: readonly FaqEntry[]) =>
  `<h2>Preguntas frecuentes</h2><dl>${faq
    .map((entry) => `<dt>${escapeHtml(entry.question)}</dt><dd>${escapeHtml(entry.answer)}</dd>`)
    .join('')}</dl>`;

const faqStructuredData = (faq: readonly FaqEntry[], url: string) => ({
  '@type': 'FAQPage',
  url,
  mainEntity: faq.map((entry) => ({
    '@type': 'Question',
    name: entry.question,
    acceptedAnswer: { '@type': 'Answer', text: entry.answer },
  })),
});

// Sin <h1>: el titular ya está en la primera pantalla prerenderizada, justo antes de #root, y la
// página debe tener uno solo.
const landingMarkup = () =>
  `<main><p><strong>${escapeHtml(`${LANDING_COPY.h1} ${LANDING_COPY.h1Marked}`)}</strong></p>` +
  paragraphs([LANDING_COPY.lede]) +
  `<p><a href="/demo">Ver una porra de ejemplo</a></p>` +
  `<h2>${escapeHtml(LANDING_COPY.anatomyTitle)}</h2><ul>${LANDING_COPY.anatomyNotes
    .map((note) => `<li><strong>${escapeHtml(note.title)}</strong>: ${escapeHtml(note.text)}</li>`)
    .join('')}</ul>` +
  `<h2>${escapeHtml(LANDING_COPY.stepsTitle)}</h2><ol>${LANDING_COPY.steps
    .map((step) => `<li><h3>${escapeHtml(step.title)}</h3>${paragraphs([step.text])}</li>`)
    .join('')}</ol>` +
  `<h2>${escapeHtml(LANDING_COPY.demoTitle)}</h2>` +
  paragraphs([LANDING_COPY.demoText]) +
  `<h2>${escapeHtml(LANDING_COPY.formatsTitle)}</h2><ul>${LANDING_COPY.sports
    .map(
      (sport) =>
        `<li><a href="${sport.path}">${escapeHtml(sport.name)}</a>: ${escapeHtml(sport.text)}</li>`,
    )
    .join('')}</ul>` +
  `<h3>${escapeHtml(LANDING_COPY.formatsPlayTitle)}</h3>` +
  LANDING_COPY.formatsPlay
    .map((format) => `<h4>${escapeHtml(format.title)}</h4>${paragraphs([format.text])}`)
    .join('') +
  faqMarkup(HOME_FAQ) +
  `<h2>${escapeHtml(`${LANDING_COPY.closingTitle} ${LANDING_COPY.closingMarked}`)}</h2>` +
  paragraphs([LANDING_COPY.closing]) +
  `</main>${footerNav()}`;

const contentMarkup = (page: ContentPage) =>
  `<main><h1>${escapeHtml(`${page.h1} ${page.h1Marked}`)}</h1>` +
  paragraphs([page.lede]) +
  (page.download
    ? `<p><a href="${page.download.href}" download>${escapeHtml(page.download.label)}</a></p>`
    : `<p><a href="/demo">Ver una porra de ejemplo</a></p>`) +
  (page.screens ? screensMarkup(page.screens) : '') +
  page.sections
    .map((section) => `<h2>${escapeHtml(section.heading)}</h2>${paragraphs(section.paragraphs)}`)
    .join('') +
  (page.faq ? faqMarkup(page.faq) : '') +
  `</main>${footerNav()}`;

const contentStructuredData = (page: ContentPage) => {
  const url = `${SITE_ORIGIN}${page.path}`;
  const graph: unknown[] = [
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'PorrApp', item: `${SITE_ORIGIN}/` },
        { '@type': 'ListItem', position: 2, name: page.navLabel, item: url },
      ],
    },
  ];
  if (page.faq) {
    graph.push(faqStructuredData(page.faq, url));
  }
  return jsonLd({ '@context': 'https://schema.org', '@graph': graph });
};

/**
 * Chunk de una página cargada con React.lazy y todo lo que importa, para pedirlos a la vez que el
 * JS principal en vez de esperar a que este arranque y los descubra.
 */
const modulePreloads = (bundle: Rolldown.OutputBundle, html: string, moduleSuffix: string) => {
  const chunks = Object.values(bundle).filter(
    (item): item is Rolldown.OutputChunk => item.type === 'chunk',
  );
  const page = chunks.find((chunk) => chunk.facadeModuleId?.endsWith(moduleSuffix));
  if (!page) {
    throw new Error(`seoPrerender: no hay chunk para ${moduleSuffix}`);
  }
  const files = new Set<string>();
  const visit = (fileName: string) => {
    if (files.has(fileName)) return;
    files.add(fileName);
    const chunk = bundle[fileName];
    if (chunk?.type === 'chunk') chunk.imports.forEach(visit);
  };
  visit(page.fileName);
  return [...files]
    .filter((file) => !html.includes(`/${file}"`))
    .map((file) => `    <link rel="modulepreload" crossorigin href="/${file}" />\n`)
    .join('');
};

// Sin <lastmod>: la build pondría la misma fecha en todas las páginas cada vez, y Google descarta
// las fechas que no son fiables.
const sitemap = () =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${INDEXABLE_PATHS.map(
    (path) => `  <url>\n    <loc>${SITE_ORIGIN}${path}</loc>\n  </url>\n`,
  ).join('')}</urlset>\n`;

export default function seoPrerender(): Plugin {
  return {
    name: 'porrapp-seo-prerender',
    apply: 'build',
    enforce: 'post',
    async generateBundle(_options, bundle) {
      const index = bundle['index.html'] as Rolldown.OutputAsset | undefined;
      if (!index || typeof index.source !== 'string') {
        throw new Error('seoPrerender: falta index.html en la build');
      }
      const shell = index.source;

      // La portada: sin canonical, porque este mismo HTML es el que reciben las pantallas de la
      // app sin HTML propio (ver RouteHead).
      index.source = withRoot(
        withLandingShell(
          withHead(
            shell,
            HOME_META,
            null,
            modulePreloads(bundle, shell, '/src/pages/Landing.tsx') +
              jsonLd({
                '@context': 'https://schema.org',
                ...faqStructuredData(HOME_FAQ, `${SITE_ORIGIN}/`),
              }),
          ),
          await landingShell(),
        ),
        landingMarkup(),
      );

      const contentPreloads = modulePreloads(bundle, shell, '/src/pages/ContentPage.tsx');
      for (const page of CONTENT_PAGES) {
        const url = `${SITE_ORIGIN}${page.path}`;
        this.emitFile({
          type: 'asset',
          fileName: `${page.path.slice(1)}/index.html`,
          source: withRoot(
            withHead(shell, page, url, contentPreloads + contentStructuredData(page)),
            contentMarkup(page),
          ),
        });
      }

      const renderLegal = await legalMarkup();
      for (const [path, kind] of [
        ['/privacidad', 'privacy'],
        ['/aviso-legal', 'legal'],
      ] as const) {
        this.emitFile({
          type: 'asset',
          fileName: `${path.slice(1)}/index.html`,
          source: withRoot(
            withHead(shell, ROUTE_META[path], `${SITE_ORIGIN}${path}`),
            renderLegal(kind),
          ),
        });
      }

      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: sitemap(),
      });
    },
  };
}
