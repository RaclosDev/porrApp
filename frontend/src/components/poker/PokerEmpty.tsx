import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import EmptyIllustration from '../EmptyIllustration';

/** Hueco de una sección que aún no tiene datos: dice qué saldrá aquí y cómo llegar a ello. */
export default function PokerEmpty({
  icon,
  title,
  children,
  action,
}: {
  icon: 'history' | 'stats';
  title: string;
  children: ReactNode;
  action?: { to: string; label: string };
}) {
  return (
    <div className="poker-blank">
      <EmptyIllustration kind={icon} className="is-compact" />
      <p className="poker-blank-title">{title}</p>
      <p className="poker-note">{children}</p>
      {action && (
        <Link className="glass-btn primary-btn" to={action.to}>
          {action.label}
        </Link>
      )}
    </div>
  );
}
