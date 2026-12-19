import { lazy, Suspense, useId, useState, type ReactNode } from 'react';
import type { CrupierCue } from './crupier/Crupier';
import { Crupier3D, crupier3dEnabled } from './crupier/Crupier3D';

/** El crupier dibujado solo hace falta donde el navegador no puede con la escena 3D: se descarga entonces. */
const Crupier = lazy(() =>
  import('./crupier/Crupier').then((module) => ({ default: module.Crupier })),
);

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
  // La escena 3D entera va detrás de todo el escenario y aquí queda solo el hueco del crupier.
  const [failed3d, setFailed3d] = useState(false);
  const use3d = !scene && !failed3d && crupier3dEnabled();
  const figure =
    scene ??
    (use3d ? (
      <div className="poker-empty-crupier poker-empty-3dspace" aria-hidden="true" />
    ) : (
      <Suspense
        fallback={<div className="poker-empty-crupier poker-empty-3dspace" aria-hidden="true" />}
      >
        <Crupier
          bare
          holding={holding}
          asleep={asleep}
          cue={cue}
          paused={paused}
          auto={!holding}
          className="poker-empty-crupier"
        />
      </Suspense>
    ));
  return (
    <section
      className={['poker-felt poker-empty', use3d && 'poker-empty-3d', className]
        .filter(Boolean)
        .join(' ')}
      aria-labelledby={heading ? headingId : undefined}
      aria-label={heading ? undefined : (title ?? undefined)}
    >
      <div className="poker-empty-stage">
        {use3d && (
          <Crupier3D cue={cue} asleep={asleep} holding={holding} onFail={() => setFailed3d(true)} />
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
