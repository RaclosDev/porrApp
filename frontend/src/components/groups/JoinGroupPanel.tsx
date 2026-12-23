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

/**
 * Lo pegado puede traer espacios o guiones, ser el enlace de invitación entero o llevar delante
 * «Código:» o «Código de la liga:»: queda el código.
 */
const cleanCode = (text: string) =>
  (
    /\/join\/([a-z0-9]+)/i.exec(text)?.[1] ??
    /c[oó]digo(?:[^:]*:|\s)(.+)/is.exec(text.normalize('NFC'))?.[1] ??
    text
  )
    .replace(/[^a-z0-9]/gi, '')
    .toUpperCase()
    .slice(0, 10);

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
  useEffect(() => {
    const opener = document.activeElement;
    input.current?.focus();
    return () => {
      // Al cerrarse con el foco dentro, vuelve al botón que lo abrió.
      if (document.activeElement === document.body && opener instanceof HTMLElement) opener.focus();
    };
  }, []);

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
            onChange={(e) => setJoinCode(cleanCode(e.target.value))}
            placeholder="X9K2PLMQ7R"
            autoComplete="off"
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
