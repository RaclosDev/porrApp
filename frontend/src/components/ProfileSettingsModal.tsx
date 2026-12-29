import { queryKeys } from '../services/queryKeys';
import { useEffect, useState, useRef, type ReactNode } from 'react';
import Tabs from './Tabs';
import { Bell, KeyRound, UserRound, UserCog } from 'lucide-react';
import DialogBackdrop from './DialogBackdrop';
import toast from 'react-hot-toast';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import {
  updateMyProfile,
  uploadMyAvatar,
  deleteMyAvatar,
  completeProfileSetup,
  deleteMyAccount,
  fetchAccountDeletion,
  exportMyData,
} from '../services/api';
import { useAppStore } from '../store/useAppStore';
import Field, { FormError } from './Field';
import ImagePicker from './ImagePicker';
import ReminderSettings from './ReminderSettings';
import PasskeySettings from './PasskeySettings';
import { UserAvatar } from './Avatar';
import { errorMessage } from '../utils/errors';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { useSwapFocus } from '../hooks/useSwapFocus';
import { confirmAction } from '../utils/confirmAction';
import { leaveDialog, useUnloadWarning } from '../utils/unsavedChanges';
import { passkeysSupported } from '../utils/webauthn';
import { safeLocal } from '../services/safeStorage';

/** Pestaña en la que se abren los ajustes; el menú de cuenta y la campana eligen la suya. */
export type SettingsSection = 'profile' | 'reminders' | 'passkeys' | 'account';

const TABS: { id: SettingsSection; label: string; icon: ReactNode }[] = [
  { id: 'profile', label: 'Perfil', icon: <UserRound size={15} aria-hidden="true" /> },
  { id: 'reminders', label: 'Avisos', icon: <Bell size={15} aria-hidden="true" /> },
  { id: 'passkeys', label: 'Acceso', icon: <KeyRound size={15} aria-hidden="true" /> },
  { id: 'account', label: 'Cuenta', icon: <UserCog size={15} aria-hidden="true" /> },
];

/** Las ligas que se borran con la cuenta, en una línea; sin saberlas, que las hay. Vacío si ninguna. */
function deletedLeaguesText(leagues: string[] | undefined): string {
  if (!leagues) return 'También se borran las ligas en las que eres el único con cuenta.';
  if (leagues.length === 0) return '';
  const shown = leagues.length > 3 ? 2 : leagues.length;
  const names = leagues.slice(0, shown).map((name) => `«${name}»`);
  if (leagues.length > shown) names.push(`${leagues.length - shown} más`);
  const verb = leagues.length === 1 ? 'borra' : 'borran';
  return `También se ${verb} ${new Intl.ListFormat('es').format(names)}, donde solo tú tienes cuenta.`;
}

/**
 * Ajustes de cuenta en pestañas, como la administración de una liga: perfil (nombre y foto),
 * avisos, llaves de acceso y cuenta (cerrar sesión, tus datos y borrar la cuenta).
 * No cambia el correo ni la forma de entrar (Google o contraseña). En la bienvenida solo
 * se ve el perfil, sin pestañas.
 */
