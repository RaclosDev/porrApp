import type { PokerPlace, PokerSession } from '../../services/endpoints/poker';

/** Lo que se busca en el mapa: la dirección si la hay; si no, el nombre del sitio. */
const mapQuery = (place: PokerPlace) => encodeURIComponent(place.address || place.name);

/** Enlace universal de Google Maps: abre la app en el móvil y la web en el ordenador. */
export const googleMapsUrl = (place: PokerPlace) =>
  `https://www.google.com/maps/search/?api=1&query=${mapQuery(place)}`;

export const wazeUrl = (place: PokerPlace) => `https://waze.com/ul?q=${mapQuery(place)}`;

export const appleMapsUrl = (place: PokerPlace) => `https://maps.apple.com/?q=${mapQuery(place)}`;

/** Texto para mandar por mensaje: el sitio, su dirección y el enlace al mapa. */
export const placeShareText = (place: PokerPlace) =>
  [place.name, place.address, googleMapsUrl(place)].filter(Boolean).join('\n');

/** Lo escrito en el formulario, recortado; null si no se ha puesto nada. */
export function placeFrom(name: string, address: string): PokerPlace | null {
  const cleanName = name.trim();
  const cleanAddress = address.trim();
  if (!cleanName && !cleanAddress) return null;
  return cleanName
    ? { name: cleanName, address: cleanAddress || null }
    : { name: cleanAddress, address: null };
}

/** Sitios donde ya se ha jugado, sin repetir y en el orden recibido, para elegirlos de un toque. */
export function savedPlaces(sessions: PokerSession[], limit = 4): PokerPlace[] {
  const seen = new Set<string>();
  const places: PokerPlace[] = [];
  for (const { place } of sessions) {
    const key = place?.name.toLocaleLowerCase('es');
    if (!place || !key || seen.has(key)) continue;
    seen.add(key);
    places.push(place);
  }
  return places.slice(0, limit);
}
