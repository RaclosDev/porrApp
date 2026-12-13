/** Puesto con medalla para los tres primeros. */
export function PlaceBadge({ place }: { place: number }) {
  return (
    <span className={`poker-place-badge${place <= 3 ? ` is-podium-${place}` : ''}`}>{place}</span>
  );
}
