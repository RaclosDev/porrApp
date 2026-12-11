import type { LeagueMemberRole } from '../../services/endpoints/leagues';
import { useState, type Dispatch, type SetStateAction } from 'react';
import type { GroupMember, PaymentStatus } from '../../types/api';
import type { CopyTarget } from './useInviteCode';
import type { PaymentFilter } from './useLeagueMembersAdmin';
import type { UseMutationResult } from '@tanstack/react-query';
import {
  Check,
  Clock3,
  Copy,
  Crown,
  Loader2,
  Link2,
  RefreshCw,
  Search,
  Share2,
  TriangleAlert,
  UserMinus,
  Users,
  Wallet,
} from 'lucide-react';
import { confirmAction } from '../../utils/confirmAction';
import SelectMenu from '../SelectMenu';
import TrackerQr from '../tracker/TrackerQr';
import { PlayerAvatar, PlayerName } from '../PlayerCard';
import AnimatedNumber from '../AnimatedNumber';
import { useFlip } from '../../hooks/useFlip';

const PAYMENT_FILTERS: { id: PaymentFilter; label: string }[] = [
  { id: 'ALL', label: 'Todos' },
  { id: 'PAID', label: 'Pagados' },
  { id: 'PENDING', label: 'Pendientes' },
];

interface LeagueMembersTabProps {
  members: GroupMember[];
  isLoading: boolean;
  error: Error | null;
  activeCode: string;
  confirmRegenerate: boolean;
  copiedTarget: CopyTarget | '';
  copyText: (text: string, target: CopyTarget, message: string) => Promise<void>;
  currentUserId: string | number | null;
  handleShare: () => Promise<void>;
  inviteLink: string;
  isAdmin: boolean;
  isCreator: boolean;
  supportsOrganizers: boolean;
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
  entryFeeSaving?: boolean;
  onToggleEntryFee?: (value: boolean) => void;
  entryFeeNote?: string;
  entryFeeNoteSaving?: boolean;
  onSaveEntryFeeNote?: (value: string) => void;
}

