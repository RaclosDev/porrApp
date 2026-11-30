import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import AndroidUpdatePrompt from '../../components/layout/AndroidUpdatePrompt';
import { androidAppOutdated, openAndroidStoreListing } from '../../services/androidApp';

vi.mock('../../services/androidApp', () => ({
  androidAppOutdated: vi.fn(() => true),
  openAndroidStoreListing: vi.fn(),
}));

const prompt = () => screen.queryByRole('region', { name: 'Nueva versión de PorrApp' });

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  vi.mocked(androidAppOutdated).mockReturnValue(true);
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
