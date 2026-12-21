import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useAppContext } from '../../context/AppContext';
import { useMyLeaguePrediction } from '../../hooks/useLeaguePredictions';
import { createPrediction } from '../../services/api';
import { myPredictionsQuery, seasonStandingsQuery } from '../../services/queries';
import { queryKeys } from '../../services/queryKeys';
import { errorMessage } from '../../utils/errors';
import { formatMatchDate } from '../../utils/matchday';
import { useUnsavedChanges } from '../../utils/unsavedChanges';
import {
  assignZone,
  cleanZonePicks,
  pickedZone,
  tableComplete,
  zoneCount,
  zoneProgress,
  type ZonePicks,
} from '../../utils/seasonStandings';
import type {
  SeasonStandingsPicker as SeasonStandingsPickerData,
  SeasonStandingsTable,
  SeasonStandingsZone,
} from '../../types/api';
import Tabs from '../Tabs';
import Flag from '../Flag';
import InkStamp from '../InkStamp';
import PaperLoading from '../PaperLoading';
import LoadError from '../LoadError';
import AutosaveStatus from '../tournament/AutosaveStatus';

/**
 * Predicción de zonas de una liga de temporada completa: se elige una zona y se tocan sus equipos (otra
 * vez para quitarlo). Cada zona tiene sus plazas; la última se deduce con el resto. Se guarda sola y se
 * cierra al empezar la competición.
 */
export default function SeasonStandingsPicker() {
  const { activeGroupId, isAuthenticated } = useAppContext();
  const { data, error, refetch } = useQuery(seasonStandingsQuery(activeGroupId));
  // Sin lo ya guardado no se puede tocar nada: el primer cambio lo borraría.
  const mine = useQuery(myPredictionsQuery(isAuthenticated));

  if (error || mine.error)
    return (
      <LoadError
        message="No se pudo cargar la clasificación"
        onRetry={() => Promise.all([refetch(), mine.refetch()])}
      />
    );
  if (!data || mine.isLoading) return <PaperLoading label="Cargando equipos…" />;
  if (data.tables.length === 0) {
    return (
      <p className="paper-panel album-sheet p-5 text-center max-w-145 mx-auto">
        Aún no se conocen los equipos.
      </p>
    );
  }
  // Una por liga: al cambiar de liga no se arrastra lo elegido en la anterior.
  return <ZonesPicker key={activeGroupId} data={data} />;
}

function ZonesPicker({ data }: { data: SeasonStandingsPickerData }) {
  const { activeGroupId, userName } = useAppContext();
  const saved = useMyLeaguePrediction();
  const queryClient = useQueryClient();
  const { tables } = data;
  const [picks, setPicks] = useState<ZonePicks>(() =>
    cleanZonePicks(saved?.data?.standings ?? {}, tables),
  );
  const [lastSaved, setLastSaved] = useState(() => JSON.stringify(picks));
  const [zone, setZone] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const failedRevision = useRef(-1);

  const zones = tables[0].zones;
  const activeZone = zone ?? zones[0]?.key ?? null;
  const editable = !data.locked;
  const clean = useMemo(() => cleanZonePicks(picks, tables), [picks, tables]);
  const fingerprint = JSON.stringify(clean);

  const toggle = (table: SeasonStandingsTable, teamId: number) => {
    if (!editable || !activeZone) return;
    const result = assignZone(picks, table, teamId, activeZone);
    if (result.full) {
      const label = table.zones.find((item) => item.key === activeZone)?.label ?? '';
      setNotice(
        `«${label}» está llena${tables.length > 1 && table.title ? ` (${table.title})` : ''}`,
      );
      return;
    }
    setNotice('');
    setSaveError('');
    setPicks(result.picks);
    setRevision((value) => value + 1);
  };

  useEffect(() => {
    if (!revision || !editable || !activeGroupId || busy) return;
    if (fingerprint === lastSaved || failedRevision.current === revision) return;
    const timer = window.setTimeout(() => {
      setBusy(true);
      void createPrediction(
        // El servidor exige el cuadro (`r16`) en cualquier predicción: aquí va vacío y los cruces guardados
        // se conservan (no se envían `customRounds`).
        { user: userName, prediction: saved?.predictionName ?? '', standings: clean, r16: [] },
        activeGroupId,
      )
        .then(async () => {
          setLastSaved(fingerprint);
          setSaveError('');
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: queryKeys.myPredictions() }),
            queryClient.invalidateQueries({ queryKey: queryKeys.leaderboard(activeGroupId) }),
            queryClient.invalidateQueries({ queryKey: queryKeys.myLeagueSummaries() }),
          ]);
        })
        .catch((reason: unknown) => {
          failedRevision.current = revision;
          setSaveError(errorMessage(reason, 'No se pudo guardar la clasificación'));
        })
        .finally(() => setBusy(false));
    }, 600);
    return () => window.clearTimeout(timer);
  }, [
    activeGroupId,
    busy,
    clean,
    editable,
    fingerprint,
    lastSaved,
    queryClient,
    revision,
    saved?.predictionName,
    userName,
  ]);

  const saving = busy || (revision > 0 && fingerprint !== lastSaved);
  useUnsavedChanges(editable && saving, 'Tus últimos cambios aún no se han guardado.');

  const progress = zoneProgress(clean, tables);
  return (
    <section className="season-zones" aria-label="Predicción de la clasificación">
      <h2 className="sr-only">Clasificación</h2>
      {data.locked && (
        <p className="season-zones-status">
          <InkStamp>Predicción cerrada</InkStamp>
        </p>
      )}

      {editable && (
        <div className="season-zones-toolbar">
          <Tabs
            aria-label="Zona en la que colocar equipos"
            fill
            items={zones.map((item) => ({
              id: item.key,
              label: item.label,
              count: zoneTotal(clean, tables, item.key),
            }))}
            value={activeZone}
            onChange={(next) => {
              setZone(next);
              setNotice('');
            }}
          />
          <p className="season-zones-notice" role="status">
            {saveError ? (
              <>
                <span role="alert" className="text-[var(--miss)]">
                  {saveError}
                </span>{' '}
                <button
                  type="button"
                  className="glass-btn"
                  onClick={() => setRevision((value) => value + 1)}
                >
                  Reintentar
                </button>
              </>
            ) : (
              <>
                {(notice || data.lockAt) && (
                  <span>{notice || `Cierra ${formatMatchDate(data.lockAt).replace(',', '')}`}</span>
                )}
                {!notice && revision > 0 && <AutosaveStatus state={saving ? 'saving' : 'saved'} />}
              </>
            )}
          </p>
        </div>
      )}

      {data.locked && progress.chosen === 0 ? (
        <p className="paper-panel album-sheet p-5 text-center max-w-145 mx-auto">
          No elegiste las zonas a tiempo.
        </p>
      ) : (
        tables.map((table) => (
          <ZoneTable
            key={table.key}
            table={table}
            picks={clean}
            editable={editable}
            activeZone={activeZone}
            showTitle={tables.length > 1}
            onToggle={(teamId) => toggle(table, teamId)}
          />
        ))
      )}
    </section>
  );
}

