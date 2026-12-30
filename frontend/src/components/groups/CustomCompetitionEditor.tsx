import { useEffect, useRef, useState } from 'react';
import DialogBackdrop from '../DialogBackdrop';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { CalendarClock, ClipboardList, LayoutDashboard, Shield, Trophy, X } from 'lucide-react';
import { fetchCustomMatches, fetchCustomTeams } from '../../services/api';
import type { Group } from '../../types/api';
import { errorMessage } from '../../utils/errors';
import { leagueKeys } from '../../services/leagueKeys';
import { queryKeys } from '../../services/queryKeys';
import { leaguePredictionsQuery } from '../../services/queries';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { LeagueAvatar } from '../Avatar';
import CustomSummaryTab from './custom/CustomSummaryTab';
import CustomTeamsTab from './custom/CustomTeamsTab';
import CustomMatchesTab from './custom/CustomMatchesTab';
import CustomResultsTab from './custom/CustomResultsTab';
import AnimatedNumber from '../AnimatedNumber';
import Tabs from '../Tabs';
import { isBye, type CustomTab, type SaveAction } from './custom/customCompetition';
import { firstLoadError, retryFailed } from '../../hooks/useCustomBracketData';
import { useCustomLock } from '../../hooks/useCustomLock';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { FormError } from '../Field';
import LoadError from '../LoadError';
import { SectionDraftContext, useSectionDrafts } from '../league/sectionDraft';
import { confirmAction } from '../../utils/confirmAction';
import { leaveDialog, useUnloadWarning } from '../../utils/unsavedChanges';
import { patchPageState } from '../../services/dialogHistory';

/** Consultas que se ven en este panel. */
const SHOWN_HERE = new Set<unknown>(['customMatches', 'customTeams', 'customLockState']);

const TABS: { id: CustomTab; label: string; icon: typeof Shield }[] = [
  { id: 'summary', label: 'Resumen', icon: LayoutDashboard },
  { id: 'teams', label: 'Equipos', icon: Shield },
  { id: 'matches', label: 'Partidos', icon: CalendarClock },
  { id: 'results', label: 'Resultados', icon: Trophy },
];

/** La pestaña abierta, apuntada en el historial para que recargar no vuelva a «Resumen». */
interface KeptTab {
  group: number;
  tab: CustomTab;
}
function keptTab(group: number): CustomTab {
  const kept = (window.history.state as { manageTab?: KeptTab } | null)?.manageTab;
  return kept?.group === group ? kept.tab : 'summary';
}

/**
 * Gestión de una competición personalizada: equipos, partidos, cruces y resultados.
 * Mismo patrón que «Administrar»: diálogo centrado en escritorio y hoja completa en móvil.
 */
