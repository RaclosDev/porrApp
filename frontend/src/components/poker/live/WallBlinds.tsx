import type { CSSProperties } from 'react';
import type { BlindLevel } from '../../../services/endpoints/poker';
import AnimatedNumber from '../../AnimatedNumber';
import { chipsRounded } from '../pokerFormat';
import { useLevelFlash } from '../useLevelFlash';
import { blindParts, wallChars } from './wallText';

/** Cifra de la pared junto al crupier: encoge para caber en su columna y nunca parte las ciegas. */
export default function WallBlinds({
  level,
  className,
}: {
  level: BlindLevel;
  className?: string;
}) {
  const parts = blindParts(level);
  // Destello corto cuando cambian las ciegas (el nivel); la primera vez no.
  const flash = useLevelFlash(`${level.small}/${level.big}/${level.ante ?? 0}`);
  return (
    <dd
      className={`${className ?? ''}${flash ? ' is-flash' : ''}`.trim() || undefined}
      style={{ '--wall-chars': wallChars(...parts) } as CSSProperties}
    >
      {level.big === 0 ? (
        <span className="poker-wall-chunk">{parts[0]}</span>
      ) : (
        <>
          <span className="poker-wall-chunk">
            <AnimatedNumber value={level.small} format={chipsRounded} /> /{' '}
            <AnimatedNumber value={level.big} format={chipsRounded} />
          </span>
          {level.ante ? (
            <>
              {' '}
              <span className="poker-wall-chunk">
                · ante <AnimatedNumber value={level.ante} format={chipsRounded} />
              </span>
            </>
          ) : null}
        </>
      )}
    </dd>
  );
}
