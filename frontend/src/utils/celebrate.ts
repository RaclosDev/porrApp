/**
 * Celebración de un hito raro (O6): una ráfaga corta de papelitos de colores que sale de un
 * elemento (o del centro de arriba) y cae en menos de un segundo. Sin librería: unos spans con
 * una animación de motion.css que se borran al acabar.
 *
 * Solo para momentos que pasan pocas veces (ganar un torneo, acertar un resultado exacto, quedar
 * campeón). Con `key`, cada hito se celebra una vez por dispositivo. Nunca con movimiento reducido.
 */

const PIECES = 22;
const LIFETIME_MS = 1400;
const COLORS = ['var(--hit)', 'var(--champion-gold)', 'var(--pass)', 'var(--miss)', 'var(--paper)'];
const STORAGE_PREFIX = 'porrapp:celebrated:';

function alreadyCelebrated(key: string) {
  try {
    if (localStorage.getItem(STORAGE_PREFIX + key)) return true;
    localStorage.setItem(STORAGE_PREFIX + key, '1');
  } catch {
    // Sin almacenamiento (modo privado): se celebra, sin más.
  }
  return false;
}

export function celebrate({ key, from }: { key?: string; from?: Element | null } = {}) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (
    typeof window.matchMedia !== 'function' ||
    window.matchMedia('(prefers-reduced-motion: reduce)')?.matches
  ) {
    return false;
  }
  if (key && alreadyCelebrated(key)) return false;

  const box = from?.getBoundingClientRect();
  const x = box ? box.left + box.width / 2 : window.innerWidth / 2;
  const y = box ? box.top + box.height / 2 : window.innerHeight * 0.3;
  const layer = document.createElement('div');
  layer.className = 'celebrate-layer';
  layer.setAttribute('aria-hidden', 'true');
  for (let index = 0; index < PIECES; index += 1) {
    const piece = document.createElement('span');
    const angle = (index / PIECES) * Math.PI * 2 + Math.random() * 0.4;
    const distance = 70 + Math.random() * 90;
    piece.style.left = `${x}px`;
    piece.style.top = `${y}px`;
    piece.style.setProperty('--dx', `${Math.cos(angle) * distance}px`);
    piece.style.setProperty('--dy', `${Math.sin(angle) * distance - 40}px`);
    piece.style.setProperty('--rot', `${Math.round(Math.random() * 540 - 270)}deg`);
    piece.style.setProperty('--delay', `${Math.round(Math.random() * 90)}ms`);
    piece.style.background = COLORS[index % COLORS.length] ?? 'var(--paper)';
    layer.appendChild(piece);
  }
  document.body.appendChild(layer);
  window.setTimeout(() => layer.remove(), LIFETIME_MS);
  return true;
}
