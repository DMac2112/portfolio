// One block id, many kinds. The kind lives in meta bits 4-7 (meta >> 4); bits 0-3 keep the shape's meaning.
// Order is saved in worlds and items: only ever append.
export const COLOURS = ['white','light_grey','grey','black','brown','red','orange','yellow','lime','green',
  'cyan','sky','blue','purple','magenta','pink'] as const
export const COLOUR_NAMES = ['White','Light grey','Grey','Black','Brown','Red','Orange','Yellow','Lime','Green',
  'Cyan','Sky','Blue','Purple','Magenta','Pink'] as const
export const NEW_WOOL = ['light_grey','grey','brown','lime','cyan','sky','magenta','pink'] as const
export const PICTURES = ['sunset_hill','ship','fruit_bowl','night_sky','goat','mountain','flower','rain_window'] as const
export const PICTURE_NAMES = ['Sunset hill picture','Ship picture','Fruit bowl picture','Night sky picture',
  'Goat picture','Mountain picture','Flower picture','Rainy window picture'] as const

export interface Family {
  /** Block key. */
  key: string
  /** Tile name per kind. */
  tiles: readonly string[]
  /** Block name per kind. */
  names: readonly string[]
  /** First item id; kind k is item `first + k`. */
  first: number
  /** Item key per kind. */
  items: readonly string[]
}
/** Saved item ids from 335, append only. Later steps add their rows at the end. */
export const FAMILIES: readonly Family[] = [
  { key: 'coloured_glass', first: 335, tiles: COLOURS.map(c => c + '_glass'),
    names: COLOUR_NAMES.map(n => n + ' glass'), items: COLOURS.map(c => c + '_glass') },
  // Block 101. The 8 colours the old wool blocks lack; the old 8 keep their own block ids.
  { key: 'wool', first: 367, tiles: NEW_WOOL.map(c => c + '_wool'),
    names: NEW_WOOL.map(c => COLOUR_NAMES[COLOURS.indexOf(c)] + ' wool'), items: NEW_WOOL.map(c => c + '_wool') },
  // Block 102: panes of coloured glass (items 375-390). Block 103: carpets in the wool tile of the colour (391-406).
  { key: 'coloured_pane', first: 375, tiles: COLOURS.map(c => c + '_glass'),
    names: COLOUR_NAMES.map(n => n + ' glass pane'), items: COLOURS.map(c => c + '_glass_pane') },
  { key: 'carpet', first: 391, tiles: COLOURS.map(c => c + '_wool'),
    names: COLOUR_NAMES.map(n => n + ' carpet'), items: COLOURS.map(c => c + '_carpet') },
  // Block 104: wall pictures (items 407-414), one tile per picture.
  { key: 'wall_picture', first: 407, tiles: PICTURES.map(p => 'picture_' + p),
    names: PICTURE_NAMES, items: PICTURES.map(p => p + '_picture') },
  // Block 110 buttons, 111 pressure plates (items 443-446): kind 0 stone, 1 wood.
  { key: 'button', first: 443, tiles: ['stone', 'oak_planks'], names: ['Stone button', 'Wooden button'], items: ['stone_button', 'wood_button'] },
  { key: 'pressure_plate', first: 445, tiles: ['stone', 'oak_planks'], names: ['Stone pressure plate', 'Wooden pressure plate'],
    items: ['stone_plate', 'wood_plate'] },
]
/** Kind of a block's meta. Any byte is a valid kind; a kind past the family's list draws as kind 0. */
export const kind = (meta: number) => (meta >> 4) & 15
export const kindMeta = (k: number, low = 0) => (low & 15) | ((k & 15) << 4)
/** Crop kinds of block 105, meta bits 4-7; growth 0-7 sits in bits 0-2. Append only. */
export const CROPS = ['carrots','potatoes','beetroots','pumpkin','melon'] as const
