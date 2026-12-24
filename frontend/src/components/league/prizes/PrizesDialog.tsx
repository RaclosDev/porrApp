import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import type { Group } from '../../../types/api';
import { useActiveLeague, useLeagueRanking, useSession } from '../../../context/leagueData';
import { fetchGroupMembers, fetchLeaguePrizes, removeLeaguePrizes } from '../../../services/api';
import type { PrizesConfig } from '../../../services/endpoints/prizes';
import { queryKeys } from '../../../services/queryKeys';
import { myLeagueSummariesQuery } from '../../../services/queries';
import { confirmAction } from '../../../utils/confirmAction';
import { errorMessage } from '../../../utils/errors';
import {
  mergePrizes,
  previewPeriod,
  keptPeriods,
  prizePeriods,
  prizePlayers,
  prizeRounds,
  withPaidKept,
} from '../../../utils/prizes';
import PaperLoading from '../../PaperLoading';
import SheetDialog from '../../SheetDialog';
import PrizesForm from './PrizesForm';
import PrizesView from './PrizesView';
import { roundNoun } from './prizeText';
import { PrizesClash, savePrizes, type PrizesChange } from './savePrizes';
import '../../../styles/prizes.css';

interface Props {
  league: Group;
  administers: boolean;
  onClose: () => void;
}

/** Los ajustes abiertos. */
interface OpenForm {
  /** Lo guardado al abrirlos: lo que ha cambiado desde entonces es de otra persona. */
  saved: PrizesConfig | null;
  /** Con lo que se rellenan; tras un choque, lo suyo más lo mío que no choca. */
  draft: PrizesConfig | null;
}

/** Calculadora de premios de una porra: quién va ganando el bote y, para quien administra, sus ajustes. */
export default function PrizesDialog({ league, administers, onClose }: Props) {
  const queryClient = useQueryClient();
  const { isAuthenticated } = useSession();
  const { leagueKind } = useActiveLeague();
  const { leaderboardData, leaderboardMatchdays, loadingLeaderboard } = useLeagueRanking();
  const [form, setForm] = useState<OpenForm | null>(null);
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
    mutationFn: (change: PrizesChange) => savePrizes(queryClient, league.id, change),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKey, saved);
      setForm(null);
    },
    onError: (failure) => toast.error(errorMessage(failure, 'No se pudieron guardar los premios')),
  });
  const remove = useMutation({
    mutationFn: () => removeLeaguePrizes(league.id),
    onSuccess: () => {
      queryClient.setQueryData(queryKey, { config: null, version: 0 });
      onClose();
    },
    onError: (failure) => toast.error(errorMessage(failure, 'No se pudieron quitar los premios')),
  });

  const saveForm = (mine: PrizesConfig, saved: PrizesConfig | null) =>
    save.mutate((theirs) => {
      const { config: next, clash } = mergePrizes(saved, mine, theirs);
      if (clash) {
        setForm({ saved: theirs, draft: next });
        throw new PrizesClash();
      }
      return theirs ? withPaidKept({ config: theirs, rounds, players, ended }, next) : next;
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

  // Solo la primera carga tapa el contenido: si el ranking se vuelve a pedir, lo escrito no se pierde.
  const [ready, setReady] = useState(false);
  if (!ready && !isPending && !loadingLeaderboard && !loadingMembers) setReady(true);
  // Sin premios, a quien administra se le abren los ajustes.
  if (administers && ready && data && !config && !form) setForm({ saved: null, draft: null });

  let body;
  if (isPending || ((loadingLeaderboard || loadingMembers) && !ready)) {
    body = <PaperLoading label="Cargando premios" embedded />;
  } else if (error && !data) {
    body = (
      <p className="sheet-dialog-status" role="alert">
        {errorMessage(error, 'No se pudieron cargar los premios.')}
      </p>
    );
  } else if (administers && form) {
    body = (
      <PrizesForm
        // Tras un choque se rellena de nuevo.
        key={JSON.stringify(form.draft)}
        config={form.draft}
        rounds={rounds}
        noun={noun}
        preview={(mine) => previewPeriod({ rounds, players, ended }, form.saved, mine)}
        saving={save.isPending || remove.isPending}
        hasPaid={Boolean(
          config &&
          Object.values(keptPeriods(prizePeriods({ config, rounds, players, ended })))
            .flat()
            .some(Boolean),
        )}
        onSave={(next) => saveForm(next, form.saved)}
        onCancel={config ? () => setForm(null) : undefined}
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
        onEdit={administers ? () => setForm({ saved: config, draft: config }) : undefined}
        onSave={administers ? save.mutateAsync : undefined}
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
      className={config || form ? 'h-[85dvh]' : undefined}
    >
      {/* Otra clave al cambiar de pantalla: cada una empieza arriba, no donde se quedó la anterior. */}
      <div key={form ? 'form' : 'view'} className="sheet-dialog-body prizes">
        {body}
      </div>
    </SheetDialog>
  );
}
