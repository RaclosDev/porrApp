import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import HallBadge, { hallBadgeHasArt } from '../../components/poker/HallBadge';

it('pinta la ilustración del título dentro de la medalla', () => {
  const { container } = render(<HallBadge id="capo" size={40} />);
  expect(container.querySelector('image')?.getAttribute('href')).toBe('/poker/insignias/capo.webp');
  expect(container.querySelector('text')).toBeNull();
  expect(hallBadgeHasArt('capo')).toBe(true);
});

it('deja el emoji de «pronto» en un título que aún no tiene ilustración', () => {
  const { container } = render(<HallBadge id="titulo-nuevo" />);
  expect(container.querySelector('image')).toBeNull();
  expect(container.querySelector('text')?.textContent).toContain('🔜');
  expect(hallBadgeHasArt('titulo-nuevo')).toBe(false);
});

it('no repite el identificador del recorte entre dos medallas', () => {
  const { container } = render(
    <>
      <HallBadge id="capo" />
      <HallBadge id="fenix" />
    </>,
  );
  const ids = [...container.querySelectorAll('clipPath')].map((clip) => clip.id);
  expect(new Set(ids).size).toBe(2);
});
