import type { BoardRules, BoardSheet } from '../../services/endpoints/board';
import type { WallFact } from './BoardFelt';
import { isSingleShot } from './boardFormat';

/** Hasta dónde se juega: desde cuánto se baja, la meta o el tope. Sin meta, nada. */
export function goalFact(sheet: BoardSheet, rules: BoardRules): WallFact | null {
  if (rules.mode === 'COUNTDOWN' && rules.start) return { label: 'Desde', value: rules.start };
  if (sheet === 'SETS' && rules.target)
    return {
      label: 'Meta',
      value: `${rules.target} ${rules.target === 1 ? 'juego' : 'juegos'}`,
      small: true,
    };
  if (rules.target && !isSingleShot(sheet, rules) && rules.mode !== 'ELIMINATION') {
    return { label: rules.atTarget === 'OUT' ? 'Tope' : 'Meta', value: rules.target };
  }
  return null;
}

/** Lo que decide quién gana, para la pared de una partida que aún no ha empezado. */
export function winFact(sheet: BoardSheet, rules: BoardRules): WallFact {
  const goal = goalFact(sheet, rules);
  if (goal) return goal;
  if (sheet === 'COOP') return { label: 'Se juega', value: 'Juntos' };
  if (rules.mode === 'ELIMINATION')
    return { label: 'Gana', value: 'El último en pie', small: true };
  if (rules.mode === 'TIME') return { label: 'Gana', value: 'El más rápido', small: true };
  if (sheet === 'FINAL' || sheet === 'ROUND_POINTS') {
    const low = rules.direction === 'LOW' && rules.mode !== 'BIDS';
    return { label: 'Gana', value: low ? 'Quien menos' : 'Quien más', small: true };
  }
  const by = rules.teams === 'TEAMS' ? 'Equipos' : rules.teams === 'FACTIONS' ? 'Bandos' : '';
  return { label: 'Se juega', value: by ? `Por ${by.toLowerCase()}` : 'Individual', small: true };
}
