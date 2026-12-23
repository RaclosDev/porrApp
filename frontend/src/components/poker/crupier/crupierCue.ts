/** Lo que el crupier puede hacer con cada aviso del torneo. */
export type CrupierAction =
  'aviso' | 'pausa' | 'gracias' | 'campana' | 'revolver' | 'caja' | 'despertar' | 'eliminado';

/** Orden de hacer un gesto; con `audioDelay`, su golpe cae cuando suena el aviso, esos segundos después. */
export interface CrupierCue {
  id: number | string;
  action: CrupierAction;
  audioDelay?: number;
}
