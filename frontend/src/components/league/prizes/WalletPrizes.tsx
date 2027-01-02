import { useMemo, useState } from 'react';
import type { PrizesConfig, Wallet } from '../../../services/endpoints/prizes';
import { prizePeriods, type PrizeInput } from '../../../utils/prizes';
import { nextRound, roundsAhead, setPaused, walletLines, walletRows } from '../../../utils/wallet';
import Tabs from '../../Tabs';
import PrizesView from './PrizesView';
import WalletPerson from './WalletPerson';
import WalletView from './WalletView';
import { PrizesClash, type PrizesChange } from './savePrizes';

interface Props {
  leagueId: number;
  config: PrizesConfig & { wallet: Wallet };
  season: Omit<PrizeInput, 'config'>;
  noun: string;
  saving: boolean;
  ownKey: string;
  /** La persona abierta; null, la lista. */
  person: string | null;
  onPerson: (key: string | null) => void;
  /** Solo para quien administra. */
  onEdit?: () => void;
  onSave?: (change: PrizesChange) => Promise<unknown>;
}

/** Premios de una liga que se paga por jornadas: los saldos y lo que se ha ganado en cada una. */
export default function WalletPrizes({
  leagueId,
  config,
  season,
  noun,
  saving,
  ownKey,
  person,
  onPerson,
  onEdit,
  onSave,
}: Props) {
  const [tab, setTab] = useState<'wallet' | 'prizes'>('wallet');
  const { players, rounds, moves = [] } = season;
  const periods = useMemo(() => prizePeriods({ config, ...season }), [config, season]);
  const rows = useMemo(
    () => walletRows(config, periods, players, moves, rounds),
    [config, periods, players, moves, rounds],
  );

  const open = rows.find((row) => row.player.key === person);
  if (open) {
    return (
      <WalletPerson
        leagueId={leagueId}
        row={open}
        lines={walletLines(config.wallet, open.player.key, periods, rounds, moves)}
        noun={noun}
        feeCents={config.feeCents}
        ahead={roundsAhead(periods)}
        administers={Boolean(onSave)}
        next={nextRound(periods)?.key}
        saving={saving}
        onPause={
          onSave &&
          ((paused) =>
            void onSave((saved) => {
              const next =
                saved && setPaused({ config: saved, ...season }, open.player.key, paused);
              if (!next) throw new PrizesClash();
              return next;
            }).catch(() => undefined))
        }
        canPause={rows.some((row) => !row.gone && !row.paused && row !== open)}
        onBack={() => onPerson(null)}
      />
    );
  }

  return (
    <>
      <Tabs
        fill
        size="sm"
        aria-label="Qué se ve"
        value={tab}
        onChange={setTab}
        items={[
          { id: 'wallet', label: 'Saldos' },
          { id: 'prizes', label: `Por ${noun}` },
        ]}
      />
      {tab === 'wallet' ? (
        <WalletView
          rows={rows}
          noun={noun}
          mustHaveFunds={config.wallet.mustHaveFunds}
          feeCents={config.feeCents}
          ownKey={ownKey}
          administers={Boolean(onSave)}
          onOpen={onPerson}
          onEdit={onEdit}
        />
      ) : (
        <PrizesView
          config={config}
          season={season}
          noun={noun}
          saving={saving}
          onEdit={onEdit}
          onSave={onSave}
        />
      )}
    </>
  );
}
