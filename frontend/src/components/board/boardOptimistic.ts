import type { BoardLeague, BoardNight } from '../../services/endpoints/board';

/**
 * Cómo queda la liga de juegos de mesa al instante tras cada borrado, antes de que conteste el
 * servidor. Solo lo que la pantalla puede anticipar con fidelidad; lo que el servidor recalcula
 * (puntos, líder, partidas por jugador) llega con su respuesta.
 */

const withNights = (league: BoardLeague, change: (night: BoardNight) => BoardNight) => ({
  ...league,
  tonight: league.tonight && change(league.tonight),
  upcoming: league.upcoming.map(change),
});

/** Un jugador sin cuenta ni partidas desaparece de la lista y de las respuestas de las quedadas. */
export const withoutPlayer = (league: BoardLeague, playerId: number): BoardLeague => {
  const dropAnswers = (night: BoardNight) => ({
    ...night,
    attendance: night.attendance.filter((answer) => answer.playerId !== playerId),
  });
  return {
    ...withNights(league, dropAnswers),
    players: league.players.filter((player) => player.id !== playerId),
  };
};

/** Una quedada programada (la de hoy o una próxima) desaparece. */
export const withoutNight = (league: BoardLeague, nightId: number): BoardLeague => ({
  ...league,
  tonight: league.tonight?.id === nightId ? null : league.tonight,
  upcoming: league.upcoming.filter((night) => night.id !== nightId),
});

/** Una partida deja de estar en juego y de salir en las quedadas. */
export const withoutMatch = (league: BoardLeague, matchId: number): BoardLeague => {
  const dropMatch = (night: BoardNight) => ({
    ...night,
    matches: night.matches.filter((match) => match.id !== matchId),
  });
  return {
    ...withNights(league, dropMatch),
    playing: league.playing.filter((match) => match.id !== matchId),
  };
};

/** La noche se termina: las partidas sueltas salen de la mesa (las vacías, también de la noche). */
export const withNightClosed = (league: BoardLeague): BoardLeague => ({
  ...league,
  playing: league.playing.filter((match) => match.tournamentRound !== null),
  tonight: league.tonight && {
    ...league.tonight,
    closed: true,
    asked: false,
    matches: league.tonight.matches.filter(
      (match) => match.status !== 'PLAYING' || match.entries > 0 || match.tournamentRound !== null,
    ),
  },
});

/** «Seguimos»: se retira la pregunta. */
export const withNightGoingOn = (league: BoardLeague): BoardLeague => ({
  ...league,
  tonight: league.tonight && { ...league.tonight, asked: false },
});
