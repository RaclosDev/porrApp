import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it } from 'vitest';
import DecimalInput from '../../components/poker/settings/DecimalInput';

function Sample({ max }: { max?: number }) {
  const [value, setValue] = useState(5);
  return (
    <>
      <DecimalInput aria-label="Entrada" value={value} onChange={setValue} max={max} />
      <output>{String(value)}</output>
    </>
  );
}
const type = (value: string) =>
  fireEvent.change(screen.getByLabelText('Entrada'), { target: { value } });

it('entiende la coma y el punto, y no deja pasar lo que no es un importe', () => {
  render(<Sample />);
  const status = screen.getByRole('status');
  type('12,');
  expect(screen.getByLabelText('Entrada')).toHaveValue('12,');
  type('12,5');
  expect(status).toHaveTextContent('12.5');
  type('12,5a');
  expect(screen.getByLabelText('Entrada')).toHaveValue('12,5');
  type('7.25 €');
  expect(status).toHaveTextContent('7.25');
  type('08');
  expect(screen.getByLabelText('Entrada')).toHaveValue('8');
  type('1.250');
  expect(status).toHaveTextContent('1250');
  type('');
  expect(status).toHaveTextContent('NaN');
});

it('avisa si se pasa del máximo', () => {
  render(<Sample max={10} />);
  type('10,5');
  expect(screen.getByLabelText('Entrada')).toBeInvalid();
  type('10');
  expect(screen.getByLabelText('Entrada')).toBeValid();
});
