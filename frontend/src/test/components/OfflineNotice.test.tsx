import { act, render, screen } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import OfflineNotice from '../../components/layout/OfflineNotice';
import { readDraft, removeDraft, writeDraft } from '../../utils/drafts';

afterEach(() => {
  vi.restoreAllMocks();
  onlineManager.setOnline(true);
});

it('sin red y sin sitio para el borrador avisa de no cerrar la app', () => {
  onlineManager.setOnline(false);
  render(<OfflineNotice />);
  expect(screen.getByRole('status')).toHaveTextContent('Sin conexión');

  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('lleno', 'QuotaExceededError');
  });
  act(() => writeDraft('knockout', '5', '1', { a: 1 }));
  expect(readDraft('knockout', '5', '1')).toBe('{"a":1}');
  expect(screen.getByRole('status')).toHaveTextContent('no cierres la app');

  act(() => removeDraft('knockout', '5', '1'));
  expect(screen.getByRole('status')).toHaveTextContent(/^Sin conexión$/);
});
