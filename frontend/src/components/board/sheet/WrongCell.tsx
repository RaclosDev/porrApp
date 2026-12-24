import { notWhole } from './entryValues';

/** La casilla que no se entiende o no cabe, y qué se admite en ella. */
export default function WrongCell({
  text,
  allowed,
}: {
  text: string | undefined;
  allowed?: string;
}) {
  if (text === undefined) return null;
  return (
    <p className="poker-note board-unbalanced" role="alert">
      {notWhole(text, allowed)}
    </p>
  );
}