/** Miembros de la liga, invitación y control de pagos. */
export default function LeagueMembersTab({
  members,
  isLoading,
  error,
  activeCode,
  confirmRegenerate,
  copiedTarget,
  copyText,
  currentUserId,
  handleShare,
  inviteLink,
  isAdmin,
  isCreator,
  supportsOrganizers,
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
  entryFeeSaving = false,
  onToggleEntryFee,
  entryFeeNote = '',
  entryFeeNoteSaving = false,
  onSaveEntryFeeNote,
}: LeagueMembersTabProps) {
  const [transferTargetId, setTransferTargetId] = useState<number | null>(null);
  // null: se enseña lo guardado; al escribir, el borrador.
  const [feeNoteDraft, setFeeNoteDraft] = useState<string | null>(null);
  const feeNote = feeNoteDraft ?? entryFeeNote;
  // Solo las ligas con cuota llevan control de pagos; el backend no manda estado de pago en las demás.
  const tracksPayments = entryFee === true && members.some((m) => m.paymentStatus != null);
  // Al buscar o filtrar por pago, las filas que siguen se deslizan a su sitio.
  const memberList = useFlip<HTMLDivElement>(`${search}|${paymentFilter}`);

  return (
    <div
      id="league-admin-panel-members"
      className="league-admin-panel-section"
      role={isAdmin ? 'tabpanel' : undefined}
      aria-labelledby={isAdmin ? 'league-admin-tab-members' : undefined}
    >
      {isAdmin && entryFee !== undefined && onToggleEntryFee && (
        <section className="league-admin-card">
          <label className="league-admin-fee-toggle">
            <span>
              <strong>Cuota de inscripción</strong>
              <small>
                {entryFee
                  ? 'El ranking marca a quien no ha pagado.'
                  : 'Sin cuota: todos puntúan y nadie sale como «Sin pagar».'}
              </small>
            </span>
            <input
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
                    'Todos los miembros saldrán como pendientes de pago y sin puesto en el ranking hasta que los marques como pagados. Después podrás indicar el importe y cómo pagarlo.',
                  confirmLabel: 'Activar la cuota',
                  tone: 'neutral',
                }).then((confirmed) => confirmed && onToggleEntryFee(true));
              }}
            />
          </label>
          {entryFee && onSaveEntryFeeNote && (
            <form
              className="league-admin-fee-note"
              onSubmit={(event) => {
                event.preventDefault();
                onSaveEntryFeeNote(feeNote);
                setFeeNoteDraft(null);
              }}
            >
              <label htmlFor="league-fee-note">Importe y cómo pagar</label>
              <div>
                <input
                  id="league-fee-note"
                  className="glass-input"
                  value={feeNote}
                  maxLength={80}
                  placeholder="5 € por Bizum a Olga"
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
              <small>Lo ven todos los miembros en el ranking.</small>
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

      <section className="league-admin-card">
        <div className="league-admin-card-head">
          <h3>
            <Link2 size={14} aria-hidden="true" />
            Invitar a la liga
          </h3>
          {isAdmin && (
            <button
              type="button"
              className="league-admin-text-btn"
              onClick={() => setConfirmRegenerate((open) => !open)}
            >
              <RefreshCw size={13} aria-hidden="true" />
              Regenerar código
            </button>
          )}
        </div>
        <p className="league-admin-muted">
          Comparte el código o el enlace. Quien lo tenga podrá unirse a la liga.
        </p>
        <div className="league-admin-invite">
          <button
            type="button"
            className="league-admin-code"
            onClick={() => copyText(activeCode, 'code', 'Código copiado')}
            disabled={!activeCode}
            title="Copiar código de invitación"
            aria-label={`Copiar código de invitación ${activeCode}`}
          >
            <span>{activeCode || 'Sin código'}</span>
            {copiedTarget === 'code' ? (
              <span className="icon-swap">
                <Check size={15} aria-hidden="true" />
              </span>
            ) : (
              <Copy size={15} aria-hidden="true" />
            )}
          </button>
          <div className="league-admin-invite-actions">
            <button
              type="button"
              className={`league-admin-btn ${copiedTarget === 'link' ? 'is-success' : ''}`}
              onClick={() => copyText(inviteLink, 'link', 'Enlace de invitación copiado')}
              disabled={!activeCode}
            >
              {copiedTarget === 'link' ? (
                <span className="icon-swap">
                  <Check size={15} aria-hidden="true" />
                </span>
              ) : (
                <Copy size={15} aria-hidden="true" />
              )}
              {copiedTarget === 'link' ? 'Copiado' : 'Copiar enlace'}
            </button>
            <button
              type="button"
              className="league-admin-btn is-primary"
              onClick={handleShare}
              disabled={!activeCode}
            >
              <Share2 size={15} aria-hidden="true" />
              Compartir
            </button>
          </div>
        </div>

        {activeCode && (
          <details className="league-admin-qr">
            <summary>Enseñar el código QR</summary>
            <TrackerQr link={inviteLink} name="la liga" label="Código QR para unirse a la liga" />
          </details>
        )}

        {isAdmin && confirmRegenerate && (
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

      <div className="league-admin-member-list" ref={memberList}>
        {isLoading &&
          [0, 1, 2].map((row) => (
            <div key={row} className="league-admin-member-skeleton skeleton" />
          ))}

        {error && (
          <div className="league-admin-empty">
            <TriangleAlert size={20} aria-hidden="true" />
            <strong>No se pudieron cargar los miembros</strong>
            <span>Vuelve a abrir la liga para intentarlo de nuevo.</span>
          </div>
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

        {isCreator && visibleMembers.some((member) => !member.creator) && (
          <p className="league-admin-muted league-admin-roles-note">
            Permisos: al nombrar administradores, conservas el control como creador.
            {supportsOrganizers &&
              ' Los organizadores preparan y dirigen sus torneos, sin cambiar los ajustes ni los permisos de la liga.'}
          </p>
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

                <div className="league-admin-member-actions">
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

                  {canManage &&
                    transferTargetId !== member.userId &&
                    (confirmingKick ? (
                      <div
                        className="league-admin-inline-confirm panel-in"
                        role="group"
                        aria-label={`Confirmar expulsión de ${member.participantName}`}
                      >
                        <span>¿Expulsar?</span>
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
              </article>
            );
          })}
      </div>
    </div>
  );
}
