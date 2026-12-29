import type { BoardMatch, NightHistory } from '../../services/endpoints/board';
import {
  formatDay,
  isSolo,
  leadersText,
  shownTotal,
  sideName,
  signed,
  winnerText,
} from './boardFormat';
import type { ResultCard } from './shareCard';

/** Tarjeta de una partida terminada: ganador, puesto y puntos de cada lado. */
export function matchCard(match: BoardMatch, names: Map<number, string>): ResultCard {
  const state = new Map(match.state.sides.map((side) => [side.sideId, side]));
  return {
    title: match.leagueName,
    subtitle: `${match.gameName} · ${formatDay(match.playedOn)}`,
    headline: winnerText(match, names),
    rows: [...match.sides]
      .sort((a, b) => (a.placement ?? 99) - (b.placement ?? 99))
      .map((side) => ({
        rank: side.placement ?? state.get(side.id)?.placement ?? 0,
        name: sideName(side, names),
        value:
          match.sheet === 'WINNER' || match.sheet === 'COOP' || match.rules.mode === 'ELIMINATION'
            ? `${signed(side.leaguePoints ?? 0)} puntos`
            : shownTotal(match.rules, state.get(side.id)?.total ?? 0) +
              (isSolo(match) && !side.leaguePoints ? '' : ` · ${signed(side.leaguePoints ?? 0)}`),
      })),
  };
}

/** Resumen de la noche: quién sumó más puntos de liga y qué ganó cada uno. */
export function nightCard(league: string, night: NightHistory): ResultCard {
  const first = night.scores[0];
  // Como en la pantalla: cuentan las terminadas, y con alguna abierta la noche aún no tiene ganador.
  const games = night.matches.filter((match) => match.status !== 'PLAYING').length;
  const over = games === night.matches.length;
  const winners = night.scores.filter((score) => score.leaguePoints === first?.leaguePoints);
  return {
    title: league,
    subtitle: `${night.title ?? 'Quedada'} · ${formatDay(night.playedOn)} · ${games} ${games === 1 ? 'partida' : 'partidas'}`,
    headline:
      first && first.leaguePoints > 0
        ? `${over ? (winners.length > 1 ? 'Ganan' : 'Gana') : winners.length > 1 ? 'Van ganando' : 'Va ganando'} la noche ${leadersText(winners.map((score) => score.name))}`
        : 'Noche de juegos',
    rows: night.scores
      .map((score, index) => ({
        rank:
          index > 0 && night.scores[index - 1].leaguePoints === score.leaguePoints ? 0 : index + 1,
        name: score.name,
        value: `${signed(score.leaguePoints)} · ${score.wins} de ${score.played}`,
      }))
      .map((row, index, rows) => ({
        ...row,
        rank:
          row.rank === 0
            ? (rows
                .slice(0, index)
                .reverse()
                .find((item) => item.rank > 0)?.rank ?? 1)
            : row.rank,
      })),
  };
}
