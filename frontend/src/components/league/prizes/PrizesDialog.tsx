import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import type { Group } from '../../../types/api';
import { useActiveLeague, useLeagueRanking, useSession } from '../../../context/leagueData';
import { fetchGroupMembers, fetchLeaguePrizes, removeLeaguePrizes } from '../../../services/api';
import type { PrizesConfig } from '../../../services/endpoints/prizes';
import { queryKeys } from '../../../services/queryKeys';
import { leaderboardMatchdaysQuery, myLeagueSummariesQuery } from '../../../services/queries';
import { confirmAction } from '../../../utils/confirmAction';
import { errorMessage } from '../../../utils/errors';
import {
  leaveDialog,
  unsavedChangesMessage,
  useUnsavedChangesStore,
} from '../../../utils/unsavedChanges';
import {
  mergePrizes,
  previewPeriod,
  keptPeriods,
  prizePeriods,
  prizePlayers,
  prizeRounds,
  withPaidKept,
} from '../../../utils/prizes';
import { startWallet } from '../../../utils/wallet';
import LoadError from '../../LoadError';
import PaperLoading from '../../PaperLoading';
import SheetDialog from '../../SheetDialog';
import PrizesForm from './PrizesForm';
import PrizesView from './PrizesView';
import WalletPrizes from './WalletPrizes';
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
  const { isAuthenticated, userId } = useSession();
  const { leagueKind } = useActiveLeague();
  const { leaderboardData, loadingLeaderboard, leaderboardError, retryLeaderboard } =
    useLeagueRanking();
  const [form, setForm] = useState<OpenForm | null>(null);
  /** En una liga con saldo, la persona abierta. */
  const [person, setPerson] = useState<string | null>(null);
  const queryKey = queryKeys.leaguePrizes(league.id);
  const { data, error, refetch } = useQuery({
    queryKey,
    queryFn: () => fetchLeaguePrizes(league.id),
  });
  const { data: summaries } = useQuery(myLeagueSummariesQuery(isAuthenticated));
  const ended = Boolean(
    league.seasonEnded || summaries?.find((summary) => summary.groupId === league.id)?.finished,
  );

  // También en un cuadro: dice cuándo se jugó el último partido.
  const calendarQuery = useQuery(leaderboardMatchdaysQuery(league.id));
  const calendar = calendarQuery.data;
  const rounds = useMemo(
    () => prizeRounds(calendar ?? [], league.poolFormat, league.seasonPhases),
    [calendar, league.poolFormat, league.seasonPhases],
  );
  // Cuándo entró cada uno y desde cuándo no está pagado.
  const membersQuery = useQuery({
    queryKey: queryKeys.groupMembers(league.id),
    queryFn: () => fetchGroupMembers(league.id),
  });
  const members = membersQuery.data;
  const players = useMemo(
    () => prizePlayers(leaderboardData, members, data?.leavers),
    [leaderboardData, members, data?.leavers],
  );
  const everyone = useMemo(
    () =>
      prizePlayers(
        leaderboardData.map((row) => ({ ...row, pending: false })),
        members,
        data?.leavers,
      ),
    [leaderboardData, members, data?.leavers],
  );
  const season = useMemo(
    () => ({ rounds, players, ended, calendar, moves: data?.moves }),
    [rounds, players, ended, calendar, data?.moves],
  );
  const noun = roundNoun(rounds, leagueKind === 'fightCard');

  /** Lo que se está guardando. */
  const saving = useRef<Promise<unknown>>(undefined);
  const save = useMutation({
    mutationFn: (change: PrizesChange) => {
      const request = savePrizes(queryClient, league.id, change);
      saving.current = request;
      return request;
    },
    onSettled: () => {
      saving.current = undefined;
    },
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

  /** Lo que se guarda con los ajustes `next` sobre lo que hay: los pagos anteriores no cambian. */
  const applyForm = (saved: PrizesConfig | null, next: PrizesConfig) => {
    const before = saved && { config: saved, ...season };
    return startWallet(before, before ? withPaidKept(before, next) : next, leaderboardData);
  };

  const saveForm = (mine: PrizesConfig, saved: PrizesConfig | null) =>
    save.mutate((theirs) => {
      const { config: next, clash } = mergePrizes(saved, mine, theirs);
      if (clash) {
        setForm({ saved: theirs, draft: next });
        throw new PrizesClash();
      }
      return applyForm(theirs, next);
    });

  const askSaveForm = async (mine: PrizesConfig, saved: PrizesConfig | null) => {
    if (saved?.wallet && !mine.wallet) {
      const confirmed = await confirmAction({
        title: '¿Dejar de llevar saldos?',
        message: 'Los saldos dejan de verse. Lo apuntado se guarda por si vuelves.',
        confirmLabel: 'Dejar los saldos',
      });
      if (!confirmed) return;
    }
    saveForm(mine, saved);
  };

  const askRemove = async () => {
    const confirmed = await confirmAction({
      title: '¿Quitar los premios?',
      message: 'La liga se queda sin calculadora. Los puntos no cambian.',
      confirmLabel: 'Quitar premios',
    });
    if (confirmed) remove.mutate();
  };

  const asking = useRef(false);
  /** Con algo escrito sin guardar, pregunta antes de cerrar; si se está guardando, espera. Dice si se ha cerrado. */
  const close = async () => {
    if (saving.current) {
      const saved = await saving.current.then(
        () => true,
        () => false,
      );
      if (saved) onClose();
      return saved;
    }
    const message = unsavedChangesMessage(useUnsavedChangesStore.getState());
    if (message !== null) {
      if (asking.current) return false;
      asking.current = true;
      const leave = await confirmAction(leaveDialog(message));
      asking.current = false;
      if (!leave) return false;
    }
    onClose();
    return true;
  };

  const config = data?.config ?? null;

  // Solo la primera carga tapa el contenido: si el ranking se vuelve a pedir, lo escrito no se pierde.
  const [ready, setReady] = useState(false);
  if (!ready && data && !loadingLeaderboard && !leaderboardError && calendar && members)
    setReady(true);
  // Con algo sin cargar, las cuentas saldrían mal: ni se enseñan ni se dejan cambiar.
  const failed = error || leaderboardError || calendarQuery.error || membersQuery.error;
  // Sin premios, a quien administra se le abren los ajustes.
  if (administers && ready && data && !config && !form) setForm({ saved: null, draft: null });

  let body;
  if (!ready && failed) {
    body = (
      <LoadError
        message="No se pudieron cargar los premios."
        onRetry={() =>
          Promise.all([
            !data && refetch(),
            leaderboardError && retryLeaderboard(),
            !calendar && calendarQuery.refetch(),
            !members && membersQuery.refetch(),
          ])
        }
      />
    );
  } else if (!ready) {
    body = <PaperLoading label="Cargando premios" embedded />;
  } else if (administers && form) {
    body = (
      <PrizesForm
        // Tras un choque se rellena de nuevo.
        key={JSON.stringify(form.draft)}
        config={form.draft}
        changed={form.draft !== form.saved}
        rounds={rounds}
        noun={noun}
        preview={(mine) =>
          // Con saldo el bote es de todos, también de quien no había pagado: aún no se sabe quién lo tendrá.
          previewPeriod(mine.wallet ? { ...season, players: everyone } : season, form.saved, {
            ...mine,
            wallet: null,
          })
        }
        walletStart={(mine) =>
          form.saved && !form.saved.wallet
            ? (applyForm(form.saved, mine).wallet?.from ?? null)
            : null
        }
        saving={save.isPending || remove.isPending}
        hasPaid={Boolean(
          config &&
          Object.values(keptPeriods(prizePeriods({ config, ...season })))
            .flat()
            .some(Boolean),
        )}
        onSave={(next) => void askSaveForm(next, form.saved)}
        onCancel={config ? () => setForm(null) : undefined}
        onRemove={config ? () => void askRemove() : undefined}
      />
    );
  } else if (config?.wallet) {
    body = (
      <WalletPrizes
        leagueId={league.id}
        config={{ ...config, wallet: config.wallet }}
        season={season}
        noun={noun}
        saving={save.isPending}
        ownKey={`u${userId}`}
        person={person}
        onPerson={setPerson}
        onEdit={administers ? () => setForm({ saved: config, draft: config }) : undefined}
        onSave={administers ? save.mutateAsync : undefined}
      />
    );
  } else if (config) {
    body = (
      <PrizesView
        config={config}
        season={season}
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
      onClose={close}
      // Con pestañas, siempre del mismo alto: si no, se mueven al cambiar de una a otra.
      className={config || form ? 'h-[85dvh]' : undefined}
    >
      {/* Otra clave al cambiar de pantalla: cada una empieza arriba, no donde se quedó la anterior. */}
      <div key={form ? 'form' : (person ?? 'view')} className="sheet-dialog-body prizes">
        {body}
      </div>
    </SheetDialog>
  );
}
