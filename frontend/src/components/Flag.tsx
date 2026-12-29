import React, { useState, useEffect } from 'react';
import { Shield } from 'lucide-react';
import { getCountryCode, getCountryEmoji, normalizeCountryName } from '../utils/constants';
import { useTeamLogo } from '../hooks/useTeamLogo';

interface FlagProps {
  team: string | null | undefined;
  logo?: string | null;
  /** Bandera pequeña sobre la esquina de la foto (tenistas). */
  badge?: string | null;
  size?: string;
  style?: React.CSSProperties;
  className?: string;
}

/** Bandera o escudo de un equipo; sin logo usa la bandera por código o un emoji. */
const Flag = ({ team, logo, badge, size = 'w40', style = {}, className = '' }: FlagProps) => {
  const [hasError, setHasError] = useState(false);
  const crest = useTeamLogo(logo);

  useEffect(() => {
    setHasError(false);
  }, [team]);

  if (!team && !logo) return null;
  const cleanTeam = normalizeCountryName(team || '');

  if (crest.src && badge && badge !== logo) {
    return (
      <span className="relative inline-flex shrink-0" style={{ width: '24px', height: '24px' }}>
        <img
          src={crest.src}
          alt={cleanTeam || 'Foto'}
          width={24}
          height={24}
          loading="lazy"
          onError={crest.onError}
          style={{
            width: '24px',
            height: '24px',
            objectFit: 'cover',
            borderRadius: '50%',
            ...style,
          }}
          className={className}
        />
        <img
          src={badge}
          alt=""
          width={12}
          height={12}
          loading="lazy"
          className="absolute -bottom-0.5 -right-1 rounded-full object-cover ring-1 ring-white"
          style={{ width: '12px', height: '12px' }}
        />
      </span>
    );
  }

  if (crest.src) {
    return (
      <img
        src={crest.src}
        alt={cleanTeam || 'Escudo'}
        width={20}
        height={20}
        loading="lazy"
        onError={crest.onError}
        style={{
          width: '20px',
          height: '20px',
          objectFit: 'contain',
          borderRadius: '2px',
          flexShrink: 0,
          ...style,
        }}
        className={className}
      />
    );
  }

  const code = getCountryCode(cleanTeam);
  const lower = cleanTeam.toLowerCase();
  if (
    !code ||
    code === 'xx' ||
    lower.includes('por definir') ||
    lower.includes('por decidir') ||
    lower.includes('tbd') ||
    lower.includes('ganador') ||
    lower.includes('perdedor') ||
    lower.includes('º') ||
    cleanTeam === '?'
  ) {
    // Su escudo no ha cargado: uno genérico, para que no quede el hueco.
    if (logo) {
      return (
        <Shield
          size={20}
          aria-hidden="true"
          className={`shrink-0 text-muted ${className}`}
          style={style}
        />
      );
    }
    return null;
  }

  if (hasError) {
    return (
      <span
        style={{
          fontSize: '15px',
          lineHeight: 1,
          display: 'inline-flex',
          alignItems: 'center',
          flexShrink: 0,
          ...style,
        }}
        className={className}
        title={cleanTeam}
      >
        {getCountryEmoji(cleanTeam)}
      </span>
    );
  }

  return (
    <img
      src={`/flags/${code}.svg`}
      alt={cleanTeam}
      width={20}
      height={15}
      loading="lazy"
      onError={(e) => {
        const target = e.currentTarget;
        if (!target.src.startsWith('https://flagcdn.com/')) {
          target.src = `https://flagcdn.com/${size}/${code}.png`;
        } else {
          setHasError(true);
        }
      }}
      style={{
        width: '20px',
        height: '15px',
        objectFit: 'cover',
        borderRadius: '2px',
        flexShrink: 0,
        ...style,
      }}
      className={className}
    />
  );
};

export default Flag;
