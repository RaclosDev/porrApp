import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import AndroidUpdatePrompt from '../../components/layout/AndroidUpdatePrompt';
import {
  androidAppOutdated,
  androidAppVersion,
  isAndroidApp,
  openAndroidStoreListing,
} from '../../services/androidApp';
import { request } from '../../services/http';

vi.mock('../../services/androidApp', () => ({
  androidAppOutdated: vi.fn(() => true),
  androidAppVersion: vi.fn(() => 15),
  isAndroidApp: vi.fn(() => true),
  openAndroidStoreListing: vi.fn(),
}));
vi.mock('../../services/http', () => ({ request: vi.fn() }));

const prompt = () => screen.queryByRole('region', { name: 'Nueva versión de PorrApp' });

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  vi.mocked(androidAppOutdated).mockReturnValue(true);
  vi.mocked(androidAppVersion).mockReturnValue(15);
  vi.mocked(isAndroidApp).mockReturnValue(true);
  vi.mocked(request).mockResolvedValue({ minVersion: 0 });
});

it('con la app atrasada ofrece actualizar en Google Play', () => {
  render(<AndroidUpdatePrompt />);
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
  expect(openAndroidStoreListing).toHaveBeenCalledTimes(1);
  expect(prompt()).toBeNull();
});

it('si se cierra no vuelve hasta el día siguiente', () => {
  const { unmount } = render(<AndroidUpdatePrompt />);
  fireEvent.click(screen.getByRole('button', { name: 'Ahora no' }));
  expect(prompt()).toBeNull();
  unmount();

  render(<AndroidUpdatePrompt />);
  expect(prompt()).toBeNull();
});

it('con la app al día no aparece', () => {
  vi.mocked(androidAppOutdated).mockReturnValue(false);
  render(<AndroidUpdatePrompt />);
  expect(prompt()).toBeNull();
});

it('donde taparía el botón no se sugiere, pero la versión mínima sigue bloqueando', async () => {
  const { unmount } = render(<AndroidUpdatePrompt canSuggest={false} />);
  expect(prompt()).toBeNull();
  unmount();

  vi.mocked(request).mockResolvedValue({ minVersion: 16 });
  render(<AndroidUpdatePrompt canSuggest={false} />);
  expect(await screen.findByRole('alertdialog', { name: /Actualiza PorrApp/ })).toBeInTheDocument();
});

it('por debajo de la versión mínima del servidor no se puede cerrar', async () => {
  vi.mocked(request).mockResolvedValue({ minVersion: 16 });
  localStorage.setItem('porrapp:android-update-dismissed', String(Date.now()));
  render(<AndroidUpdatePrompt />);

  expect(await screen.findByRole('alertdialog', { name: /Actualiza PorrApp/ })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Ahora no' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar en Google Play' }));
  expect(openAndroidStoreListing).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
});

it('la versión mínima, sin respuesta o fuera de la app no bloquea a nadie', async () => {
  vi.mocked(androidAppOutdated).mockReturnValue(false);
  vi.mocked(request).mockResolvedValueOnce({ minVersion: 15 });
  render(<AndroidUpdatePrompt />);
  vi.mocked(request).mockRejectedValueOnce(new Error('sin red'));
  render(<AndroidUpdatePrompt />);
  vi.mocked(isAndroidApp).mockReturnValue(false);
  render(<AndroidUpdatePrompt />);

  await Promise.resolve();
  await Promise.resolve();
  expect(request).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('alertdialog')).toBeNull();
});
