import { Hash, List } from 'lucide-react';
import { useState } from 'react';
import CategoriesInput from './CategoriesInput';
import PointsInput from './PointsInput';
import { keptEntry } from './draft';
import type { EntryInputProps } from './sheetTypes';

/** Por apartados o, si ya se sabe la suma, solo el total de cada uno. */
export default function BreakdownInput(props: EntryInputProps) {
  const { editing, closed } = props;
  const [total, setTotal] = useState(() => {
    const kept = keptEntry(props)?.value as { points?: unknown } | undefined;
    return kept ? 'points' in kept : !!editing && !editing.values.some((value) => value.extras);
  });
  return (
    <>
      {total ? <PointsInput {...props} /> : <CategoriesInput {...props} />}
      {!closed && (
        <button
          type="button"
          className="board-tool"
          onClick={() => {
            props.actions.kept?.write('entry', null);
            props.onDraft?.(false);
            setTotal(!total);
          }}
        >
          {total ? <List size={18} aria-hidden="true" /> : <Hash size={18} aria-hidden="true" />}
          {total ? 'Por apartados' : 'Solo el total'}
        </button>
      )}
    </>
  );
}
