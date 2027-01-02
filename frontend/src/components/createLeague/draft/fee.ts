import { parseEuros } from '../../../utils/prizes';
import { money } from '../../league/prizes/prizeText';
import type { DraftContext } from './competitions';
import { formatCopy } from './formatCopy';
import { isFightNights, paysByRound, type LeagueDraft } from './leagueDraft';

/** Cómo llama la liga a cada tanda de partidos: «velada» (UFC), «semana» (NFL y NBA) o «jornada». */
export function roundNounOf(draft: LeagueDraft, ctx: DraftContext) {
  if (isFightNights(draft, ctx)) return 'velada';
  const weeks =
    draft.poolFormat === 'MATCH_DAY' &&
    formatCopy(draft.poolFormat, draft, ctx).title === 'Por semanas';
  return weeks ? 'semana' : 'jornada';
}

/** «Sin cuota», «Pago único» o «1 € por jornada». */
export function describeFee(draft: LeagueDraft, ctx: DraftContext) {
  if (!draft.entryFee) return 'Sin cuota';
  if (!paysByRound(draft)) return 'Pago único';
  return `${money(parseEuros(draft.roundFee) ?? 0)} por ${roundNounOf(draft, ctx)}`;
}
