// The ten desktop zoo kinds: sizes, coats, paces, and canvas boxes.
// Heights are back heights in CSS pixels at scale 1, so the animals fit each other.

export type PetKind =
  | 'goat'
  | 'cat'
  | 'dog'
  | 'hyrax'
  | 'capybara'
  | 'snake'
  | 'bird'
  | 'sloth'
  | 'rabbit'
  | 'tortoise';

/** Order shown in the two rows of five in the Desktop Zoo window. */
export const PET_KINDS: readonly PetKind[] = [
  'goat',
  'cat',
  'dog',
  'hyrax',
  'capybara',
  'snake',
  'bird',
  'sloth',
  'rabbit',
  'tortoise',
] as const;

export interface CoatPalette {
  name: string;
  coat: string;
  shade: string;
  patch: string;
  accent?: string;
}

export interface SpeciesSpec {
  kind: PetKind;
  name: string;
  /** Back height in CSS pixels at scale 1 */
  height: number;
  /** Body length in CSS pixels at scale 1 */
  length: number;
  /** Half horizontal footprint for clamping and ledges */
  half: number;
  /** Horizontal reach from centre used for off-limits checks */
  nose: number;
  /** Drawing canvas width & height in CSS pixels */
  boxW: number;
  boxH: number;
  /** Foot / anchor origin inside the drawing box */
  originX: number;
  originY: number;
  /** Base walking or moving speed in px/s */
  speed: number;
  /** One small signature thing carried or worn by this kind */
  detail: string;
  /** Screen-reader description for the hill portrait */
  portraitAlt: string;
  coats: readonly CoatPalette[];
}

