import { pointsUnit } from '../../../utils/points';
import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Settings } from 'lucide-react';
import type { PrizesConfig } from '../../../services/endpoints/prizes';
import {
  currentPeriodIndex,
  prizeBalances,
  prizePeriods,
  togglePrizePlayers,
  type PrizePeriod,
  type PrizeInput,
  type PrizeRound,
} from '../../../utils/prizes';
import { listNames } from './prizeText';
import { displayRoundLabel } from '../../../utils/matchday';
import { UserAvatar } from '../../Avatar';
import Tabs from '../../Tabs';
import PrizePlayersEditor from './PrizePlayersEditor';
import { money, periodTitle } from './prizeText';
import { PrizesClash, type PrizesChange } from './savePrizes';

/** Con más premios que estos se enseñan los últimos jugados y el siguiente. */
const MAX_ROUNDS = 8;

const STATUS_TEXT = { done: null, live: 'En juego', upcoming: null };

/** Un premio: su jornada, quién se lo lleva (los empatados, juntos) y cuánto. */
function PrizeRow({ prize, title }: { prize: PrizeRound; title: string }) {
  const places = [...new Set(prize.winners.map((winner) => winner.place))].map((place) =>
    prize.winners.filter((winner) => winner.place === place),
  );
  return (
    <li className={`prizes-row is-${prize.status}`}>
      <div className="prizes-row-head">
        <span className="prizes-row-title">{title}</span>
        {STATUS_TEXT[prize.status] && (
          <span className="prizes-live">{STATUS_TEXT[prize.status]}</span>
        )}
        <span className="prizes-row-total">{money(prize.cents)}</span>
      </div>
      {places.map((winners) => (
        <div key={winners[0].place} className="prizes-winner">
          <span className="prizes-winner-name">
            {prize.winners[0].place !== winners[0].place || places.length > 1
              ? `${winners[0].place}.º `
              : ''}
            {listNames(winners.map((winner) => winner.player.name))}
          </span>
          <span className="prizes-winner-points">
            {winners[0].points} {pointsUnit(winners[0].points)}
          </span>
          {(winners.length > 1 || places.length > 1) && (
            <span className="prizes-winner-cents">
              {money(winners[0].cents)}
              {/* Los céntimos que no se pueden partir van al primero: entonces no cobran todos igual. */}
              {winners[0].cents !== winners[winners.length - 1].cents
                ? ` / ${money(winners[winners.length - 1].cents)}`
                : winners.length > 1 && ' c/u'}
            </span>
          )}
        </div>
      ))}
    </li>
  );
}

