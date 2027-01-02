import { useState } from 'react';
import { Check, UserPlus } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Group } from '../../types/api';
import { FormError } from '../Field';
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
 * Liga recién creada: invitar (la misma hoja que en la portada de la liga), que una liga de uno no se
 * juega; después, predecir y volver a las ligas. La que aún hay que montar, primero se monta.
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
  const inviteFirst = Boolean(code) && !group.customCompetition;
  const invite = code && (
    <button
      type="button"
      className={`glass-btn create-league-wide-btn${inviteFirst ? ' primary-btn' : ''}`}
      onClick={() => setInviting(true)}
    >
      <UserPlus size={16} aria-hidden="true" /> Invitar
    </button>
  );
  return (
    <div className="create-league-done">
      <span className="create-league-done-mark" aria-hidden="true">
        <Check size={28} strokeWidth={3} />
      </span>
      <p className="create-league-done-name marker-ink">«{group.name}»</p>
      {imageFailed && <FormError>La imagen no se pudo subir. Ponla desde Administrar.</FormError>}

      <div className="create-league-done-actions">
        {inviteFirst && invite}
        <Link
          to={next.to}
          className={`glass-btn create-league-wide-btn${inviteFirst ? '' : ' primary-btn'}`}
        >
          {next.label}
        </Link>
        {!inviteFirst && invite}
        {group.entryFee && (
          <Link
            to={`/mis-ligas?administrar=${group.id}`}
            className="create-league-link self-center"
          >
            {group.roundPayments ? 'Poner cómo se paga la cuota' : 'Poner el importe de la cuota'}
          </Link>
        )}
        <Link to="/mis-ligas" className="create-league-link self-center">
          Ver mis ligas
        </Link>
      </div>
      {inviting && (
        <LeagueInviteDialog name={group.name} joinCode={code} onClose={() => setInviting(false)} />
      )}
    </div>
  );
}
