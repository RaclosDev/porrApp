import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import type { Group } from '../../../types/api';
import { useActiveLeague, useLeagueRanking, useSession } from '../../../context/leagueData';
import {
  fetchGroupMembers,
  fetchLeaguePrizes,
  removeLeaguePrizes,
  saveLeaguePrizes,
} from '../../../services/api';
import type { PrizesConfig } from '../../../services/endpoints/prizes';
import { queryKeys } from '../../../services/queryKeys';
import { myLeagueSummariesQuery } from '../../../services/queries';
import { confirmAction } from '../../../utils/confirmAction';
import { errorMessage } from '../../../utils/errors';
import { prizePlayers, prizeRounds } from '../../../utils/prizes';
import PaperLoading from '../../PaperLoading';
import SheetDialog from '../../SheetDialog';
import PrizesForm from './PrizesForm';
import PrizesView from './PrizesView';
import { roundNoun } from './prizeText';
import '../../../styles/prizes.css';

interface Props {
  league: Group;
  administers: boolean;
  onClose: () => void;
}

/** Calculadora de premios de una porra: quién va ganando el bote y, para quien administra, sus ajustes. */
export default function PrizesDialog({ league, administers, onClose }: Props) {
  const queryClient = useQueryClient();
  const { isAuthenticated } = useSession();
  const { leagueKind } = useActiveLeague();
  const { leaderboardData, leaderboardMatchdays, loadingLeaderboard } = useLeagueRanking();
  const [editing, setEditing] = useState(false);
  const queryKey = queryKeys.leaguePrizes(league.id);
  const { data, isPending, error } = useQuery({
    queryKey,
    queryFn: () => fetchLeaguePrizes(league.id),
  });
  const { data: summaries } = useQuery(myLeagueSummariesQuery(isAuthenticated));
  const ended = Boolean(
    league.seasonEnded || summaries?.find((summary) => summary.groupId === league.id)?.finished,
  );

  const rounds = useMemo(
    () => prizeRounds(leaderboardMatchdays, league.poolFormat, league.seasonPhases),
    [leaderboardMatchdays, league.poolFormat, league.seasonPhases],
  );
  // De los miembros solo se usa cuándo entraron; si fallan, cuentan todos como si estuvieran desde el principio.
  const { data: members, isPending: loadingMembers } = useQuery({
    queryKey: queryKeys.groupMembers(league.id),
    queryFn: () => fetchGroupMembers(league.id),
  });
  const players = useMemo(() => prizePlayers(leaderboardData, members), [leaderboardData, members]);
  const noun = roundNoun(rounds, leagueKind === 'fightCard');

  const save = useMutation({
    mutationFn: (config: PrizesConfig) => saveLeaguePrizes(league.id, config),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKey, saved);
      setEditing(false);
    },
    onError: (failure) => toast.error(errorMessage(failure, 'No se pudieron guardar los premios')),
  });
  const remove = useMutation({
    mutationFn: () => removeLeaguePrizes(league.id),
    onSuccess: () => {
      queryClient.setQueryData(queryKey, { config: null });
      onClose();
    },
    onError: (failure) => toast.error(errorMessage(failure, 'No se pudieron quitar los premios')),
  });

  const askRemove = async () => {
    const confirmed = await confirmAction({
      title: '¿Quitar los premios?',
      message: 'La liga se queda sin calculadora. Los puntos no cambian.',
      confirmLabel: 'Quitar premios',
    });
    if (confirmed) remove.mutate();
  };

  const config = data?.config ?? null;
  const showForm = administers && !isPending && !error && (editing || !config);

  // Solo la primera carga tapa el contenido: si el ranking se vuelve a pedir, lo escrito no se pierde.
  const [ready, setReady] = useState(false);
  if (!ready && !isPending && !loadingLeaderboard && !loadingMembers) setReady(true);

  let body;
  if (isPending || ((loadingLeaderboard || loadingMembers) && !ready)) {
    body = <PaperLoading label="Cargando premios" embedded />;
  } else if (error) {
    body = (
      <p className="sheet-dialog-status" role="alert">
        {errorMessage(error, 'No se pudieron cargar los premios.')}
      </p>
    );
  } else if (showForm) {
    body = (
      <PrizesForm
        config={config}
        rounds={rounds}
        noun={noun}
        playerCount={players.length}
        saving={save.isPending || remove.isPending}
        onSave={(next) => save.mutate(next)}
        onCancel={config ? () => setEditing(false) : undefined}
        onRemove={config ? () => void askRemove() : undefined}
      />
    );
  } else if (config) {
    body = (
      <PrizesView
        config={config}
        rounds={rounds}
        players={players}
        ended={ended}
        noun={noun}
        saving={save.isPending}
        onEdit={administers ? () => setEditing(true) : undefined}
        onSave={administers ? (next) => save.mutateAsync(next) : undefined}
      />
    );
  } else {
    body = (
      <p className="sheet-dialog-status">Quien administra la liga todavía no ha puesto premios.</p>
    );
  }

  return (
    <SheetDialog
      title="Premios"
      subtitle={league.name}
      onClose={onClose}
      // Con pestañas, siempre del mismo alto: si no, se mueven al cambiar de una a otra.
      className={config || showForm ? 'h-[85dvh]' : undefined}
    >
      {/* Otra clave al cambiar de pantalla: cada una empieza arriba, no donde se quedó la anterior. */}
      <div key={showForm ? 'form' : 'view'} className="sheet-dialog-body prizes">
        {body}
      </div>
    </SheetDialog>
  );
}
