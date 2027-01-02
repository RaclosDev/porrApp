import type { LeagueMemberRole } from '../../services/endpoints/leagues';
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { GroupMember, PaymentStatus } from '../../types/api';
import type { PaymentFilter } from './useLeagueMembersAdmin';
import type { UseMutationResult } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Clock3,
  Crown,
  Ellipsis,
  Loader2,
  Link2,
  RefreshCw,
  Search,
  TriangleAlert,
  UserMinus,
  Users,
  Wallet,
} from 'lucide-react';
import { confirmAction } from '../../utils/confirmAction';
import SelectMenu from '../SelectMenu';
import { PlayerAvatar, PlayerName } from '../PlayerCard';
import AnimatedNumber from '../AnimatedNumber';
import { useBackToClose } from '../../hooks/useBackToClose';
import { useFlip } from '../../hooks/useFlip';
import { useSwapFocus } from '../../hooks/useSwapFocus';
import Field from '../Field';
import LoadError from '../LoadError';
import { useSectionDraft } from './sectionDraft';

/** Las opciones del último miembro se abren por debajo del borde: se acercan hasta verse enteras. */
const revealActions = (node: HTMLDivElement | null) => {
  node?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
};

const PAYMENT_FILTERS: { id: PaymentFilter; label: string }[] = [
  { id: 'ALL', label: 'Todos' },
  { id: 'PAID', label: 'Pagados' },
  { id: 'PENDING', label: 'Pendientes' },
];

interface LeagueMembersTabProps {
  members: GroupMember[];
  isLoading: boolean;
  error: boolean;
  retryMembers: () => unknown;
  /** Miembro con sus acciones a la vista: permisos, ceder la liga y expulsar. */
  openMemberId: number | null;
  setOpenMemberId: (id: number | null) => void;
  activeCode: string;
  confirmRegenerate: boolean;
  currentUserId: string | number | null;
  isAdmin: boolean;
  isCreator: boolean;
  supportsOrganizers: boolean;
  /** Liga de predicciones: expulsar borra también las suyas. */
  predicts: boolean;
  /** Póker: al expulsar, deja también su plaza en los torneos sin empezar. */
  poker: boolean;
  kickMutation: UseMutationResult<unknown, Error, number>;
  kickTargetId: number | null;
  /** Miembro recién expulsado: su fila se desvanece antes de salir. */
  leavingId?: number | null;
  roleMutation: UseMutationResult<unknown, Error, { userId: number; role: LeagueMemberRole }>;
  transferMutation: UseMutationResult<unknown, Error, number>;
  paidCount: number;
  paidPercent: number;
  paymentFilter: PaymentFilter;
  pendingPaymentIds: ReadonlySet<number>;
  changePayment: (userId: number, status: PaymentStatus) => void;
  pendingCount: number;
  regenerateMutation: UseMutationResult<unknown, Error, void>;
  search: string;
  setActionError: (message: string) => void;
  setConfirmRegenerate: Dispatch<SetStateAction<boolean>>;
  setKickTargetId: (id: number | null) => void;
  setPaymentFilter: (filter: PaymentFilter) => void;
  setSearch: (value: string) => void;
  visibleMembers: GroupMember[];
  /** Cuota de inscripción; undefined si la liga no la admite (pública). */
  entryFee?: boolean;
  /** Dónde se llevan los saldos, si la cuota se paga por jornadas; entonces no se marca quién ha pagado. */
  walletPath?: string;
  entryFeeSaving?: boolean;
  onToggleEntryFee?: (value: boolean) => void;
  entryFeeNote?: string;
  entryFeeNoteSaving?: boolean;
  onSaveEntryFeeNote?: (value: string) => Promise<unknown>;
  /** Póker: separa a un miembro del jugador que dijo ser por error. */
  onSeparate?: (userId: number, name: string) => void;
  /** Los que ya dijeron quiénes son. */
  separableIds?: readonly (number | null | undefined)[];
}

