// Creature names and coat lists, apart from the painting code so the worker can use them.

export const CREATURE_NAMES = [
  'player',
  'cow',
  'pig',
  'sheep',
  'chicken',
  'goat',
  'capybara',
  'cat',
  'dog',
  'shambler',
  'bone_archer',
  'cave_spider',
  'fizzler',
  'villager',
  'boat',
  'horse',
  'cart',
  'chest_cart',
] as const

export type CreatureName = (typeof CREATURE_NAMES)[number]

export const COAT_VARIANTS: Partial<Record<CreatureName, readonly string[]>> = {
  // First 8 are the wild coats; the rest only come from dye. Append only (saved by index in Play together).
  sheep: ['white', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'black',
    'light_grey', 'grey', 'brown', 'lime', 'cyan', 'sky', 'magenta', 'pink'],
  cat: ['tabby', 'tuxedo', 'ginger', 'siamese', 'calico'],
  dog: ['wolf', 'golden', 'husky', 'spotted', 'brown'],
  goat: ['white', 'cream', 'grey', 'brown'],
  chicken: ['white', 'brown', 'speckled', 'black'],
  villager: ['farmer', 'smith', 'librarian', 'shepherd'],
  boat: ['oak', 'birch', 'spruce'],
  horse: ['chestnut', 'dapple', 'dun', 'piebald'],
}
