import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { useQuery } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Check, Plus, X } from 'lucide-react';
import { useSession } from '../../context/leagueData';
import { useMyLeaguePrediction } from '../../hooks/useLeaguePredictions';
import {
  CLOSED_TEXT,
  useBracketAutosave,
  useClosedParts,
  useDraftSettled,
  useReconnections,
} from '../../hooks/useBracketAutosave';
import { HELD_LOST_TEXT, useHeldTaps } from '../../hooks/useHeldTaps';
import { baseOf, isOwnBase, savedAt, type BracketDraft } from '../../services/pendingDrafts';
import { myPredictionsQuery, seasonStandingsQuery } from '../../services/queries';
import { readJsonDraft, removeDraft } from '../../utils/drafts';
import { formatMatchDate } from '../../utils/matchday';
import { OVERRIDDEN_TEXT } from '../../utils/unsentMatchday';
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
  PredictionData,
  PredictionSummary,
  SeasonStandingsPicker as SeasonStandingsPickerData,
  SeasonStandingsTable,
  SeasonStandingsZone,
} from '../../types/api';
import Tabs from '../Tabs';
import Flag from '../Flag';
import InkStamp from '../InkStamp';
import PaperLoading from '../PaperLoading';
import LoadError from '../LoadError';
import BracketSaveStatus from '../tournament/BracketSaveStatus';

/**
 * Predicción de zonas de una liga de temporada completa: se elige una zona y se tocan sus equipos (otra
 * vez para quitarlo). Cada zona tiene sus plazas; la última se deduce con el resto. Se guarda sola y se
 * cierra al empezar la competición.
 */
export default function SeasonStandingsPicker() {
  const { activeGroupId, userId, userName } = useSession();
  // Una por liga: al cambiar de liga no se arrastra lo elegido en la anterior.
  return <LeagueZones key={`${userId || userName}:${activeGroupId}`} />;
}

/** Lo que se está viendo sigue a la vista mientras se vuelve a leer lo guardado al volver la red. */
interface ZonesView {
  shown: ZonePicks | null;
  onShown: (picks: ZonePicks) => void;
  zone: string | null;
  setZone: (zone: string) => void;
  /** Toques hechos con un envío en camino: se aplican al leer lo guardado. */
  held: ZoneTap[];
  setHeld: Dispatch<SetStateAction<ZoneTap[]>>;
}

/** Poner un equipo en una zona o quitarlo de ella. */
interface ZoneTap {
  table: string;
  teamId: number;
  zone: string;
  put: boolean;
}

/** Las zonas con ese toque ya hecho. */
function placed(picks: ZonePicks, tables: SeasonStandingsTable[], tap: ZoneTap) {
  const table = tables.find((item) => item.key === tap.table);
  const already = (pickedZone(picks, tap.table, tap.teamId) === tap.zone) === tap.put;
  return table && !already
    ? assignZone(picks, table, tap.teamId, tap.zone)
    : { picks, full: false };
}

function LeagueZones() {
  const { activeGroupId, userId, userName } = useSession();
  const [shown, setShown] = useState<ZonePicks | null>(null);
  const [zone, setZone] = useState<string | null>(null);
  const [held, setHeld] = useState<ZoneTap[]>([]);
  return (
    <ZonesLoader
      key={useReconnections('zones', activeGroupId, userId || userName)}
      shown={shown}
      onShown={setShown}
      zone={zone}
      setZone={setZone}
      held={held}
      setHeld={setHeld}
    />
  );
}

function ZonesLoader(view: ZonesView) {
  const { activeGroupId, userId, userName, isAuthenticated } = useSession();
  const user = userId || userName;
  const settled = useDraftSettled('zones', activeGroupId, user);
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
  if (!data || mine.isLoading || (!settled && !view.shown))
    return <PaperLoading label="Cargando equipos…" />;
  if (data.tables.length === 0) {
    return (
      <p className="paper-panel album-sheet p-5 text-center max-w-145 mx-auto">
        Aún no se conocen los equipos.
      </p>
    );
  }
  // Al acabar el envío en camino se abre otra vez, con lo guardado; hasta entonces los toques esperan.
  return (
    <ZonesPicker key={String(settled)} data={data} user={user} settled={settled} view={view} />
  );
}

/** Las zonas elegidas sin red que aún no se han guardado; si se cambiaron desde otro sitio, no valen. */
function unsentZones(
  groupId: string,
  user: string,
  locked: boolean,
  saved: PredictionSummary | null | undefined,
): ZonePicks | null {
  const draft = readJsonDraft('zones', groupId, user) as
    (BracketDraft & { zones?: ZonePicks }) | undefined;
  const server = baseOf('zones', saved?.data);
  if (!draft?.zones || locked || !isOwnBase(draft, server, savedAt(saved))) return null;
  return draft.zones;
}

