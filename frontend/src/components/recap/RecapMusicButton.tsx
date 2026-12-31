import { Volume2, VolumeX } from 'lucide-react';
import '../../styles/recap-music.css';

export default function RecapMusicButton({
  playing,
  onToggle,
}: {
  playing: boolean;
  onToggle: () => void;
}) {
  const Icon = playing ? Volume2 : VolumeX;
  return (
    <button
      type="button"
      className="recap-music"
      aria-pressed={playing}
      aria-label={playing ? 'Quitar la música' : 'Poner la música'}
      onClick={onToggle}
    >
      <Icon size={24} aria-hidden="true" />
    </button>
  );
}
