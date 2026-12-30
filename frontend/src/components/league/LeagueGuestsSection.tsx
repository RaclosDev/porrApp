import { useRef, useState, type ReactNode } from 'react';
import { Loader2, Pencil, UserMinus, UserRound } from 'lucide-react';
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { UserAvatar } from '../Avatar';
import { useSeparatePlayer } from './useSeparatePlayer';
import { fetchPokerLeague, removePokerGuest } from '../../services/endpoints/poker';
import { deleteBoardPlayer, fetchBoardLeague } from '../../services/endpoints/board';
import { queryKeys } from '../../services/queryKeys';
import { applyOptimistic, type OptimisticChange } from '../../services/optimistic';
import { withoutPlayer } from '../board/boardOptimistic';
import BoardGuestEditor from '../board/BoardGuestEditor';
import { errorMessage } from '../../utils/errors';

interface Guest {
  id: number;
  name: string;
}

/** Cómo lee y quita invitados cada tipo de liga; la lista y la confirmación son comunes. */
interface GuestSource<T> {
  key: QueryKey;
  fetch: () => Promise<T>;
  guests: (data: T) => Guest[];
  remove: (playerId: number) => Promise<T>;
  /** Cómo queda la lista al instante tras quitar a uno, si se puede anticipar; si no, espera al servidor. */
  without?: (data: T, playerId: number) => T;
  hint: string;
  /** Lo que se puede cambiar de un invitado, bajo su fila; sin ello, no hay lápiz. */
  editor?: (guest: Guest, data: T, onDone: () => void) => ReactNode;
}

const pokerSource = (
  leagueId: number,
): GuestSource<Awaited<ReturnType<typeof fetchPokerLeague>>> => ({
  key: queryKeys.poker(leagueId),
  fetch: () => fetchPokerLeague(String(leagueId)),
  guests: (league) => league.players.filter((player) => player.guest),
  remove: (playerId) => removePokerGuest(leagueId, playerId),
  hint: 'Se apuntaron en un torneo sin crearse una cuenta. Si quitas a uno, en el histórico se conserva su nombre.',
});

const trackerSource = (
  leagueId: number,
): GuestSource<Awaited<ReturnType<typeof fetchBoardLeague>>> => ({
  key: queryKeys.tracker(leagueId),
  fetch: () => fetchBoardLeague(leagueId),
  guests: (league) => league.players.filter((player) => !player.linked),
  remove: (playerId) => deleteBoardPlayer(leagueId, playerId),
  without: withoutPlayer,
  hint: 'Jugadores sin cuenta. Si uno ya se ha creado la suya, júntalos. Solo se quita a quien no ha jugado.',
  editor: (guest, league, onDone) => (
    <BoardGuestEditor key={guest.id} league={league} guest={guest} onDone={onDone} />
  ),
});

/**
 * Invitados sin cuenta de una liga (póker o juegos de mesa), en la administración de miembros, bajo
 * los miembros con cuenta. Quien administra los puede quitar. El resto de ligas no tiene invitados.
 */
export default function LeagueGuestsSection({
  leagueId,
  leagueKind,
  isAdmin,
  memberIds,
}: {
  leagueId: number;
  leagueKind?: string;
  isAdmin: boolean;
  /** Cuentas que siguen en la liga; sin ellas no se sabe quién se ha ido. */
  memberIds?: number[];
}) {
  if (leagueKind === 'POKER') {
    return (
      <>
        <GuestList source={pokerSource(leagueId)} isAdmin={isAdmin} />
        {isAdmin && memberIds && <FormerPlayers leagueId={leagueId} memberIds={memberIds} />}
      </>
    );
  }
  if (leagueKind === 'SCOREBOARD') {
    return <GuestList source={trackerSource(leagueId)} isAdmin={isAdmin} />;
  }
  return null;
}

