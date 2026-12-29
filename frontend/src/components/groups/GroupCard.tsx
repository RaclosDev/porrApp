import { useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { GroupsDashboardState } from '../../hooks/useGroupsDashboard';
import type { Group, LeagueSummary } from '../../types/api';
import { LeagueAvatar } from '../Avatar';
import { leagueBadge } from '../../utils/leagueBadge';
import { nobodyHasScored } from '../../utils/leaderboardRank';
import { pointsUnit } from '../../utils/points';
import AnimatedNumber from '../AnimatedNumber';
import InkStamp from '../InkStamp';
import { useCopiedFlag } from '../../hooks/useCopiedFlag';
import { useSwapFocus } from '../../hooks/useSwapFocus';
import { competitionLabel, poolFormatShortLabel } from '../../utils/poolFormat';

interface GroupCardProps {
  group: Group;
  /** Posición, puntos y pendientes del usuario; no llega hasta que responde el resumen. */
  summary?: LeagueSummary;
  /** Lo que resume una liga sin predicciones: «4 jugadores · 3 partidas» en una de juegos. */
  detail?: string;
  /** Su resumen aún está en camino: se guarda la línea para que la lista no se mueva al llegar. */
  waiting?: boolean;
  isSelected: boolean;
  isCreator: boolean;
  canAdminister?: boolean;
  handleEnterGroup: GroupsDashboardState['handleEnterGroup'];
  handleRepeatGroup: GroupsDashboardState['handleRepeatGroup'];
  handleLeaveGroup: GroupsDashboardState['handleLeaveGroup'];
  handleCopyCode: GroupsDashboardState['handleCopyCode'];
  handleCopyLink: GroupsDashboardState['handleCopyLink'];
  handleShareWhatsApp: GroupsDashboardState['handleShareWhatsApp'];
  setSelectedGroupForMembers: (group: Group | null) => void;
  setSelectedGroupForRules: (group: Group | null) => void;
  setSelectedCustomCompetition: (group: Group | null) => void;
}

/** Fila de una liga en "Mis ligas": pulsarla abre la liga; el resto de acciones se despliegan. */
export default function GroupCard({
  group,
  summary,
  detail,
  waiting = false,
  isSelected,
  isCreator,
  canAdminister = isCreator,
  handleEnterGroup,
  handleRepeatGroup,
  handleLeaveGroup,
  handleCopyCode,
  handleCopyLink,
  handleShareWhatsApp,
  setSelectedGroupForMembers,
  setSelectedGroupForRules,
  setSelectedCustomCompetition,
}: GroupCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [repeating, setRepeating] = useState(false);
  // El botón se apaga mientras repite y luego lleva a la liga nueva: el foco sigue en él.
  const seasonButton = useRef<HTMLButtonElement>(null);
  useSwapFocus(repeating, seasonButton, seasonButton);
  const [copied, flagCopied] = useCopiedFlag<'code' | 'link'>();
  const actionsId = `group-actions-${group.id}`;
  // Terminada desde que se juega su último partido, antes de que se archive la temporada.
  const ended = Boolean(group.seasonEnded || summary?.finished);
  const meta = [
    group.kind === 'TOURNAMENT'
      ? 'Torneo de seguimiento'
      : group.kind === 'POKER'
        ? 'Póker'
        : group.kind === 'SCOREBOARD'
          ? 'Juegos de mesa'
          : competitionLabel(group),
    // Terminada, la temporada la distingue de la liga que la repite, que se llama igual.
    ended ? group.season : null,
    group.poolFormat ? poolFormatShortLabel(group.poolFormat) : null,
  ].filter(Boolean);
  const pending = summary?.pendingPredictions ?? 0;
  const nextSeason = group.nextSeason ?? 'nueva';

  const repeat = async () => {
    setRepeating(true);
    try {
      await handleRepeatGroup(group);
    } finally {
      setRepeating(false);
    }
  };

  return (
    <li
      data-flip-key={group.id}
      className={`group-card paper-panel album-sheet list-none min-w-0 !p-0 ${isSelected ? 'is-selected' : ''}`}
    >
      <div className="flex items-center gap-1 p-2">
        <button
          type="button"
          onClick={() => handleEnterGroup(group.id)}
          className="flex-1 min-w-0 flex items-center gap-3 p-1.5 text-left bg-transparent border-0 rounded-[8px] cursor-pointer text-inherit font-[inherit] min-h-11"
          aria-label={`Abrir ${group.name}`}
        >
          <LeagueAvatar
            url={group.imageUrl}
            badge={leagueBadge(group)}
            name={group.name}
            size={44}
          />
          <span className="min-w-0 flex-1">
            <span
              className="line-clamp-3 poster-title text-[1rem] leading-tight wrap-break-word"
              title={group.name}
            >
              {group.name}
            </span>
            {/* Terminada, el sello le quita sitio: baja de línea antes que cortar la temporada. */}
            <span className={`block text-muted text-[0.8125rem] mt-0.5 ${ended ? '' : 'truncate'}`}>
              {meta.join(' · ')}
            </span>
            {waiting && (
              <span className="block mt-1 text-[0.8125rem]" aria-hidden="true">
                &nbsp;
              </span>
            )}
            {detail && <span className="block mt-1 text-[0.8125rem] font-bold">{detail}</span>}
            {summary && (
              <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-[0.8125rem]">
                {(nobodyHasScored(summary.rank, summary.points) ||
                  // Recién creada, sin puesto ni nada por predecir: la línea reservada no se va.
                  (summary.rank == null && pending === 0)) && (
                  <span className="font-bold">Sin puntos</span>
                )}
                {summary.rank != null && !nobodyHasScored(summary.rank, summary.points) && (
                  <AnimatedNumber
                    className="font-bold"
                    value={summary.points ?? 0}
                    format={(points) =>
                      `${summary.rank}.º de ${summary.participants} · ${Math.round(points)} ${pointsUnit(Math.round(points))}`
                    }
                  />
                )}
                {pending > 0 && (
                  <AnimatedNumber
                    className="group-pending"
                    value={pending}
                    format={(count) => `${Math.round(count)} por predecir`}
                  />
                )}
              </span>
            )}
          </span>
          {ended && (
            <InkStamp tone="red" size="sm">
              Terminada
            </InkStamp>
          )}
          {isSelected && ended && <span className="sr-only">Activa</span>}
          {isSelected && !ended && (
            <InkStamp tone="ink" size="sm">
              Activa
            </InkStamp>
          )}
        </button>
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="group-more"
          aria-expanded={expanded}
          aria-controls={actionsId}
          aria-label={`Más opciones de ${group.name}`}
        >
          <ChevronDown
            size={18}
            aria-hidden="true"
            className={`transition-transform ${expanded ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {group.nextLeagueId != null ? (
        <div className="px-3 pb-3">
          <button
            ref={seasonButton}
            type="button"
            className="glass-btn w-full py-2 px-3 text-[0.875rem] min-h-11"
            onClick={() => handleEnterGroup(group.nextLeagueId as number)}
          >
            Ir a la liga de la temporada nueva
          </button>
        </div>
      ) : group.canRepeat && canAdminister ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 pb-3">
          <p className="m-0 flex-1 min-w-[12rem] text-[0.875rem]">
            Ya hay temporada {nextSeason}: repite la liga con los mismos miembros y ajustes.
          </p>
          <button
            ref={seasonButton}
            type="button"
            className="glass-btn primary-btn py-2 px-4 text-[0.875rem] font-extrabold min-h-11"
            onClick={repeat}
            disabled={repeating}
          >
            {repeating ? 'Repitiendo…' : 'Repetir liga'}
          </button>
        </div>
      ) : group.canRepeat ? (
        <p className="m-0 px-3 pb-3 text-muted text-[0.8125rem]">
          Ya hay temporada {nextSeason}: quien administra la liga puede repetirla.
        </p>
      ) : null}

      {expanded && (
        <div id={actionsId} className="panel-in flex flex-col gap-2 px-3 pb-3 pt-1">
          {canAdminister && group.customCompetition && (
            <button
              type="button"
              className="glass-btn w-full py-2"
              onClick={() => setSelectedCustomCompetition(group)}
            >
              Gestionar competición
            </button>
          )}
          {group.joinCode && (
            <div className="flex items-stretch gap-2 w-full">
              <button
                type="button"
                onClick={() => handleShareWhatsApp(group)}
                className="glass-btn flex-[1_1_auto] min-w-0 py-2.5 px-3 rounded-[10px] font-extrabold text-[0.9375rem] flex items-center justify-center gap-[7px] box-border"
                title="Invitar por WhatsApp"
                aria-label={`Invitar a ${group.name} por WhatsApp`}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill="currentColor"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path d="M20.52 3.48A11.86 11.86 0 0 0 12.08 0C5.5 0 .14 5.35.14 11.94c0 2.1.55 4.16 1.6 5.97L0 24l6.25-1.64a11.94 11.94 0 0 0 5.82 1.49h.01c6.58 0 11.94-5.36 11.94-11.94 0-3.19-1.24-6.19-3.5-8.43ZM12.08 21.8h-.01a9.9 9.9 0 0 1-5.04-1.38l-.36-.21-3.71.97.99-3.62-.23-.37a9.88 9.88 0 0 1-1.52-5.25c0-5.46 4.44-9.9 9.9-9.9a9.83 9.83 0 0 1 7 2.9 9.83 9.83 0 0 1 2.9 7c0 5.46-4.45 9.9-9.92 9.9Zm5.43-7.41c-.3-.15-1.77-.87-2.04-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.95 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.47-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.48-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.49s1.07 2.89 1.22 3.09c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.5 1.69.64.71.23 1.36.2 1.87.12.57-.08 1.77-.72 2.02-1.42.25-.7.25-1.3.17-1.42-.07-.12-.27-.2-.57-.35Z" />
                </svg>
                <span>Invitar</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (await handleCopyCode(group.joinCode)) flagCopied('code');
                }}
                className="glass-btn flex-[0_0_auto] py-2.5 px-3 rounded-[10px] font-extrabold text-[0.875rem] whitespace-nowrap"
                title="Copiar código de invitación"
                aria-label={`Copiar código ${group.joinCode} de ${group.name}`}
              >
                {copied === 'code' ? <CopiedLabel /> : group.joinCode}
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (await handleCopyLink(group.joinCode)) flagCopied('link');
                }}
                className="glass-btn flex-[0_0_auto] py-2.5 px-3 rounded-[10px] text-[0.875rem] font-extrabold"
                title="Copiar enlace de invitación"
                aria-label={`Copiar enlace de invitación de ${group.name}`}
              >
                {copied === 'link' ? <CopiedLabel /> : 'Enlace'}
              </button>
            </div>
          )}

          <div className="flex gap-2 items-center">
            <button
              type="button"
              onClick={() => setSelectedGroupForRules(group)}
              className="glass-btn flex-1 py-2 px-3 text-[0.875rem] flex items-center justify-center gap-1.5 whitespace-nowrap"
              title="Ver las reglas de esta liga"
              aria-label="Ver las reglas de esta liga"
            >
              Reglas
            </button>

            <button
              type="button"
              onClick={() => setSelectedGroupForMembers(group)}
              className="glass-btn flex-1 py-2 px-3 text-[0.875rem] flex items-center justify-center gap-1.5 whitespace-nowrap"
              title={canAdminister ? 'Administrar liga' : 'Miembros'}
              aria-label={canAdminister ? `Administrar ${group.name}` : `Miembros de ${group.name}`}
            >
              {canAdminister ? 'Administrar' : 'Miembros'}
            </button>
          </div>

          {!isCreator && (
            <button
              type="button"
              onClick={() => handleLeaveGroup(group.id, group.name)}
              className="glass-btn w-full py-2 px-3.5 text-[0.875rem] !text-[var(--miss)] !border-[var(--miss)] whitespace-nowrap"
              title="Salir de la liga"
            >
              Salir de la liga
            </button>
          )}
        </div>
      )}
    </li>
  );
}

/** «Copiado» con un ✓ que entra girando (O9). */
function CopiedLabel() {
  return (
    <span className="inline-flex items-center gap-1">
      <span className="icon-swap inline-flex">
        <Check size={14} strokeWidth={3} aria-hidden="true" />
      </span>
      Copiado
    </span>
  );
}
