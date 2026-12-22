import { pointsUnit } from '../../../utils/points';
import { useFlip } from '../../../hooks/useFlip';
import type { ParticipantScore } from '../../../types/api';
import EmptyIllustration from '../../EmptyIllustration';
import LoadError from '../../LoadError';
import MiniRow from './MiniRow';
import PanelHeader from './PanelHeader';
import PredictButton from './PredictButton';

const rowKey = (participant: ParticipantScore, index: number) =>
  String(participant.id ?? `member-${participant.userId ?? index}`);

/**
 * Los primeros de la liga. Si quedas fuera, tu fila ocupa la última: siempre te ves. Quien tiene la
 * cuota pendiente no tiene puesto: va detrás de los que sí, como en el ranking.
 */
function topOf(participants: ParticipantScore[], me: ParticipantScore | undefined, limit: number) {
  const first = [...participants]
    .sort((a, b) => Number(Boolean(a.pending)) - Number(Boolean(b.pending)))
    .slice(0, limit);
  return me && limit > 0 && !first.includes(me) ? [...first.slice(0, limit - 1), me] : first;
}

export default function RankingPanel({
  participants,
  ranks,
  me,
  limit,
  pending,
  onSeeAll,
  onPredict,
  failed = false,
  onRetry,
}: {
  participants: ParticipantScore[];
  /** Puesto de cada uno: los empatados lo comparten y quien debe la cuota no tiene. */
  ranks: ReadonlyMap<ParticipantScore, number | null>;
  me?: ParticipantScore;
  limit: number;
  pending: number;
  onSeeAll: () => void;
  onPredict: () => void;
  /** No se ha podido cargar: no es que no haya puntuaciones. */
  failed?: boolean;
  onRetry?: () => unknown;
}) {
  const rows = topOf(participants, me, limit);
  // Solo en la liga y sin puntos, una fila con tu 0 no dice nada: se enseña qué saldrá aquí. Con
  // amigos se ve la lista aunque vayan a cero, porque enseña quién está en la liga.
  const showRanking = rows.length > 1 || rows.some((p) => (p.total || 0) > 0);
  // Se desliza al cambiar el orden o quién la forma.
  const flip = useFlip<HTMLOListElement>(
    rows.map((p) => `${p.id ?? p.userId}:${p.total ?? 0}`).join('|'),
  );
  return (
    <div className="home-summary-panel flat-panel p-4">
      <PanelHeader title="Ranking" onSeeAll={onSeeAll} />
      {showRanking ? (
        <ol
          ref={flip}
          className="flex flex-col gap-1.5 m-0 p-0 list-none"
          aria-label="Top del ranking"
        >
          {rows.map((p, index) => {
            const isMe = p === me;
            return (
              <MiniRow
                key={rowKey(p, index)}
                rank={ranks.get(p) ?? '-'}
                name={`${p.name}${isMe ? ' (Tú)' : ''}`}
                value={`${p.total || 0} ${pointsUnit(p.total || 0)}`}
                points={p.total || 0}
                flipKey={rowKey(p, index)}
                highlighted={isMe}
                player={{
                  name: p.name,
                  userId: p.userId,
                  avatarUrl: p.avatarUrl,
                  predictionId: p.id,
                }}
              />
            );
          })}
        </ol>
      ) : failed ? (
        <LoadError message="No se pudo cargar la clasificación." onRetry={onRetry} />
      ) : (
        <div className="text-center p-2">
          <EmptyIllustration kind="ranking" className="is-compact" />
          <p className="m-0 font-bold text-main text-balance">Aún no hay puntuaciones</p>
          <p className="mt-1 mb-0 text-muted text-[0.875rem] text-pretty">
            El ranking se llena con los primeros resultados.
          </p>
          {pending > 0 && <PredictButton pending={pending} onClick={onPredict} className="mt-3" />}
        </div>
      )}
    </div>
  );
}
