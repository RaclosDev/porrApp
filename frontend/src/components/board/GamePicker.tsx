import { useMemo, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { fetchCatalog, type BoardTemplate, type GameDraft } from '../../services/endpoints/board';
import { queryKeys } from '../../services/queryKeys';
import GameArt from './GameArt';
import GameEditor from './GameEditor';
import { chooseWithArrows, focusOnMount } from './radioKeys';
import { rulesSummary } from './boardFormat';
import Field from '../Field';

interface Props {
  busy: boolean;
  /** Nombres de los juegos que ya tiene la liga, para no ofrecerlos otra vez. */
  taken: string[];
  onPick: (draft: GameDraft) => void;
  /** Sin él no hay a dónde volver: la liga aún no tiene juegos. */
  onCancel?: () => void;
}

/** Lo que más se juega en casa, para no empezar por una lista de categorías. */
const POPULAR = [
  'catan',
  'mus',
  'uno',
  'parchis',
  'virus',
  'chinchon',
  'monopoly',
  'trivial-pursuit',
  'domino',
  'codigo-secreto',
  'dixit',
  'carcassonne',
  'ajedrez',
  'exploding-kittens',
  'aventureros-al-tren',
];
const POPULAR_NAME = 'Populares';

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Puntuación de una plantilla para lo buscado: nombre exacto, empieza por, contiene; los alias cuentan algo menos. */
function score(template: BoardTemplate, wanted: string): number {
  const one = (text: string) => {
    const value = normalize(text);
    if (value === wanted) return 4;
    if (value.startsWith(wanted)) return 3;
    if (value.includes(` ${wanted}`)) return 2;
    return value.includes(wanted) ? 1 : 0;
  };
  return Math.max(one(template.name), ...template.aliases.map((alias) => one(alias) - 1));
}

/**
 * Elegir un juego para la liga: buscar en el catálogo (por nombre o alias, sin acentos), mirar por
 * categorías, o crear uno propio. Una plantilla se añade tal cual o retocada.
 */
export default function GamePicker({ busy, taken, onPick, onCancel }: Props) {
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState<BoardTemplate | null>(null);
  const [custom, setCustom] = useState(false);
  const [category, setCategory] = useState(POPULAR_NAME);
  const catalog = useQuery({
    queryKey: queryKeys.boardCatalog(''),
    queryFn: () => fetchCatalog(),
    staleTime: Infinity,
  });
  const takenSet = useMemo(() => new Set(taken.map(normalize)), [taken]);
  const wanted = normalize(search);
  const results = useMemo(() => {
    const all = (catalog.data ?? []).filter((template) => !takenSet.has(normalize(template.name)));
    if (!wanted) return null;
    return all
      .map((template) => ({ template, score: score(template, wanted) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 20)
      .map((item) => item.template);
  }, [catalog.data, takenSet, wanted]);
  // Lo buscado que la liga ya tiene, por su nombre o por un alias del catálogo.
  const owned = useMemo(() => {
    if (!wanted) return undefined;
    const byName = taken.find((name) => normalize(name) === wanted);
    const found = (catalog.data ?? []).find(
      (template) => takenSet.has(normalize(template.name)) && score(template, wanted) >= 2,
    );
    return byName ?? found?.name;
  }, [catalog.data, taken, takenSet, wanted]);
  const categories = useMemo(() => {
    const free = (catalog.data ?? []).filter((item) => !takenSet.has(normalize(item.name)));
    const groups = new Map<string, BoardTemplate[]>([
      [POPULAR_NAME, POPULAR.flatMap((key) => free.filter((item) => item.key === key))],
    ]);
    for (const template of free) {
      groups.set(template.category, [...(groups.get(template.category) ?? []), template]);
    }
    return [...groups.entries()].filter(([, templates]) => templates.length > 0);
  }, [catalog.data, takenSet]);

  const shown = categories.some(([name]) => name === category) ? category : POPULAR_NAME;

  if (custom || chosen) {
    return (
      <div ref={focusOnMount} tabIndex={-1} className="board-picker outline-none">
        {chosen?.hint && <p className="poker-note">{chosen.hint}</p>}
        <GameEditor
          initial={
            chosen
              ? { name: chosen.name, sheet: chosen.sheet, rules: chosen.rules }
              : { name: search.trim(), sheet: 'ROUND_POINTS', rules: {} }
          }
          submitLabel="Añadir a la liga"
          busy={busy}
          onSubmit={(value) =>
            onPick({
              templateKey: chosen?.key,
              name: value.name,
              sheet: value.sheet,
              rules: value.rules,
            })
          }
          onCancel={() => {
            setChosen(null);
            setCustom(false);
          }}
        />
      </div>
    );
  }

  const card = (template: BoardTemplate) => (
    <li key={template.key}>
      <button
        type="button"
        className="board-template"
        disabled={busy}
        onClick={() => onPick({ templateKey: template.key })}
      >
        <GameArt name={template.name} size={40} />
        <span>
          <span className="board-template-name">{template.name}</span>
          <span className="board-template-rules">
            {rulesSummary(template.sheet, template.rules)}
          </span>
        </span>
      </button>
      <button
        type="button"
        className="board-template-tweak"
        aria-label={`Ajustar ${template.name} antes de añadirlo`}
        onClick={() => setChosen(template)}
      >
        <SlidersHorizontal size={18} aria-hidden="true" />
      </button>
    </li>
  );

  return (
    <div className="board-picker">
      <Field label="Buscar juego" className="board-search">
        <input
          className="glass-input"
          type="search"
          value={search}
          autoFocus
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Catán, mus, No Thanks, Magic…"
        />
      </Field>
      {catalog.isPending && <p className="poker-note">Cargando el catálogo…</p>}
      {owned && (
        <p className="poker-note" role="status">
          La liga ya tiene {owned}.
        </p>
      )}
      {results &&
        (results.length > 0 ? (
          <ul className="board-template-list">{results.map(card)}</ul>
        ) : (
          !owned &&
          !catalog.isPending && (
            <p className="poker-note">No está en el catálogo. Créalo en un momento:</p>
          )
        ))}
      {!results && categories.length > 0 && (
        <>
          <div className="board-category-tabs" role="radiogroup" aria-label="Categoría">
            {categories.map(([name]) => (
              <button
                key={name}
                type="button"
                role="radio"
                aria-checked={shown === name}
                tabIndex={shown === name ? 0 : -1}
                onKeyDown={chooseWithArrows}
                className={`board-chip${shown === name ? ' is-on' : ''}`}
                onClick={(event) => {
                  setCategory(name);
                  // Al centro: en el borde se quedaría medio difuminada.
                  event.currentTarget.scrollIntoView?.({ inline: 'center', block: 'nearest' });
                }}
              >
                {name}
              </button>
            ))}
          </div>
          <ul className="board-game-tiles" aria-label={shown}>
            {categories
              .find(([name]) => name === shown)?.[1]
              .map((template) => (
                <li key={template.key}>
                  <button
                    type="button"
                    className="board-game-tile"
                    disabled={busy}
                    onClick={() => onPick({ templateKey: template.key })}
                  >
                    <GameArt name={template.name} size={56} />
                    <strong>{template.name}</strong>
                  </button>
                </li>
              ))}
          </ul>
        </>
      )}
      <div className="tracker-actions board-picker-actions">
        {!(wanted && takenSet.has(wanted)) && (
          <button type="button" className="glass-btn" onClick={() => setCustom(true)}>
            {search.trim() ? `Crear «${search.trim()}»` : 'Crear juego propio'}
          </button>
        )}
        {onCancel && (
          <button type="button" className="glass-btn" onClick={onCancel}>
            Cancelar
          </button>
        )}
      </div>
    </div>
  );
}
