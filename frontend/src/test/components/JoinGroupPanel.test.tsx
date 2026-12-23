import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import JoinGroupPanel from '../../components/groups/JoinGroupPanel';

it.each([
  [' x9k2plmq7r ', 'X9K2PLMQ7R'],
  ['X9K2-PLMQ7R', 'X9K2PLMQ7R'],
  ['https://porrapp.app/join/X9K2PLMQ7R?utm=wa', 'X9K2PLMQ7R'],
  ['x9k2pl', 'X9K2PL'],
  ['Código: X9K2PLMQ7R', 'X9K2PLMQ7R'],
  ['código x9k2p lmq7r', 'X9K2PLMQ7R'],
  ['Únete con el codigo de la liga: X9K2PLMQ7R', 'X9K2PLMQ7R'],
  ['CODIGO1234', 'CODIGO1234'],
])('de «%s» se queda con el código', (pasted, code) => {
  const setJoinCode = vi.fn();
  render(
    <JoinGroupPanel
      joinCode=""
      setJoinCode={setJoinCode}
      handleJoin={vi.fn()}
      setShowJoinModal={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText('Código de invitación'), { target: { value: pasted } });
  expect(setJoinCode).toHaveBeenCalledWith(code);
});
