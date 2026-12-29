import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../store/useAppStore';
import { openLeagueHome } from '../utils/openLeagueHome';
import { DEMO_LEAGUES, leaveDemo } from './mode';

/** Aviso fijo de la demo: recuerda que los datos son ficticios y deja cambiar de liga o salir. */
export default function DemoBar() {
  const navigate = useNavigate();
  const activeGroupId = useAppStore((state) => state.activeGroupId);
  const changeGroup = useAppStore((state) => state.changeGroup);

  return (
    <div
      id="demo-mode-banner"
      role="region"
      aria-label="Modo demo"
      className="sticky top-0 z-[110] flex items-center justify-between gap-2 bg-[var(--paper)] px-3 py-1 text-[0.8125rem] text-[var(--ink)]"
    >
      <span className="min-w-0 truncate">
        <strong>Demo</strong>
        {/* En un móvil estrecho no cabe entero y quedaba «Demo · dato…». */}
        <span className="max-[430px]:hidden"> · datos ficticios</span>
      </span>
      <div className="inline-flex shrink-0 items-center gap-1">
        {DEMO_LEAGUES.map((league) => (
          <button
            key={league.id}
            type="button"
            aria-pressed={activeGroupId === league.id}
            onClick={() => void openLeagueHome(navigate, () => changeGroup(league.id))}
            className={`min-h-9 cursor-pointer whitespace-nowrap rounded-md border border-[var(--ink)] px-2 text-xs font-bold ${
              activeGroupId === league.id
                ? 'bg-[var(--ink)] text-[var(--paper)]'
                : 'bg-transparent text-[var(--ink)]'
            }`}
          >
            {league.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => leaveDemo()}
          className="min-h-9 cursor-pointer whitespace-nowrap border-none bg-transparent px-2 text-xs text-[var(--ink)] opacity-75 underline"
        >
          Salir
        </button>
      </div>
    </div>
  );
}
