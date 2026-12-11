import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import Landing from '../../pages/Landing';

describe('Landing', () => {
  const renderLanding = () =>
    render(
      <MemoryRouter>
        <Landing />
      </MemoryRouter>,
    );

  it('links the hero and the closing call to sign up and create a league, and to the demo', () => {
    renderLanding();
    // «Crear mi liga» lleva a /registro y, al entrar, a crear la liga.
    const createLinks = screen.getAllByRole('link', { name: 'Crear mi liga gratis' });
    expect(createLinks).toHaveLength(2);
    for (const link of createLinks) {
      expect(link).toHaveAttribute('href', '/registro?redirect=%2Fcrear-liga');
    }
    for (const link of screen.getAllByRole('link', { name: 'Probar la demo' })) {
      expect(link).toHaveAttribute('href', '/demo');
    }
  });

  it('explains how to play in three steps', () => {
    renderLanding();
    const steps = screen.getByRole('list', { name: 'Pasos para jugar' });
    expect(
      within(steps)
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(['Crea tu liga', 'Invita con un enlace', 'Predice y compite']);
  });

  it('shows the live demo in a phone and leaves the stickers to the World Cup page', () => {
    renderLanding();
    const demo = document.getElementById('pruebalo')!;
    expect(within(demo).getByRole('figure')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Probar la demo' })[0]).toHaveAttribute(
      'href',
      '/demo',
    );
    expect(screen.queryByText('Clasificación en vivo')).not.toBeInTheDocument();
    // Los cromos de la liga pública ya no están en la portada: viven en la página del Mundial.
    expect(screen.queryByRole('list', { name: /Cromos de/ })).not.toBeInTheDocument();
  });

  it('groups the sports into football and the rest, each one linking to its page', () => {
    renderLanding();
    const football = screen.getByRole('list', { name: 'Fútbol' });
    expect(within(football).getByRole('link', { name: /LaLiga/ })).toHaveAttribute(
      'href',
      '/porra-laliga',
    );
    expect(within(football).getAllByRole('link')).toHaveLength(5);
    const more = screen.getByRole('list', { name: 'Más deportes' });
    expect(within(more).getByRole('link', { name: /Fórmula 1/ })).toHaveAttribute(
      'href',
      '/porra-f1',
    );
    expect(within(more).getAllByRole('link')).toHaveLength(5);
  });

  it('keeps every frequent question in the page, folded', () => {
    renderLanding();
    const question = screen.getByText('¿PorrApp es gratis?');
    expect(question.closest('details')).not.toHaveAttribute('open');
    expect(screen.getByText(/sin anuncios ni planes de pago/)).toBeInTheDocument();
  });
});
