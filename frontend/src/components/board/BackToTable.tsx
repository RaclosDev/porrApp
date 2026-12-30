import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';

/** Volver a la mesa: la misma flecha, a la izquierda del título, en todas las pantallas de una partida. */
export default function BackToTable() {
  return (
    <Link to="/" className="board-back" aria-label="Volver a la mesa">
      <ArrowLeft size={24} aria-hidden="true" />
    </Link>
  );
}
