import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import ContentPage from '../../pages/ContentPage';
import { AFFILIATION_NOTICE, CONTENT_PAGES } from '../../seo/pages';

const pageAt = (path: string) => {
  const page = CONTENT_PAGES.find((candidate) => candidate.path === path);
  if (!page) throw new Error(`No hay página en ${path}`);
  return page;
};

const renderPage = (path: string) =>
  render(
    <MemoryRouter>
      <ContentPage page={pageAt(path)} />
    </MemoryRouter>,
  );

describe('ContentPage', () => {
  it('la página de juegos de mesa deja probar la hoja de puntos sin cuenta', () => {
    renderPage('/apuntar-puntos-juegos-de-mesa');
    expect(screen.getByRole('link', { name: 'Probar la hoja de puntos' })).toHaveAttribute(
      'href',
      '#demo',
    );
    const table = screen.getByRole('table', { name: 'Hoja de puntos de ejemplo' });
    const totals = () => within(table).getByRole('row', { name: /Total/ });
    expect(totals()).toHaveTextContent('Total1822 ★ (va ganando)19');

    fireEvent.change(screen.getByLabelText('Puntos de Ana'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apuntar ronda' }));
    expect(totals()).toHaveTextContent('Total28 ★ (va ganando)2219');
    fireEvent.click(screen.getByRole('button', { name: 'Empezar de nuevo' }));
    expect(totals()).toHaveTextContent('Total1822 ★ (va ganando)19');
  });

  it('la página de timbas de póker explica el reloj, el bote y el reparto, y enlaza al resto', () => {
    renderPage('/timbas-de-poker');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Organiza la timba de póker desde el móvil.',
    );
    for (const heading of [
      'Reloj de ciegas que no se para',
      'Reparto de premios sin discusiones',
    ]) {
      expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
    }
    expect(screen.getByText('¿PorrApp mueve el dinero de la timba?')).toBeInTheDocument();
    for (const link of screen.getAllByRole('link', { name: 'Probar la demo' }))
      expect(link).toHaveAttribute('href', '/demo?liga=poker');
    expect(
      screen.getAllByRole('link', { name: 'Apuntar puntos de juegos de mesa' })[0],
    ).toHaveAttribute('href', '/apuntar-puntos-juegos-de-mesa');
  });

  it('says on every public page that PorrApp is not affiliated with the competitions', () => {
    renderPage('/porra-nba');
    expect(screen.getByText(AFFILIATION_NOTICE)).toBeInTheDocument();
    expect(AFFILIATION_NOTICE).toMatch(/no está afiliada a .*la NBA/);
  });

  it('pone la competición de la página arriba del muro y abre la demo en su liga', () => {
    renderPage('/porra-ufc');
    expect(
      screen.getByText('Partidos reales de la UFC, LaLiga, la Premier y la Champions'),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Probar la demo' })[0]).toHaveAttribute(
      'href',
      '/demo?liga=ufc',
    );
  });
});
