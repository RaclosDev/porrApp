import { Navigate, useSearchParams } from 'react-router-dom';
import { boardTable } from './boardRoutes';

/** El torneo tenía página propia: sus enlaces guardados llevan a la Mesa. */
export default function OldTournamentLink() {
  const night = useSearchParams()[0].get('n');
  return <Navigate to={`${boardTable}?torneo=${night ?? 'nuevo'}`} replace />;
}