/** Miembros de la liga, invitación y control de pagos. */
export default function LeagueMembersTab({
  members,
  isLoading,
  error,
  retryMembers,
  openMemberId,
  setOpenMemberId,
  activeCode,
  confirmRegenerate,
  currentUserId,
  isAdmin,
  isCreator,
  supportsOrganizers,
  predicts,
  poker,
  kickMutation,
  kickTargetId,
  leavingId = null,
  roleMutation,
  transferMutation,
  paidCount,
  paidPercent,
  paymentFilter,
  pendingPaymentIds,
  changePayment,
  pendingCount,
  regenerateMutation,
  search,
  setActionError,
  setConfirmRegenerate,
  setKickTargetId,
  setPaymentFilter,
  setSearch,
  visibleMembers,
  entryFee,
  walletPath,
  entryFeeSaving = false,
  onToggleEntryFee,
  entryFeeNote = '',
  entryFeeNoteSaving = false,
  onSaveEntryFeeNote,
  onSeparate,
  separableIds = [],
}: LeagueMembersTabProps) {
  const [transferTargetId, setTransferTargetId] = useState<number | null>(null);
  useBackToClose(() => setOpenMemberId(null), openMemberId !== null);
  // null: se enseña lo guardado; al escribir, el borrador.
  const [feeNoteDraft, setFeeNoteDraft] = useState<string | null>(null);
  const feeNote = feeNoteDraft ?? entryFeeNote;
  useSectionDraft('fee-note', entryFee === true && feeNote.trim() !== entryFeeNote.trim());
  // El interruptor y «Guardar» se apagan mientras se guarda y sueltan el foco: al acabar, vuelve.
  const feeSwitch = useRef<HTMLInputElement>(null);
  const feeForm = useRef<HTMLFormElement>(null);
  useSwapFocus(entryFeeSaving, feeSwitch, feeSwitch);
  useSwapFocus(entryFeeNoteSaving, feeForm, feeForm);
  // Solo las ligas con cuota llevan control de pagos; el backend no manda estado de pago en las demás.
  const tracksPayments = entryFee === true && members.some((m) => m.paymentStatus != null);
  // Al buscar o filtrar por pago, las filas que siguen se deslizan a su sitio.
  const memberList = useFlip<HTMLDivElement>(`${search}|${paymentFilter}`);

  // Al cerrarse las opciones con el foco dentro, vuelve al botón «⋯» de ese miembro.
  const lastOpenId = useRef<number | null>(null);
  useEffect(() => {
    const closed = openMemberId === null ? lastOpenId.current : null;
    lastOpenId.current = openMemberId;
    if (closed !== null && document.activeElement === document.body)
      memberList.current
        ?.querySelector<HTMLElement>(`[data-flip-key="${closed}"] .league-admin-more`)
        ?.focus();
  }, [openMemberId, memberList]);

  // Pedir confirmación (o decir que no) cambia un botón por otro: el foco sigue en esa fila.
  const asking = kickTargetId ?? transferTargetId;
  const lastAsking = useRef<{ id: number; button: string } | null>(null);
  useEffect(() => {
    const previous = lastAsking.current;
    lastAsking.current =
      asking === null ? null : { id: asking, button: kickTargetId === null ? 'cede' : 'kick' };
    if (document.activeElement !== document.body) return;
    const target =
      asking !== null
        ? `[data-flip-key="${asking}"] .league-admin-inline-confirm button:last-child`
        : previous && `[data-flip-key="${previous.id}"] [data-ask="${previous.button}"]`;
    if (target) memberList.current?.querySelector<HTMLElement>(target)?.focus();
  }, [asking, kickTargetId, memberList]);

  // El menú de permisos se desactiva mientras se guarda y suelta el foco: al acabar, vuelve a él.
  const savingRole = roleMutation.isPending;
  const wasSavingRole = useRef(savingRole);
  useEffect(() => {
    const done = wasSavingRole.current && !savingRole;
    wasSavingRole.current = savingRole;
    if (done && document.activeElement === document.body)
      memberList.current
        ?.querySelector<HTMLElement>('.league-admin-member-actions .select-menu-trigger')
        ?.focus();
  }, [savingRole, memberList]);

  // La fila expulsada, o los permisos de quien cede la liga, desaparecen con el foco dentro.
  const wasLeaving = useRef(leavingId);
  const wasCreator = useRef(isCreator);
  useEffect(() => {
    const gone =
      (wasLeaving.current !== null && leavingId === null) || (wasCreator.current && !isCreator);
    wasLeaving.current = leavingId;
    wasCreator.current = isCreator;
    if (gone && document.activeElement === document.body) memberList.current?.focus();
  }, [leavingId, isCreator, memberList]);

  return (
    <div
      id="league-admin-panel-members"
      className="league-admin-panel-section"
      role={isAdmin ? 'tabpanel' : undefined}
      aria-labelledby={isAdmin ? 'league-admin-tab-members' : undefined}
    >
      {isAdmin && entryFee !== undefined && onToggleEntryFee && (
        <section className="league-admin-card">
          {walletPath ? (
            <div className="league-admin-fee-toggle is-wallet">
              <span>
                <strong>Cuota por jornadas</strong>
                <small>Cada uno tiene su saldo.</small>
              </span>
              <Link to={walletPath} className="league-admin-btn">
                <Wallet size={14} aria-hidden="true" />
                Saldos
              </Link>
            </div>
          ) : (
            <label className="league-admin-fee-toggle">
              <span>
                <strong>Cuota de inscripción</strong>
                <small>
                  {entryFee
                    ? 'El ranking marca a quien no ha pagado.'
                    : 'Marca en el ranking a quien no ha pagado.'}
                </small>
              </span>
              <input
                ref={feeSwitch}
                type="checkbox"
                role="switch"
                checked={entryFee}
                disabled={entryFeeSaving}
                onChange={(event) => {
                  const wanted = event.target.checked;
                  if (!wanted) return onToggleEntryFee(false);
                  void confirmAction({
                    title: '¿Activar la cuota?',
                    message:
                      'Quien no tengas marcado como pagado saldrá pendiente de pago y sin puesto en el ranking. Después podrás indicar el importe y cómo pagarlo.',
                    confirmLabel: 'Activar la cuota',
                    tone: 'neutral',
                  }).then((confirmed) => confirmed && onToggleEntryFee(true));
                }}
              />
            </label>
          )}
          {entryFee && onSaveEntryFeeNote && (
            <form
              ref={feeForm}
              tabIndex={-1}
              className="league-admin-fee-note outline-none"
              onSubmit={(event) => {
                event.preventDefault();
                // Si falla, lo escrito se queda para reintentar.
                onSaveEntryFeeNote(feeNote).then(
                  () => setFeeNoteDraft((draft) => (draft === feeNote ? null : draft)),
                  () => {},
                );
              }}
            >
              <Field
                id="league-fee-note"
                label="Importe y cómo pagar"
                hint={
                  walletPath
                    ? 'Lo ven todos en las reglas.'
                    : 'Lo ven todos en las reglas, y quien debe también en Inicio.'
                }
              >
                {(control) => (
                  <div>
                    <input
                      {...control}
                      className="glass-input"
                      value={feeNote}
                      maxLength={80}
                      placeholder={walletPath ? 'Por Bizum a Olga' : '5 € por Bizum a Olga'}
                      onChange={(event) => setFeeNoteDraft(event.target.value)}
                    />
                    <button
                      type="submit"
                      className="league-admin-btn"
                      disabled={entryFeeNoteSaving || feeNote.trim() === entryFeeNote.trim()}
                    >
                      Guardar
                    </button>
                  </div>
                )}
              </Field>
            </form>
          )}
        </section>
      )}
      {tracksPayments && (
        <section className="league-admin-card">
          <div className="league-admin-card-head">
            <h3>
              <Wallet size={14} aria-hidden="true" />
              Resumen de pagos
            </h3>
            <span className="league-admin-card-meta">
              <AnimatedNumber
                value={paidCount}
                format={(n) => `${Math.round(n)}/${members.length} pagados`}
              />
            </span>
          </div>
          <div className="league-admin-stats">
            <div className="league-admin-stat">
              <span>
                <Users size={12} aria-hidden="true" />
                Miembros
              </span>
              <strong>{members.length}</strong>
            </div>
            <div className="league-admin-stat is-paid">
              <span>
                <Wallet size={12} aria-hidden="true" />
                Pagados
              </span>
              <strong>
                <AnimatedNumber value={paidCount} />
              </strong>
            </div>
            <div className="league-admin-stat is-pending">
              <span>
                <Clock3 size={12} aria-hidden="true" />
                Pendientes
              </span>
              <strong>
                <AnimatedNumber value={pendingCount} />
              </strong>
            </div>
          </div>
          <div className="league-admin-progress" aria-hidden="true">
            <span style={{ width: `${paidPercent}%` }} />
          </div>
          <p className="league-admin-progress-label">
            {paidPercent}% de los participantes han pagado
          </p>
        </section>
      )}

      {/* Invitar se hace desde la portada de la liga; aquí queda lo que solo decide quien administra. */}
      {isAdmin && (
        <section className="league-admin-card">
          <div className="league-admin-card-head">
            <h3>
              <Link2 size={14} aria-hidden="true" />
              Código de invitación
            </h3>
            <button
              type="button"
              className="league-admin-text-btn"
              onClick={() => setConfirmRegenerate((open) => !open)}
            >
              <RefreshCw size={13} aria-hidden="true" />
              Regenerar
            </button>
          </div>
          <p className="league-admin-muted">
            {activeCode ? (
              <>
                <strong className="league-admin-code-inline">{activeCode}</strong>
              </>
            ) : (
              'Esta liga no tiene código de invitación.'
            )}
          </p>

          {confirmRegenerate && (
            <div className="league-admin-confirm-box panel-in">
              <span>
                <TriangleAlert size={14} aria-hidden="true" />
                El código actual dejará de funcionar para nuevas altas.
              </span>
              <div>
                <button
                  type="button"
                  className="league-admin-btn is-danger"
                  onClick={() => regenerateMutation.mutate()}
                  disabled={regenerateMutation.isPending}
                >
                  {regenerateMutation.isPending ? (
                    <Loader2 className="league-admin-spin" size={14} aria-hidden="true" />
                  ) : (
                    <RefreshCw size={14} aria-hidden="true" />
                  )}
                  {regenerateMutation.isPending ? 'Regenerando…' : 'Regenerar'}
                </button>
                <button
                  type="button"
                  className="league-admin-btn is-ghost"
                  onClick={() => setConfirmRegenerate(false)}
                  disabled={regenerateMutation.isPending}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      <div className="league-admin-toolbar">
        <div className="league-admin-search">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            className="glass-input"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar participante…"
            aria-label="Buscar participante"
          />
        </div>
        {tracksPayments && (
          <div className="league-admin-filter" role="group" aria-label="Filtrar por pago">
            {PAYMENT_FILTERS.map((filter) => (
              <button
                key={filter.id}
                type="button"
                className={paymentFilter === filter.id ? 'is-active' : ''}
                aria-pressed={paymentFilter === filter.id}
                onClick={() => setPaymentFilter(filter.id)}
              >
                {filter.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="league-admin-member-list outline-none" ref={memberList} tabIndex={-1}>
        {isLoading &&
          [0, 1, 2].map((row) => (
            <div key={row} className="league-admin-member-skeleton skeleton" />
          ))}

        {error && (
          <LoadError message="No se pudieron cargar los miembros." onRetry={retryMembers} />
        )}

        {!isLoading && !error && visibleMembers.length === 0 && (
          <div className="league-admin-empty">
            <Users size={20} aria-hidden="true" />
            <strong>{members.length === 0 ? 'Aún no hay miembros' : 'Sin resultados'}</strong>
            <span>
              {members.length === 0
                ? 'Comparte el código de invitación para que se una el primer participante.'
                : 'Prueba con otro nombre o cambia el filtro de pago.'}
            </span>
          </div>
        )}

        {!isLoading &&
          !error &&
          visibleMembers.map((member) => {
            const isPaid = member.paymentStatus === 'PAID';
            const isSelf = currentUserId != null && String(member.userId) === String(currentUserId);
            const rowPaymentPending = pendingPaymentIds.has(member.userId);
            const rowKickPending =
              kickMutation.isPending && String(kickMutation.variables) === String(member.userId);
            const confirmingKick = String(kickTargetId) === String(member.userId);
            const canManage =
              isAdmin && !member.creator && !isSelf && (isCreator || member.role === 'MEMBER');

            const separable = isAdmin && separableIds.includes(member.userId);
            const manageable = canManage || separable || (isCreator && !member.creator && !isSelf);
            const open = openMemberId === member.userId;

            return (
              <article
                key={member.userId}
                data-flip-key={member.userId}
                className={`league-admin-member ${confirmingKick ? 'is-confirming' : ''}${
                  String(leavingId) === String(member.userId) ? ' is-leaving' : ''
                }`}
              >
                <div className="league-admin-member-main">
                  <PlayerAvatar
                    url={member.avatarUrl}
                    userId={member.userId}
                    name={member.participantName}
                    size={38}
                  />
                  <div className="league-admin-member-info">
                    <div className="league-admin-member-name">
                      <PlayerName
                        name={member.participantName}
                        userId={member.userId}
                        avatarUrl={member.avatarUrl}
                      />
                      {member.isAdmin && (
                        <span className="league-admin-badge">
                          <Crown size={10} aria-hidden="true" />
                          {member.creator ? 'Creador · Admin' : 'Admin'}
                        </span>
                      )}
                      {member.role === 'ORGANIZER' && (
                        <span className="league-admin-badge">Organizador</span>
                      )}
                      {isSelf && <span className="league-admin-badge is-you">Tú</span>}
                    </div>
                    {tracksPayments && (
                      <span
                        className={`league-admin-member-status ${isPaid ? 'is-paid' : 'is-pending'}`}
                      >
                        {isPaid ? 'Pago recibido' : 'Pago pendiente'}
                      </span>
                    )}
                  </div>
                </div>

                <div className="league-admin-member-side">
                  {!tracksPayments ? null : isAdmin ? (
                    <button
                      type="button"
                      className={`league-admin-pay ${isPaid ? 'is-paid' : 'is-pending'}`}
                      onClick={() => {
                        setActionError('');
                        changePayment(member.userId, isPaid ? 'PENDING' : 'PAID');
                      }}
                      disabled={rowPaymentPending}
                      aria-label={
                        isPaid
                          ? `Marcar el pago de ${member.participantName} como pendiente`
                          : `Marcar el pago de ${member.participantName} como recibido`
                      }
                      title={isPaid ? 'Marcar como pendiente' : 'Marcar como pagado'}
                    >
                      {rowPaymentPending ? (
                        <Loader2 className="league-admin-spin" size={13} aria-hidden="true" />
                      ) : (
                        <span className="league-admin-pay-dot" aria-hidden="true" />
                      )}
                      {isPaid ? 'Pagado' : 'Pendiente'}
                    </button>
                  ) : (
                    <span
                      className={`league-admin-pay is-readonly ${
                        isPaid ? 'is-paid' : 'is-pending'
                      }`}
                    >
                      <span className="league-admin-pay-dot" aria-hidden="true" />
                      {isPaid ? 'Pagado' : 'Pendiente'}
                    </span>
                  )}

                  {manageable && (
                    <button
                      type="button"
                      className="league-admin-more"
                      aria-expanded={open}
                      aria-label={`Opciones de ${member.participantName}`}
                      onClick={() => {
                        setOpenMemberId(open ? null : member.userId);
                        setTransferTargetId(null);
                        setKickTargetId(null);
                      }}
                    >
                      <Ellipsis size={20} aria-hidden="true" />
                    </button>
                  )}
                </div>
                {manageable && open && (
                  <div ref={revealActions} className="league-admin-member-actions panel-in">
                    {isCreator && !member.creator && !isSelf && (
                      <SelectMenu
                        className="league-admin-btn"
                        label={`Permisos de ${member.participantName}`}
                        value={member.role}
                        disabled={roleMutation.isPending}
                        onChange={(role) =>
                          roleMutation.mutate({
                            userId: member.userId,
                            role: role as LeagueMemberRole,
                          })
                        }
                        items={[
                          { value: 'MEMBER', label: 'Miembro' },
                          { value: 'ADMIN', label: 'Administrador' },
                          ...(supportsOrganizers
                            ? [{ value: 'ORGANIZER', label: 'Organizador de torneos' }]
                            : []),
                        ]}
                      />
                    )}

                    {isCreator &&
                      !member.creator &&
                      !isSelf &&
                      !confirmingKick &&
                      (transferTargetId === member.userId ? (
                        <div
                          className="league-admin-inline-confirm panel-in"
                          role="group"
                          aria-label={`Confirmar cesión de la liga a ${member.participantName}`}
                        >
                          <span>¿Ceder la liga? Pasarás a ser miembro.</span>
                          <button
                            type="button"
                            className="league-admin-mini-btn is-danger"
                            onClick={() => transferMutation.mutate(member.userId)}
                            disabled={transferMutation.isPending}
                          >
                            {transferMutation.isPending ? (
                              <Loader2 className="league-admin-spin" size={12} aria-hidden="true" />
                            ) : (
                              'Sí'
                            )}
                          </button>
                          <button
                            type="button"
                            className="league-admin-mini-btn"
                            onClick={() => setTransferTargetId(null)}
                            disabled={transferMutation.isPending}
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          data-ask="cede"
                          className="league-admin-mini-btn"
                          onClick={() => {
                            setKickTargetId(null);
                            setTransferTargetId(member.userId);
                          }}
                          title={`Ceder la liga a ${member.participantName}`}
                          aria-label={`Ceder la liga a ${member.participantName}`}
                        >
                          Ceder liga
                        </button>
                      ))}

                    {separable && !confirmingKick && transferTargetId !== member.userId && (
                      <button
                        type="button"
                        className="league-admin-mini-btn"
                        onClick={() => onSeparate?.(member.userId, member.participantName)}
                        aria-label={`Separar a ${member.participantName} de su jugador`}
                      >
                        No es ese jugador
                      </button>
                    )}

                    {canManage &&
                      transferTargetId !== member.userId &&
                      (confirmingKick ? (
                        <div
                          className="league-admin-inline-confirm panel-in"
                          role="group"
                          aria-label={`Confirmar expulsión de ${member.participantName}`}
                        >
                          <span>
                            {predicts
                              ? '¿Expulsar? Perderá sus predicciones y no podrá volver a entrar.'
                              : poker
                                ? '¿Expulsar? Saldrá de los torneos sin empezar y no podrá volver a entrar.'
                                : '¿Expulsar? No podrá volver a entrar.'}
                          </span>
                          <button
                            type="button"
                            className="league-admin-mini-btn is-danger"
                            onClick={() => kickMutation.mutate(member.userId)}
                            disabled={rowKickPending}
                          >
                            {rowKickPending ? (
                              <Loader2 className="league-admin-spin" size={12} aria-hidden="true" />
                            ) : (
                              'Sí'
                            )}
                          </button>
                          <button
                            type="button"
                            className="league-admin-mini-btn"
                            onClick={() => setKickTargetId(null)}
                            disabled={rowKickPending}
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          data-ask="kick"
                          className="league-admin-mini-btn is-danger league-admin-kick"
                          onClick={() => {
                            setKickTargetId(member.userId);
                          }}
                          aria-label={`Expulsar a ${member.participantName}`}
                        >
                          <UserMinus size={14} aria-hidden="true" />
                          Expulsar
                        </button>
                      ))}
                  </div>
                )}
              </article>
            );
          })}
      </div>
    </div>
  );
}
