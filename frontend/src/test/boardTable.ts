import { fireEvent, screen, waitForElementToBeRemoved, within } from '@testing-library/react';

/** La mesa que se está poniendo, como la ve quien la pone: asientos, equipos y la hoja de quién juega. */

const SEAT = /: (cambiar quién juega|pasar al (equipo|bando) \d)$/;
const seats = () => screen.getAllByRole('button', { name: SEAT });
const nameOf = (seat: HTMLElement) => seat.getAttribute('aria-label')!.split(':')[0];

/** Quién está sentado, en el orden de la mesa. */
export const seated = () => screen.queryAllByRole('button', { name: SEAT }).map(nameOf);

export const openPeople = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Añadir jugadores' }));
  return within(screen.getByRole('dialog', { name: '¿Quién juega?' }));
};

/** Abre la hoja, toca a cada uno (sienta o levanta) y la cierra. */
export async function pickPlayers(...names: string[]) {
  const sheet = openPeople();
  const group = within(sheet.getByRole('group', { name: 'Jugadores' }));
  for (const name of names) fireEvent.click(group.getByRole('button', { name }));
  await closePeople();
}

export async function closePeople() {
  fireEvent.click(screen.getByRole('button', { name: /^Listo/ }));
  const open = () => screen.queryByRole('dialog', { name: '¿Quién juega?' });
  if (open()) await waitForElementToBeRemoved(open);
}

const seatOf = (name: string) => seats().find((seat) => nameOf(seat) === name)!;

/** El número del equipo o bando en el que está. */
export const teamOf = (name: string) =>
  seatOf(name).closest('section')!.getAttribute('aria-label')!.split(' ')[1];

/** Lo toca hasta que llega a ese equipo. */
export function moveTo(name: string, team: string) {
  for (let taps = 0; teamOf(name) !== team && taps < 4; taps += 1) fireEvent.click(seatOf(name));
}

/** Lo que se hace de vez en cuando está en «···»: abre el menú y toca la opción. */
export function fromMenu(name: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }));
  fireEvent.click(screen.getByRole('button', { name }));
}
