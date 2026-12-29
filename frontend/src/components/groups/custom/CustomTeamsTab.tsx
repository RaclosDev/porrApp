import { useState } from 'react';
import { Image, Plus, Shield, Trash2 } from 'lucide-react';
import { addCustomTeam, deleteCustomTeam, setCustomTeamLogo } from '../../../services/api';
import type { CustomTeam } from '../../../services/api';
import type { Group } from '../../../types/api';
import Flag from '../../Flag';
import { focusSoon, type SaveAction } from './customCompetition';
import Field from '../../Field';
import { useSectionDraft } from '../../league/sectionDraft';

/** Alta de equipos (con grupo y escudo), cambio de escudo y borrado. */
export default function CustomTeamsTab({
  group,
  teams,
  predicted,
  save,
}: {
  group: Group;
  teams: CustomTeam[];
  /** Ya hay predicciones: los equipos no se tocan (por jornadas sí se añaden, y se quitan los que no tienen partidos). */
  predicted: boolean;
  save: SaveAction;
}) {
  const withGroups = group.poolFormat === 'FULL_BRACKET';
  const closed = predicted && group.poolFormat !== 'MATCH_DAY';
  const [name, setName] = useState('');
  const [teamGroup, setTeamGroup] = useState('');
  const [logo, setLogo] = useState('');
  const [editingLogo, setEditingLogo] = useState<number | null>(null);
  const [logoDraft, setLogoDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<number | null>(null);
  // El grupo no cuenta: se conserva a propósito entre altas.
  const logoTeam = teams.find((team) => team.id === editingLogo);
  useSectionDraft(
    'teams',
    Boolean(name.trim() || logo.trim()) ||
      (logoTeam !== undefined && logoDraft.trim() !== (logoTeam.logoUrl ?? '')),
  );

  const sections = withGroups
    ? [...new Set(teams.map((team) => team.groupName ?? ''))]
        .sort((a, b) => a.localeCompare(b))
        .map((label) => ({
          label: label ? `Grupo ${label}` : 'Sin grupo',
          teams: teams.filter((team) => (team.groupName ?? '') === label),
        }))
    : [{ label: '', teams }];

  return (
    <>
      <section className="league-admin-card">
        <div className="league-admin-card-head">
          <h3>
            <Plus size={14} aria-hidden="true" />
            Añadir equipo
          </h3>
        </div>
        {predicted && (
          <p className="league-admin-muted">
            {closed
              ? 'Con predicciones hechas ya no se añaden ni se quitan equipos.'
              : 'Solo se quitan equipos sin partidos.'}
          </p>
        )}
        <form
          className="custom-admin-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save(
              () =>
                addCustomTeam(
                  group.id,
                  name.trim(),
                  withGroups ? teamGroup.trim() : undefined,
                  logo.trim() || undefined,
                ),
              `${name.trim()} añadido`,
            ).then((ok) => {
              if (!ok) return;
              setName('');
              setLogo('');
              focusSoon('custom-admin-team-name');
            });
          }}
        >
          {/* Con el grupo, los campos parten de menos ancho para que el botón quepa en la fila. */}
          <Field
            id="custom-admin-team-name"
            label="Nombre"
            className={`league-admin-field ${withGroups ? 'sm:basis-29' : ''}`}
          >
            <input
              id="custom-admin-team-name"
              className="glass-input"
              required
              disabled={closed}
              maxLength={100}
              autoComplete="off"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Nombre del equipo"
            />
          </Field>
          {withGroups && (
            <Field
              id="custom-admin-team-group"
              label="Grupo"
              className="league-admin-field custom-admin-field-short sm:basis-21"
            >
              <input
                id="custom-admin-team-group"
                className="glass-input"
                required
                disabled={closed}
                maxLength={50}
                autoComplete="off"
                value={teamGroup}
                onChange={(event) => setTeamGroup(event.target.value)}
                placeholder="Ej.: A"
              />
            </Field>
          )}
          <Field
            id="custom-admin-team-logo"
            label="Escudo"
            optional
            className={`league-admin-field ${withGroups ? 'sm:basis-35' : ''}`}
          >
            <input
              id="custom-admin-team-logo"
              className="glass-input"
              type="url"
              disabled={closed}
              pattern="https://.*"
              title="debe empezar por https://"
              maxLength={500}
              value={logo}
              onChange={(event) => setLogo(event.target.value)}
              placeholder="https://…/escudo.png"
            />
          </Field>
          <button type="submit" className="league-admin-btn is-primary" disabled={closed}>
            <Plus size={15} aria-hidden="true" />
            Añadir equipo
          </button>
        </form>
        {withGroups && !closed && (
          <p className="field-hint mt-2.5">
            El grupo se mantiene entre altas para que añadas varios equipos seguidos.
          </p>
        )}
      </section>

      <section className="league-admin-card">
        <div className="league-admin-card-head">
          <h3>
            <Shield size={14} aria-hidden="true" />
            Equipos
          </h3>
          <span className="league-admin-card-meta">{teams.length}</span>
        </div>
        {teams.length === 0 ? (
          <div className="league-admin-empty">
            <Shield size={20} aria-hidden="true" />
            <strong>Aún no hay equipos</strong>
            <span>Añade al menos dos para poder crear partidos.</span>
          </div>
        ) : (
          sections.map((section) => (
            <div key={section.label} className="custom-admin-group">
              {section.label && <h4 className="custom-admin-group-title">{section.label}</h4>}
              <ul className="league-admin-member-list custom-admin-list">
                {section.teams.map((team) => (
                  <li
                    key={team.id}
                    tabIndex={-1}
                    className={`league-admin-member ${deleteTarget === team.id ? 'is-confirming' : ''}`}
                  >
                    <div className="league-admin-member-main">
                      <span className="custom-admin-crest">
                        {team.logoUrl ? (
                          <Flag team={team.name} logo={team.logoUrl} />
                        ) : (
                          <Shield size={18} aria-hidden="true" />
                        )}
                      </span>
                      <div className="league-admin-member-info">
                        <div className="league-admin-member-name">
                          <span>{team.name}</span>
                        </div>
                        <span className="league-admin-member-status">
                          {team.logoUrl ? 'Con escudo' : 'Sin escudo'}
                        </span>
                      </div>
                    </div>
                    <div className="league-admin-member-actions">
                      {deleteTarget === team.id ? (
                        <span className="league-admin-inline-confirm">
                          <span>¿Eliminar?</span>
                          <button
                            type="button"
                            className="league-admin-mini-btn is-danger"
                            onClick={() =>
                              void save(
                                () => deleteCustomTeam(group.id, team.id),
                                `${team.name} eliminado`,
                              ).then((ok) => {
                                setDeleteTarget(null);
                                if (!ok) focusSoon(`custom-admin-delete-${team.id}`);
                              })
                            }
                          >
                            Sí
                          </button>
                          <button
                            type="button"
                            className="league-admin-mini-btn"
                            onClick={() => {
                              setDeleteTarget(null);
                              focusSoon(`custom-admin-delete-${team.id}`);
                            }}
                            autoFocus
                          >
                            No
                          </button>
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            id={`custom-admin-edit-logo-${team.id}`}
                            className="league-admin-icon-btn disabled:opacity-35"
                            aria-expanded={editingLogo === team.id}
                            aria-controls={`custom-admin-logo-${team.id}`}
                            aria-label={`Cambiar el escudo de ${team.name}`}
                            title="Cambiar escudo"
                            onClick={() => {
                              setEditingLogo(editingLogo === team.id ? null : team.id);
                              setLogoDraft(team.logoUrl ?? '');
                            }}
                          >
                            <Image size={16} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            id={`custom-admin-delete-${team.id}`}
                            disabled={closed}
                            className="league-admin-icon-btn is-danger disabled:opacity-35"
                            aria-label={`Eliminar equipo ${team.name}`}
                            title="Eliminar equipo"
                            onClick={() => setDeleteTarget(team.id)}
                          >
                            <Trash2 size={16} aria-hidden="true" />
                          </button>
                        </>
                      )}
                    </div>
                    {editingLogo === team.id && (
                      <form
                        id={`custom-admin-logo-${team.id}`}
                        className="custom-admin-form custom-admin-row-form"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void save(
                            () => setCustomTeamLogo(group.id, team.id, logoDraft.trim() || null),
                            logoDraft.trim() ? 'Escudo actualizado' : 'Escudo quitado',
                          ).then((ok) => {
                            if (!ok) return;
                            setEditingLogo(null);
                            focusSoon(`custom-admin-edit-logo-${team.id}`);
                          });
                        }}
                      >
                        <Field
                          id={`custom-admin-logo-input-${team.id}`}
                          label={<>Dirección del escudo de {team.name}</>}
                          className="league-admin-field"
                        >
                          <input
                            id={`custom-admin-logo-input-${team.id}`}
                            className="glass-input"
                            type="url"
                            pattern="https://.*"
                            title="debe empezar por https://"
                            maxLength={500}
                            autoFocus
                            value={logoDraft}
                            onChange={(event) => setLogoDraft(event.target.value)}
                            placeholder="https://…/escudo.png (vacío para quitarlo)"
                          />
                        </Field>
                        <button type="submit" className="league-admin-btn is-primary">
                          Guardar escudo
                        </button>
                        <button
                          type="button"
                          className="league-admin-btn is-ghost"
                          onClick={() => {
                            setEditingLogo(null);
                            focusSoon(`custom-admin-edit-logo-${team.id}`);
                          }}
                        >
                          Cancelar
                        </button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </section>
    </>
  );
}
