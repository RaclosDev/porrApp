import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it } from 'vitest';
import LegalPage from '../../pages/LegalPage';
import { useAppStore } from '../../store/useAppStore';

const open = () =>
  render(
    <MemoryRouter>
      <LegalPage kind="privacy" />
    </MemoryRouter>,
  );

afterEach(() => useAppStore.setState(useAppStore.getInitialState()));

it('sin sesión lleva el pie del sitio junto al texto', () => {
  open();

  expect(screen.getByRole('heading', { level: 1, name: 'Política de privacidad' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'PorrApp, inicio' })).toBeInTheDocument();
});

it('con sesión es una pantalla más de la app, sin pie público', () => {
  useAppStore.setState({ isAuthenticated: true, userName: 'Ana' });
  open();

  expect(screen.getByRole('heading', { level: 1, name: 'Política de privacidad' })).toBeVisible();
  expect(screen.queryByRole('link', { name: 'PorrApp, inicio' })).not.toBeInTheDocument();
});
