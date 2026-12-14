import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';

export interface TabItem<T extends string = string> {
  id: T;
  label: ReactNode;
  /** Número (o texto corto) en una pastilla junto a la etiqueta. */
  count?: ReactNode;
  icon?: ReactNode;
  /** Marca de aviso (p. ej. cambios sin guardar); el texto es su nombre accesible. */
  dot?: string;
}

interface TabsProps<T extends string> {
  items: readonly TabItem<T>[];
  /** Pestaña activa; `null` si ninguna lo está (la primera sigue siendo la que recibe el foco). */
  value: T | null;
  /** Se llama al elegir una pestaña, también al pulsar la que ya está activa. */
  onChange: (id: T) => void;
  'aria-label': string;
  size?: 'md' | 'sm';
  /** Reparte el ancho entre las pestañas en vez de ajustarse a su contenido. */
  fill?: boolean;
  /** Las pestañas llevan `id="{idPrefix}-{id}"` para que los paneles se refieran a ellas. */
  idPrefix?: string;
  /** Id del panel que gobierna cada pestaña (`aria-controls`). */
  panelId?: (id: T) => string;
  /** Solo para colocarlo (márgenes, anchura máxima, visibilidad por pantalla). */
  className?: string;
}

/**
 * Control segmentado de toda la app: una fila de pestañas con flechas, Inicio y Fin, y la activa
 * marcada con un resalte que se desliza (services/slidingTabs.ts). Si no caben, la fila se desplaza.
 */
export default function Tabs<T extends string>({
  items,
  value,
  onChange,
  'aria-label': ariaLabel,
  size = 'md',
  fill = false,
  idPrefix,
  panelId,
  className,
}: TabsProps<T>) {
  const listRef = useRef<HTMLDivElement>(null);
  const first = useRef(true);

  // Si la fila no cabe, la pestaña activa se desplaza a la vista. Solo mueve la propia fila, nunca
  // la página; la primera vez sin animación.
  useEffect(() => {
    const list = listRef.current;
    const active = list?.querySelector<HTMLElement>('[aria-selected="true"]');
    const wasFirst = first.current;
    first.current = false;
    if (!list || !active || list.scrollWidth <= list.clientWidth) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const margin = 8;
    const left = Math.min(
      Math.max(list.scrollLeft, active.offsetLeft + active.offsetWidth - list.clientWidth + margin),
      active.offsetLeft - margin,
    );
    if (left !== list.scrollLeft) {
      list.scrollTo?.({ left, behavior: wasFirst || reduced ? 'auto' : 'smooth' });
    }
  }, [value]);

  const selectedIndex = items.findIndex((item) => item.id === value);
  const tabbable = selectedIndex >= 0 ? selectedIndex : 0;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(listRef.current?.children ?? []) as HTMLElement[];
    const current = buttons.indexOf(event.target as HTMLElement);
    if (current < 0) return;
    const count = items.length;
    const keys: Record<string, number> = {
      ArrowRight: (current + 1) % count,
      ArrowLeft: (current - 1 + count) % count,
      Home: 0,
      End: count - 1,
    };
    const nextIndex = keys[event.key];
    const next = nextIndex === undefined ? undefined : items[nextIndex];
    if (nextIndex === undefined || !next) return;
    event.preventDefault();
    buttons[nextIndex]?.focus();
    if (next.id !== value) onChange(next.id);
  };

  return (
    // Las teclas se gestionan aquí y el foco va en las pestañas (tabindex itinerante).
    // eslint-disable-next-line jsx-a11y/interactive-supports-focus
    <div
      ref={listRef}
      role="tablist"
      aria-label={ariaLabel}
      className={['tabs', size === 'sm' && 'tabs-sm', fill && 'tabs-fill', className]
        .filter(Boolean)
        .join(' ')}
      onKeyDown={handleKeyDown}
    >
      {items.map((item, index) => {
        const selected = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={idPrefix ? `${idPrefix}-${item.id}` : undefined}
            aria-selected={selected}
            aria-controls={panelId?.(item.id)}
            tabIndex={index === tabbable ? 0 : -1}
            className="tabs-tab"
            onClick={() => onChange(item.id)}
          >
            {item.icon && <span className="tabs-icon">{item.icon}</span>}
            <span className="tabs-label">{item.label}</span>
            {item.count !== undefined && item.count !== null && item.count !== false && (
              <>
                {' '}
                <span className="tabs-count">{item.count}</span>
              </>
            )}
            {item.dot && (
              <>
                {' '}
                <span className="tabs-dot" role="img" aria-label={item.dot} />
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}