/** Póker: quien se fue o fue expulsado y conserva su jugador; separarlo lo devuelve a los invitados. */
function FormerPlayers({ leagueId, memberIds }: { leagueId: number; memberIds: number[] }) {
  const { separate, separating, separable } = useSeparatePlayer(leagueId);
  const former = separable.filter(({ userId }) => userId != null && !memberIds.includes(userId));
  if (former.length === 0) return null;
  return (
    <section className="league-admin-card" aria-labelledby="league-former-title">
      <div className="league-admin-card-head">
        <h3 id="league-former-title">
          <UserRound size={14} aria-hidden="true" />
          Ya no están en la liga ({former.length})
        </h3>
      </div>
      <div className="league-admin-member-list">
        {former.map(({ id, name, userId, avatarUrl }) => (
          <article key={id} className="league-admin-member">
            <div className="league-admin-member-main">
              <UserAvatar url={avatarUrl ?? null} userId={userId} name={name} size={38} />
              <div className="league-admin-member-info">
                <div className="league-admin-member-name">
                  <span>{name}</span>
                </div>
              </div>
            </div>
            <div className="league-admin-member-actions">
              <button
                type="button"
                className="league-admin-mini-btn"
                disabled={separating}
                aria-label={`Separar a ${name} de su jugador`}
                onClick={() => void separate(userId!, name)}
              >
                No es ese jugador
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function GuestList<T>({ source, isAdmin }: { source: GuestSource<T>; isAdmin: boolean }) {
  const client = useQueryClient();
  const [confirming, setConfirming] = useState<number | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const { data, isPending } = useQuery({ queryKey: source.key, queryFn: source.fetch });
  // Quitar dos veces seguidas el mismo invitado no envía dos peticiones, aunque el segundo toque
  // llegue antes de que la pantalla se haya repintado.
  const sending = useRef(false);
  const remove = useMutation<T, Error, number, OptimisticChange | undefined>({
    mutationFn: source.remove,
    // El invitado sale de la lista al momento; si el servidor lo rechaza, vuelve y se avisa.
    onMutate: (playerId) =>
      source.without
        ? applyOptimistic<T>(client, {
            queryKey: source.key,
            update: (data) => source.without!(data, playerId),
          })
        : undefined,
    onSuccess: (next, _playerId, change) => {
      client.setQueryData(source.key, next);
      change?.release();
      setConfirming(null);
      toast.success('Invitado quitado de la liga');
    },
    onError: (error, _playerId, change) => {
      change?.rollback();
      toast.error(errorMessage(error, 'No se ha podido quitar al invitado'));
    },
    onSettled: () => {
      sending.current = false;
    },
  });

  const guests = (data ? source.guests(data) : []).sort((a, b) =>
    a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }),
  );
  if (isPending || guests.length === 0) return null;

  return (
    <section className="league-admin-card" aria-labelledby="league-guests-title">
      <div className="league-admin-card-head">
        <h3 id="league-guests-title">
          <UserRound size={14} aria-hidden="true" />
          Invitados sin cuenta ({guests.length})
        </h3>
      </div>
      <p className="field-hint">{source.hint}</p>
      <div className="league-admin-member-list">
        {guests.map((guest) => {
          const isConfirming = confirming === guest.id;
          const pending = remove.isPending && remove.variables === guest.id;
          return (
            <article
              key={guest.id}
              className={`league-admin-member ${isConfirming ? 'is-confirming' : ''}`}
            >
              <div className="league-admin-member-main">
                <UserAvatar url={null} userId={`guest-${guest.id}`} name={guest.name} size={38} />
                <div className="league-admin-member-info">
                  <div className="league-admin-member-name">
                    <span>{guest.name}</span>
                    <span className="league-admin-badge">Invitado</span>
                  </div>
                </div>
              </div>
              {isAdmin && (
                <div className="league-admin-member-side">
                  {isConfirming ? (
                    <div
                      className="league-admin-inline-confirm"
                      role="group"
                      aria-label={`Confirmar quitar a ${guest.name}`}
                    >
                      <span>¿Quitar?</span>
                      <button
                        type="button"
                        className="league-admin-mini-btn is-danger"
                        onClick={() => {
                          if (sending.current) return;
                          sending.current = true;
                          remove.mutate(guest.id);
                        }}
                        disabled={pending}
                      >
                        {pending ? (
                          <Loader2 className="league-admin-spin" size={12} aria-hidden="true" />
                        ) : (
                          'Sí'
                        )}
                      </button>
                      <button
                        type="button"
                        className="league-admin-mini-btn"
                        onClick={() => setConfirming(null)}
                        disabled={pending}
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <>
                      {source.editor && (
                        <button
                          type="button"
                          className="league-admin-icon-btn"
                          aria-expanded={editing === guest.id}
                          onClick={() => setEditing(editing === guest.id ? null : guest.id)}
                          title={`Editar a ${guest.name}`}
                          aria-label={`Editar a ${guest.name}`}
                        >
                          <Pencil size={16} aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        className="league-admin-icon-btn is-danger"
                        onClick={() => setConfirming(guest.id)}
                        title={`Quitar a ${guest.name}`}
                        aria-label={`Quitar a ${guest.name}`}
                      >
                        <UserMinus size={16} aria-hidden="true" />
                      </button>
                    </>
                  )}
                </div>
              )}
              {isAdmin &&
                editing === guest.id &&
                data &&
                source.editor?.(guest, data, () => setEditing(null))}
            </article>
          );
        })}
      </div>
    </section>
  );
}
