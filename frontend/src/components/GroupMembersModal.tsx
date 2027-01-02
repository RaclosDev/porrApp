import { LeagueAvatar } from './Avatar';
import DialogBackdrop from './DialogBackdrop';
import { Check, Loader2, ScrollText, Settings2, Trophy, Users, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Tabs, { type TabItem } from './Tabs';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { updateGroupEntryFee, updateGroupEntryFeeNote } from '../services/api';
import LeagueKickedSection from './league/LeagueKickedSection';
import LeagueMembersTab from './league/LeagueMembersTab';
import LeagueGuestsSection from './league/LeagueGuestsSection';
import LeagueSettingsTab, { type LeagueSettingsSection } from './league/LeagueSettingsTab';
import ScorerPicksReview from './league/ScorerPicksReview';
import LeaveConfirmDialog from './league/LeaveConfirmDialog';
import { SectionDraftContext, useSectionDrafts } from './league/sectionDraft';
import PokerOrganizingSwitch from './poker/PokerOrganizingSwitch';
import { useSeparatePlayer } from './league/useSeparatePlayer';
import { useInviteCode } from './league/useInviteCode';
import { useLeagueMembersAdmin } from './league/useLeagueMembersAdmin';
import { errorMessage } from '../utils/errors';
import { confirmAction } from '../utils/confirmAction';
import { leaveDialog, useUnloadWarning } from '../utils/unsavedChanges';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { useScoringEditor } from '../hooks/useScoringEditor';
import { useSlideDirection } from '../hooks/useSlideDirection';
import { queryKeys } from '../services/queryKeys';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { FormError } from './Field';

/**
 * Administración de una liga: ajustes, miembros y control de pagos.
 * En escritorio se muestra como un diálogo centrado; en móvil, como una hoja a pantalla completa.
 */
export default function GroupMembersModal({
  groupId,
  groupName,
  isTournament = false,
  currentJoinCode,
  isAdmin: initialIsAdmin,
  leagueKind,
  creatorUserId,
  currentUserId = null,
  initialRules = '',
  imageUrl = null,
  onClose,
  onCodeRegenerated,
  onSaveSettings,
  onDelete,
  onUploadImage,
  onRemoveImage,
  lockSection,
  entryFee,
  roundPayments,
  onEntryFeeChanged,
  entryFeeNote,
  onEntryFeeNoteChanged,
}: {
  groupId: number;
  groupName: string;
  isTournament?: boolean;
  currentJoinCode: string | null | undefined;
  isAdmin: boolean;
  leagueKind?: string;
  creatorUserId?: number | string | null;
  currentUserId?: string | number | null;
  initialRules?: string;
  imageUrl?: string | null;
  onClose: () => void;
  onCodeRegenerated: (newCode: string) => void;
  /** Solo lo que cambia: lo demás puede haberlo tocado otro administrador. Devuelve si se ha guardado. */
  onSaveSettings: (settings: { name?: string; rules?: string }) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
  onUploadImage: (blob: Blob) => Promise<void>;
  onRemoveImage: () => Promise<void>;
  /** Cierre de predicciones que se muestra en los ajustes. */
  lockSection?: ReactNode;
  /** Cuota de inscripción; undefined en ligas públicas, que no la admiten. */
  entryFee?: boolean;
  /** La cuota se paga por jornadas: los cobros se llevan en los saldos de Premios. */
  roundPayments?: boolean;
  onEntryFeeChanged?: (entryFee: boolean) => void;
  entryFeeNote?: string;
  onEntryFeeNoteChanged?: (entryFeeNote: string) => void;
}) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<AdminTab>('members');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [name, setName] = useState(groupName || '');
  const [rulesText, setRulesText] = useState(initialRules || '');
  const [savingConfig, setSavingConfig] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  const membersAdmin = useLeagueMembersAdmin(groupId, setActionError);
  const { members, openMemberId, setOpenMemberId } = membersAdmin;
  // Sin la lista no se sabe cuántos son: no se dice «0 participantes».
  const membersKnown = !membersAdmin.isLoading && (!membersAdmin.error || members.length > 0);
  const currentMember = members.find((member) => String(member.userId) === String(currentUserId));
  const isAdmin = currentMember
    ? Boolean(currentMember.creator || currentMember.role === 'ADMIN')
    : initialIsAdmin;
  // Cuota y puntuación son de las porras: un torneo, una liga de póker o una de juegos no predicen.
  const predicts = !isTournament && leagueKind !== 'POKER' && leagueKind !== 'SCOREBOARD';
  const scoringEditor = useScoringEditor(groupId, isAdmin && predicts);
  const isCreator =
    currentUserId != null &&
    (currentMember?.creator ?? String(creatorUserId) === String(currentUserId));
  const { separate, separable } = useSeparatePlayer(groupId, leagueKind === 'POKER');
  const invite = useInviteCode({
    groupId,
    currentJoinCode,
    onCodeRegenerated,
    setActionError,
  });
  const { confirmRegenerate, setConfirmRegenerate } = invite;
  const entryFeeNoteMutation = useMutation({
    mutationFn: (value: string) => updateGroupEntryFeeNote(groupId, value),
    onMutate: () => setActionError(''),
    onSuccess: (_group, value) => {
      onEntryFeeNoteChanged?.(value.trim());
      queryClient.invalidateQueries({ queryKey: queryKeys.myGroups() });
      queryClient.invalidateQueries({ queryKey: queryKeys.group() });
      toast.success(value.trim() ? 'Importe de la cuota guardado' : 'Importe de la cuota borrado');
    },
    onError: (e) =>
      setActionError(e instanceof Error ? e.message : 'No se pudo guardar el importe de la cuota'),
  });
  const entryFeeMutation = useMutation({
    mutationFn: (value: boolean) => updateGroupEntryFee(groupId, value),
    onMutate: () => setActionError(''),
    onSuccess: (_group, value) => {
      onEntryFeeChanged?.(value);
      queryClient.invalidateQueries({ queryKey: queryKeys.groupMembers(groupId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.leaderboard(groupId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.myGroups() });
      queryClient.invalidateQueries({ queryKey: queryKeys.group() });
      toast.success(value ? 'Cuota activada' : 'Cuota quitada');
    },
    onError: (e) => setActionError(e instanceof Error ? e.message : 'No se pudo cambiar la cuota'),
  });
  const nameDirty = name.trim() !== (groupName || '').trim();
  const rulesDirty = rulesText !== (initialRules || '');
  const settingsDirty = nameDirty || rulesDirty;
  const isDirty = settingsDirty || scoringEditor.isDirty;
  // Lo que se guarda con su propio botón (cuota, cierre): se pierde al cerrar y al cambiar de pestaña.
  const [hasSectionDraft, reportDraft] = useSectionDrafts();
  const losesChanges = isDirty || hasSectionDraft;
  useUnloadWarning(losesChanges);

  const changeTab = async (next: AdminTab) => {
    if (
      hasSectionDraft &&
      !(await confirmAction(leaveDialog('Lo que no has guardado se perderá.')))
    )
      return;
    setOpenMemberId(null);
    setTab(next);
  };

  const requestClose = () => {
    if (savingConfig) return;
    if (losesChanges) {
      setLeaveConfirmOpen(true);
      return;
    }
    onClose();
  };

  useBodyScrollLock();

  useDialogFocus(panelRef, {
    onEscape: () => {
      if (savingConfig) return;
      if (leaveConfirmOpen) {
        setLeaveConfirmOpen(false);
        return;
      }
      if (deleteOpen) {
        setDeleteOpen(false);
        setDeleteConfirmName('');
        return;
      }
      if (confirmRegenerate) {
        setConfirmRegenerate(false);
        return;
      }
      if (openMemberId !== null) {
        setOpenMemberId(null);
        return;
      }
      if (losesChanges) {
        setLeaveConfirmOpen(true);
        return;
      }
      onClose();
    },
    // Mantiene el foco dentro del diálogo activo (o de su confirmación).
    getScope: () =>
      leaveConfirmOpen
        ? panelRef.current?.querySelector<HTMLElement>('.league-admin-confirm-dialog')
        : panelRef.current,
  });

  // Al guardar o descartar, el pie se va con el foco dentro: pasa a la pestaña (o a «Guardar», si falló).
  const saveButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (savingConfig || document.activeElement !== document.body) return;
    const tab = panelRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    (saveButton.current ?? tab)?.focus();
  }, [savingConfig, isDirty]);

  const handleSave = async () => {
    if (savingConfig) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setActionError('El nombre de la liga no puede estar vacío.');
      return;
    }
    if (!isDirty) return;
    if (!scoringEditor.isValid) {
      setActionError('Revisa la puntuación: hay valores no válidos.');
      return;
    }

    setSavingConfig(true);
    setActionError('');
    setNotice('');
    try {
      if (settingsDirty) {
        const ok = await onSaveSettings?.({
          ...(nameDirty && { name: trimmedName }),
          ...(rulesDirty && { rules: rulesText }),
        });
        if (ok === false) {
          setActionError('No se pudieron guardar los cambios. Inténtalo de nuevo.');
          return;
        }
        setName(trimmedName);
      }
      if (scoringEditor.isDirty) await scoringEditor.save();
      setNotice('Cambios guardados');
      toast.success('Liga actualizada');
    } catch (err) {
      setActionError(errorMessage(err, 'No se pudieron guardar los cambios.'));
    } finally {
      setSavingConfig(false);
    }
  };

  const handleDiscard = () => {
    setName(groupName || '');
    setRulesText(initialRules || '');
    scoringEditor.reset();
    setActionError('');
    setNotice('');
    setLeaveConfirmOpen(false);
  };

  const handleDelete = async () => {
    if (deleteConfirmName.trim() !== (groupName || '').trim()) return;
    setDeleting(true);
    setActionError('');
    try {
      const ok = await onDelete?.();
      if (ok === false) {
        setActionError('No se pudo eliminar la liga. Inténtalo de nuevo.');
      }
    } catch (err) {
      const message = errorMessage(err, 'No se pudo eliminar la liga.');
      setActionError(message);
      toast.error(message);
    } finally {
      setDeleting(false);
    }
  };

  const currentTab = isAdmin ? tab : 'members';
  const isNameValid = Boolean(name.trim());

  const adminTabs: TabItem<AdminTab>[] = [
    {
      id: 'members',
      label: 'Miembros',
      icon: <Users size={15} aria-hidden="true" />,
      count: membersKnown ? members.length : undefined,
    },
    {
      id: 'general',
      label: 'General',
      icon: <Settings2 size={15} aria-hidden="true" />,
      dot: nameDirty ? UNSAVED : undefined,
    },
    {
      id: 'scoring',
      label: 'Puntuación',
      icon: <Trophy size={15} aria-hidden="true" />,
      dot: scoringEditor.isDirty ? UNSAVED : undefined,
    },
    {
      id: 'norms',
      label: 'Normas',
      icon: <ScrollText size={15} aria-hidden="true" />,
      dot: rulesDirty ? UNSAVED : undefined,
    },
  ];
  const visibleTabs = !predicts ? adminTabs.filter(({ id }) => id !== 'scoring') : adminTabs;
  // El contenido entra por el lado hacia el que se cambia de pestaña (T09).
  const tabSlide = useSlideDirection(visibleTabs.findIndex((item) => item.id === currentTab));

  return (
    // Con pestañas se ancla arriba (alto máximo, 85dvh): centrado, saltaría al cambiar de una a otra.
    <DialogBackdrop
      className={`league-admin-overlay ${isAdmin ? 'sm:items-start sm:pt-[7.5dvh]' : ''}`}
      onDismiss={requestClose}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="league-admin-title"
        className="league-admin-panel paper-panel paper-dialog"
      >
        <header className="league-admin-header">
          <LeagueAvatar url={imageUrl} name={groupName} size={46} />
          <div className="league-admin-heading">
            <span className="league-admin-eyebrow">
              {isAdmin ? (
                <Settings2 size={12} aria-hidden="true" />
              ) : (
                <Users size={12} aria-hidden="true" />
              )}
              {isAdmin
                ? isTournament
                  ? 'Administrar torneo'
                  : 'Administrar liga'
                : 'Participantes'}
            </span>
            <h2 id="league-admin-title" className="league-admin-title">
              {groupName}
            </h2>
            <p className="league-admin-subtitle">
              {[
                membersKnown &&
                  `${members.length} ${members.length === 1 ? 'participante' : 'participantes'}`,
                isAdmin && (predicts && entryFee ? 'Pagos y miembros' : 'Miembros'),
              ]
                .filter(Boolean)
                .join(' · ') || '\u00a0'}
            </p>
          </div>
          <button
            type="button"
            className="league-admin-close"
            onClick={requestClose}
            aria-label="Cerrar administración de la liga"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        {isAdmin && (
          <div className="shrink-0 px-4 pt-3.5 sm:px-5.5">
            <Tabs
              aria-label="Secciones de la liga"
              fill
              idPrefix="league-admin-tab"
              panelId={(id) => `league-admin-panel-${id}`}
              items={visibleTabs}
              value={tab}
              onChange={(next) => void changeTab(next)}
            />
          </div>
        )}

        <div className="league-admin-body">
          {actionError && <FormError onDismiss={() => setActionError('')}>{actionError}</FormError>}

          <SectionDraftContext value={reportDraft}>
            <div key={currentTab} className={`league-admin-panel-section ${tabSlide}`}>
              {currentTab === 'members' && isAdmin && leagueKind === 'POKER' && (
                <PokerOrganizingSwitch leagueId={groupId} />
              )}
              {currentTab === 'members' && (
                <LeagueMembersTab
                  {...membersAdmin}
                  {...invite}
                  currentUserId={currentUserId}
                  isAdmin={isAdmin}
                  isCreator={isCreator}
                  supportsOrganizers={isTournament || leagueKind === 'POKER'}
                  predicts={predicts}
                  poker={leagueKind === 'POKER'}
                  setActionError={setActionError}
                  entryFee={predicts ? entryFee : undefined}
                  walletPath={roundPayments ? `/?group=${groupId}&premios=1` : undefined}
                  entryFeeSaving={entryFeeMutation.isPending}
                  onToggleEntryFee={(value) => entryFeeMutation.mutate(value)}
                  entryFeeNote={entryFeeNote}
                  entryFeeNoteSaving={entryFeeNoteMutation.isPending}
                  onSaveEntryFeeNote={(value) => entryFeeNoteMutation.mutateAsync(value)}
                  onSeparate={(userId, name) => void separate(userId, name)}
                  separableIds={separable.map((player) => player.userId)}
                />
              )}
              {currentTab === 'members' && (
                <LeagueGuestsSection
                  leagueId={groupId}
                  leagueKind={leagueKind}
                  isAdmin={isAdmin}
                  memberIds={membersKnown ? members.map((member) => member.userId) : undefined}
                />
              )}

              {currentTab === 'members' && isAdmin && <LeagueKickedSection leagueId={groupId} />}

              {currentTab !== 'members' && (
                <LeagueSettingsTab
                  section={currentTab}
                  isTournament={isTournament}
                  canDelete={isCreator}
                  deleteConfirmName={deleteConfirmName}
                  deleteOpen={deleteOpen}
                  deleting={deleting}
                  saving={savingConfig}
                  groupName={groupName}
                  handleDelete={handleDelete}
                  imageUrl={imageUrl}
                  isNameValid={isNameValid}
                  name={name}
                  notice={notice}
                  onRemoveImage={onRemoveImage}
                  onUploadImage={onUploadImage}
                  rulesText={rulesText}
                  scoringEditor={scoringEditor}
                  setDeleteConfirmName={setDeleteConfirmName}
                  setDeleteOpen={setDeleteOpen}
                  setName={setName}
                  setNotice={setNotice}
                  setRulesText={setRulesText}
                  lockSection={lockSection}
                />
              )}

              {currentTab === 'scoring' && <ScorerPicksReview groupId={groupId} />}
            </div>
          </SectionDraftContext>
        </div>

        {isAdmin && isDirty && (
          <footer className="league-admin-footer panel-in">
            <span className="league-admin-dirty">
              <span className="league-admin-unsaved-dot" aria-hidden="true" />
              Cambios sin guardar
            </span>
            <div className="league-admin-footer-actions">
              <button
                type="button"
                className="league-admin-btn is-ghost"
                onClick={handleDiscard}
                disabled={savingConfig}
              >
                Descartar
              </button>
              <button
                ref={saveButton}
                type="button"
                className="league-admin-btn is-primary"
                onClick={handleSave}
                disabled={savingConfig || !isNameValid || !scoringEditor.isValid}
              >
                {savingConfig ? (
                  <Loader2 className="league-admin-spin" size={15} aria-hidden="true" />
                ) : (
                  <Check size={15} aria-hidden="true" />
                )}
                {savingConfig ? 'Guardando…' : 'Guardar cambios'}
              </button>
            </div>
          </footer>
        )}

        {leaveConfirmOpen && (
          <LeaveConfirmDialog onClose={onClose} setLeaveConfirmOpen={setLeaveConfirmOpen} />
        )}
      </div>
    </DialogBackdrop>
  );
}

type AdminTab = 'members' | LeagueSettingsSection;

const UNSAVED = 'Cambios sin guardar';
