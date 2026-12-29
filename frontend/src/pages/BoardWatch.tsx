import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import LoadError from '../components/LoadError';
import PaperLoading from '../components/PaperLoading';
import MatchSheet from '../components/board/MatchSheet';
import { RosterFaces } from '../components/RosterFaces';
import '../styles/poker.css';
import { fetchWatch } from '../services/endpoints/board';
import { isApiError } from '../services/apiError';
import { queryKeys } from '../services/queryKeys';
import { errorMessage } from '../utils/errors';

/**
 * Una partida en directo para quien no tiene cuenta: el enlace o QR que se pasa en la mesa. Solo se ve;
 * se actualiza sola cada pocos segundos y deja de verse medio día después de terminar.
 */
export default function BoardWatch() {
  const { token = '' } = useParams();
  const watch = useQuery({
    queryKey: queryKeys.boardWatch(token),
    queryFn: () => fetchWatch(token),
    // Terminada se mira de vez en cuando, por si la reabren; si ya no está, se deja de preguntar.
    refetchInterval: ({ state }) => {
      if (isApiError(state.error, 404) || !state.data) return false;
      return state.data.match.status === 'PLAYING' ? 5000 : 30_000;
    },
    retry: false,
  });
  const names = useMemo(() => {
    const map = new Map<number, string>();
    for (const side of watch.data?.match.sides ?? []) {
      side.playerIds.forEach((id, index) => map.set(id, side.playerNames[index] ?? '?'));
    }
    return map;
  }, [watch.data]);

  if (watch.isPending) return <PaperLoading label="Cargando la partida" />;
  const gone = isApiError(watch.error, 404);
  if (gone || !watch.data) {
    return (
      <section className="view-section active create-league">
        <div className="paper-panel album-sheet create-league-sheet">
          <h1 className="poster-title create-league-title">
            {gone ? 'Partida no disponible' : 'No hemos podido abrir la partida'}
          </h1>
          {gone ? (
            <p role="alert">Esta partida ya no se puede ver</p>
          ) : (
            <LoadError
              message={errorMessage(watch.error, 'Vuelve a intentarlo.')}
              onRetry={watch.refetch}
            />
          )}
          <Link to="/" className="glass-btn create-league-nav-btn">
            Ir a porrApp
          </Link>
        </div>
      </section>
    );
  }
  const match = watch.data.match;

  return (
    <RosterFaces players={[...names.keys()].map((id) => ({ id }))}>
      <section className="poker board board-play board-watch">
        <header className="create-league-header tracker-head">
          <div>
            <h1 className="m-0 poster-title text-[1.75rem] text-[var(--text-main)]">
              {match.gameName}
            </h1>
            <p className="create-league-progress">
              {match.leagueName} · {match.status === 'PLAYING' ? 'en directo' : 'terminada'}
            </p>
          </div>
        </header>
        <section className="paper-panel album-sheet poker-panel">
          <MatchSheet match={match} names={names} />
        </section>
        <p className="poker-note board-center">
          ¿Quieres apuntar tú también? Pide el enlace de la liga a quien la lleva, o monta la tuya.
        </p>
        <a className="glass-btn primary-btn board-watch-cta" href="/">
          Crear mi liga gratis
        </a>
      </section>
    </RosterFaces>
  );
}
