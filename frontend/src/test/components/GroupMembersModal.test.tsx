import { answerConfirm, useConfirmStore } from '../../utils/confirmAction';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import GroupMembersModal from '../../components/GroupMembersModal';
import { DEFAULT_SCORING, leagueScoring } from '../fixtures';
import { chooseOption, getSelectMenu } from '../selectMenu';

const api = vi.hoisted(() => ({
  fetchGroupMembers: vi.fn(),
  toggleGroupMemberPayment: vi.fn(),
  kickGroupMember: vi.fn(),
  fetchKickedMembers: vi.fn(),
  allowMemberBack: vi.fn(),
  setGroupMemberRole: vi.fn(),
  regenerateGroupJoinCode: vi.fn(),
  fetchLeagueScoring: vi.fn(),
  updateLeagueScoring: vi.fn(),
  updateGroupEntryFee: vi.fn(),
  updateGroupEntryFeeNote: vi.fn(),
}));

vi.mock('../../services/api', () => api);
const poker = vi.hoisted(() => ({ fetchPokerLeague: vi.fn(), separatePokerPlayer: vi.fn() }));
vi.mock('../../services/endpoints/poker', async (original) => ({
  ...(await original<object>()),
  ...poker,
}));

const MEMBERS = [
  {
    userId: 1,
    participantName: 'Ana',
    paymentStatus: 'PAID',
    isAdmin: true,
    creator: true,
    role: 'ADMIN',
    avatarUrl: null,
  },
  {
    userId: 2,
    participantName: 'Bruno',
    paymentStatus: 'PENDING',
    isAdmin: false,
    creator: false,
    role: 'MEMBER',
    avatarUrl: null,
  },
];