/** «3/8»: equipos puestos en una zona y sus plazas, sumando todas las tablas. */
const zoneTotal = (picks: ZonePicks, tables: SeasonStandingsTable[], zone: string) => {
  let chosen = 0;
  let places = 0;
  for (const table of tables) {
    chosen += zoneCount(picks, table.key, zone);
    places += table.zones.find((item) => item.key === zone)?.places ?? 0;
  }
  return `${chosen}/${places}`;
};

interface ZoneTableProps {
  table: SeasonStandingsTable;
  picks: ZonePicks;
  editable: boolean;
  activeZone: string | null;
  /** Con varias tablas (conferencias), el nombre de cada una. */
  showTitle: boolean;
  onToggle: (teamId: number) => void;
}

/** Una tabla: sus equipos por el orden actual, cada uno con la zona en la que lo has puesto. */
function ZoneTable({ table, picks, editable, activeZone, showTitle, onToggle }: ZoneTableProps) {
  const complete = tableComplete(picks, table);
  const zoneByKey = new Map<string, SeasonStandingsZone>(table.zones.map((z) => [z.key, z]));
  return (
    <div className="season-zones-table">
      {showTitle && <h3 className="season-zones-title">{table.title ?? table.key}</h3>}
      <ul className="season-zones-teams">
        {table.teams.map((team) => {
          const picked = pickedZone(picks, table.key, team.id);
          const zone = picked ? zoneByKey.get(picked) : complete ? table.deducedZone : null;
          const inActive = picked != null && picked === activeZone;
          return (
            <li key={team.id}>
              <button
                type="button"
                className="season-zones-team"
                data-zone={zone?.tone}
                data-deduced={!picked && zone ? 'true' : undefined}
                aria-pressed={editable ? inActive : undefined}
                disabled={!editable}
                onClick={() => onToggle(team.id)}
              >
                <span className="season-zones-rank">{team.rank}</span>
                <span aria-hidden="true" className="inline-flex">
                  <Flag team={team.name} logo={team.logo} size="w40" />
                </span>
                <span className="season-zones-name">{team.shortName || team.name}</span>
                {zone ? (
                  <span className="season-zones-tag">
                    <span className="sr-only">Zona: </span>
                    {zone.label}
                  </span>
                ) : (
                  <span className="season-zones-add">
                    <span className="sr-only">Sin zona</span>
                    {editable && <Plus size={16} aria-hidden="true" />}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
