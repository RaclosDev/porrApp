/** Lo escrito se ha quedado sin sitio porque otro ha guardado antes: se avisa, y solo se borra a petición. */
export default function KeptDraft({ text, onClear }: { text: string; onClear: () => void }) {
  return (
    <p className="board-undo panel-in" role="status">
      <span>{text}</span>
      <button type="button" onClick={onClear}>
        Borrar lo escrito
      </button>
    </p>
  );
}