export default function CustomCompetitionEditor({
  group,
  onClose,
}: {
  group: Group;
  onClose: () => void;
}) {
  const groupKey = group.id.toString();
  const [tab, setTab] = useState(() => keptTab(group.id));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  // El cierre cambia aquí mismo: al fijarlo y, si va con el primer partido, al ponerle fecha.
  const { state: lock } = useCustomLock(groupKey);
  const lockDate = lock ? lock.lockDate : group.lockDate;

  const teamsQuery = useQuery({
    queryKey: queryKeys.customTeams(groupKey),
    queryFn: () => fetchCustomTeams(group.id),
  });
  const matchesQuery = useQuery({
    queryKey: queryKeys.customMatches(groupKey),
    queryFn: () => fetchCustomMatches(group.id),
  });
  const teams = teamsQuery.data ?? [];
  const matches = matchesQuery.data ?? [];
  const { data: predictions } = useQuery(leaguePredictionsQuery(groupKey));
  const predicted = Array.isArray(predictions) && predictions.length > 0;
  const loading = teamsQuery.isLoading || matchesQuery.isLoading;
  const loadError = firstLoadError(teamsQuery, matchesQuery);
  const results = matches.filter((match) => !isBye(match) && match.finished).length;

  useBodyScrollLock();

  // Lo que está a medias se pierde al salir y al cambiar de pestaña: se pregunta, como en «Administrar».
  const [hasDraft, reportDraft] = useSectionDrafts();
  useUnloadWarning(hasDraft);
  const askToLeave = () => confirmAction(leaveDialog('Lo que no has guardado se perderá.'));
  const requestClose = async () => {
    if (busy || (hasDraft && !(await askToLeave()))) return;
    patchPageState({ manageTab: undefined });
    onClose();
  };

  useDialogFocus(panelRef, { onEscape: () => void requestClose() });

  // Al guardar se apaga todo y el foco se pierde: vuelve a donde estaba o, si ya no se puede, a su fila.
  const focusBack = useRef<(Element | null | undefined)[]>([]);
  useEffect(() => {
    if (busy) return;
    const candidates = focusBack.current;
    focusBack.current = [];
    if (document.activeElement && document.activeElement !== document.body) return;
    const target = candidates.find((item) => item?.isConnected && !item.matches(':disabled'));
    if (target instanceof HTMLElement) target.focus();
  }, [busy]);

  const save: SaveAction = async (action, success, ask) => {
    const origin = document.activeElement;
    const row = origin?.closest('li');
    focusBack.current = [
      origin,
      row,
      row?.nextElementSibling,
      row?.previousElementSibling,
      origin?.closest('[role="tabpanel"]'),
    ];
    setBusy(true);
    setError('');
    try {
      if (ask && !(await ask())) return false;
      await action();
      // Inicio, Resultados y Mi porra leen estas mismas consultas.
      const refreshed = leagueKeys(groupKey, group).map((queryKey) => ({
        name: queryKey[0],
        done: queryClient.invalidateQueries({ queryKey }),
      }));
      // Solo se espera a lo que enseña este panel; el ranking y lo demás se ponen al día por detrás.
      await Promise.all(
        refreshed.filter(({ name }) => SHOWN_HERE.has(name)).map(({ done }) => done),
      );
      toast.success(success);
      return true;
    } catch (reason) {
      setError(errorMessage(reason, 'No se pudieron guardar los cambios'));
      // Un cambio de varios pasos puede haberse quedado a medias, u otro administrador haber cambiado la lista.
      void queryClient.invalidateQueries({ queryKey: queryKeys.customMatches(groupKey) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.customTeams(groupKey) });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const goTo = async (next: CustomTab) => {
    if (next === tab || (hasDraft && !(await askToLeave()))) return;
    setTab(next);
    patchPageState({ manageTab: { group: group.id, tab: next } satisfies KeptTab });
    setError('');
  };

  const counts: Partial<Record<CustomTab, number>> = {
    teams: teams.length,
    matches: matches.length,
    results,
  };

  return (
    // Anclado arriba (alto máximo, 85dvh): centrado, saltaría al cambiar de pestaña.
    <DialogBackdrop
      className="league-admin-overlay sm:items-start sm:pt-[7.5dvh]"
      onDismiss={() => void requestClose()}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="custom-admin-title"
        className="league-admin-panel paper-panel paper-dialog"
      >
        <header className="league-admin-header">
          <LeagueAvatar url={group.imageUrl} name={group.name} size={46} />
          <div className="league-admin-heading">
            <span className="league-admin-eyebrow">
              <ClipboardList size={12} aria-hidden="true" />
              Gestionar competición
            </span>
            <h2 id="custom-admin-title" className="league-admin-title">
              {group.competitionName ?? group.name}
            </h2>
            <p className="league-admin-subtitle">
              {group.name} ·{' '}
              {group.poolFormat === 'MATCH_DAY'
                ? 'Por jornadas'
                : group.poolFormat === 'FULL_BRACKET'
                  ? 'Grupos y cuadro'
                  : 'Solo cuadro'}
            </p>
          </div>
          <button
            type="button"
            className="league-admin-close"
            onClick={() => void requestClose()}
            disabled={busy}
            aria-label="Cerrar gestión de la competición"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="shrink-0 px-4 pt-3.5 sm:px-5.5">
          <Tabs
            aria-label="Secciones de la competición"
            fill
            idPrefix="custom-admin-tab"
            panelId={(id) => `custom-admin-panel-${id}`}
            items={TABS.map(({ id, label, icon: Icon }) => ({
              id,
              label,
              icon: <Icon size={15} aria-hidden="true" />,
              count: counts[id] === undefined ? undefined : <AnimatedNumber value={counts[id]} />,
            }))}
            value={tab}
            onChange={(next) => void goTo(next)}
          />
        </div>

        {/* Fuera de lo que se desliza: se ve aunque el botón esté al final de la lista. */}
        {error && (
          <div className="shrink-0 px-4 pt-3.5 sm:px-5.5">
            <FormError onDismiss={() => setError('')}>{error}</FormError>
          </div>
        )}

        <div className="league-admin-body">
          {loading ? (
            <div className="league-admin-member-list" aria-busy="true">
              {[0, 1, 2].map((row) => (
                <div key={row} className="league-admin-member-skeleton skeleton" />
              ))}
            </div>
          ) : loadError ? (
            <LoadError
              message="No se pudo cargar la competición."
              onRetry={() => retryFailed(teamsQuery, matchesQuery)}
            />
          ) : (
            <fieldset
              disabled={busy}
              id={`custom-admin-panel-${tab}`}
              tabIndex={-1}
              role="tabpanel"
              aria-labelledby={`custom-admin-tab-${tab}`}
              className="league-admin-panel-section min-w-0 border-0 m-0 p-0"
            >
              <SectionDraftContext value={reportDraft}>
                {tab === 'summary' && (
                  <CustomSummaryTab
                    group={group}
                    teams={teams}
                    matches={matches}
                    lockDate={lockDate}
                    save={save}
                    goTo={(next) => void goTo(next)}
                  />
                )}
                {tab === 'teams' && (
                  <CustomTeamsTab group={group} teams={teams} predicted={predicted} save={save} />
                )}
                {tab === 'matches' && (
                  <CustomMatchesTab
                    group={group}
                    teams={teams}
                    matches={matches}
                    predicted={predicted}
                    save={save}
                  />
                )}
                {tab === 'results' && (
                  <CustomResultsTab
                    group={group}
                    teams={teams}
                    matches={matches}
                    predicted={predicted}
                    lockMode={lock?.mode ?? group.lockMode}
                    lockDate={lockDate}
                    save={save}
                    goTo={(next) => void goTo(next)}
                  />
                )}
              </SectionDraftContext>
            </fieldset>
          )}
        </div>
      </div>
    </DialogBackdrop>
  );
}
