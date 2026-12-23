/** Lados que sirve el servidor (`Thumbnails.java`); con cualquier otro devuelve la original. */
const SIDES = [144, 384];

/** Fotos de perfil y de liga de esta app; las de otros sitios y las de la demo no tienen versión pequeña. */
const OWN_PHOTO = /^\/api\/(?:users\/\d+\/avatar|groups\/\d+\/image)\/[^/?#]+$/;

/** La dirección de la foto en el tamaño justo para pintarla a `size` píxeles en esta pantalla. */
export function sizedPhoto(
  url: string | null | undefined,
  size: number,
): string | null | undefined {
  if (!url || !OWN_PHOTO.test(url)) return url;
  const pixels = size * Math.min(window.devicePixelRatio || 1, 3);
  const side = SIDES.find((candidate) => candidate >= pixels);
  return side ? `${url}?s=${side}` : url;
}
