import type { ReactNode } from 'react';
import CardViewer from './CardViewer';

interface Stat {
  label: string;
  value: string;
  /** Tono del valor: ganancia o pérdida. */
  tone?: string;
}

interface RecentResult {
  key: string | number;
  /** `null` si no hay puesto que enseñar: nadie puntuó. Va con `detail`. */
  place: number | null;
  /** El puesto lleva medalla (oro, plata o bronce). */
  podium: boolean;
  title: string;
  /** Lo que acompaña al puesto: los puntos de esa jornada. */
  detail?: string;
}

interface Props {
  /** Nombre accesible del cromo abierto. */
  label: string;
  name: string;
  rank: number | null;
  avatar: ReactNode;
  /** Sus números; sin ellos se enseña `empty`. */
  stats?: Stat[];
  /** Línea a rotulador bajo el nombre. */
  summary?: ReactNode;
  /** Lo que cada clase de liga añade antes y después de los números. */
  beforeStats?: ReactNode;
  afterStats?: ReactNode;
  recent?: { title: string; label: string; items: RecentResult[] };
  /** Lo que se dice cuando aún no hay números. */
  empty: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
}

/**
 * Cromo de un jugador en grande: puesto, cara, nombre, sus números y sus últimos resultados. Es el
 * mismo en todas las clases de liga; cada una calcula sus números y se los pasa.
 */
export default function PersonCard({
  label,
  name,
  rank,
  avatar,
  stats,
  summary,
  beforeStats,
  afterStats,
  recent,
  empty,
  footer,
  onClose,
}: Props) {
  return (
    <CardViewer label={label} onClose={onClose}>
      <div className={`sticker player-card${rank === 1 ? ' sticker-featured' : ''}`}>
        {rank !== null && <span className="sticker-rank">{rank}.º</span>}
        {avatar}
        <h2 className="poster-title player-card-name">{name}</h2>
        {stats ? (
          <>
            {summary}
            {beforeStats}
            <dl className="player-card-stats">
              {stats.map((stat) => (
                <div key={stat.label}>
                  <dt>{stat.label}</dt>
                  <dd className={stat.tone || undefined}>{stat.value}</dd>
                </div>
              ))}
            </dl>
            {afterStats}
            {recent && recent.items.length > 0 && (
              <div className="player-card-recent">
                <p>{recent.title}</p>
                <ol aria-label={recent.label}>
                  {recent.items.map((entry) => (
                    <li
                      key={entry.key}
                      className={entry.podium ? `is-podium-${entry.place}` : undefined}
                      title={entry.title}
                    >
                      {entry.detail ? (
                        <>
                          {entry.place !== null && <b>{entry.place}.º</b>}
                          <span>{entry.detail}</span>
                        </>
                      ) : (
                        `${entry.place}.º`
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </>
        ) : (
          empty
        )}
        {footer}
      </div>
    </CardViewer>
  );
}
