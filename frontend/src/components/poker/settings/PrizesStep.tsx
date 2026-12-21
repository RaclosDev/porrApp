import type { PactPoints, PokerSettings } from '../../../services/endpoints/poker';
import InfoTip from '../../InfoTip';
import SelectMenu from '../../SelectMenu';
import PokerPrizeShares from '../PokerPrizeShares';
import { DEFAULT_ROUNDING_CENTS, placePoints } from '../pokerPayouts';
import NumberField from './NumberField';

interface Props {
  draft: PokerSettings;
  onPatch: (changes: Partial<PokerSettings>) => void;
  showPoints: boolean;
  onShowPoints: (show: boolean) => void;
}

/** Tercer paso: cómo se reparten el bote y los puntos de liga. */
export default function PrizesStep({ draft, onPatch, showPoints, onShowPoints }: Props) {
  return (
    <fieldset className="poker-fieldset">
      <legend>Reparto de premios</legend>
      <label className="poker-points-toggle">
        <span>
          Según las entradas
          <span className="poker-note">
            Cobran 2, 3 desde 9 jugadores, 4 desde 18 y uno más cada 9; uno más o menos según el
            bote. Cada puesto se lleva un 45 % más que el siguiente. Puntos: 1 por jugar y 1 por
            entrada para los que cobran
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          className="poker-switch"
          checked={Boolean(draft.prizesByEntries)}
          onChange={(event) => onPatch({ prizesByEntries: event.currentTarget.checked })}
        />
      </label>
      {!draft.prizesByEntries && (
        <>
          <label className="poker-points-toggle">
            <span>
              Puntos de liga
              <span className="poker-note">Elige cuántos suma cada puesto en la clasificación</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="poker-switch"
              checked={showPoints}
              onChange={(event) => onShowPoints(event.currentTarget.checked)}
            />
          </label>
          <PokerPrizeShares
            draft={{ mode: 'percent', values: draft.prizeShares }}
            onChange={({ values }) =>
              onPatch({
                prizeShares: values,
                prizePoints: draft.prizePoints && placePoints(values.length, draft.prizePoints),
              })
            }
            points={
              showPoints ? placePoints(draft.prizeShares.length, draft.prizePoints) : undefined
            }
            onPointsChange={(prizePoints) => onPatch({ prizePoints })}
          />
        </>
      )}
      <div className="poker-fields">
        <NumberField
          label="Redondear el reparto a"
          unit="€"
          cents
          min={0.01}
          value={draft.roundingCents ?? DEFAULT_ROUNDING_CENTS}
          onChange={(roundingCents) => onPatch({ roundingCents })}
        />
        {/* El título lleva un botón de ayuda: no es un label para que no lo lea el desplegable. */}
        <div className="field">
          <span className="field-label poker-title-with-tip">
            Puntos si pactan
            <InfoTip label="Qué son los puntos si pactan">
              Cómo se reparten los puntos de liga si los últimos que quedan pactan el premio. Se
              puede cambiar más tarde, al editar o cerrar el torneo.
            </InfoTip>
          </span>
          <SelectMenu
            className="glass-input"
            label="Puntos si pactan"
            value={draft.pactPoints ?? 'EQUAL'}
            onChange={(next) => onPatch({ pactPoints: next as PactPoints })}
            items={[
              { value: 'EQUAL', label: 'A partes iguales' },
              { value: 'ICM', label: 'Según ICM (fichas)' },
            ]}
          />
        </div>
      </div>
    </fieldset>
  );
}
