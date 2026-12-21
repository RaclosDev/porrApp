import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import LeagueLoadState from '../LeagueLoadState';
import { useActiveLeague, useSession } from '../../context/leagueData';
import type { LeagueKind } from '../../context/leagueKind';

/**
 * Pantalla que solo existe en una clase de liga (la mesa del póker, la partida de un juego):
 * mientras se abre la liga, carga; en cualquier otra clase de liga, lleva al inicio.
 */
export default function LeagueOnly({
  kind,
  children,
}: {
  kind: LeagueKind;
  children: (leagueId: string) => ReactNode;
}) {
  const { activeGroupId } = useSession();
  const { leagueKind, groupError } = useActiveLeague();
  if (leagueKind === 'loading') return <LeagueLoadState />;
  if (leagueKind === 'error') return <LeagueLoadState error={groupError} />;
  if (leagueKind !== kind || !activeGroupId) return <Navigate to="/" replace />;
  return children(activeGroupId);
}
