import StickerCard from './StickerCard';
import { BadgedAvatar } from './poker/PokerBadges';
import { RosterAvatar, useRosterProfile } from './RosterFaces';
import { usePodiumSwap } from '../hooks/usePodiumSwap';

interface Place {
  playerId: number;
  place?: number;
  name: string;
  /** Lo que se celebra en el cromo: el premio del torneo o las victorias de la liga. */
  value: string;
  rebuys?: number;
  addOns?: number;
  /** Una pareja o un equipo: sus caras, una junto a otra, en vez de un solo avatar. */
  faces?: { playerId: number; name: string }[];
}

/**
 * Podio de cromos del póker y de los juegos de mesa: el mismo cromo que el de la clasificación de
 * las porras, con lo que aquí se celebra (un premio, unas victorias) en vez de los puntos.
 */
export default function RosterPodium({ places, label }: { places: Place[]; label: string }) {
  // Con perfiles, cada cromo se pulsa y abre los números del jugador.
  const openProfile = useRosterProfile();
  const podium = places.slice(0, 3);
  const list = usePodiumSwap<HTMLOListElement>(podium.map((place) => place.playerId).join('|'));
  return (
    <ol className="ranking-podium poker-podium" aria-label={label} ref={list}>
      {podium.map(({ playerId, name, value, place, rebuys, addOns, faces }, index) => {
        const rank = place ?? index + 1;
        return (
          <li
            key={playerId}
            data-flip-key={playerId}
            className={`ranking-podium-place ranking-podium-place-${index + 1}`}
          >
            <StickerCard
              leader={{ rank, name, userId: null, avatarUrl: null, total: 0 }}
              rankLabel={`${rank}.º`}
              featured={index === 0}
              compact
              nameClassName={
                name.split(/\s+/).some((word) => word.length > 8)
                  ? 'poster-title poker-podium-name is-long'
                  : 'poster-title poker-podium-name'
              }
              onOpen={openProfile ? () => openProfile({ playerId, name }) : undefined}
              openLabel={`Ver el perfil de ${name}: ${rank}.º, ${value}`}
              avatar={
                faces && faces.length > 1 ? (
                  <span className="poker-podium-faces">
                    {faces.map((face) => (
                      <RosterAvatar
                        key={face.playerId}
                        playerId={face.playerId}
                        name={face.name}
                        size={index === 0 ? 46 : 34}
                      />
                    ))}
                  </span>
                ) : (
                  <BadgedAvatar
                    playerId={playerId}
                    name={faces?.[0]?.name ?? name}
                    size={index === 0 ? 64 : 44}
                    rebuys={rebuys}
                    addOns={addOns}
                  />
                )
              }
              value={
                <span className="marker-ink poker-podium-value">
                  {/* «17 puntos · 2 victorias»: cada dato en su línea, sin partirse a medias. */}
                  {value.split(' · ').map((part) => (
                    <span key={part}>{part}</span>
                  ))}
                </span>
              }
            />
          </li>
        );
      })}
    </ol>
  );
}
