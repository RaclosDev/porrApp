/**
 * Indicador que se desliza entre pestañas (T02). En vez de que el fondo o el subrayado de la
 * pestaña activa aparezca de golpe, un único resalte (::before del grupo, en motion.css) viaja de
 * una pestaña a otra.
 *
 * Se engancha solo a todos los grupos de pestañas de la app, sin tocar cada componente: busca los
 * contenedores conocidos cuando cambia el DOM, mide la pestaña activa y deja su posición en
 * variables CSS. Sin JavaScript o si el grupo no tiene una activa clara, cada pestaña conserva su
 * propio estilo de activa.
 */

const SLIDER_GROUPS = [
  '.tabs',
  '.standings-toggle',
  '.poker-prize-mode',
  '.match-voters-filters',
  '.knockout-series-options',
  '.board-format-chips',
  '.admin-kind-filter',
].join(',');

/** De más a menos fiable: un grupo puede mezclar pestañas con conmutadores pulsados. */
const ACTIVE_SELECTORS = [
  ':scope > [aria-selected="true"]',
  ':scope > .is-active',
  ':scope > [aria-current="page"]',
  ':scope > [aria-pressed="true"]',
  ':scope > [aria-checked="true"]',
];

const MARK = 'slider-active';

interface Tracked {
  mutations: MutationObserver;
  sizes: ResizeObserver;
}

const tracked = new Map<HTMLElement, Tracked>();

function findActive(group: HTMLElement): HTMLElement | null {
  for (const selector of ACTIVE_SELECTORS) {
    const found = group.querySelectorAll<HTMLElement>(selector);
    if (found.length === 1) return found[0] ?? null;
    if (found.length > 1) return null;
  }
  return null;
}

/** Escribir una clase que ya está también avisa al observador, que recolocaría otra vez sin fin. */
function setClass(element: HTMLElement, name: string, on: boolean) {
  if (element.classList.contains(name) !== on) element.classList.toggle(name, on);
}

function place(group: HTMLElement) {
  const active = findActive(group);
  const previous = group.querySelector<HTMLElement>(`:scope > .${MARK}`);
  if (previous && previous !== active) previous.classList.remove(MARK);
  if (!active || active.offsetWidth === 0) {
    setClass(group, 'has-slider', false);
    return;
  }
  setClass(active, MARK, true);
  // has-slider pone position: relative en el grupo. Tiene que estar antes de medir: si no, la
  // primera medida sale respecto a otro antepasado (cientos de píxeles más abajo) y el resalte
  // llegaba deslizándose desde ahí al entrar en la pantalla.
  const first = !group.classList.contains('has-slider');
  if (first) group.classList.add('has-slider');
  group.style.setProperty('--ind-x', `${active.offsetLeft}px`);
  group.style.setProperty('--ind-y', `${active.offsetTop}px`);
  group.style.setProperty('--ind-w', `${active.offsetWidth}px`);
  group.style.setProperty('--ind-h', `${active.offsetHeight}px`);
  if (first) {
    // La primera vez el resalte aparece en su sitio; a partir de ahí, se desliza.
    requestAnimationFrame(() => group.classList.add('slider-ready'));
  }
}

function attach(group: HTMLElement) {
  if (tracked.has(group)) return;
  let frame = 0;
  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => place(group));
  };
  const sizes = new ResizeObserver(schedule);
  const observeChildren = () => {
    sizes.disconnect();
    sizes.observe(group);
    for (const child of Array.from(group.children)) sizes.observe(child);
  };
  const mutations = new MutationObserver((records) => {
    if (records.some((record) => record.type === 'childList')) observeChildren();
    schedule();
  });
  mutations.observe(group, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'aria-selected', 'aria-pressed', 'aria-current'],
  });
  observeChildren();
  tracked.set(group, { mutations, sizes });
  place(group);
}

function scan() {
  for (const [group, observers] of tracked) {
    if (group.isConnected) continue;
    observers.mutations.disconnect();
    observers.sizes.disconnect();
    tracked.delete(group);
  }
  document.querySelectorAll<HTMLElement>(SLIDER_GROUPS).forEach(attach);
}

let installed = false;

export function installSlidingTabs() {
  if (installed || typeof ResizeObserver === 'undefined' || typeof document === 'undefined') return;
  installed = true;
  let frame = 0;
  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(scan);
  };
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  // Al cargar las fuentes cambian los anchos de las pestañas.
  void document.fonts?.ready.then(() => tracked.forEach((_, group) => place(group)));
  scan();
}