function ZonesPicker({
  data,
  user,
  settled,
  view: { shown, onShown, zone, setZone, held, setHeld },
}: {
  data: SeasonStandingsPickerData;
  user: string;
  settled: boolean;
  view: ZonesView;
}) {
  const { activeGroupId, userName } = useSession();
  const saved = useMyLeaguePrediction();
  // De donde sale lo que hay en pantalla: lo que se cambie luego en otro dispositivo, el servidor lo conserva.
  const [opened] = useState(saved);
  const { tables } = data;
  const [unsent] = useState(() =>
    settled ? unsentZones(activeGroupId, user, data.locked, saved) : null,
  );
  const [picks, setPicks] = useState<ZonePicks>(() =>
    cleanZonePicks((settled ? unsent : shown) ?? saved?.data?.standings ?? {}, tables),
  );
  const [revision, setRevision] = useState(unsent ? 1 : 0);
  useEffect(() => {
    // Con cambios hechos aquí, el borrador es de esta pantalla: si se cierra, lo repone `useClosedParts`.
    if (!settled || unsent || revision > 0) return;
    if (readJsonDraft('zones', activeGroupId, user)) {
      if (data.locked) toast.error(CLOSED_TEXT);
      else toast(OVERRIDDEN_TEXT, { id: 'overridden' });
    }
    removeDraft('zones', activeGroupId, user);
  }, [settled, unsent, revision, data.locked, activeGroupId, user]);
  useEffect(() => onShown(picks), [onShown, picks]);
  const [notice, setNotice] = useState('');

  const zones = tables[0].zones;
  const activeZone = zone ?? zones[0]?.key ?? null;
  const editable = !data.locked;
  const clean = useMemo(() => cleanZonePicks(picks, tables), [picks, tables]);
  // Lo que se ve, con los toques que esperan a que acabe un envío.
  const visible = useMemo(
    () =>
      cleanZonePicks(
        held.reduce((now, tap) => placed(now, tables, tap).picks, picks),
        tables,
      ),
    [held, picks, tables],
  );

  const tap = useHeldTaps(held, setHeld, settled, (next) => {
    const result = placed(picks, tables, next);
    if (!editable || result.full) {
      toast.error(HELD_LOST_TEXT, { id: 'held-lost' });
      return;
    }
    setPicks(result.picks);
    setRevision((value) => value + 1);
  });
  const toggle = (table: SeasonStandingsTable, teamId: number) => {
    if (!editable || !activeZone) return;
    if (assignZone(visible, table, teamId, activeZone).full) {
      const label = table.zones.find((item) => item.key === activeZone)?.label ?? '';
      setNotice(
        `«${label}» está llena${tables.length > 1 && table.title ? ` (${table.title})` : ''}`,
      );
      return;
    }
    setNotice('');
    const inZone = pickedZone(visible, table.key, teamId) === activeZone;
    tap({ table: table.key, teamId, zone: activeZone, put: !inZone });
  };

  const predictionName = saved?.predictionName ?? '';
  // El servidor exige el cuadro (`r16`) en cualquier predicción: aquí va vacío y los cruces guardados
  // se conservan (no se envían `customRounds`).
  const prediction = useMemo<PredictionData>(
    () => ({ user: userName, prediction: predictionName, standings: clean, r16: [] }),
    [userName, predictionName, clean],
  );
  const autosave = useBracketAutosave({
    kind: 'zones',
    groupId: activeGroupId,
    user,
    revision,
    enabled: editable,
    data: prediction,
    saved: opened?.data,
    picks: { zones: clean },
    failText: 'No se pudo guardar la clasificación',
  });
  useClosedParts({
    kind: 'zones',
    groupId: activeGroupId,
    user,
    active: settled && revision > 0,
    closed: data.locked,
    restore: () => {
      setRevision(0);
      setPicks(cleanZonePicks(saved?.data?.standings ?? {}, tables));
    },
    // Se cierran enteras.
    keep: () => null,
  });

  const progress = zoneProgress(visible, tables);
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
              count: zoneTotal(visible, tables, item.key),
            }))}
            value={activeZone}
            onChange={(next) => {
              setZone(next);
              setNotice('');
            }}
          />
          <p className="season-zones-notice" role="status">
            {!autosave.error && (notice || data.lockAt) && (
              <span>{notice || `Cierra ${formatMatchDate(data.lockAt).replace(',', '')}`}</span>
            )}
            <BracketSaveStatus {...autosave} status={settled ? autosave.status : 'saving'} />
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
            picks={visible}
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
          // Terminada la fase regular, si acabó en la zona predicha.
          const hit = zone && team.finalZone ? zone.key === team.finalZone : null;
          return (
            <li key={team.id}>
              <button
                type="button"
                className="season-zones-team"
                data-zone={zone?.tone}
                data-deduced={!picked && zone ? 'true' : undefined}
                data-hit={hit ?? undefined}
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
                    {hit != null && (
                      <>
                        <span className="sr-only">{hit ? ', acertada' : ', fallada'}</span>
                        {hit ? (
                          <Check size={14} aria-hidden="true" />
                        ) : (
                          <X size={14} aria-hidden="true" />
                        )}
                      </>
                    )}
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
