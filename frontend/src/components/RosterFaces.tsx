import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { UserAvatar } from './Avatar';
import ZoomableAvatar from './ZoomableAvatar';
/** Lo que hace falta para pintar a alguien: lo cumplen los jugadores del póker y los de la liga de juegos. */
interface Face {
  id: number;
  userId?: number | null;
  avatarUrl?: string | null;
}

const Faces = createContext<Map<number, Face>>(new Map());

export type OpenRosterProfile = (player: { playerId: number; name: string }) => void;

/** Lo dan `PokerProfiles` y `BoardPeople`: abre el cromo de un jugador con sus números en la liga. */
export const RosterProfileContext = createContext<OpenRosterProfile | null>(null);

/** Abre el cromo de un jugador; sin proveedor de perfiles no hay cromo que abrir. */
export const useRosterProfile = () => useContext(RosterProfileContext);

/** Reparte las fotos de la plantilla a cualquier vista de la liga, que solo conoce el id de jugador. */
export function RosterFaces({ players, children }: { players: Face[]; children: ReactNode }) {
  const faces = useMemo(() => new Map(players.map((player) => [player.id, player])), [players]);
  return <Faces.Provider value={faces}>{children}</Faces.Provider>;
}

/** Foto del jugador; los invitados y quien no tiene foto salen con sus letras a rotulador. */
export function RosterAvatar({
  playerId,
  name,
  size = 36,
  zoomable = false,
  photoOnly = false,
  named = false,
}: {
  playerId: number;
  name: string;
  size?: number;
  /** Pulsarla abre el cromo del jugador; sin cromo a mano, amplía la foto. */
  zoomable?: boolean;
  /** Ya dentro del cromo: pulsarla solo amplía la foto. */
  photoOnly?: boolean;
  /** Su `RosterName` va al lado y abre lo mismo: con teclado y lector solo cuenta el nombre. */
  named?: boolean;
}) {
  const face = useContext(Faces).get(playerId);
  const openProfile = useContext(RosterProfileContext);
  if (zoomable && openProfile && !photoOnly)
    return (
      <button
        type="button"
        className="sheet-person-photo"
        onClick={(event) => {
          event.stopPropagation();
          openProfile({ playerId, name });
        }}
        {...(named
          ? { tabIndex: -1, 'aria-hidden': true }
          : { 'aria-label': `Ver el perfil de ${name}` })}
      >
        <UserAvatar
          url={face?.avatarUrl}
          name={name}
          userId={face?.userId ?? `poker-${playerId}`}
          size={size}
        />
      </button>
    );
  if (zoomable || photoOnly)
    return (
      <ZoomableAvatar
        url={face?.avatarUrl}
        name={name}
        userId={face?.userId ?? `poker-${playerId}`}
        size={size}
      />
    );
  return (
    <UserAvatar
      url={face?.avatarUrl}
      name={name}
      userId={face?.userId ?? `poker-${playerId}`}
      size={size}
    />
  );
}

/** Nombre que abre el perfil; sin proveedor (vistas sueltas, tests) queda como texto. */
export function RosterName({
  playerId,
  name,
  className,
  children,
}: {
  playerId: number;
  name: string;
  className?: string;
  children?: ReactNode;
}) {
  const open = useRosterProfile();
  if (!open) return <span className={className}>{children ?? name}</span>;
  return (
    <button
      type="button"
      className={`player-link${className ? ` ${className}` : ''}`}
      onClick={(event) => {
        event.stopPropagation();
        open({ playerId, name });
      }}
      aria-label={`Ver el perfil de ${name}`}
    >
      {children ?? name}
    </button>
  );
}
