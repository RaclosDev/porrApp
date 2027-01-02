import { useState, type FormEvent } from 'react';
import type { MatchdayPoints } from '../../../types/api';
import type { PrizesConfig } from '../../../services/endpoints/prizes';
import { displayRoundLabel } from '../../../utils/matchday';
import { parseEuros, type PrizePeriod } from '../../../utils/prizes';
import { useUnsavedChanges } from '../../../utils/unsavedChanges';
import { MONEY_NOTE } from '../../poker/pokerFormat';
import Field from '../../Field';
import SelectMenu from '../../SelectMenu';
import Tabs from '../../Tabs';
import { money, UNSAVED_PRIZES } from './prizeText';

type Frequency = 'round' | 'block' | 'whole';
type Award = 'round' | 'final' | 'both';

/** Reparto de partida según cuántos puestos se premian. */
const SHARES: Record<number, number[]> = { 1: [100], 2: [70, 30], 3: [60, 30, 10] };

const isCount = (text: string, max: number) =>
  /^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= max;

interface Props {
  config: PrizesConfig | null;
  /** Lo que se rellena ya trae cambios sin guardar (tras un choque). */
  changed: boolean;
  rounds: MatchdayPoints[];
  noun: string;
  /** El pago que quedaría en curso con esos ajustes. */
  preview: (config: PrizesConfig) => PrizePeriod;
  /** Con esos ajustes, primera jornada que sale del saldo, si es que ahora empieza; si no, null. */
  walletStart: (config: PrizesConfig) => string | null;
  saving: boolean;
  /** Ya hay pagos anteriores al actual, que se quedan con lo que valía entonces. */
  hasPaid: boolean;
  onSave: (config: PrizesConfig) => void;
  onCancel?: () => void;
  onRemove?: () => void;
}