function Balances({ periods, all }: { periods: PrizePeriod[]; all: boolean }) {
  // En «Todo» salen todos los que han puesto dinero, también quien aún no ha ganado nada.
  const rows = prizeBalances(periods).filter((row) => all || row.wonCents + row.liveCents > 0);
  return (
    <ul className="prizes-balances">
      {rows.map(({ player, paidCents, wonCents, liveCents }) => (
        <li key={player.key} className="prizes-balance">
          <UserAvatar url={player.avatarUrl} userId={player.userId} name={player.name} size={32} />
          <span className="prizes-balance-name">
            {player.name}
            {all && <small>Ha puesto {money(paidCents)}</small>}
          </span>
          <span className="prizes-balance-cents">
            {money(wonCents + liveCents)}
            {liveCents > 0 && (
              <small>{wonCents > 0 ? `${money(liveCents)} en juego` : 'en juego'}</small>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

interface Props {
  config: PrizesConfig;
  /** Lo que se ha jugado y quién participa. */
  season: Omit<PrizeInput, 'config'>;
  noun: string;
  saving: boolean;
  /** Solo para quien administra. */
  onEdit?: () => void;
  onSave?: (change: PrizesChange) => Promise<unknown>;
}

/** Quién va ganando los premios: el bote del pago elegido, lo que cobra cada uno y premio a premio. */
export default function PrizesView({ config, season, noun, saving, onEdit, onSave }: Props) {
  const periods = useMemo(() => prizePeriods({ config, ...season }), [config, season]);
  const [chosen, setChosen] = useState<number | null>(null);
  const [scope, setScope] = useState<'period' | 'all'>('period');
  /** El pago cuya lista se está cambiando, tal como estaba al abrirla. */
  const [editingPlayers, setEditingPlayers] = useState<PrizePeriod | null>(null);
  const [allRounds, setAllRounds] = useState(false);

  const index = Math.min(chosen ?? currentPeriodIndex(periods), periods.length - 1);
  const period = periods[index];
  const step = (delta: number) => {
    setChosen(index + delta);
  };

  if (editingPlayers && onSave) {
    return (
      <PrizePlayersEditor
        players={editingPlayers.eligible}
        playing={editingPlayers.players}
        title={periodTitle(editingPlayers.labels)}
        saving={saving}
        onCancel={() => setEditingPlayers(null)}
        onSave={(toggled) =>
          void onSave((saved) => {
            const next =
              saved && togglePrizePlayers({ config: saved, ...season }, editingPlayers, toggled);
            if (!next) throw new PrizesClash();
            return next;
          }).then(
            () => setEditingPlayers(null),
            // El aviso del fallo ya lo enseña la hoja; la lista sigue abierta para reintentar, salvo que
            // otra persona haya cambiado ese pago: entonces se enseña cómo ha quedado.
            (failure) => {
              if (failure instanceof PrizesClash) setEditingPlayers(null);
            },
          )
        }
      />
    );
  }

  const started = periods.filter((item) => item.status !== 'upcoming');
  const all = scope === 'all' && started.length > 1;
  const shownPeriods = all ? started : [period];
  const title = periodTitle(shownPeriods.flatMap((item) => item.labels));
  const pot = shownPeriods.reduce((sum, item) => sum + item.potCents, 0);
  const hasWinners = shownPeriods.some(
    (item) => item.final?.winners.length || item.rounds.some((round) => round.winners.length),
  );
  const played = period.rounds.filter((round) => round.status !== 'upcoming').length;
  const collapsed = period.rounds.length > MAX_ROUNDS && !allRounds;
  const shownRounds = collapsed
    ? period.rounds.slice(Math.max(0, played - MAX_ROUNDS + 1), Math.max(played + 1, MAX_ROUNDS))
    : period.rounds;
  const playersText = `${period.players.length} × ${money(period.feeCents)}`;

  return (
    <>
      <div className="prizes-nav">
        {periods.length > 1 && !all && (
          <button
            type="button"
            className="prizes-step"
            onClick={() => step(-1)}
            disabled={index === 0}
            aria-label={config.wallet ? `Anterior ${noun}` : 'Pago anterior'}
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
        )}
        <h3 className="prizes-period" aria-live="polite">
          {title}
        </h3>
        {periods.length > 1 && !all && (
          <button
            type="button"
            className="prizes-step"
            onClick={() => step(1)}
            disabled={index === periods.length - 1}
            aria-label={config.wallet ? `Siguiente ${noun}` : 'Pago siguiente'}
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="prizes-pot">
        <span className="prizes-pot-total">
          <small>Bote</small>
          <strong>{money(pot)}</strong>
        </span>
        {all ? null : onSave ? (
          <button
            type="button"
            className="prizes-pot-players"
            onClick={() => setEditingPlayers(period)}
            aria-label={`${playersText}: elegir quién juega`}
          >
            {playersText}
          </button>
        ) : (
          <span>{playersText}</span>
        )}
        {onEdit && (
          <button
            type="button"
            className="prizes-step"
            onClick={onEdit}
            aria-label="Configurar los premios"
          >
            <Settings size={18} aria-hidden="true" />
          </button>
        )}
      </div>

      {started.length > 1 && !config.wallet && (
        <Tabs
          fill
          size="sm"
          aria-label="Qué se suma"
          value={scope}
          onChange={setScope}
          items={[
            { id: 'period', label: 'Este pago' },
            { id: 'all', label: 'Todo' },
          ]}
        />
      )}
      {/* Con saldo cada pago es una jornada: su premio ya dice quién gana. */}
      {hasWinners && !config.wallet && (
        <section aria-label="Quién va ganando">
          <Balances periods={shownPeriods} all={all} />
        </section>
      )}

      {!all && (
        <ul className="prizes-rows" aria-label="Premios">
          {shownRounds.map((round) => (
            <PrizeRow key={round.label} prize={round} title={displayRoundLabel(round.label)} />
          ))}
          {collapsed && (
            <li>
              <button type="button" className="prizes-more" onClick={() => setAllRounds(true)}>
                Ver las {period.rounds.length} {noun}s
              </button>
            </li>
          )}
          {period.final && <PrizeRow prize={period.final} title="Al final" />}
        </ul>
      )}
    </>
  );
}
