import { useLocation, useNavigate } from 'react-router-dom';
import Tabs from '../Tabs';
import type { PokerSession } from '../../services/endpoints/poker';
import { leaveDraft } from './leaveDraft';
import { shortDate } from './pokerFormat';
import { pokerRoutes } from './pokerRoutes';

/** Igual que en el backend: torneos abiertos a la vez por liga. */
export const MAX_OPEN_SESSIONS = 5;

/** Abre la mesa con el formulario para programar un torneo más. */
export const pokerNewSessionLink = `${pokerRoutes.table.to}?nuevo=1`;

/** Enlace a la mesa de un torneo concreto cuando la liga tiene varios programados. */
export const pokerTableLink = (session: PokerSession) =>
  `${pokerRoutes.table.to}?torneo=${session.id}`;

/** Lo que distingue a un torneo de los otros de su día: la hora, el lugar o, si no, su número. */
function sameDayMark(session: PokerSession, sessions: PokerSession[]) {
  const sameDay = sessions.filter(({ date }) => date === session.date);
  if (sameDay.length < 2) return null;
  const marks = [(s: PokerSession) => s.time, (s: PokerSession) => s.place?.name];
  const mark = marks.find((of) => new Set(sameDay.map((s) => of(s) ?? '')).size === sameDay.length);
  return mark ? mark(session) : sameDay.filter(({ id }) => id <= session.id).length;
}

/**
 * Con varios torneos abiertos a la vez, una pestaña por torneo para pasar de uno a otro.
 * Marca en cuál está el jugador apuntado y cuál está en juego.
 */
export default function PokerSessionTabs({
  sessions,
  selectedId,
  myPlayerId,
  className = 'mt-2.5',
}: {
  sessions: PokerSession[];
  selectedId: number | undefined;
  myPlayerId: number | null;
  /** Solo los márgenes: en la mesa la tarjeta va justo debajo. */
  className?: string;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  if (sessions.length < 2) return null;
  // Se queda en la misma sección y conserva el resto de la dirección (p. ej. ?group=).
  const open = (id: string) => {
    const params = new URLSearchParams(location.search);
    params.set('torneo', id);
    // Solo cambia la dirección, no la pantalla: `LeaveGuard` no preguntaría.
    void leaveDraft(
      () => void navigate({ pathname: location.pathname, search: `?${params}` }, { replace: true }),
    );
  };
  return (
    <Tabs
      className={className}
      aria-label="Torneos programados"
      items={sessions.map((session) => {
        const note =
          session.startedAt !== null
            ? 'En juego'
            : session.entries.some((entry) => entry.playerId === myPlayerId)
              ? 'Apuntado'
              : null;
        const mark = sameDayMark(session, sessions);
        return {
          id: String(session.id),
          label: (
            <span className="first-letter:uppercase">
              {shortDate(session.date)}
              {mark && ` · ${mark}`}
            </span>
          ),
          count: note ?? undefined,
        };
      })}
      value={selectedId === undefined ? null : String(selectedId)}
      onChange={open}
    />
  );
}
