import { useEffect, useRef } from 'react';
import type { GroupsDashboardState } from '../../hooks/useGroupsDashboard';
interface JoinGroupPanelProps {
  joinCode: GroupsDashboardState['joinCode'];
  setJoinCode: GroupsDashboardState['setJoinCode'];
  handleJoin: GroupsDashboardState['handleJoin'];
  setShowJoinModal: (show: boolean) => void;
  /** El último intento con este código falló (marca el campo). */
  invalid?: boolean;
}

/** Formulario para unirse a una liga con su código. */
export default function JoinGroupPanel({
  joinCode,
  setJoinCode,
  handleJoin,
  setShowJoinModal,
  invalid = false,
}: JoinGroupPanelProps) {
  // Se abre para escribir el código: el teclado sale ya puesto.
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  return (
    <div className="max-w-120 mt-0 mb-7.5 mx-auto">
      <div className="panel-in paper-panel album-sheet p-6 flex flex-col gap-[15px]">
        <div className="flex justify-between items-center">
          <h3 className="m-0 poster-title text-[1.25rem] flex items-center gap-2.5">
            Unirse con código
          </h3>
          <button
            className="bg-none bg-transparent border-none text-muted cursor-pointer text-[1.25rem] min-w-11 min-h-11 flex items-center justify-center"
            type="button"
            onClick={() => setShowJoinModal(false)}
            aria-label="Cerrar"
            title="Cerrar"
          >
            ✕
          </button>
        </div>
        <form className="flex flex-wrap gap-2.5" onSubmit={handleJoin}>
          <label htmlFor="join-code" className="sr-only">
            Código de invitación
          </label>
          <input
            ref={input}
            id="join-code"
            type="text"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            placeholder="X9K2PLMQ7R"
            autoComplete="off"
            maxLength={10}
            aria-invalid={invalid ? true : undefined}
            className="glass-input flex-1 min-w-0 uppercase tracking-[2px] font-bold"
          />
          <button type="submit" className="glass-btn primary-btn font-bold">
            Unirse
          </button>
        </form>
      </div>
    </div>
  );
}
