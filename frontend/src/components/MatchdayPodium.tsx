import { memo, useSyncExternalStore } from 'react';
import StickerCard from './StickerCard';
import { UserAvatar } from './Avatar';
import { usePodiumSwap } from '../hooks/usePodiumSwap';
import type { LeaderboardRow } from '../hooks/useLeaderboard';

/** Puntos que cuentan para el podio: el total o los de la jornada elegida. */
export type PodiumScore = 'total' | 'matchday';

/**
 * Tres primeros puestos por puntos entre los que han pagado, con los empates juntos. Igual que
 * las medallas de la tabla: cuenta también quien va tercero con 0 puntos. Sin podio mientras
 * nadie ha puntuado, para no mostrar un empate de toda la liga a cero.
 */
export function podiumPlaces(rows: LeaderboardRow[], by: PodiumScore = 'total') {
  const eligible = rows.filter((row) => row.paid);
  const scoreOf = (row: LeaderboardRow) => Number(row.points[by]) || 0;
  const scores = [...new Set(eligible.map(scoreOf))].sort((a, b) => b - a).slice(0, 3);
  if (!scores.length || scores[0] <= 0) return [];
  return scores.map((score) => ({
    score,
    leaders: eligible.filter((row) => scoreOf(row) === score),
  }));
}

/** Caras que caben en la pila de un empate; el resto se cuenta en un «+N». */
export const TIE_FACES = 3;

/** «Ana y Luis», «Ana, Luis y Sara» o, si son más, «Ana, Luis y 3 más». */
export function tieNames(names: string[]) {
  if (names.length <= 1) return names[0] ?? '';
  const shown = names.length > TIE_FACES ? names.slice(0, 2) : names.slice(0, -1);
  const rest = names.length > TIE_FACES ? `${names.length - 2} más` : names[names.length - 1];
  return `${shown.join(', ')} y ${rest}`;
}

/** En el móvil el cromo es estrecho: las caras del empate, más pequeñas, para que se vean todas. */
const NARROW = '(max-width: 480px)';
export function useNarrow() {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window.matchMedia !== 'function') return () => {};
      const mq = window.matchMedia(NARROW);
      mq.addEventListener?.('change', onChange);
      return () => mq.removeEventListener?.('change', onChange);
    },
    () => typeof window.matchMedia === 'function' && window.matchMedia(NARROW).matches,
    () => false,
  );
}

/** Podio de la clasificación, el mismo en todos los formatos de liga. */
export default memo(function MatchdayPodium({
  rows,
  by = 'total',
  label = 'Podio de la clasificación general',
}: {
  rows: LeaderboardRow[];
  by?: PodiumScore;
  label?: string;
}) {
  const places = podiumPlaces(rows, by);
  const placeKey = (leaders: LeaderboardRow[]) => leaders.map((row) => row.key).join('|');
  const list = usePodiumSwap<HTMLUListElement>(`${by}:${places.map((p) => placeKey(p.leaders))}`);
  const narrow = useNarrow();
  if (places.length === 0) return null;

  return (
    <section className="matchday-podium" aria-label={label}>
      <ul className="ranking-podium" ref={list}>
        {places.map(({ score, leaders }, index) => {
          const tied = leaders.length > 1;
          const hidden = leaders.length - TIE_FACES;
          const faceSize = narrow ? (index === 0 ? 36 : 30) : index === 0 ? 52 : 40;
          const faces = leaders.slice(0, hidden > 0 ? TIE_FACES - 1 : TIE_FACES);
          return (
            <li
              key={placeKey(leaders)}
              data-flip-key={placeKey(leaders)}
              className={`ranking-podium-place ranking-podium-place-${index + 1}`}
            >
              <StickerCard
                leader={{
                  rank: index + 1,
                  name: tied ? tieNames(leaders.map((row) => row.name)) : leaders[0].name,
                  userId: leaders[0].userId,
                  avatarUrl: leaders[0].avatarUrl,
                  total: score,
                }}
                featured={index === 0}
                compact
                zoomable
                player={
                  tied
                    ? undefined
                    : {
                        name: leaders[0].name,
                        userId: leaders[0].userId,
                        avatarUrl: leaders[0].avatarUrl,
                        predictionId: leaders[0].id,
                      }
                }
                avatar={
                  tied ? (
                    <div
                      className="matchday-podium-faces"
                      title={leaders.map((row) => row.name).join(', ')}
                    >
                      {/* El primero del empate, encima; los demás, cada uno un poco detrás, en el
                          orden de los nombres de debajo. El «+N» queda al fondo. */}
                      {faces.map((row, face) => (
                        <span key={row.key} style={{ zIndex: faces.length - face + 1 }}>
                          <UserAvatar
                            url={row.avatarUrl}
                            userId={row.userId}
                            name={row.name}
                            size={faceSize}
                          />
                        </span>
                      ))}
                      {hidden > 0 && (
                        <span
                          className="matchday-podium-more"
                          style={{ width: faceSize, height: faceSize, zIndex: 1 }}
                          aria-hidden="true"
                        >
                          +{hidden + 1}
                        </span>
                      )}
                    </div>
                  ) : undefined
                }
              >
                {tied && <span className="matchday-podium-tie">Empate · {leaders.length}</span>}
              </StickerCard>
            </li>
          );
        })}
      </ul>
    </section>
  );
});
