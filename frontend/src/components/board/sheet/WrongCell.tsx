import { notWhole } from './entryValues';

/** En las tablas de bazas y apartados, la casilla que no se entiende. */
export default function WrongCell({ text }: { text: string | undefined }) {
  if (text === undefined) return null;
  return (
    <p className="poker-note board-unbalanced" role="alert">
      {notWhole(text)}
    </p>
  );
}
