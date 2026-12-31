import type { NightHistory } from '../../services/endpoints/board';
import RosterPodium from '../RosterPodium';
import { pointsLabel } from './boardFormat';

/** El podio de una noche por puntos de liga; con los mismos puntos se comparte puesto. */
export default function NightPodium({ night }: { night: NightHistory }) {
  const placeOf = (points: number) =>
    night.scores.findIndex((other) => other.leaguePoints === points) + 1;
  const podium = [1, 2, 3]
    .map((place) => ({
      place,
      tied: night.scores.filter((score) => placeOf(score.leaguePoints) === place),
    }))
    .filter(({ tied }) => tied.length > 0 && tied[0].leaguePoints > 0);
  if (podium.length === 0) return null;
  return (
    <RosterPodium
      label="Podio de la noche"
      places={podium.map(({ place, tied, tied: [score] }) => ({
        playerId: score.playerId,
        place,
        tied,
        name: score.name,
        value: tied.some((other) => other.wins !== score.wins)
          ? pointsLabel(score.leaguePoints)
          : `${pointsLabel(score.leaguePoints)} · ${score.wins} ${score.wins === 1 ? 'victoria' : 'victorias'}`,
      }))}
    />
  );
}
