import './crupier.css';

/** Cada postura, sacada de la escena 3D con `npm run crupier:render`. */
const STILLS = {
  normal: '/poker/crupier-normal.webp',
  dormido: '/poker/crupier-dormido.webp',
  cartel: '/poker/crupier-cartel.webp',
} as const;

/** Adelanta la imagen fija al entrar en la liga: es lo primero que se ve en la mesa. */
export function warmCrupierStill() {
  new Image().src = STILLS.normal;
}

/**
 * El crupier quieto, encajado donde lo pinta la escena 3D. Se ve mientras esta se carga y se queda donde
 * el navegador no puede con ella: el aviso ya está escrito al lado.
 */
export function CrupierStill({ asleep, holding }: { asleep: boolean; holding: boolean }) {
  return (
    <div className="crupier-still">
      <img
        src={STILLS[asleep ? 'dormido' : holding ? 'cartel' : 'normal']}
        alt=""
        width={768}
        height={547}
        draggable={false}
      />
    </div>
  );
}
