import type { BoardField, BoardGame, BoardRules, GameDraft } from '../../services/endpoints/board';

/** Lo que vale una regla que no se dice: ponerla o no es lo mismo. */
const DEFAULTS: Partial<BoardRules> = { direction: 'HIGH', teams: 'SOLO', atTarget: 'WIN' };

/** Sin lo vacío ni lo que va por defecto y en orden: dos reglas que significan lo mismo dan el mismo texto. */
const asText = (value: unknown): string =>
  JSON.stringify(value, (key, item: unknown) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(
      Object.entries(item)
        .filter(
          ([name, own]) =>
            own !== null &&
            own !== false &&
            !(Array.isArray(own) && own.length === 0) &&
            !(key === '' && DEFAULTS[name as keyof BoardRules] === own),
        )
        .sort(([a], [b]) => (a < b ? -1 : 1)),
    );
  }) ?? '';

const cleanName = (name = '') => name.trim().replace(/\s+/g, ' ');

/** El juego guardado ya es lo que se quería guardar: se perdió la respuesta u otro puso lo mismo. */
export const alreadySaved = (saved: BoardGame, wanted: GameDraft): boolean =>
  cleanName(saved.name) === cleanName(wanted.name) &&
  saved.sheet === wanted.sheet &&
  asText(saved.rules) === asText(wanted.rules ?? {});

/** Los apartados y los datos extra de ahora, si no son los que había: con «(cambiado)», el que se pide de otra forma. */
export function fieldChanges(before: BoardRules, now: BoardRules): string[] {
  const line = (title: string, pick: (field: BoardField, rules: BoardRules) => boolean) => {
    const old = (before.fields ?? []).filter((field) => pick(field, before));
    const own = (now.fields ?? []).filter((field) => pick(field, now));
    if (asText(old) === asText(own)) return [];
    const names = own.map((field) => {
      const same = old.find((item) => item.key === field.key);
      return same && asText(same) !== asText(field) ? `${field.label} (cambiado)` : field.label;
    });
    return [`${title}: ${names.join(', ') || 'ninguno'}`];
  };
  // En estas dos maneras de apuntar, los contadores por ronda son la propia hoja.
  const ofSheet = (field: BoardField, { mode }: BoardRules) =>
    field.scope === 'ROUND' && (mode === 'CATEGORIES' || mode === 'BIDS');
  return [
    ...(now.mode === 'CATEGORIES' ? line('Apartados', ofSheet) : []),
    ...line('Datos extra', (field, rules) => !ofSheet(field, rules)),
  ];
}