export const SPECIES: Record<PetKind, SpeciesSpec> = {
  goat: {
    kind: 'goat',
    name: 'Goat',
    height: 44,
    length: 46,
    half: 16,
    nose: 30,
    boxW: 74,
    boxH: 68,
    originX: 35,
    originY: 60,
    speed: 20,
    detail: 'red scarf',
    portraitAlt: 'A small goat with a red scarf, standing on a green hill',
    coats: [
      { name: 'cream', coat: '#f6efdf', shade: '#d9cbb0', patch: '#a8673a', accent: '#d3342a' },
      { name: 'oat', coat: '#ead7b7', shade: '#cab18b', patch: '#7c4c2a', accent: '#d3342a' },
      { name: 'slate', coat: '#d8d2c7', shade: '#b3aba0', patch: '#5f5650', accent: '#d3342a' },
      { name: 'russet', coat: '#dfbe97', shade: '#bc956b', patch: '#8d3f22', accent: '#d3342a' },
    ],
  },
  capybara: {
    kind: 'capybara',
    name: 'Capybara',
    height: 40,
    length: 58,
    half: 24,
    nose: 34,
    boxW: 96,
    boxH: 82,
    originX: 46,
    originY: 68,
    speed: 12,
    detail: 'mandarin on its head',
    portraitAlt: 'A calm capybara with a mandarin on its head, standing on a green hill',
    coats: [
      { name: 'chestnut', coat: '#9b6b43', shade: '#764e2e', patch: '#614026', accent: '#f28c28' },
      { name: 'cinnamon', coat: '#b27c4d', shade: '#885b35', patch: '#6e4728', accent: '#f28c28' },
      { name: 'umber', coat: '#7f583a', shade: '#5e3f28', patch: '#4a311e', accent: '#f28c28' },
    ],
  },
  dog: {
    kind: 'dog',
    name: 'Dog',
    height: 38,
    length: 48,
    half: 18,
    nose: 28,
    boxW: 84,
    boxH: 64,
    originX: 40,
    originY: 54,
    speed: 32,
    detail: 'blue neckerchief',
    portraitAlt: 'A friendly dog with a blue neckerchief, standing on a green hill',
    coats: [
      { name: 'honey', coat: '#e3b26c', shade: '#be8c4a', patch: '#a46431', accent: '#2f6ea8' },
      { name: 'biscuit', coat: '#f1dfb8', shade: '#ccb589', patch: '#b47b47', accent: '#2f6ea8' },
      { name: 'rust', coat: '#c4713e', shade: '#995228', patch: '#6b371b', accent: '#2f6ea8' },
      { name: 'soot', coat: '#70635a', shade: '#524740', patch: '#e7dcc8', accent: '#2f6ea8' },
    ],
  },
  sloth: {
    kind: 'sloth',
    name: 'Sloth',
    height: 34,
    length: 38,
    half: 16,
    nose: 22,
    boxW: 84,
    boxH: 100,
    originX: 42,
    originY: 54,
    speed: 7,
    detail: 'mossy leaf sprout',
    portraitAlt: 'A slow sloth with a small green leaf, resting on a green hill',
    coats: [
      { name: 'bark', coat: '#9a846c', shade: '#786552', patch: '#e6d8be', accent: '#5d9e44' },
      { name: 'moss', coat: '#8b8367', shade: '#6a634b', patch: '#dfd4b8', accent: '#6cab4c' },
      { name: 'cocoa', coat: '#7c6654', shade: '#5c4a3c', patch: '#d7c6ab', accent: '#5d9e44' },
    ],
  },
  cat: {
    kind: 'cat',
    name: 'Cat',
    height: 27,
    length: 36,
    half: 14,
    nose: 22,
    boxW: 76,
    boxH: 60,
    originX: 36,
    originY: 50,
    speed: 25,
    detail: 'brass bell collar',
    portraitAlt: 'A cat with a brass bell on its collar, standing on a green hill',
    coats: [
      { name: 'marmalade', coat: '#e69445', shade: '#be722e', patch: '#fff0d6', accent: '#e7b93c' },
      { name: 'tuxedo', coat: '#4b4543', shade: '#332f2e', patch: '#f4ede0', accent: '#e7b93c' },
      { name: 'calico', coat: '#f5ecda', shade: '#d4c6ae', patch: '#cf6f34', accent: '#e7b93c' },
      { name: 'silver', coat: '#b5b2ac', shade: '#8d8a84', patch: '#6b6762', accent: '#e7b93c' },
    ],
  },
  rabbit: {
    kind: 'rabbit',
    name: 'Rabbit',
    height: 22,
    length: 26,
    half: 12,
    nose: 17,
    boxW: 66,
    boxH: 62,
    originX: 33,
    originY: 52,
    speed: 38,
    detail: 'sage neck bow',
    portraitAlt: 'A rabbit with a sage green bow, sitting on a green hill',
    coats: [
      { name: 'linen', coat: '#f3ead9', shade: '#d4c7b0', patch: '#e8b6b0', accent: '#628d57' },
      { name: 'fawn', coat: '#d6a878', shade: '#b28457', patch: '#f5e8d4', accent: '#628d57' },
      { name: 'dutch', coat: '#73655d', shade: '#564a43', patch: '#f4ede0', accent: '#628d57' },
      { name: 'ash', coat: '#bdb5ab', shade: '#968f86', patch: '#e7cfc9', accent: '#628d57' },
    ],
  },
  hyrax: {
    kind: 'hyrax',
    name: 'Hyrax',
    height: 20,
    length: 26,
    half: 12,
    nose: 17,
    boxW: 64,
    boxH: 50,
    originX: 31,
    originY: 42,
    speed: 24,
    detail: 'buttercup behind its ear',
    portraitAlt: 'A plump hyrax with a small yellow flower by its ear, sitting on a green hill',
    coats: [
      { name: 'sandstone', coat: '#a98967', shade: '#85694b', patch: '#d5bfa0', accent: '#f3c63d' },
      { name: 'clay', coat: '#927256', shade: '#6f553e', patch: '#c8ae8d', accent: '#f3c63d' },
      { name: 'pebble', coat: '#8b8072', shade: '#6a6054', patch: '#c4b8a6', accent: '#f3c63d' },
    ],
  },
  tortoise: {
    kind: 'tortoise',
    name: 'Tortoise',
    height: 17,
    length: 26,
    half: 13,
    nose: 17,
    boxW: 58,
    boxH: 42,
    originX: 29,
    originY: 34,
    speed: 8,
    detail: 'red ladybird on its shell',
    portraitAlt: 'A slow tortoise with a tiny red ladybird on its shell, on a green hill',
    coats: [
      { name: 'olive', coat: '#8b9558', shade: '#67703e', patch: '#7c5d3b', accent: '#d63b2f' },
      { name: 'moss', coat: '#758b57', shade: '#53673c', patch: '#654c32', accent: '#d63b2f' },
      { name: 'ochre', coat: '#9b8d55', shade: '#766a3c', patch: '#8a6235', accent: '#d63b2f' },
    ],
  },
  bird: {
    kind: 'bird',
    name: 'Bird',
    height: 17,
    length: 22,
    half: 10,
    nose: 14,
    boxW: 56,
    boxH: 46,
    originX: 28,
    originY: 36,
    speed: 30,
    detail: 'acorn cap',
    portraitAlt: 'A small bird wearing an acorn cap, perched on a green hill',
    coats: [
      { name: 'robin', coat: '#7e6553', shade: '#5e493b', patch: '#d9693b', accent: '#8e5a32' },
      { name: 'bluebird', coat: '#5683ab', shade: '#3c6285', patch: '#f0dfbe', accent: '#8e5a32' },
      { name: 'finch', coat: '#d6a844', shade: '#af842c', patch: '#f6ebd0', accent: '#8e5a32' },
      { name: 'wren', coat: '#9d7554', shade: '#78573c', patch: '#e5d2b3', accent: '#8e5a32' },
    ],
  },
  snake: {
    kind: 'snake',
    name: 'Snake',
    height: 9,
    length: 58,
    half: 26,
    nose: 31,
    boxW: 138,
    boxH: 138,
    originX: 69,
    originY: 69,
    speed: 28,
    detail: 'tiny bow tie',
    portraitAlt: 'A long grass snake with a tiny bow tie, on a green hill',
    coats: [
      { name: 'meadow', coat: '#6c9652', shade: '#4d7038', patch: '#c8d67e', accent: '#c93a32' },
      { name: 'amber', coat: '#c48947', shade: '#99662f', patch: '#ecd09b', accent: '#2f6ea8' },
      { name: 'sage', coat: '#7d9b84', shade: '#597560', patch: '#cfe0c5', accent: '#c93a32' },
    ],
  },
};

export function speciesOf(kind: PetKind): SpeciesSpec {
  return SPECIES[kind];
}

export function coatOf(kind: PetKind, coatIndex: number): CoatPalette {
  const list = SPECIES[kind].coats;
  const i = Math.abs(Math.floor(coatIndex)) % list.length;
  return list[i];
}
