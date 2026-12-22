const ESPN_IMAGE = /^https:\/\/a\.espncdn\.com(\/i\/(teamlogos|headshots)\/[^?#]+)$/;

const ESPN_CREST = /^(https:\/\/a\.espncdn\.com\/i\/teamlogos\/[^?#]+)\/500\//;

/** El mismo escudo de ESPN dibujado para fondo oscuro; `null` si no es un escudo suyo. */
export const darkTeamLogo = (url: string): string | null =>
  ESPN_CREST.test(url) ? url.replace(ESPN_CREST, '$1/500-dark/') : null;

/** Lado en píxeles pedido: cubre los escudos y caras más grandes de la app en pantallas 2x. */
const LOGO_PX = 96;

/**
 * Los escudos y las caras de luchadores de ESPN llegan a 350-500 px (hasta 330 KB cada uno)
 * y la app los pinta a 20-48 px. Su redimensionador devuelve la misma imagen al tamaño pedido;
 * las caras solo fijan el ancho para no deformarse. El lado (`px`) se ajusta a cómo se pinta cada
 * imagen: 96 por defecto. El resto de URLs no cambia.
 */
export const smallTeamLogo = (url: string, px: number = LOGO_PX): string => {
  const match = ESPN_IMAGE.exec(url);
  if (!match) return url;
  const size = match[2] === 'headshots' ? `&w=${px}` : `&w=${px}&h=${px}`;
  return `https://a.espncdn.com/combiner/i?img=${match[1]}${size}`;
};
