import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

/** Título de un panel de la portada, con su «Ver todo». */
export default function PanelHeader({
  title,
  icon,
  onSeeAll,
  children,
  reserveExtra = false,
  action,
}: {
  title: string;
  icon?: string;
  onSeeAll: () => void;
  /** Lo que sustituye a «Ver todo», como la píldora de resultados de la jornada. */
  action?: ReactNode;
  /** Lo que va entre el título y «Ver todo», como quién ya ha hecho su predicción. */
  children?: ReactNode;
  /** Deja ya el alto de `children` (44 px), que llega después: así no empuja lo de debajo. */
  reserveExtra?: boolean;
}) {
  return (
    <div
      className={`home-list-header mb-2.5${children ? ' has-extra' : ''}${reserveExtra ? ' min-h-11' : ''}`}
    >
      <h2>
        {icon && <span aria-hidden="true">{icon}</span>}
        <span>{title}</span>
      </h2>
      {children}
      {action ?? (
        <button type="button" className="home-link-btn" onClick={onSeeAll}>
          Ver todo
          <ChevronRight size={16} strokeWidth={2.5} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
