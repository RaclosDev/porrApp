import { useState } from 'react';
import { Check, UserPlus } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Group } from '../../types/api';
import LeagueInviteDialog from '../league/LeagueInviteDialog';

/** A dónde lleva el primer paso tras crear la liga, según su formato. */
function nextAction(group: Group): { to: string; label: string } {
  if (group.customCompetition) {
    return { to: `/mis-ligas?gestionar=${group.id}`, label: 'Configurar mi competición' };
  }
  if (group.poolFormat === 'GRAND_PRIX') {
    return { to: '/jornadas', label: 'Predecir el próximo Gran Premio' };
  }
  if (group.poolFormat === 'SURVIVOR') {
    return { to: '/jornadas', label: 'Elegir mi equipo' };
  }
  if (group.poolFormat === 'MATCH_DAY') {
    return { to: '/jornadas', label: 'Hacer mis predicciones' };
  }
  return { to: '/prediction', label: 'Rellenar mi porra' };
}

/**
 * Liga recién creada: el siguiente paso, invitar (la misma hoja que en la portada de la liga) y
 * volver a las ligas. Tres botones, de más a menos importante.
 */
export default function LeagueCreated({
  group,
  imageFailed,
}: {
  group: Group;
  imageFailed: boolean;
}) {
  const [inviting, setInviting] = useState(false);
  const code = group.joinCode ?? '';
  const next = nextAction(group);
  return (
    <div className="create-league-done">
      <span className="create-league-done-mark" aria-hidden="true">
        <Check size={28} strokeWidth={3} />
      </span>
      <p className="create-league-done-name marker-ink">«{group.name}»</p>
      <p className="create-league-hint">
        {code ? 'Ya está lista. Invita a tu grupo cuando quieras.' : 'Ya está lista.'}
      </p>
      {imageFailed && (
        <p className="create-league-error" role="alert">
          La imagen no se pudo subir. Ponla desde Administrar.
        </p>
      )}

      <div className="create-league-done-actions">
        <Link to={next.to} className="glass-btn primary-btn create-league-wide-btn">
          {next.label}
        </Link>
        {code && (
          <button
            type="button"
            className="glass-btn create-league-wide-btn"
            onClick={() => setInviting(true)}
          >
            <UserPlus size={16} aria-hidden="true" /> Invitar
          </button>
        )}
        <Link to="/mis-ligas" className="glass-btn create-league-wide-btn">
          Ver mis ligas
        </Link>
      </div>
      {inviting && (
        <LeagueInviteDialog name={group.name} joinCode={code} onClose={() => setInviting(false)} />
      )}
    </div>
  );
}
