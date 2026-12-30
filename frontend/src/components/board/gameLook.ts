import { COLORS, MARKS, type Stroke } from './gameMarks';

/** Dibujos de los juegos: propios, no los de cada marca. */
export type GameDrawing =
  | 'hexes'
  | 'spanishCard'
  | 'cards'
  | 'virus'
  | 'globe'
  | 'domino'
  | 'die'
  | 'meeple'
  | 'knight'
  | 'letter'
  | 'tiles'
  | 'train'
  | 'bomb'
  | 'wolf'
  | 'fish'
  | 'coin'
  | 'sword'
  | 'spell'
  | 'target'
  | 'ball'
  | 'pin'
  | 'pad'
  | 'clock'
  | 'mic'
  | 'planet'
  | 'leaf'
  | 'castle'
  | 'mug'
  | 'ship'
  | 'pencil'
  | 'speech'
  | 'bug';

export interface GameLook {
  drawing: GameDrawing;
  color: string;
  /** Su dibujo propio, si lo tiene: sustituye al de su familia. */
  mark?: Stroke[];
}

export const PALETTE = Object.values(COLORS);
const SPARE: GameDrawing[] = ['die', 'meeple', 'cards'];

/** Por nombre, sin acentos: vale para los del catálogo, los propios y los que ya tenía la liga. */
const LOOKS: [RegExp, GameDrawing, keyof typeof COLORS][] = [
  [/catan/, 'hexes', 'orange'],
  [/\b(mus|guinote|escoba)\b/, 'spanishCard', 'gold'],
  [/chinchon|cinquillo|butifarra/, 'spanishCard', 'teal'],
  [/tute|truc|cuatrola/, 'spanishCard', 'red'],
  [/brisca|pocha|julepe|siete y media/, 'spanishCard', 'green'],
  [/virus/, 'virus', 'green'],
  [/bichos|polilla|cucaracha|hive/, 'bug', 'violet'],
  [/pandemi/, 'globe', 'blue'],
  [/risk/, 'globe', 'red'],
  [/\bdomino\b|triominos/, 'domino', 'sand'],
  [/ajedrez/, 'knight', 'sand'],
  [/scrabble|apalabrados|codigo secreto|codenames|wordle/, 'letter', 'sand'],
  [/azul|sagrada|calico|patchwork|ubongo|blokus|tetris/, 'tiles', 'blue'],
  [/rummikub|mahjong/, 'tiles', 'orange'],
  [/tren|brass/, 'train', 'red'],
  [/exploding|bomba|bang|kittens/, 'bomb', 'red'],
  [/lobo|gloomhaven|root/, 'wolf', 'violet'],
  [/sushi|pesca/, 'fish', 'pink'],
  [/monopoly|splendor|jaipur|poker|saboteur|coup|century|istanbul|dominion/, 'coin', 'green'],
  [/warhammer|kill team|blood bowl|bolt action|crisis protocol|age of sigmar/, 'sword', 'red'],
  [/scythe|small world|resistencia|stratego|king of tokyo|flesh and blood/, 'sword', 'orange'],
  [/magic|yu gi oh|lorcana|charlatanes|harry potter|mysterium|arkham|mansiones/, 'spell', 'violet'],
  [/pokemon|digimon|one piece|marvel|netrunner|spirit island/, 'spell', 'blue'],
  [/dardos|diana/, 'target', 'red'],
  [/futbol(?!in)|\bfc\b|fifa|padel|tenis|ping pong|petanca|billar|minigolf/, 'ball', 'green'],
  [/futbolin|rocket league/, 'ball', 'blue'],
  [/bolos/, 'pin', 'blue'],
  [/mario|smash|street fighter|videojuego|consola/, 'pad', 'red'],
  [/contrarreloj|escape|exit|puzle|heat|carrera/, 'clock', 'gold'],
  [/karaoke/, 'mic', 'pink'],
  [/terraforming|ark nova|dune|star wars|tripulacion/, 'planet', 'orange'],
  [
    /wingspan|cascadia|everdell|harmonies|agricola|viticulture|takenoko|bohnanza|parks/,
    'leaf',
    'green',
  ],
  [/carcassonne|castillo|kingdom|santorini|concordia|7 wonders|alhambra/, 'castle', 'teal'],
  [/beer|cerveza|kinito|duro/, 'mug', 'gold'],
  [/puerto rico|flota|isla|ruinas|barco|sky team/, 'ship', 'blue'],
  [/pictionary|trivial|quiz|cluedo|cortex|cerebro/, 'pencil', 'gold'],
  [/tabu|time s up|party|dixit|just one|mind|times up|timeline/, 'speech', 'pink'],
  [/\buno\b|skip bo|phase|ocho locos/, 'cards', 'red'],
  [/toma 6|no gracias|flip 7|love letter|hanabi|dobble|ligretto/, 'cards', 'violet'],
  [/rummy|continental|canasta|corazones|spades|bridge|gin|belote|burro|skull/, 'cards', 'teal'],
  [/parchis|\boca\b|damas|\bgo\b|backgammon|conecta/, 'die', 'gold'],
  [/jungle speed|halli galli|fantasma/, 'clock', 'pink'],
  [/lost cities/, 'ship', 'teal'],
  [/yahtzee|dados|camel/, 'die', 'orange'],
];

const plain = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Color y dibujo de un juego. Uno desconocido tiene siempre los mismos, sacados de su nombre. */
export function gameLook(name: string): GameLook {
  const text = plain(name);
  const own = MARKS.find(([words]) => words.test(text));
  const known = LOOKS.find(([words]) => words.test(text));
  if (own) return { drawing: known?.[1] ?? 'die', color: COLORS[own[1]], mark: own[2] };
  if (known) return { drawing: known[1], color: COLORS[known[2]] };
  let hash = 0;
  for (const letter of text) hash = (hash * 31 + letter.charCodeAt(0)) >>> 0;
  return {
    drawing: SPARE[hash % SPARE.length],
    color: PALETTE[(hash >>> 4) % PALETTE.length],
  };
}
