import { useState } from 'react';
import { Trophy } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  fetchCompetitions,
  fetchLinkOfficialClosing,
  linkOfficialCompetition,
} from '../../../services/api';
import { queryKeys } from '../../../services/queryKeys';
import type { Competition, Group } from '../../../types/api';
import type { SaveAction } from './customCompetition';
import { confirmAction } from '../../../utils/confirmAction';
import { isGroupTournament } from '../../../context/leagueKind';
import SelectMenu from '../../SelectMenu';
import Field from '../../Field';

/** Lo que se cierra por ir ya empezada la oficial, o vacío si nada. */
function closingText({ all, ties }: Awaited<ReturnType<typeof fetchLinkOfficialClosing>>): string {
  if (all) return ' Se cierran ya las predicciones.';
  if (!ties) return '';
  return ties === 1 ? ' Se cierra ya 1 cruce.' : ` Se cierran ya ${ties} cruces.`;
}

/** Del tenis solo se sabe si ya hay partidos, que son los de su cuadro. */
const hasTies = (item: Competition) =>
  item.tennis ? item.groupStage != null : Boolean(item.bracketClosesAt?.KNOCKOUTS_ONLY);

/**
 * Pasa una liga de cuadro personalizado a una competición oficial con cuadro propio (Worlds de LoL…):
 * las predicciones del cuadro se conservan con los nombres oficiales y los resultados llegan solos.
 */
export default function LinkOfficialCard({ group, save }: { group: Group; save: SaveAction }) {
  const queryClient = useQueryClient();
  const competitions = useQuery({
    queryKey: queryKeys.competitions(),
    queryFn: fetchCompetitions,
    staleTime: 5 * 60_000,
  });
  // Primero las que ya tienen cruces: son a las que se puede pasar.
  const options = (competitions.data ?? [])
    .filter(
      (item) =>
        item.formatType === 'TOURNAMENT' &&
        !item.knockoutDraw &&
        !isGroupTournament(item.groupTournament),
    )
    .sort((a, b) => Number(hasTies(b)) - Number(hasTies(a)));
  const [selected, setSelected] = useState('');
  const fallback = options[0];
  const competitionId = Number(selected || fallback?.id);
  if (!options.length) return null;
  const lost = group.poolFormat === 'FULL_BRACKET' ? ' Las de los grupos se pierden.' : '';
  const name = options.find((item) => item.id === competitionId)?.name ?? '';

  return (
    <section className="league-admin-card">
      <div className="league-admin-card-head">
        <h3>
          <Trophy size={14} aria-hidden="true" />
          Pasar a competición oficial
        </h3>
      </div>
      <p className="league-admin-muted">
        La liga usará los cruces y resultados reales y dejarás de meterlos a mano. Las predicciones
        del cuadro se conservan: cada equipo se empareja con su nombre oficial.{lost} No se puede
        deshacer.
      </p>
      <form
        className="custom-admin-form"
        onSubmit={async (event) => {
          event.preventDefault();
          let closing: string;
          try {
            closing = closingText(await fetchLinkOfficialClosing(group.id, competitionId));
          } catch (reason) {
            void save(() => Promise.reject(reason), '');
            return;
          }
          const confirmed = await confirmAction({
            title: `¿Pasar la liga a ${name}?`,
            message: `Usará los cruces y resultados reales.${lost}${closing} No se puede deshacer.`,
            confirmLabel: 'Pasar a la competición oficial',
          });
          if (!confirmed) return;
          void save(async () => {
            await linkOfficialCompetition(group.id, competitionId);
            await queryClient.invalidateQueries();
          }, `La liga ya juega ${name}`);
        }}
      >
        <Field id="custom-admin-official" label="Competición" className="league-admin-field">
          <SelectMenu
            id="custom-admin-official"
            className="glass-input"
            label="Competición"
            value={String(competitionId)}
            onChange={setSelected}
            items={options.map((item) => ({ value: String(item.id), label: item.name }))}
          />
        </Field>
        <button type="submit" className="league-admin-btn is-primary">
          Pasar a {name}
        </button>
      </form>
    </section>
  );
}
