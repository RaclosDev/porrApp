import { useId, useState, type ReactNode } from 'react';
import { Crupier3D, canRender3d } from './crupier/Crupier3D';
import type { CrupierCue } from './crupier/crupierCue';
import { CrupierStill } from './crupier/CrupierStill';

/**
 * Mesa sin torneo: la tarjeta entera es la escena del crupier, con su pared arriba y la mesa de lado a lado, y debajo
 * la llamada a preparar el siguiente.
 */
export default function PokerFreeTable({
  heading,
  title = 'La mesa está libre',
  className,
  sides,
  holding = false,
  asleep = false,
  cue = null,
  paused = false,
  corner,
  scene,
  children,
}: {
  /** Título pintado en la pared, sobre el crupier, cuando no lo pone ya el panel que la contiene. */
  heading?: ReactNode;
  /** Rótulo grande bajo la mesa; con torneo programado, su fecha. */
  title?: string | null;
  className?: string;
  /** Lo que va pintado en la pared a cada lado del crupier. */
  sides?: [ReactNode, ReactNode];
  /** El crupier sujeta el cartel que va justo debajo, en `children`. */
  holding?: boolean;
  /** Con el torneo en marcha: duerme en los descansos y reacciona a los avisos. */
  asleep?: boolean;
  cue?: CrupierCue | null;
  /** El crupier se para mientras otra vista tapa la tarjeta. */
  paused?: boolean;
  /** Botón pequeño en la esquina de arriba a la derecha de la pared (p. ej. editar el torneo). */
  corner?: ReactNode;
  /** Otro dibujo en vez del crupier: la mesa de la liga de juegos. */
  scene?: ReactNode;
  children: ReactNode;
}) {
  const headingId = useId();
  // La escena 3D entera va detrás de todo el escenario y aquí queda solo el hueco del crupier, con su imagen
  // fija hasta que la escena se pinta (o para siempre, si no llega a pintarse).
  const [live, setLive] = useState(false);
  const figure = scene ?? (
    <div className="poker-empty-crupier poker-empty-3dspace" aria-hidden="true">
      {!live && <CrupierStill asleep={asleep} holding={holding} />}
    </div>
  );
  return (
    <section
      className={['poker-felt poker-empty', !scene && 'poker-empty-3d', className]
        .filter(Boolean)
        .join(' ')}
      aria-labelledby={heading ? headingId : undefined}
      aria-label={heading ? undefined : (title ?? undefined)}
    >
      <div className="poker-empty-stage">
        {!scene && canRender3d() && (
          <Crupier3D
            cue={cue}
            asleep={asleep}
            holding={holding}
            paused={paused}
            onLive={() => setLive(true)}
          />
        )}
        {corner && <div className="poker-empty-corner">{corner}</div>}
        {heading && <h2 id={headingId}>{heading}</h2>}
        {sides ? (
          <div className="poker-empty-row">
            <div className="poker-empty-side">{sides[0]}</div>
            {figure}
            <div className="poker-empty-side">{sides[1]}</div>
          </div>
        ) : (
          figure
        )}
      </div>
      {title && <p className="poster-title poker-empty-title first-letter:uppercase">{title}</p>}
      {children}
    </section>
  );
}
