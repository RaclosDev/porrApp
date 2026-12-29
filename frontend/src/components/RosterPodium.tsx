import StickerCard from './StickerCard';
import { BadgedAvatar } from './poker/PokerBadges';
import { RosterAvatar, useRosterProfile } from './RosterFaces';
import { TIE_FACES, tieNames, useNarrow } from './MatchdayPodium';
import { usePodiumSwap } from '../hooks/usePodiumSwap';

interface Tied {
  playerId: number;
  name: string;
  /** Si es una pareja o un equipo, las caras de todos los suyos. */
  faces?: { playerId: number; name: string }[];
}

interface Place {
  playerId: number;
  place?: number;
  name: string;
  /** Lo que se celebra en el cromo: el premio del torneo o las victorias de la liga. */
  value: string;
  rebuys?: number;
  addOns?: number;
  /** Una pareja o un equipo: sus caras, una junto a otra, en vez de un solo avatar; si son más de dos, como en un empate. */
  faces?: { playerId: number; name: string }[];
  /** Quienes comparten el puesto: si son varios, un solo cromo con todos, como en las porras. */
  tied?: Tied[];
}

/** Las caras del empate o del equipo, un poco pisadas, con el «+N» de quien no cabe. */
function TiedFaces({ tied, size: full }: { tied: Tied[]; size: number }) {
  const everyone = tied.flatMap(({ faces, ...own }) => (faces?.length ? faces : [own]));
  // Dos parejas caben enteras: cortar una dejaría a uno sin su pareja.
  const room = everyone.length > tied.length ? 4 : TIE_FACES;
  const hidden = everyone.length > room ? everyone.length - room + 1 : 0;
  const faces = everyone.slice(0, everyone.length - hidden);
  // Cuatro a tamaño completo se saldrían del cromo.
  const size = Math.min(everyone.length, room) > 3 && full > 30 ? Math.max(28, full * 0.8) : full;
  return (
    <div className="matchday-podium-faces" title={tied.map(({ name }) => name).join(', ')}>
      {faces.map(({ playerId, name }, face) => (
        <span key={playerId} style={{ zIndex: faces.length - face + 1 }}>
          <RosterAvatar playerId={playerId} name={name} size={size} />
        </span>
      ))}
      {hidden > 0 && (
        <span
          className="matchday-podium-more"
          style={{ width: size, height: size, zIndex: 1 }}
          aria-hidden="true"
        >
          +{hidden}
        </span>
      )}
    </div>
  );
}

const stepKey = ({ playerId, tied }: Place) =>
  tied?.map((player) => player.playerId).join('-') ?? String(playerId);

/**
 * Podio de cromos del póker y de los juegos de mesa: el mismo cromo que el de la clasificación de
 * las porras, con lo que aquí se celebra (un premio, unas victorias) en vez de los puntos.
 */
export default function RosterPodium({ places, label }: { places: Place[]; label: string }) {
  // Con perfiles, cada cromo se pulsa y abre los números del jugador.
  const openProfile = useRosterProfile();
  const podium = places.slice(0, 3);
  const list = usePodiumSwap<HTMLOListElement>(podium.map(stepKey).join('|'));
  const narrow = useNarrow();
  return (
    <ol className="ranking-podium poker-podium" aria-label={label} ref={list}>
      {podium.map((step, index) => {
        const { playerId, value, place, rebuys, addOns, faces, tied = [] } = step;
        const rank = place ?? index + 1;
        const isTie = tied.length > 1;
        const name = isTie ? tieNames(tied.map((player) => player.name)) : step.name;
        return (
          <li
            key={stepKey(step)}
            data-flip-key={stepKey(step)}
            className={`ranking-podium-place ranking-podium-place-${index + 1}`}
          >
            <StickerCard
              leader={{ rank, name, userId: null, avatarUrl: null, total: 0 }}
              featured={index === 0}
              compact
              nameClassName={
                name.split(/\s+/).some((word) => word.length > 8)
                  ? 'poster-title poker-podium-name is-long'
                  : 'poster-title poker-podium-name'
              }
              zoomable={isTie}
              onOpen={openProfile && !isTie ? () => openProfile({ playerId, name }) : undefined}
              openLabel={`Ver el ${isTie ? 'cromo' : 'perfil'} de ${name}: ${rank}.º, ${value}`}
              avatar={
                isTie || (faces && faces.length > 2) ? (
                  <TiedFaces
                    tied={isTie ? tied : [{ playerId, name, faces }]}
                    size={narrow ? (index === 0 ? 36 : 30) : index === 0 ? 46 : 34}
                  />
                ) : faces && faces.length > 1 ? (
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
            >
              {isTie && <span className="matchday-podium-tie">Empate · {tied.length}</span>}
            </StickerCard>
          </li>
        );
      })}
    </ol>
  );
}
