import toast from 'react-hot-toast';

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

function labelOf(control: Control): string {
  // El campo oculto de `SelectMenu` valida por su botón, que se anuncia «Etiqueta: opción elegida».
  if (control.classList.contains('select-menu-validity'))
    return (
      control.previousElementSibling?.getAttribute('aria-label')?.split(':')[0] ?? 'Este campo'
    );
  const label = control.labels?.[0]?.textContent ?? control.getAttribute('aria-label');
  return label?.replace(/\s*\(opcional\)\s*$/, '').trim() || 'Este campo';
}

/** Qué le pasa a un campo que no vale, en claro y con su nombre. */
export function invalidText(control: Control): string {
  const label = labelOf(control);
  const { validity } = control;
  const attribute = (name: string) => control.getAttribute(name) ?? '';
  if (validity.badInput) return `«${label}» no es válido.`;
  if (validity.valueMissing) return `Falta «${label}».`;
  if (validity.rangeUnderflow && attribute('type') === 'number')
    return `«${label}»: como mínimo ${attribute('min').replace('.', ',')}.`;
  if (validity.rangeOverflow && attribute('type') === 'number')
    return `«${label}»: como máximo ${attribute('max').replace('.', ',')}.`;
  if (validity.stepMismatch)
    return attribute('step') === '0.01'
      ? `«${label}»: como mucho, dos decimales.`
      : `«${label}»: solo números enteros.`;
  if (validity.tooShort) return `«${label}»: como mínimo ${attribute('minlength')} caracteres.`;
  if (validity.typeMismatch || validity.patternMismatch) {
    // El `title` del campo dice qué se espera, como en el globo del navegador.
    const expected = attribute('title');
    if (expected) return `«${label}»: ${expected}.`;
    if (validity.typeMismatch && attribute('type') === 'email')
      return `«${label}»: escribe un correo completo.`;
    if (validity.typeMismatch && attribute('type') === 'url')
      return `«${label}»: escribe una dirección web completa.`;
    return `«${label}» no tiene el formato correcto.`;
  }
  return `«${label}» no es válido.`;
}

/**
 * Un formulario con un campo mal puesto lo dice con el aviso de la app, no con el globo del navegador
 * (que sale en su idioma y con su aspecto), y lleva el foco al primero.
 */
export function installInvalidNotice(): void {
  let told = false;
  document.addEventListener(
    'invalid',
    (event) => {
      event.preventDefault();
      if (told) return;
      told = true;
      const control = event.target as Control;
      toast.error(invalidText(control), { id: 'campo-no-valido' });
      // Tras pintar: el campo puede estar en un bloque plegado que se abre con este mismo aviso.
      requestAnimationFrame(() => {
        told = false;
        if (!control.classList.contains('select-menu-validity')) control.focus();
      });
    },
    true,
  );
}
