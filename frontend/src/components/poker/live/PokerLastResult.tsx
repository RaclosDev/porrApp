import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { PokerSession } from '../../../services/endpoints/poker';
import PokerFreeTable from '../PokerFreeTable';
import { pokerRoutes } from '../pokerRoutes';

const names = new Intl.ListFormat('es-ES', { type: 'conjunction' });

/** «Ganó Ana»; con el primer puesto compartido, «Ganaron Ana y Luis». */
function winnersText(session: PokerSession) {
  const winners = session.results.filter(({ place }) => place === 1).map(({ name }) => name);
  return `${winners.length > 1 ? 'Ganaron' : 'Ganó'} ${names.format(winners)}`;
}

/**
 * Quien miraba la mesa cuando se cerró el torneo ve quién ganó y va al resultado: en la mesa libre o, si ya hay otro
 * torneo abierto, en una línea sobre él.
 */
export default function PokerLastResult({
  session,
  free,
  children,
}: {
  session: PokerSession;
  /** No hay otro torneo abierto: ocupa la mesa. */
  free: boolean;
  children?: ReactNode;
}) {
  if (!free) {
    return (
      <section className="paper-panel album-sheet poker-panel" role="status">
        <header className="home-list-header">
          <h2>{winnersText(session)}</h2>
          <Link className="home-link-btn" to={pokerRoutes.history.to}>
            Ver resultado
          </Link>
        </header>
      </section>
    );
  }
  return (
    <PokerFreeTable heading="Último torneo" title={winnersText(session)}>
      <div className="poker-next-actions">
        <Link
          className={children ? 'glass-btn' : 'glass-btn primary-btn'}
          to={pokerRoutes.history.to}
        >
          Ver resultado
        </Link>
        {children}
      </div>
    </PokerFreeTable>
  );
}