/** Ajustes de los premios: cuota, cada cuánto se paga, qué jornadas cubre y cómo se reparte el bote. */
export default function PrizesForm({
  config,
  changed,
  rounds,
  noun,
  preview,
  walletStart,
  saving,
  hasPaid,
  onSave,
  onCancel,
  onRemove,
}: Props) {
  const byRounds = rounds.length > 0;
  const current = rounds.find((round) => round.current)?.label ?? rounds[0]?.label ?? '';
  const [fee, setFee] = useState(config ? String(config.feeCents / 100).replace('.', ',') : '');
  const [frequency, setFrequency] = useState<Frequency>(() => {
    if (!byRounds) return 'whole';
    if (!config) return 'block';
    if (!config.roundsPerPayment) return 'whole';
    return config.roundsPerPayment === 1 ? 'round' : 'block';
  });
  const [block, setBlock] = useState(
    String(config?.roundsPerPayment && config.roundsPerPayment > 1 ? config.roundsPerPayment : 5),
  );
  const [from, setFrom] = useState(config ? (config.fromRound ?? '') : current);
  const [to, setTo] = useState(config?.toRound ?? '');
  const [award, setAward] = useState<Award>(() => {
    if (!byRounds || config?.roundPercent === 0) return 'final';
    return !config || config.roundPercent === 100 ? 'round' : 'both';
  });
  const [prizesToWallet, setPrizesToWallet] = useState(config?.wallet?.prizesToWallet ?? true);
  const [mustHaveFunds, setMustHaveFunds] = useState(config?.wallet?.mustHaveFunds ?? false);
  const [carryPrizes, setCarryPrizes] = useState(config?.wallet?.carryPrizes ?? true);
  const [percent, setPercent] = useState(
    String(config && config.roundPercent % 100 ? config.roundPercent : 50),
  );
  const [shares, setShares] = useState((config?.shares ?? SHARES[1]).map(String));

  const written = JSON.stringify([
    fee,
    frequency,
    block,
    from,
    to,
    award,
    percent,
    shares,
    prizesToWallet,
    mustHaveFunds,
    carryPrizes,
  ]);
  const [opened] = useState(written);
  useUnsavedChanges(changed || written !== opened, UNSAVED_PRIZES);

  const feeCents = parseEuros(fee);
  const sharesTotal = shares.reduce((sum, share) => sum + (Number(share) || 0), 0);
  const sharesError =
    sharesTotal !== 100
      ? `Suma ${sharesTotal} %: tiene que ser 100 %.`
      : shares.every((share) => isCount(share, 100))
        ? null
        : 'Cada puesto, del 1 al 100 %, sin decimales.';
  const labels = rounds.map((round) => round.label);
  const start = Math.max(0, labels.indexOf(from));
  const end = to ? labels.indexOf(to) : -1;
  // Pagando cada jornada, el premio es siempre el de esa jornada.
  const splitsRounds = byRounds && frequency !== 'round';
  const roundPercent = !byRounds
    ? 0
    : !splitsRounds || award === 'round'
      ? 100
      : award === 'final'
        ? 0
        : Number(percent);

  const valid =
    feeCents != null &&
    feeCents > 0 &&
    feeCents <= 1_000_000 &&
    (frequency !== 'block' || isCount(block, 100)) &&
    (award !== 'both' || !splitsRounds || isCount(percent, 99)) &&
    sharesError === null;

  const next: PrizesConfig | null = valid
    ? {
        feeCents,
        roundsPerPayment: frequency === 'whole' ? null : frequency === 'round' ? 1 : Number(block),
        fromRound: byRounds && from ? from : null,
        toRound: byRounds && to && end >= start ? to : null,
        roundPercent,
        shares: shares.map(Number),
        excluded: {},
        wallet:
          frequency === 'round'
            ? {
                from: config?.wallet?.from ?? null,
                prizesToWallet,
                mustHaveFunds,
                carryPrizes,
                opening: config?.wallet?.opening ?? null,
              }
            : null,
      }
    : null;

  /** Al empezar con el saldo, la cuota pasa a ser la de una jornada y se sigue más allá de donde acababa. */
  const changeFrequency = (chosen: Frequency) => {
    setFrequency(chosen);
    if (chosen !== 'round' || config?.wallet) return;
    if (to === (config?.toRound ?? '')) setTo('');
    const size = config?.roundsPerPayment ?? 0;
    if (config && size > 1 && feeCents === config.feeCents && feeCents % size === 0)
      setFee(String(feeCents / size / 100).replace('.', ','));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (next) onSave(next);
  };

  // Sin ajustes válidos no hay cuentas que hacer.
  const period = next && preview(next);
  const firstRound = next?.wallet ? walletStart(next) : null;
  const pot = period?.potCents ?? 0;
  // Los céntimos sueltos van a las primeras jornadas: la última tiene lo que cobran todas como poco.
  const perRound = period?.rounds.at(-1)?.cents ?? 0;
  const final = period?.final?.cents ?? 0;
  const summary = [
    `Bote ${money(pot)}`,
    splitsRounds && perRound > 0 && `${money(perRound)} por ${noun}`,
    splitsRounds && final > 0 && roundPercent > 0 && `${money(final)} al final`,
  ].filter(Boolean);

  const roundItems = labels.map((label) => ({ value: label, label: displayRoundLabel(label) }));

  return (
    <form className="prizes-form" onSubmit={submit}>
      <Field
        label={frequency === 'round' ? `Cuota por ${noun}` : 'Cuota por persona'}
        className="prizes-fee"
        error={
          fee.trim() && (feeCents == null || feeCents <= 0 || feeCents > 1_000_000)
            ? 'Entre 0,01 € y 10.000 €, con dos decimales como mucho.'
            : undefined
        }
      >
        {(control) => (
          <span className="prizes-unit" data-unit="€">
            <input
              {...control}
              className="glass-input"
              inputMode="decimal"
              autoComplete="off"
              placeholder="5"
              maxLength={8}
              value={fee}
              onChange={(event) => setFee(event.target.value)}
            />
          </span>
        )}
      </Field>

      {byRounds && (
        <div className="field">
          <span className="field-label">Se paga</span>
          <Tabs<Frequency>
            fill
            aria-label="Cada cuánto se paga"
            value={frequency}
            onChange={changeFrequency}
            items={[
              { id: 'round', label: `Cada ${noun}` },
              { id: 'block', label: `Cada varias` },
              { id: 'whole', label: 'Una vez' },
            ]}
          />
        </div>
      )}
      {byRounds && frequency === 'round' && (
        <>
          <p className="field-hint wallet-hint">
            Cada uno tiene un saldo: apuntas lo que te da y cada {noun} le descuenta la cuota.
          </p>
          <div className="field">
            <span className="field-label">Lo que se gana</span>
            <Tabs
              fill
              aria-label="Qué pasa con lo que se gana"
              value={prizesToWallet ? 'wallet' : 'apart'}
              onChange={(value) => setPrizesToWallet(value === 'wallet')}
              items={[
                { id: 'wallet', label: 'Se suma al saldo' },
                { id: 'apart', label: 'Se paga aparte' },
              ]}
            />
          </div>
          <div className="field">
            <span className="field-label">Quien no tiene saldo</span>
            <Tabs
              fill
              aria-label="Qué pasa con quien no tiene saldo"
              value={mustHaveFunds ? 'out' : 'owes'}
              onChange={(value) => setMustHaveFunds(value === 'out')}
              items={[
                { id: 'owes', label: 'Juega y lo debe' },
                { id: 'out', label: 'No entra' },
              ]}
            />
          </div>
          {config && !config.wallet && prizesToWallet && (
            <label className="prizes-balance is-choice">
              <span className="prizes-balance-name">
                Pasar al saldo lo ya ganado
                <small>Quítalo si ya lo has pagado.</small>
              </span>
              <input
                type="checkbox"
                checked={carryPrizes}
                onChange={(event) => setCarryPrizes(event.target.checked)}
              />
            </label>
          )}
        </>
      )}
      {frequency === 'block' && (
        <Field
          label={`${noun[0].toUpperCase()}${noun.slice(1)}s por pago`}
          error={block && !isCount(block, 100) ? 'De 1 a 100.' : undefined}
        >
          <input
            className="glass-input"
            inputMode="numeric"
            maxLength={3}
            value={block}
            onChange={(event) => setBlock(event.target.value)}
          />
        </Field>
      )}
      {byRounds && (
        <div className="prizes-range">
          <Field label="Desde">
            <SelectMenu
              className="glass-input"
              label="Desde"
              // Moverlo cambiaría los pagos anteriores.
              disabled={hasPaid}
              value={from}
              onChange={(value) => {
                setFrom(value);
                if (to && labels.indexOf(to) < labels.indexOf(value)) setTo('');
              }}
              items={[{ value: '', label: 'El principio' }, ...roundItems]}
            />
          </Field>
          <Field label="Hasta">
            <SelectMenu
              className="glass-input"
              label="Hasta"
              value={to}
              onChange={setTo}
              items={[{ value: '', label: 'El final' }, ...roundItems.slice(start)]}
            />
          </Field>
        </div>
      )}

      {splitsRounds && (
        <div className="field">
          <span className="field-label">Se premia</span>
          <Tabs<Award>
            fill
            aria-label="Qué se premia"
            value={award}
            onChange={setAward}
            items={[
              { id: 'round', label: `Cada ${noun}` },
              { id: 'final', label: 'Al final' },
              { id: 'both', label: 'Las dos' },
            ]}
          />
        </div>
      )}
      {splitsRounds && award === 'both' && (
        <Field
          label={`Parte del bote para las ${noun}s`}
          error={percent && !isCount(percent, 99) ? 'Del 1 al 99 %.' : undefined}
        >
          {(control) => (
            <span className="prizes-unit" data-unit="%">
              <input
                {...control}
                className="glass-input"
                inputMode="numeric"
                maxLength={2}
                value={percent}
                onChange={(event) => setPercent(event.target.value)}
              />
            </span>
          )}
        </Field>
      )}

      <div className="field">
        <span className="field-label">Cobran</span>
        <Tabs
          fill
          aria-label="Cuántos puestos cobran"
          value={String(shares.length)}
          onChange={(count) => setShares(SHARES[Number(count)].map(String))}
          items={[
            { id: '1', label: 'El 1.º' },
            { id: '2', label: '1.º y 2.º' },
            { id: '3', label: '1.º a 3.º' },
          ]}
        />
        {shares.length > 1 && (
          <div className="prizes-shares">
            {shares.map((share, index) => (
              <label key={index} className="prizes-share">
                <span>{index + 1}.º</span>
                <span className="prizes-unit" data-unit="%">
                  <input
                    className="glass-input"
                    aria-label={`Porcentaje del ${index + 1}.º`}
                    inputMode="numeric"
                    maxLength={3}
                    value={share}
                    onChange={(event) =>
                      setShares(shares.map((old, i) => (i === index ? event.target.value : old)))
                    }
                  />
                </span>
              </label>
            ))}
          </div>
        )}
        {sharesError ? (
          <p className="field-error" role="alert">
            {sharesError}
          </p>
        ) : (
          <p className="field-hint">Los empates se reparten el premio.</p>
        )}
      </div>

      {pot > 0 && (
        <p className="prizes-summary" aria-live="polite">
          {summary.join(' · ')}
        </p>
      )}

      {firstRound ? (
        <p className="field-hint">
          El saldo empieza en {displayRoundLabel(firstRound)}. Lo anterior no cambia.
        </p>
      ) : (
        hasPaid && <p className="field-hint">Los pagos anteriores no cambian.</p>
      )}

      <div className="prizes-actions">
        {onCancel && (
          <button type="button" className="glass-btn" onClick={onCancel}>
            Cancelar
          </button>
        )}
        <button type="submit" className="glass-btn primary-btn" disabled={!valid || saving}>
          Guardar
        </button>
      </div>
      <p className="field-hint">{MONEY_NOTE}</p>
      {onRemove && (
        <button type="button" className="prizes-remove" onClick={onRemove} disabled={saving}>
          Quitar premios
        </button>
      )}
    </form>
  );
}
