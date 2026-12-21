import type { BoardMatch, BoardSide } from '../../../services/endpoints/board';

/** Por qué se puede terminar ya la partida: rondas jugadas, uno solo en pie u objetivo alcanzado. */
export function finishedText(match: BoardMatch, label: (side: BoardSide) => string) {
  if (match.state.reason === 'ROUNDS') return 'Ya se han jugado todas las rondas.';
  const standing = match.sides.filter(
    (side) => !match.state.sides.find((item) => item.sideId === side.id)?.eliminated,
  );
  const who =
    match.state.reason === 'LAST_STANDING'
      ? standing
      : match.sides.filter((side) => match.state.leaderSideIds.includes(side.id));
  const several = who.length > 1 || who.some((side) => side.playerIds.length > 1);
  const names = who.map(label).join(' y ');
  if (match.state.reason === 'LAST_STANDING') {
    return who.length === 1
      ? `Solo ${several ? 'quedan' : 'queda'} ${names} en pie.`
      : 'Solo queda uno en pie.';
  }
  return `${names || 'Alguien'} ${several ? 'han' : 'ha'} llegado al objetivo.`;
}
