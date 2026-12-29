import { Link } from 'react-router-dom';
import { useActiveLeague, useSession } from '../../context/leagueData';

/** Competición propia a medio montar: a quien la administra, el camino para añadir lo que falta. */
export default function ManageCompetitionLink({
  className = 'glass-btn primary-btn min-h-11',
  label = 'Añadir partidos',
}: {
  className?: string;
  label?: string;
}) {
  const { activeGroupId, userId } = useSession();
  const { activeGroupCustomCompetition, activeGroupAdminIds } = useActiveLeague();
  const administers = activeGroupAdminIds.some((id) => String(id) === String(userId));
  if (!activeGroupCustomCompetition || !administers) return null;
  return (
    <Link
      className={`${className} mt-4 inline-flex items-center justify-center`}
      to={`/mis-ligas?gestionar=${activeGroupId}&desde=inicio`}
    >
      {label}
    </Link>
  );
}
