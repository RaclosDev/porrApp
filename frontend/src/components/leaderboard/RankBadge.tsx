/**
 * Puesto de una fila del ranking. El podio (solo con puntos) lleva el número en una casilla de oro,
 * plata o bronce, como en la Tabla; el resto, el número a secas.
 */
export default function RankBadge({
  rank,
  points,
}: {
  rank: number | '-' | undefined;
  points: number;
}) {
  if (typeof rank === 'number' && rank <= 3 && points > 0) {
    return <span className={`lb-rank is-podium-${rank}`}>{rank}</span>;
  }
  return <span className="lb-rank">{rank ?? '-'}</span>;
}
