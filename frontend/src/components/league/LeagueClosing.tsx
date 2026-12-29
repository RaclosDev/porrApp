import { useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Share2 } from 'lucide-react';
import { useActiveLeague, useSession } from '../../context/leagueData';
import { useLeaderboard } from '../../hooks/useLeaderboard';
import { leaderboardQuery, myLeagueSummariesQuery } from '../../services/queries';
import { queryKeys } from '../../services/queryKeys';
import { useCopiedFlag } from '../../hooks/useCopiedFlag';
import { copyWithToast } from '../../utils/leagueInvite';
import { celebrate } from '../../utils/celebrate';
import {
  closingHeadline,
  closingLink,
  closingResultText,
  closingShareText,
  leagueClosing,
} from '../../utils/leagueClosing';
import InkStamp from '../InkStamp';
import MatchdayPodium from '../MatchdayPodium';

/** Una clasificación recién pedida (al abrir la app va a la vez que el resumen) no se vuelve a pedir. */
const FRESH_MS = 2_000;

/**
 * Cierre de una liga terminada, en lo alto de su inicio: campeón, podio, cómo ha quedado el usuario y
 * un resumen para compartir. Solo lo ven sus miembros: que ha terminado lo dice el resumen de «mis ligas».
 */
export default function LeagueClosing() {
  const { isAuthenticated, activeGroupId, userId } = useSession();
  const { activeGroupName, activeCompetitionName } = useActiveLeague();
  const { data: summaries } = useQuery(myLeagueSummariesQuery(isAuthenticated));
  const finished = Boolean(
    activeGroupId &&
    summaries?.find((summary) => String(summary.groupId) === String(activeGroupId))?.finished,
  );
  // El resumen dice que ha terminado antes de que llegue la clasificación con el último resultado, y la guardada
  // daría por ganador a quien iba primero. Si no llega tras los reintentos, vale la que haya.
  const client = useQueryClient();
  const { isPending: settling } = useQuery({
    queryKey: queryKeys.leaderboardFinal(activeGroupId),
    queryFn: () =>
      client
        .fetchQuery({ ...leaderboardQuery(String(activeGroupId)), staleTime: FRESH_MS })
        .then(() => true),
    enabled: finished,
    staleTime: Infinity,
  });
  // Si se quita el último resultado, el próximo final vuelve a esperar a la suya.
  const reopened = Boolean(summaries) && !finished;
  useEffect(() => {
    if (reopened) client.removeQueries({ queryKey: queryKeys.leaderboardFinal(activeGroupId) });
  }, [reopened, client, activeGroupId]);
  const { generalValidResults, loading: loadingRows } = useLeaderboard();
  const loading = loadingRows || settling;
  const [copied, flag] = useCopiedFlag<'summary'>();
  const closing = useMemo(
    () => leagueClosing(generalValidResults, userId),
    [generalValidResults, userId],
  );

  // Hito raro (O6): acabar la liga como campeón. Una vez por liga y persona.
  const champion = finished && !loading && closing.me?.rank === 1 && closing.me.points > 0;
  useEffect(() => {
    if (!champion || !activeGroupId || !userId) return;
    celebrate({ key: `league-champion:${activeGroupId}:${userId}` });
  }, [champion, activeGroupId, userId]);

  if (!finished || !activeGroupId || loading) return null;

  const leagueName = activeGroupName || 'La liga';

  const share = async () => {
    const text = closingShareText(closing, leagueName, activeCompetitionName);
    const url = closingLink(activeGroupId);
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: `Final de ${leagueName}`, text, url });
        return;
      } catch (error) {
        // Cancelar el diálogo nativo no debe copiar el resumen por sorpresa.
        if ((error as Error)?.name === 'AbortError') return;
      }
    }
    if (await copyWithToast(`${text}\n${url}`, 'Resumen copiado')) flag('summary');
  };

  return (
    <section
      className="league-closing paper-panel album-sheet"
      aria-labelledby="league-closing-title"
    >
      <InkStamp tone="gold" size="md">
        Liga terminada
      </InkStamp>
      <h2 id="league-closing-title" className="league-closing-title poster-title">
        {closingHeadline(closing.champions, leagueName)}
      </h2>
      <MatchdayPodium rows={generalValidResults} label="Podio final" />
      {closing.places.length === 0 && (
        <p className="league-closing-result">Nadie ha puntuado en esta liga.</p>
      )}
      {closing.me && <p className="league-closing-result">{closingResultText(closing.me)}</p>}
      {/* Acciones del cierre. Aquí irá «Repetir liga» cuando una liga pueda seguir en otra temporada. */}
      <div className="league-closing-actions">
        <button type="button" className="league-closing-share" onClick={share}>
          {copied ? (
            <>
              <span className="icon-swap">
                <Check size={18} aria-hidden="true" />
              </span>
              Copiado
            </>
          ) : (
            <>
              <Share2 size={18} aria-hidden="true" />
              Compartir resultado
            </>
          )}
        </button>
        <Link to="/ranking" className="league-closing-link">
          Ver clasificación
        </Link>
      </div>
    </section>
  );
}
