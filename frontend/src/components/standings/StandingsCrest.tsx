import { useTeamLogo } from '../../hooks/useTeamLogo';

/** Escudo de una fila de la tabla; sin él, la inicial del equipo. */
export default function StandingsCrest({ name, logo }: { name: string; logo?: string | null }) {
  const { src, onError } = useTeamLogo(logo);
  if (!src) {
    return (
      <span className="standings-team-placeholder" aria-hidden="true">
        {name.trim().charAt(0).toLocaleUpperCase('es')}
      </span>
    );
  }
  return (
    <img
      src={src}
      alt=""
      width={28}
      height={28}
      className="standings-team-logo"
      loading="lazy"
      decoding="async"
      onError={onError}
    />
  );
}
