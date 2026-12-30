import type { BoardLeague } from '../../services/endpoints/board';

/** Lo que está abierto en la mesa: los torneos sin acabar y las partidas sueltas, la última primero. */
export function openOnTable(league: BoardLeague): { id: string; label: string }[] {
  const cup = league.tonight?.format ? league.tonight : null;
  const cupGame = cup && league.games.find((game) => game.id === cup.formatGameId)?.name;
  // Las de un torneo se abren desde él.
  const loose = league.playing.filter((match) => match.tournamentRound === null);
  const repeated = (name: string) => loose.filter((match) => match.gameName === name).length > 1;
  return [
    ...(cup ? [{ id: `t-${cup.id}`, label: cupGame ? `Torneo de ${cupGame}` : 'Torneo' }] : []),
    ...loose.map((match) => ({
      id: `m-${match.id}`,
      label: repeated(match.gameName) ? `${match.gameName} ${match.number}` : match.gameName,
    })),
    ...(league.openTournaments ?? []).map((open) => ({
      id: `t-${open.nightId}`,
      label: `Torneo de ${open.gameName}`,
    })),
  ];
}
