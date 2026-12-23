import { useEffect, useRef, useState, type InputHTMLAttributes } from 'react';

const show = (value: number) => (Number.isNaN(value) ? '' : String(value).replace('.', ','));
const parse = (text: string) => (/\d/.test(text) ? Number(text.replace(',', '.')) : NaN);

interface Props extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'value' | 'onChange' | 'min' | 'max' | 'step' | 'inputMode'
> {
  /** Número con hasta dos decimales; `NaN`, vacío. */
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
}

/**
 * Casilla de euros o puntos con decimales, con coma o con punto. No es `type="number"` porque el navegador en
 * inglés se come la coma y «12,5» se queda en 125.
 */
export default function DecimalInput({ value, onChange, min = 0, max, ...input }: Props) {
  const [text, setText] = useState(() => show(value));
  const ref = useRef<HTMLInputElement>(null);
  // Lo escrito («12,») se respeta mientras valga lo mismo que el número; si cambia desde fuera, manda el número.
  const shown = Object.is(parse(text), value) ? text : show(value);

  useEffect(() => {
    const error =
      value < min
        ? `Tiene que ser ${show(min)} o más`
        : max !== undefined && value > max
          ? `Como mucho, ${show(max)}`
          : '';
    ref.current?.setCustomValidity(error);
  }, [value, min, max]);

  return (
    <input
      {...input}
      ref={ref}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={shown}
      onChange={(event) => {
        let next = event.target.value.replace(/[\s€]/g, '').replace(/^0+(?=\d)/, '');
        // «1.250» son mil doscientos cincuenta: con tres cifras detrás, el punto es de miles.
        if (/^\d{1,3}(\.\d{3})+(,\d{0,2})?$/.test(next)) next = next.replaceAll('.', '');
        if (!/^\d{0,8}([.,]\d{0,2})?$/.test(next)) return;
        setText(next);
        onChange(parse(next));
      }}
    />
  );
}
