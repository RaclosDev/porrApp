import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import Field, { FieldError, FormError } from '../../components/Field';

describe('Field', () => {
  it('une la etiqueta con el control', () => {
    render(
      <Field label="Nombre">
        <input className="glass-input" />
      </Field>,
    );
    const input = screen.getByLabelText('Nombre');
    expect(input).toBe(screen.getByRole('textbox'));
    expect(input).not.toHaveAttribute('aria-describedby');
    expect(input).not.toHaveAttribute('aria-invalid');
  });

  it('respeta el id que se le da', () => {
    render(
      <Field id="mi-campo" label="Nombre">
        <input />
      </Field>,
    );
    expect(screen.getByLabelText('Nombre')).toHaveAttribute('id', 'mi-campo');
  });

  it('enlaza la ayuda con aria-describedby', () => {
    render(
      <Field label="Nombre" hint="Como lo verán los demás">
        <input />
      </Field>,
    );
    expect(screen.getByLabelText('Nombre')).toHaveAccessibleDescription('Como lo verán los demás');
  });

  it('marca el campo inválido y anuncia el error', () => {
    render(
      <Field label="Nombre" hint="Ayuda" error="No puede estar vacío">
        <input />
      </Field>,
    );
    const input = screen.getByLabelText('Nombre');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('No puede estar vacío');
    expect(input).toHaveAccessibleDescription('Ayuda No puede estar vacío');
  });

  it('sin error no hay aviso ni aria-invalid', () => {
    render(
      <Field label="Nombre" error="">
        <input />
      </Field>,
    );
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByLabelText('Nombre')).not.toHaveAttribute('aria-invalid');
  });

  it('añade «(opcional)» a la etiqueta', () => {
    render(
      <Field label="Lugar" optional>
        <input />
      </Field>,
    );
    expect(screen.getByLabelText('Lugar (opcional)')).toBeInTheDocument();
  });

  it('pasa las props de accesibilidad a una función cuando el control va en otra caja', () => {
    render(
      <Field label="Contraseña" error="Muy corta">
        {(control) => (
          <span>
            <input {...control} type="password" />
            <button type="button">Mostrar</button>
          </span>
        )}
      </Field>,
    );
    const input = screen.getByLabelText('Contraseña');
    expect(input).toHaveAttribute('type', 'password');
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });

  it('dos campos tienen ids distintos', () => {
    render(
      <>
        <Field label="Uno">
          <input />
        </Field>
        <Field label="Dos">
          <input />
        </Field>
      </>,
    );
    expect(screen.getByLabelText('Uno').id).not.toBe(screen.getByLabelText('Dos').id);
  });
});

describe('FieldError', () => {
  it('es un aviso con el id que se le da', () => {
    render(<FieldError id="e1">Elige una opción</FieldError>);
    expect(screen.getByRole('alert')).toHaveAttribute('id', 'e1');
    expect(screen.getByRole('alert')).toHaveClass('field-error');
  });
});

describe('FormError', () => {
  it('muestra el aviso del formulario', () => {
    render(<FormError>No se pudo guardar</FormError>);
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo guardar');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('se puede descartar', () => {
    const onDismiss = vi.fn();
    render(<FormError onDismiss={onDismiss}>No se pudo guardar</FormError>);
    fireEvent.click(screen.getByRole('button', { name: 'Descartar aviso' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