export default function ProfileSettingsModal({
  onClose,
  onLogout,
  onboarding = false,
  section = 'profile',
}: {
  onClose: () => void;
  onLogout?: () => void;
  onboarding?: boolean;
  section?: SettingsSection;
}) {
  const [tab, setTab] = useState<SettingsSection>(onboarding ? 'profile' : section);
  const currentTab = onboarding ? 'profile' : tab;
  // Sin soporte de llaves de acceso en el navegador, la pestaña quedaría vacía.
  const tabs = passkeysSupported() ? TABS : TABS.filter((item) => item.id !== 'passkeys');
  const queryClient = useQueryClient();
  const userName = useAppStore((s) => s.userName);
  const userId = useAppStore((s) => s.userId);
  const avatarUrl = useAppStore((s) => s.userAvatarUrl);
  const setUserName = useAppStore((s) => s.setUserName);
  const setUserAvatarUrl = useAppStore((s) => s.setUserAvatarUrl);

  const [name, setName] = useState(userName || '');
  const [saving, setSaving] = useState(false);
  const [photo, setPhoto] = useState<{ blob: Blob | null } | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const cancelDelete = useRef<HTMLButtonElement>(null);
  const askDelete = useRef<HTMLButtonElement>(null);
  useSwapFocus(confirmingDelete, cancelDelete, askDelete);
  const [deleteError, setDeleteError] = useState('');
  // Si no se puede borrar, el foco vuelve al botón (se apaga mientras borra) y el motivo, que en un
  // móvil bajo queda fuera, se acerca.
  const confirmDelete = useRef<HTMLButtonElement>(null);
  const deleteReason = useRef<HTMLDivElement>(null);
  useSwapFocus(deleting, confirmDelete, confirmDelete);
  useEffect(() => {
    if (deleteError) deleteReason.current?.scrollIntoView?.({ block: 'nearest' });
  }, [deleteError]);
  const deletion = useQuery({
    queryKey: ['accountDeletion'],
    queryFn: () => fetchAccountDeletion(),
    enabled: currentTab === 'account',
    staleTime: 0,
    retry: false,
  });
  const [exporting, setExporting] = useState(false);
  const navigate = useNavigate();

  const downloadMyData = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const data = await exportMyData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'porra-mis-datos.json';
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(errorMessage(err, 'No se pudieron descargar tus datos'));
    } finally {
      setExporting(false);
    }
  };

  const deleteAccount = async () => {
    if (deleting) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await deleteMyAccount();
      useAppStore.getState().logout();
      onClose();
      navigate('/', { replace: true });
      toast.success('Tu cuenta y tus datos se han borrado');
    } catch (err) {
      setDeleteError(errorMessage(err, 'No se pudo borrar la cuenta'));
    } finally {
      setDeleting(false);
    }
  };

  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, {
    onEscape: () => {
      void dismiss();
    },
  });

  // «Avisos» del menú de cuenta y de la campana: se abre ya en esa pestaña, con el foco en ella.
  const remindersRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (section !== 'reminders' || onboarding) return;
    remindersRef.current?.scrollIntoView?.({ block: 'start' });
    remindersRef.current?.focus({ preventScroll: true });
  }, [section, onboarding]);

  const refreshEverywhere = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.myGroups() });
    queryClient.invalidateQueries({ queryKey: queryKeys.leaderboard() });
    queryClient.invalidateQueries({ queryKey: queryKeys.groupMembers() });
  };

  const saveName = async () => {
    if (saving || finishing) return;
    setSaving(true);
    setError('');
    try {
      const res = await updateMyProfile(name);
      setUserName(res.participantName);
      safeLocal.setItem('my_prediction_name', res.participantName);
      setName(res.participantName);
      refreshEverywhere();
      toast.success('Nombre actualizado');
    } catch (err) {
      setError(errorMessage(err, 'No se pudo guardar el nombre'));
    } finally {
      setSaving(false);
    }
  };

  const unchanged = name.trim() === (userName || '');
  const tooShort = name.trim().length < 2;
  const losesChanges = !onboarding && (!unchanged || photo !== null);
  useUnloadWarning(losesChanges);

  const uploadPhoto = async (blob: Blob) => {
    const res = await uploadMyAvatar(blob);
    setUserAvatarUrl(res.avatarUrl || '');
    refreshEverywhere();
  };

  const finish = async (saveChanges: boolean) => {
    if (finishing || saving) return;
    setFinishing(true);
    setError('');
    try {
      if (saveChanges && !unchanged) {
        const result = await updateMyProfile(name.trim());
        setUserName(result.participantName);
        refreshEverywhere();
      }
      if (saveChanges && photo?.blob) await uploadPhoto(photo.blob);
      await completeProfileSetup();
      useAppStore.getState().setProfileSetupCompleted(true);
      onClose();
    } catch (cause) {
      setError(errorMessage(cause, 'No se pudo guardar tu elección. Inténtalo de nuevo.'));
    } finally {
      setFinishing(false);
    }
  };

  const dismiss = async () => {
    if (saving || finishing) return;
    if (onboarding) return finish(false);
    if (losesChanges) {
      const lost = photo ? 'La foto nueva' : 'El nombre nuevo';
      const message =
        photo && !unchanged
          ? 'La foto y el nombre nuevos no se han guardado.'
          : `${lost} no se ha guardado.`;
      if (!(await confirmAction(leaveDialog(message)))) return;
    }
    onClose();
  };

  // El nombre a medias sigue al volver a la pestaña; la foto elegida, no.
  const changeTab = async (next: SettingsSection) => {
    if (photo && !(await confirmAction(leaveDialog('La foto nueva no se ha guardado.')))) return;
    setTab(next);
  };

  return (
    <DialogBackdrop
      // Pegado arriba: centrado, las pestañas se movían de sitio al pasar a una más corta o más larga.
      className={`paper-dialog-overlay${onboarding ? '' : ' items-start pt-[10dvh]'}`}
      onDismiss={() => void dismiss()}
    >
      <div
        className="paper-panel paper-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-settings-title"
        ref={dialogRef}
        tabIndex={-1}
      >
        <div className="flex justify-between items-center shrink-0 px-5 pt-4.5 pb-3">
          <h3 className="m-0 poster-title text-main text-[1.25rem]" id="profile-settings-title">
            {onboarding ? 'Así te verán tus amigos' : 'Ajustes de cuenta'}
          </h3>
          <button
            type="button"
            onClick={() => {
              void dismiss();
            }}
            disabled={finishing || saving}
            aria-label="Cerrar"
            className="glass-btn w-11 h-11 p-0 rounded-full cursor-pointer"
          >
            ✕
          </button>
        </div>

        {!onboarding && (
          <div className="shrink-0 px-4 pt-3.5 sm:px-5.5">
            <Tabs
              aria-label="Secciones de la cuenta"
              fill
              idPrefix="account-settings-tab"
              panelId={() => 'account-settings-panel'}
              items={tabs}
              value={tab}
              onChange={(next) => void changeTab(next)}
            />
          </div>
        )}

        <div
          className="paper-dialog-body flex flex-col gap-4.5"
          id="account-settings-panel"
          role={onboarding ? undefined : 'tabpanel'}
          aria-labelledby={onboarding ? undefined : `account-settings-tab-${currentTab}`}
        >
          {currentTab === 'profile' && (
            <>
              <section className="flex flex-col gap-2">
                <span className="text-[0.8125rem] font-bold text-muted">
                  Foto de perfil{onboarding && ' (opcional)'}
                </span>
                <ImagePicker
                  idPrefix="avatar-picker"
                  currentUrl={avatarUrl}
                  renderPreview={(url) => (
                    <UserAvatar url={url} userId={userId} name={userName} size={72} />
                  )}
                  disabled={finishing}
                  onPendingChange={setPhoto}
                  savedByForm={onboarding}
                  onUpload={async (blob) => {
                    await uploadPhoto(blob);
                    toast.success('Foto actualizada');
                  }}
                  onRemove={async () => {
                    await deleteMyAvatar();
                    setUserAvatarUrl('');
                    refreshEverywhere();
                    toast.success('Foto eliminada');
                  }}
                />
              </section>

              <section className="flex flex-col gap-2">
                <Field
                  id="profile-name-input"
                  label="Nombre público"
                  hint={onboarding ? undefined : 'El que ven tus amigos.'}
                  error={error || (tooShort && !unchanged ? 'Mínimo 2 caracteres.' : '')}
                >
                  {(control) => (
                    <div className="flex gap-2">
                      <input
                        {...control}
                        className="glass-input flex-1 min-w-0"
                        value={name}
                        disabled={saving || finishing}
                        maxLength={30}
                        onChange={(e) => setName(e.target.value)}
                      />
                      {!onboarding && (
                        <button
                          type="button"
                          className="glass-btn primary-btn py-1.5 px-3.5 font-bold"
                          onClick={saveName}
                          disabled={saving || finishing || unchanged || tooShort}
                        >
                          {saving ? 'Guardando…' : 'Guardar'}
                        </button>
                      )}
                    </div>
                  )}
                </Field>
              </section>
            </>
          )}
          {currentTab === 'reminders' && <ReminderSettings sectionRef={remindersRef} />}
          {currentTab === 'passkeys' && <PasskeySettings />}
          {currentTab === 'account' && onLogout && (
            <section className="flex flex-col gap-2">
              <span className="text-[0.8125rem] font-bold text-muted">Sesión</span>
              <span className="text-[0.75rem] text-muted">
                Sales de PorrApp en este dispositivo. Tus ligas y predicciones se quedan guardadas.
              </span>
              <button
                type="button"
                className="glass-btn text-[0.8125rem] self-start"
                onClick={() => {
                  onClose();
                  onLogout();
                }}
              >
                Cerrar sesión
              </button>
            </section>
          )}
          {currentTab === 'account' && (
            <section
              className={`flex flex-col gap-2 ${onLogout ? 'pt-4 border-t border-line' : ''}`}
            >
              <span className="text-[0.8125rem] font-bold text-muted">Tus datos</span>
              <span className="text-[0.75rem] text-muted">
                Consulta qué datos guardamos en la{' '}
                <Link to="/privacidad" className="underline" onClick={onClose}>
                  política de privacidad
                </Link>
                .
              </span>
              <button
                type="button"
                className="glass-btn text-[0.8125rem] self-start"
                disabled={exporting}
                onClick={() => void downloadMyData()}
              >
                {exporting ? 'Preparando…' : 'Descargar mis datos'}
              </button>
              {confirmingDelete ? (
                <div
                  className="panel-in flex flex-col gap-2"
                  role="group"
                  aria-label="Confirmar borrado"
                >
                  <p className="m-0 text-[0.875rem]">
                    Se borrarán tu perfil, tu foto, tus predicciones y tus avisos, y saldrás de
                    todas tus ligas. No se puede deshacer.
                  </p>
                  {!deletion.isPending && deletedLeaguesText(deletion.data?.leagues) && (
                    <p className="m-0 text-[0.875rem] font-bold">
                      {deletedLeaguesText(deletion.data?.leagues)}
                    </p>
                  )}
                  <div className="flex gap-2 flex-wrap">
                    <button
                      ref={cancelDelete}
                      type="button"
                      className="glass-btn text-[0.8125rem]"
                      disabled={deleting}
                      onClick={() => {
                        setConfirmingDelete(false);
                        setDeleteError('');
                      }}
                    >
                      Cancelar
                    </button>
                    <button
                      ref={confirmDelete}
                      type="button"
                      className="glass-btn text-[0.8125rem] font-bold text-[var(--miss)]"
                      disabled={deleting || deletion.isPending}
                      onClick={() => void deleteAccount()}
                    >
                      {deleting ? 'Borrando…' : 'Sí, borrar mi cuenta'}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  ref={askDelete}
                  type="button"
                  className="glass-btn text-[0.8125rem] self-start text-[var(--miss)]"
                  onClick={() => setConfirmingDelete(true)}
                >
                  Borrar mi cuenta
                </button>
              )}
              {deleteError && (
                <div ref={deleteReason}>
                  <FormError className="panel-in">{deleteError}</FormError>
                </div>
              )}
            </section>
          )}
        </div>
        {onboarding && (
          <div className="flex gap-2 justify-between shrink-0 p-4 border-t border-line">
            <button
              type="button"
              className="glass-btn text-[0.8125rem]"
              disabled={finishing || saving}
              onClick={() => finish(false)}
            >
              Ahora no
            </button>
            <button
              type="button"
              className="glass-btn primary-btn text-[0.8125rem]"
              disabled={finishing || saving || tooShort || (photo !== null && !photo.blob)}
              onClick={() => finish(true)}
            >
              {finishing ? 'Guardando…' : 'Guardar y continuar'}
            </button>
          </div>
        )}
      </div>
    </DialogBackdrop>
  );
}
