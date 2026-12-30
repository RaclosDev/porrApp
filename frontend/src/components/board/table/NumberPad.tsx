import { Delete } from 'lucide-react';
import { useState } from 'react';

const MAX_DIGITS = 5;

/** Una cantidad cualquiera, con teclado propio, y qué hacer con ella. */
export default function NumberPad({
  uses,
}: {
  uses: { label: string; onUse: (amount: number) => void }[];
}) {
  const [text, setText] = useState('');
  const type = (key: string) => setText(text.length < MAX_DIGITS ? `${text}${key}` : text);
  return (
    <div className="number-pad">
      <div className="rounds-pad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((key) => (
          <button key={key} type="button" onClick={() => type(key)}>
            {key}
          </button>
        ))}
        <span />
        <button type="button" onClick={() => type('0')}>
          0
        </button>
        <button type="button" aria-label="Borrar" onClick={() => setText(text.slice(0, -1))}>
          <Delete size={26} aria-hidden="true" />
        </button>
      </div>
      <div className="number-pad-uses">
        <output>{text || '0'}</output>
        {uses.map(({ label, onUse }) => (
          <button
            key={label}
            type="button"
            className="table-btn"
            disabled={text === ''}
            onClick={() => onUse(Number(text))}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