describe('GroupMembersModal', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    api.fetchGroupMembers.mockReset().mockResolvedValue(MEMBERS);
    api.toggleGroupMemberPayment.mockReset().mockResolvedValue({ paymentStatus: 'PAID' });
    api.kickGroupMember.mockReset().mockResolvedValue({ status: 'success' });
    api.fetchKickedMembers.mockReset().mockResolvedValue([]);
    api.allowMemberBack.mockReset().mockResolvedValue({ status: 'success' });
    api.setGroupMemberRole.mockReset().mockResolvedValue({ status: 'success' });
    api.regenerateGroupJoinCode.mockReset().mockResolvedValue({ joinCode: 'NEW123' });
    api.fetchLeagueScoring.mockReset().mockResolvedValue(leagueScoring());
    api.updateLeagueScoring.mockReset();
  });

  const setup = (props: Partial<Parameters<typeof GroupMembersModal>[0]> = {}) => {
    const onSaveSettings = vi.fn().mockResolvedValue(true);
    const onDelete = vi.fn().mockResolvedValue(true);
    const utils = render(
      <QueryClientProvider client={queryClient}>
        <GroupMembersModal
          groupId={1}
          groupName="Liga de prueba"
          entryFee
          currentJoinCode="ABC123"
          isAdmin
          currentUserId={1}
          initialRules="Cuota de 10 €"
          onClose={vi.fn()}
          onCodeRegenerated={vi.fn()}
          onUploadImage={vi.fn(async () => {})}
          onRemoveImage={vi.fn(async () => {})}
          onSaveSettings={onSaveSettings}
          onDelete={onDelete}
          {...props}
        />
      </QueryClientProvider>,
    );
    return { onSaveSettings, onDelete, ...utils };
  };

  it('muestra el resumen de pagos y los miembros con su estado', async () => {
    setup();

    expect(await screen.findByText('Bruno')).toBeInTheDocument();
    expect(screen.getByText('1/2 pagados')).toBeInTheDocument();
    expect(screen.getByText('Ana')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Miembros/i })).toHaveAttribute('aria-selected', 'true');
  });

  it('no repite la invitación de la portada: solo enseña el código y deja regenerarlo', async () => {
    setup();

    expect(await screen.findByText('ABC123')).toBeVisible();
    expect(
      screen.queryByRole('button', { name: /Copiar enlace|WhatsApp|Descargar QR/ }),
    ).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Regenerar/ }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Regenerar' }).at(-1)!);
    expect(await screen.findByText('NEW123')).toBeVisible();
  });

  it('quien no administra no ve el código ni puede regenerarlo', async () => {
    setup({ isAdmin: false, currentUserId: 2 });

    expect(await screen.findByText('Bruno')).toBeInTheDocument();
    expect(screen.queryByText('ABC123')).toBeNull();
    expect(screen.queryByRole('button', { name: /Regenerar/ })).toBeNull();
  });

  it('el administrador activa la cuota desde el interruptor', async () => {
    api.fetchGroupMembers.mockResolvedValue(
      MEMBERS.map((member) => ({ ...member, paymentStatus: null })),
    );
    api.updateGroupEntryFee.mockReset().mockResolvedValue({ id: 1, entryFee: true });
    const onEntryFeeChanged = vi.fn();
    setup({ entryFee: false, onEntryFeeChanged });

    expect(await screen.findByText('Bruno')).toBeInTheDocument();
    expect(screen.queryByText('Resumen de pagos')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: /Cuota de inscripción/ }));
    // Activarla deja sin puesto a quien no ha pagado: se pide confirmación antes.
    expect(api.updateGroupEntryFee).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(useConfirmStore.getState().request?.title).toBe('¿Activar la cuota?'),
    );
    useConfirmStore.getState().request?.resolve(true);

    await waitFor(() => expect(api.updateGroupEntryFee).toHaveBeenCalledWith(1, true));
    await waitFor(() => expect(onEntryFeeChanged).toHaveBeenCalledWith(true));
  });

  it('no muestra pagos cuando la liga no los tiene (liga pública)', async () => {
    api.fetchGroupMembers.mockResolvedValue(
      MEMBERS.map((member) => ({ ...member, paymentStatus: null })),
    );
    setup({ isAdmin: false, currentUserId: 2 });

    expect(await screen.findByText('Bruno')).toBeInTheDocument();
    expect(screen.queryByText('Resumen de pagos')).not.toBeInTheDocument();
    expect(screen.queryByText('Pago pendiente')).not.toBeInTheDocument();
    expect(screen.queryByText('Pendiente')).not.toBeInTheDocument();
  });

  it('guarda nombre y normas en una sola acción desde sus pestañas', async () => {
    const { onSaveSettings } = setup();
    await screen.findByText('Bruno');

    fireEvent.click(screen.getByRole('tab', { name: /General/ }));
    fireEvent.change(screen.getByLabelText('Nombre de la liga'), {
      target: { value: 'Liga renovada' },
    });
    fireEvent.click(screen.getByRole('tab', { name: /Normas/ }));
    fireEvent.change(screen.getByLabelText('Normas de la liga'), {
      target: { value: 'Cuota de 15 €' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Guardar cambios/i }));

    await waitFor(() =>
      expect(onSaveSettings).toHaveBeenCalledWith({
        name: 'Liga renovada',
        rules: 'Cuota de 15 €',
      }),
    );
    expect(api.updateLeagueScoring).not.toHaveBeenCalled();
  });

  it('guarda solo lo que cambia: las normas pueden ser de otro administrador', async () => {
    const { onSaveSettings } = setup();
    await screen.findByText('Bruno');
    fireEvent.click(screen.getByRole('tab', { name: /General/ }));
    fireEvent.change(screen.getByLabelText('Nombre de la liga'), { target: { value: 'Otra' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar cambios/i }));
    await waitFor(() => expect(onSaveSettings).toHaveBeenCalledWith({ name: 'Otra' }));
  });

  it('edita la puntuación y la guarda completa sin tocar nombre ni normas', async () => {
    api.updateLeagueScoring.mockImplementation((_id, rules) =>
      Promise.resolve(leagueScoring({ rules })),
    );
    const { onSaveSettings } = setup();
    await screen.findByText('Bruno');

    fireEvent.click(screen.getByRole('tab', { name: /Puntuación/ }));
    fireEvent.change(await screen.findByLabelText('Campeón'), { target: { value: '300' } });
    expect(screen.getByText('Por defecto: 50')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Guardar cambios/i }));

    await waitFor(() =>
      expect(api.updateLeagueScoring).toHaveBeenCalledWith(
        1,
        { ...DEFAULT_SCORING, championPoints: 300 },
        DEFAULT_SCORING,
      ),
    );
    expect(onSaveSettings).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Guardar cambios/i })).not.toBeInTheDocument(),
    );
  });

  it('blocks settings edits and closing until the pending save finishes', async () => {
    let finish!: (saved: boolean) => void;
    const onSaveSettings = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          finish = resolve;
        }),
    );
    const onClose = vi.fn();
    setup({ onSaveSettings, onClose });
    await screen.findByText('Bruno');
    fireEvent.click(screen.getByRole('tab', { name: /General/ }));
    fireEvent.change(screen.getByLabelText('Nombre de la liga'), {
      target: { value: 'Nueva liga' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Guardar cambios/i }));
    await waitFor(() => expect(onSaveSettings).toHaveBeenCalled());
    expect(screen.getByLabelText('Nombre de la liga')).toBeDisabled();
    fireEvent.click(screen.getByRole('tab', { name: /Puntuación/ }));
    expect(await screen.findByLabelText('Campeón')).toBeDisabled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    finish(true);
    fireEvent.click(screen.getByRole('tab', { name: /General/ }));
    await waitFor(() => expect(screen.getByLabelText('Nombre de la liga')).toBeEnabled());
    expect(screen.getByLabelText('Nombre de la liga')).toHaveValue('Nueva liga');
  });

  it('no deja guardar un valor no válido y restaura los valores por defecto', async () => {
    api.fetchLeagueScoring.mockResolvedValue(
      leagueScoring({
        poolFormat: 'MATCH_DAY',
        rules: { ...DEFAULT_SCORING, exactScorePoints: 10 },
      }),
    );
    setup();
    await screen.findByText('Bruno');
    fireEvent.click(screen.getByRole('tab', { name: /Puntuación/ }));

    const exact = await screen.findByLabelText('Resultado exacto');
    expect(exact).toHaveValue(10);
    // A 1X2 esos puntos no cuentan: se quitan, y vuelven al encender el marcador.
    fireEvent.click(screen.getByLabelText('Predecir el marcador'));
    expect(screen.queryByLabelText('Resultado exacto')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Bonus por diferencia de goles')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Predecir el marcador'));
    expect(screen.getByLabelText('Resultado exacto')).toHaveValue(10);
    expect(screen.queryByLabelText('Campeón')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Signo 1X2'), { target: { value: '-2' } });
    expect(screen.getByText('Escribe un número entero, 0 o más.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Guardar cambios/i })).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Signo 1X2'), { target: { value: '1001' } });
    expect(screen.getByText('Como máximo 1000.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Restaurar valores por defecto/i }));
    expect(screen.getByLabelText('Resultado exacto')).toHaveValue(5);
    expect(screen.getByLabelText('Signo 1X2')).toHaveValue(3);
    expect(screen.getByRole('button', { name: /Guardar cambios/i })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: /Restaurar valores por defecto/i })).toBeDisabled();
  });

  it('muestra la puntuación fija, sin campos, cuando la liga no se puede cambiar', async () => {
    api.fetchLeagueScoring.mockResolvedValue(leagueScoring({ editable: false }));
    setup();
    await screen.findByText('Bruno');
    fireEvent.click(screen.getByRole('tab', { name: /Puntuación/ }));

    expect(
      await screen.findByText('La puntuación de esta liga es fija y no se puede cambiar.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
    expect(screen.getByText('Campeón')).toBeInTheDocument();
  });

  it('marca un pago como recibido desde la fila del miembro', async () => {
    setup();
    await screen.findByText('Bruno');

    fireEvent.click(
      screen.getByRole('button', {
        name: /Marcar el pago de Bruno como recibido/i,
      }),
    );

    await waitFor(() => expect(api.toggleGroupMemberPayment).toHaveBeenCalledWith(1, 2, 'PAID'));
  });

  it('en póker, al expulsar dice que deja los torneos sin empezar', async () => {
    setup({ leagueKind: 'POKER' });
    fireEvent.click(await screen.findByRole('button', { name: 'Opciones de Bruno' }));
    fireEvent.click(screen.getByRole('button', { name: 'Expulsar a Bruno' }));
    expect(screen.getByText(/Saldrá de los torneos sin empezar/)).toBeInTheDocument();
  });

  it('pide confirmación en línea antes de expulsar a un miembro', async () => {
    setup();
    await screen.findByText('Bruno');

    fireEvent.click(screen.getByRole('button', { name: 'Opciones de Bruno' }));
    const kick = screen.getByRole('button', { name: 'Expulsar a Bruno' });
    kick.focus();
    fireEvent.click(kick);
    expect(screen.getByText(/¿Expulsar\?/)).toBeInTheDocument();
    expect(api.kickGroupMember).not.toHaveBeenCalled();
    // El foco no se pierde al cambiar un botón por otro, ni a la ida ni a la vuelta.
    const no = screen.getByRole('button', { name: 'No' });
    expect(no).toHaveFocus();
    fireEvent.click(no);
    expect(screen.getByRole('button', { name: 'Expulsar a Bruno' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Expulsar a Bruno' }));

    fireEvent.click(screen.getByRole('button', { name: 'Sí' }));
    await waitFor(() => expect(api.kickGroupMember).toHaveBeenCalledWith(1, 2));
  });

  it.each([
    ['POOL', true],
    ['POKER', false],
    ['SCOREBOARD', false],
  ] as const)(
    'al expulsar en una liga %s avisa de las predicciones: %s',
    async (leagueKind, loses) => {
      setup({ leagueKind });
      fireEvent.click(await screen.findByRole('button', { name: 'Opciones de Bruno' }));
      fireEvent.click(screen.getByRole('button', { name: 'Expulsar a Bruno' }));

      const confirm = screen.getByRole('group', { name: 'Confirmar expulsión de Bruno' });
      expect(confirm).toHaveTextContent(/no podrá volver a entrar/i);
      expect(Boolean(confirm.textContent?.includes('Perderá sus predicciones'))).toBe(loses);
    },
  );

  it('enseña a los expulsados y los deja volver', async () => {
    api.fetchKickedMembers.mockResolvedValue([
      { userId: 5, participantName: 'Carla', avatarUrl: null },
    ]);
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Dejar volver a Carla' }));
    await waitFor(() => expect(api.allowMemberBack).toHaveBeenCalledWith(1, 5));
    expect(screen.queryByText('Expulsados (1)')).toBeNull();
  });

  it('un miembro no ve a los expulsados', async () => {
    api.fetchGroupMembers.mockResolvedValue(MEMBERS);
    setup({ currentUserId: 2, isAdmin: false });
    await screen.findByText('Bruno');
    expect(api.fetchKickedMembers).not.toHaveBeenCalled();
  });

  it('tras expulsar, o si el filtro esconde a quien tenía las opciones abiertas, Escape cierra el panel', async () => {
    const onClose = vi.fn();
    setup({ onClose });
    const options = { name: 'Opciones de Bruno' };
    fireEvent.click(await screen.findByRole('button', options));
    fireEvent.click(screen.getByRole('button', { name: 'Pagados' }));
    expect(screen.queryByRole('button', options)).toBeNull();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Todos' }));
    fireEvent.click(screen.getByRole('button', options));
    fireEvent.click(screen.getByRole('button', { name: 'Expulsar a Bruno' }));
    api.fetchGroupMembers.mockResolvedValue(MEMBERS.slice(0, 1));
    fireEvent.click(screen.getByRole('button', { name: 'Sí' }));
    await waitFor(() => expect(screen.queryByText('Bruno')).toBeNull());
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('el creador añade administradores sin ceder la liga y puede revocar sus permisos', async () => {
    // El servidor guarda el permiso: la lista que se vuelve a pedir ya lo trae.
    let members = MEMBERS;
    api.fetchGroupMembers.mockImplementation(async () => members);
    api.setGroupMemberRole.mockImplementation(async (_group, userId, role) => {
      members = members.map((member) => (member.userId === userId ? { ...member, role } : member));
      return { status: 'success' };
    });
    setup({ leagueKind: 'POKER' });
    fireEvent.click(await screen.findByRole('button', { name: 'Opciones de Bruno' }));
    const select = screen.getByRole('button', { name: /^Permisos de Bruno: / });
    expect(screen.getByText('Creador · Admin')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Permisos de Ana: / })).not.toBeInTheDocument();
    for (const role of ['ADMIN', 'ORGANIZER', 'MEMBER']) {
      chooseOption(select, role);
      await waitFor(() => expect(api.setGroupMemberRole).toHaveBeenCalledWith(1, 2, role));
      await waitFor(() => expect(select).toHaveAttribute('data-value', role));
    }
  });

  it.each([
    ['POKER', true, true],
    ['POKER', false, false],
    ['MATCHDAY', true, false],
  ])(
    'en %s, si ya eligió (%s), separarlo se ofrece: %s',
    async (leagueKind, separable, offered) => {
      poker.fetchPokerLeague.mockResolvedValue({
        players: [{ id: 5, name: 'Bruno', guest: false, userId: 2, separable }],
      });
      setup({ leagueKind });
      fireEvent.click(await screen.findByRole('button', { name: 'Opciones de Bruno' }));
      if (leagueKind === 'POKER')
        await waitFor(() => expect(poker.fetchPokerLeague).toHaveBeenCalled());
      const name = 'Separar a Bruno de su jugador';
      if (offered) expect(await screen.findByRole('button', { name })).toBeInTheDocument();
      else expect(screen.queryByRole('button', { name })).toBeNull();
      // Quien creó la liga no se separa de su jugador.
      expect(screen.queryByRole('button', { name: 'Opciones de Ana' })).toBeNull();
    },
  );

  it('un administrador secundario no puede cambiar permisos ni borrar la liga', async () => {
    vi.mocked(api.fetchGroupMembers).mockResolvedValue(
      MEMBERS.map((member) => (member.userId === 2 ? { ...member, role: 'ADMIN' } : member)),
    );
    setup({ currentUserId: 2 });
    await screen.findByText('Bruno');
    screen
      .queryAllByRole('button', { name: /^Opciones de/ })
      .forEach((button) => fireEvent.click(button));
    expect(screen.queryByRole('button', { name: /^Permisos de/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /General/ }));
    expect(screen.queryByText('Eliminar liga')).not.toBeInTheDocument();
  });

  it('solo elimina la liga al escribir su nombre exacto', async () => {
    const { onDelete } = setup();
    await screen.findByText('Bruno');

    fireEvent.click(screen.getByRole('tab', { name: /General/ }));
    fireEvent.click(screen.getByRole('button', { name: /Eliminar liga/i }));
    const confirmButton = screen.getByRole('button', { name: /Eliminar definitivamente/i });
    expect(confirmButton).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/Escribe/i), {
      target: { value: 'Liga de prueba' },
    });
    expect(confirmButton).not.toBeDisabled();
    fireEvent.click(confirmButton);

    await waitFor(() => expect(onDelete).toHaveBeenCalled());
  });

  it('recargar con el nombre o las normas a medias pide confirmación; sin cambios, no', async () => {
    const reloadAsks = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    setup();
    fireEvent.click(await screen.findByRole('tab', { name: /General/ }));
    const name = screen.getByLabelText('Nombre de la liga');
    expect(reloadAsks()).toBe(false);
    fireEvent.change(name, { target: { value: 'Otro nombre' } });
    expect(reloadAsks()).toBe(true);
    fireEvent.change(name, { target: { value: 'Liga de prueba' } });
    expect(reloadAsks()).toBe(false);
    fireEvent.click(screen.getByRole('tab', { name: /Normas/ }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Otras normas' } });
    expect(reloadAsks()).toBe(true);
  });

  it('pregunta antes de perder el importe de la cuota sin guardar, al cerrar y al cambiar de pestaña', async () => {
    const onClose = vi.fn();
    setup({ onClose, onEntryFeeChanged: vi.fn() });
    await screen.findByText('Bruno');
    fireEvent.change(screen.getByLabelText('Importe y cómo pagar'), {
      target: { value: '5 € a Ana' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Cerrar administración/ }));
    expect(screen.getByText('¿Descartar los cambios?')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }));

    fireEvent.click(screen.getByRole('tab', { name: /General/ }));
    await waitFor(() =>
      expect(useConfirmStore.getState().request?.title).toBe('¿Salir sin guardar?'),
    );
    await act(async () => answerConfirm(false));
    expect(screen.getByLabelText('Importe y cómo pagar')).toHaveValue('5 € a Ana');

    fireEvent.change(screen.getByLabelText('Importe y cómo pagar'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Cerrar administración/ }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('si el importe no se guarda, lo escrito sigue ahí para reintentar', async () => {
    api.updateGroupEntryFeeNote.mockReset().mockRejectedValueOnce(new Error('Sin conexión'));
    setup({ onEntryFeeChanged: vi.fn() });
    await screen.findByText('Bruno');
    const importe = screen.getByLabelText('Importe y cómo pagar');
    fireEvent.change(importe, { target: { value: '5 € a Ana' } });
    fireEvent.submit(importe.closest('form')!);
    expect(await screen.findByText('Sin conexión')).toBeInTheDocument();
    expect(importe).toHaveValue('5 € a Ana');

    // Al reintentar y guardarse, el error se va.
    api.updateGroupEntryFeeNote.mockResolvedValue({ id: 1 });
    fireEvent.submit(importe.closest('form')!);
    await waitFor(() => expect(api.updateGroupEntryFeeNote).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText('Sin conexión')).not.toBeInTheDocument());
  });

  it('activar la cuota quita el error del intento anterior', async () => {
    api.updateGroupEntryFee
      .mockReset()
      .mockRejectedValueOnce(new Error('Sin conexión'))
      .mockResolvedValue({ id: 1, entryFee: false });
    setup({ onEntryFeeChanged: vi.fn() });
    await screen.findByText('Bruno');
    fireEvent.click(screen.getByRole('switch', { name: /Cuota de inscripción/ }));
    expect(await screen.findByText('Sin conexión')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: /Cuota de inscripción/ }));
    await waitFor(() => expect(api.updateGroupEntryFee).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText('Sin conexión')).not.toBeInTheDocument());
  });

  it('al guardar la puntuación, el foco pasa a su pestaña', async () => {
    api.updateLeagueScoring.mockResolvedValue(
      leagueScoring({ rules: { ...DEFAULT_SCORING, championPoints: 300 } }),
    );
    setup();
    fireEvent.click(await screen.findByRole('tab', { name: /Puntuación/ }));
    fireEvent.change(await screen.findByLabelText(/Campeón/), { target: { value: '300' } });
    const save = screen.getByRole('button', { name: 'Guardar cambios' });
    save.focus();
    fireEvent.click(save);

    await waitFor(() => expect(save).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole('tab', { name: /Puntuación/ })).toHaveFocus());
  });

  it('al quitar la cuota y al guardar el importe, el foco no se pierde', async () => {
    let finish!: () => void;
    const pending = () => new Promise<object>((resolve) => (finish = () => resolve({})));
    api.updateGroupEntryFee.mockReset().mockImplementation(pending);
    api.updateGroupEntryFeeNote.mockReset().mockImplementation(pending);
    setup({ entryFeeNote: '' });
    const input = await screen.findByLabelText('Importe y cómo pagar');
    fireEvent.change(input, { target: { value: '5 €' } });
    const save = screen.getByRole('button', { name: 'Guardar' });
    save.focus();
    fireEvent.click(save);
    await waitFor(() => expect(save).toBeDisabled());
    // El navegador quita el foco de un botón apagado; jsdom, no.
    save.blur();
    await act(async () => finish());
    await waitFor(() => expect(input.closest('form')).toHaveFocus());

    const fee = screen.getByRole('switch', { name: /Cuota de inscripción/ });
    fee.focus();
    fireEvent.click(fee);
    await waitFor(() => expect(fee).toBeDisabled());
    fee.blur();
    await act(async () => finish());
    await waitFor(() => expect(fee).toHaveFocus());
  });

  it('al cambiar los permisos, el foco vuelve al menú', async () => {
    let finish = () => {};
    api.setGroupMemberRole.mockReturnValue(
      new Promise((resolve) => (finish = () => resolve({ status: 'success' }))),
    );
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Opciones de Bruno' }));
    chooseOption(getSelectMenu('Permisos de Bruno'), 'ADMIN');
    await waitFor(() => expect(getSelectMenu('Permisos de Bruno')).toBeDisabled());
    (document.activeElement as HTMLElement).blur();
    await act(async () => finish());
    await waitFor(() => expect(getSelectMenu('Permisos de Bruno')).toHaveFocus());
  });

  it('Escape con las opciones de un miembro abiertas solo las cierra y devuelve el foco', async () => {
    const onClose = vi.fn();
    setup({ onClose });
    await screen.findByText('Bruno');
    fireEvent.click(screen.getByRole('button', { name: 'Opciones de Bruno' }));
    screen.getByRole('button', { name: 'Expulsar a Bruno' }).focus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('button', { name: 'Expulsar a Bruno' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Opciones de Bruno' })).toHaveFocus();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('si no cargan los miembros deja reintentar y no dice que hay cero', async () => {
    api.fetchGroupMembers.mockRejectedValueOnce(new Error('500'));
    setup();
    expect(await screen.findByText('No se pudieron cargar los miembros.')).toBeInTheDocument();
    expect(screen.queryByText(/0 participantes/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Bruno')).toBeInTheDocument();
    expect(screen.getByText('2 participantes · Pagos y miembros')).toBeInTheDocument();
  });

  it('si no carga la puntuación deja reintentar', async () => {
    api.fetchLeagueScoring.mockRejectedValueOnce(new Error('Demasiadas peticiones'));
    setup({ entryFee: false });
    expect(await screen.findByText('2 participantes · Miembros')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Puntuación/ }));
    expect(await screen.findByText('Demasiadas peticiones')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(screen.queryByText('Demasiadas peticiones')).toBeNull());
  });

  it('eliminar la liga lleva el foco al campo y cancelar lo devuelve al botón', async () => {
    setup();
    await screen.findByText('Bruno');
    fireEvent.click(screen.getByRole('tab', { name: /General/ }));
    const ask = screen.getByRole('button', { name: 'Eliminar liga' });
    ask.focus();
    fireEvent.click(ask);
    expect(screen.getByLabelText(/Escribe/)).toHaveFocus();
    const cancel = screen.getByRole('button', { name: 'Cancelar' });
    cancel.focus();
    fireEvent.click(cancel);
    expect(screen.getByRole('button', { name: 'Eliminar liga' })).toHaveFocus();
  });
});
