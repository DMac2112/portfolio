import { CROPS, FAMILIES, kind } from './families'
export { kind, kindMeta } from './families'
export type Shape = 'cube' | 'cross' | 'liquid' | 'torch' | 'slab' | 'stairs' | 'door' |
  'ladder' | 'trapdoor' | 'farmland' | 'bed' | 'layer' | 'fence' | 'gate' | 'pane' | 'lantern' | 'pot' | 'carpet' | 'picture' | 'cake' |
  'dust' | 'lever' | 'button' | 'plate' | 'repeater' | 'piston' | 'head' | 'rail' | 'desk' | 'anvil'
export type Tint = 'none' | 'grass' | 'leaves' | 'water'
export type Tool = 'hand' | 'pickaxe' | 'axe' | 'shovel' | 'hoe' | 'shears'
export type Sound = 'stone' | 'wood' | 'grass' | 'gravel' | 'sand' | 'glass' | 'cloth' | 'snow' | 'liquid'
export interface Block {
  id: number
  key: string
  name: string
  /** -X,+X,-Y,+Y,-Z,+Z. Meta facing 0,1,2,3 = north,east,south,west. */
  tiles: Uint8Array
  shape: Shape
  solid: boolean
  opaque: boolean
  emission: number
  absorption: number
  hardness: number
  tool: Tool
  minLevel: number // hand 0, wood/gold 1, stone 2, iron 3, diamond 4
  drop: string | null
  sound: Sound
  tint: Tint
}

export const TILES: string[] = []
export const TILE: Record<string, number> = Object.create(null)
export const BLOCKS: Block[] = []
export const B: Record<string, number> = Object.create(null)
function tile(key: string) {
  return TILE[key] ??= TILES.push(key) - 1
}
type Options = Partial<Omit<Block, 'id' | 'name' | 'key' | 'tiles'>>
function define(key: string, hardness: number, sound: Sound, tool: Tool, opts: Options = {},
                side = key, top = side, bottom = top, front = side) {
  const shape = opts.shape ?? 'cube'
  const opaque = opts.opaque ?? shape === 'cube'
  const id = B[key] = BLOCKS.length
  const name = key.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())
  const tiles = Uint8Array.of(tile(side), tile(side), tile(bottom), tile(top), tile(front), tile(side))
  BLOCKS.push({ id, key, name, hardness, sound, tool, tiles, shape, opaque, solid: true,
    absorption: opaque ? 15 : 0, emission: 0, minLevel: 0, drop: key, tint: 'none', ...opts })
}
function rock(key: string, hardness = 2, minLevel = 1, drop: string | null = key) {
  define(key, hardness, 'stone', 'pickaxe', { minLevel, drop })
}
function plant(key: string, drop: string | null = key, tint: Tint = 'none', side = key) {
  define(key, 0, 'grass', 'hand', { shape: 'cross', solid: false, drop, tint }, side)
}

define('air', 0, 'grass', 'hand', { solid: false, opaque: false, drop: null }, 'stone')
rock('stone', 1.5, 1, 'cobblestone')
rock('cobblestone')
rock('mossy_cobblestone')
define('dirt', .5, 'gravel', 'shovel')
define('grass', .6, 'grass', 'shovel', { drop: 'dirt', tint: 'grass' }, 'grass_side','grass_top','dirt')
tile('grass_side_overlay')
tile('snowy_grass_side')
define('sand', .5, 'sand', 'shovel')
define('sandstone', .8, 'stone', 'pickaxe', { minLevel: 1 }, 'sandstone_side','sandstone_top','sandstone_bottom')
define('gravel', .6, 'gravel', 'shovel')
define('clay', .6, 'gravel', 'shovel')
rock('bedrock', -1, 0, null)
rock('obsidian', 50, 4)
rock('coal_ore', 3, 1, 'coal')
rock('iron_ore', 3, 2)
rock('gold_ore', 3, 3)
rock('diamond_ore', 3, 3, 'diamond')
export const WOODS = ['oak','birch','spruce'] as const
for (const wood of WOODS) {
  const log = wood + '_log'
  define(log, 2, 'wood','axe', {}, log + '_side', log + '_top')
  define(wood + '_leaves', .2, 'grass','shears', {
    opaque: false, absorption: 1, tint: 'leaves', drop: wood + '_sapling',
  })
  define(wood + '_planks', 2, 'wood','axe')
  plant(wood + '_sapling')
}
define('glass', .3, 'glass','hand', { opaque: false, drop: null })
for (const dye of ['white','red','orange','yellow','green','blue','purple','black'])
  define(dye + '_wool', .8, 'cloth','shears')
rock('bricks')
rock('stone_bricks', 1.5)
define('bookshelf', 1.5, 'wood','axe', {}, 'bookshelf','oak_planks')
for (const k of ['crafting_table','furnace','chest']) {
  const kiln = k === 'furnace'
  define(k, kiln ? 3.5 : 2.5, kiln ? 'stone' : 'wood', kiln ? 'pickaxe' : 'axe',
    { minLevel: +kiln }, k+'_side', k+'_top', kiln ? 'furnace_top' : 'oak_planks', k+'_front')
}
tile('furnace_front_lit')
define('torch', 0, 'wood','hand', { shape: 'torch', solid: false, emission: 14 })
define('ladder', .4, 'wood','axe', { shape: 'ladder', solid: false })
define('oak_door', 3, 'wood','axe', { shape: 'door' }, 'oak_door_lower')
tile('oak_door_upper')
for (const k of ['oak','cobblestone','stone']) {
  const oak = k === 'oak'
  for (const shape of ['slab','stairs'] as const)
    define(k+'_'+shape, 2, oak ? 'wood' : 'stone', oak ? 'axe' : 'pickaxe',
      { shape, minLevel: +!oak }, oak ? 'oak_planks' : k)
}
plant('tall_grass','seeds','grass')
plant('fern','seeds','grass')
for (const k of ['dandelion','poppy','cornflower','red_mushroom','brown_mushroom']) plant(k)
define('cactus', .4, 'grass','hand', {}, 'cactus_side','cactus_top')
plant('sugar_cane')
define('pumpkin', 1, 'wood','axe', {}, 'pumpkin_side','pumpkin_top','pumpkin_top','pumpkin_face')
tile('pumpkin_face_lit')
define('melon', 1, 'wood','axe', {}, 'melon_side','melon_top')
define('farmland', .6, 'gravel','shovel', { shape: 'farmland', drop: 'dirt' }, 'dirt','farmland_dry','dirt')
tile('farmland_wet')
plant('wheat','wheat','none','wheat_0')
for (let i=1;i<8;i++) tile('wheat_'+i)
define('snow', .1, 'snow','shovel', { shape: 'layer', absorption: 1 })
define('ice', .5, 'glass','pickaxe', { opaque: false, absorption: 2, drop: null })
define('tnt', 0, 'grass','hand', {}, 'tnt_side','tnt_top','tnt_bottom')
define('lamp', .3, 'glass','hand', { emission: 15 })
define('bed', .2, 'cloth','axe', { shape: 'bed' }, 'bed_foot_side','bed_foot_top')
tile('bed_head_top')
tile('bed_head_side')
for (const k of ['water','lava']) {
  define(k, 100, 'liquid','hand', { shape: 'liquid', solid: false, drop: null,
    absorption: k === 'water' ? 2 : 15, emission: k === 'lava' ? 15 : 0,
    tint: k === 'water' ? 'water' : 'none' }, k+'_still_0')
  for (let i=1;i<4;i++) tile(k+'_still_'+i)
  if (k === 'water') for (let i=0;i<4;i++) tile('water_flow_'+i)
}

for (let i=0;i<10;i++) tile('break_'+i)
// Append new variants so existing worlds keep their block IDs.
define('lit_pumpkin', 1, 'wood','axe', { emission: 15 }, 'pumpkin_side','pumpkin_top','pumpkin_top','pumpkin_face_lit')
define('packed_snow', .2, 'snow','shovel', {}, 'snow')
define('cage', 5, 'stone','pickaxe', { minLevel: 1, opaque: false, drop: null, absorption: 0 })
// Step 1 of the building set. Ids are saved bytes: only ever append.
for (const wood of ['birch','spruce'])
  for (const shape of ['slab','stairs'] as const)
    define(wood+'_'+shape, 2, 'wood','axe', { shape }, wood+'_planks')
for (const [k,side,top,bottom] of [['stone_brick','stone_bricks'],['brick','bricks'],
    ['sandstone','sandstone_side','sandstone_top','sandstone_bottom']] as const)
  for (const shape of ['slab','stairs'] as const)
    define(k+'_'+shape, 2, 'stone','pickaxe', { shape, minLevel: 1 }, side, top, bottom)
for (const wood of ['birch','spruce']) {
  define(wood+'_door', 3, 'wood','axe', { shape: 'door' }, wood+'_door_lower')
  tile(wood+'_door_upper')
}
for (const wood of WOODS)
  define(wood+'_trapdoor', 3, 'wood','axe', { shape: 'trapdoor' }, wood+'_trapdoor')
// Step 2: fences and gates take the tile of their planks. Meta bits 0-3: joined sides (fence),
// facing and open (gate, bit 3).
for (const wood of WOODS)
  define(wood+'_fence', 2, 'wood','axe', { shape: 'fence', opaque: false, absorption: 0 }, wood+'_planks')
for (const wood of WOODS)
  define(wood+'_fence_gate', 2, 'wood','axe', { shape: 'gate', opaque: false, absorption: 0 }, wood+'_planks')
// Step 3: thin panes. Meta bits 0-3: joined sides, like fences.
define('glass_pane', .3, 'glass','hand', { shape: 'pane', opaque: false, drop: null }, 'glass')
define('iron_bars', 5, 'stone','pickaxe', { shape: 'pane', opaque: false, minLevel: 1 }, 'iron_bars')
// Step 4. Lantern meta bit 0: hanging. Pot meta: 0 empty, else 1 + index in POT_PLANTS.
define('lantern', 3.5, 'stone','pickaxe', { shape: 'lantern', opaque: false, absorption: 0, emission: 15, minLevel: 1 }, 'lantern_side','lantern_top')
define('flower_pot', 0, 'stone','hand', { shape: 'pot', opaque: false, absorption: 0 }, 'flower_pot_side','flower_pot_top')
/** Block (and item) id of each plant a pot can hold. Saved as meta: append only. */
export const POT_PLANTS = ['dandelion','poppy','cornflower','red_mushroom','brown_mushroom','fern',
  'oak_sapling','birch_sapling','spruce_sapling','cactus'].map(k => B[k])

// Step 1b: families. One block id per shape, the kind in meta bits 4-7 (see families.ts).
define('coloured_glass', .3, 'glass','hand', { opaque: false, drop: null }, FAMILIES[0].tiles[0])
define('wool', .8, 'cloth','shears', {}, FAMILIES[1].tiles[0])
define('coloured_pane', .3, 'glass','hand', { shape: 'pane', opaque: false, drop: null }, FAMILIES[2].tiles[0])
// A carpet is a 1/16 mat: solid to walk on, light passes, drops its kind.
define('carpet', .1, 'cloth','hand', { shape: 'carpet', opaque: false, absorption: 0 }, FAMILIES[3].tiles[0])
// A picture hangs flat on a wall face: meta bits 0-1 facing (as a ladder), bits 4-7 kind. Walk-through.
define('wall_picture', .5, 'wood','hand', { shape: 'picture', solid: false, opaque: false, absorption: 0 }, FAMILIES[4].tiles[0])
for (const f of FAMILIES) for (const t of f.tiles) tile(t)
// Piece 2: the field and the kitchen. Block 105 crops (see CROPS), 106 hay, 107 cake (meta: slices eaten).
define('crops', 0, 'grass','hand', { shape: 'cross', solid: false, drop: null }, 'carrots_0')
for (const c of CROPS.slice(0, 3)) for (let i = 0; i < 4; i++) tile(c + '_' + i)
for (let i = 0; i < 4; i++) tile('stem_' + i)
for (const c of CROPS.slice(3)) tile(c + '_stem_ripe')
define('hay', .5, 'grass','hoe', {}, 'hay_side','hay_top')
define('cake', .5, 'cloth','hand', { shape: 'cake', opaque: false, absorption: 0, drop: null }, 'cake_side','cake_top','cake_bottom')
tile('cake_inner')
// Piece 4: signals and things that move, blocks 108-122. Meta layouts are in core/signal.ts.
define('spark_dust', 0, 'stone','hand', { shape: 'dust', solid: false, opaque: false, absorption: 0 }, 'spark_dust')
tile('spark_dust_on')
define('lever', .5, 'wood','hand', { shape: 'lever', solid: false, opaque: false, absorption: 0 }, 'lever', 'cobblestone')
define('button', .5, 'stone','hand', { shape: 'button', solid: false, opaque: false, absorption: 0 }, FAMILIES[5].tiles[0])
define('pressure_plate', .5, 'stone','pickaxe', { shape: 'plate', solid: false, opaque: false, absorption: 0 }, FAMILIES[6].tiles[0])
define('spark_torch', 0, 'wood','hand', { shape: 'torch', solid: false, emission: 7 }, 'spark_torch')
tile('spark_torch_off')
define('spark_block', 5, 'stone','pickaxe', { minLevel: 1 }, 'spark_block')
define('repeater', 0, 'stone','hand', { shape: 'repeater', opaque: false, absorption: 0 }, 'smooth_stone', 'repeater')
tile('repeater_on')
define('spark_lamp', .3, 'glass','hand', {}, 'spark_lamp')
tile('spark_lamp_lit')
define('iron_door', 5, 'stone','pickaxe', { shape: 'door', minLevel: 1 }, 'iron_door_lower')
tile('iron_door_upper')
define('iron_trapdoor', 5, 'stone','pickaxe', { shape: 'trapdoor', minLevel: 1 }, 'iron_trapdoor')
define('note_block', .8, 'wood','axe', {}, 'note_block')
// Piston side, back, then front: the front is the face it pushes from.
define('piston', 1.5, 'stone','pickaxe', { shape: 'piston' }, 'piston_side', 'piston_side', 'piston_bottom', 'piston_top')
define('sticky_piston', 1.5, 'stone','pickaxe', { shape: 'piston' }, 'piston_side', 'piston_side', 'piston_bottom', 'piston_top_sticky')
tile('piston_inner')
define('piston_head', 1.5, 'stone','pickaxe', { shape: 'head', opaque: false, absorption: 0, drop: null }, 'piston_side', 'piston_side', 'piston_top', 'piston_top')
define('dispenser', 3.5, 'stone','pickaxe', { minLevel: 1 }, 'furnace_side', 'furnace_top', 'furnace_top', 'dispenser_front')
tile('dispenser_front_vertical')
// Rails, blocks 123-125. Meta layouts are in core/rails.ts.
for (const k of ['rail', 'driving_rail', 'feeling_rail']) define(k, .7, 'stone','pickaxe', { shape: 'rail', solid: false })
for (const t of ['rail_curved','driving_rail_on','feeling_rail_on']) tile(t)
// Piece 5: the learning table, block 126. A low desk with an open book on it; meta means nothing.
define('learning_table', 3, 'wood','pickaxe', { shape: 'desk', opaque: false, absorption: 0 }, 'learning_table_side','learning_table_top','oak_planks')
tile('learning_book_top')
tile('learning_book_side')
// Piece 5: the anvil, block 127. Meta: damage stage 0..2; anything else reads as 0.
define('anvil', 5, 'stone','pickaxe', { shape: 'anvil', opaque: false, minLevel: 1 }, 'anvil')

tile('anvil_top')
tile('anvil_chip')
tile('anvil_crack')
export const repeaters=Array.from({length:32},(_,i)=>tile(i===0?'repeater':i===16?'repeater_on':'repeater_'+i))

/** 1 for a family block id. Kind k of family id has its tile at FAMILY_TILE[id*16+k] (kinds past the list: kind 0). */
export const FAMILY = new Uint8Array(BLOCKS.length)
export const FAMILY_TILE = new Uint8Array(BLOCKS.length * 16)
export const FAMILY_NAMES: (readonly string[] | undefined)[] = []
for (const f of FAMILIES) {
  const id = B[f.key]
  FAMILY[id] = 1
  for (let k = 0; k < 16; k++) FAMILY_TILE[id * 16 + k] = TILE[f.tiles[k] ?? f.tiles[0]]
  FAMILY_NAMES[id] = f.names
  BLOCKS[id].name = f.names[0]
}
/** Tile of a crop by its whole meta byte. Unknown kinds draw as carrots. */
export const CROP_TILE = Uint8Array.from({ length: 256 }, (_, m) => {
  const k = kind(m) < CROPS.length ? kind(m) : 0, g = m & 7
  return k < 3 ? TILE[CROPS[k] + '_' + [0,0,1,1,2,2,2,3][g]] : g === 7 ? TILE[CROPS[k] + '_stem_ripe'] : TILE['stem_' + Math.min(3, g >> 1)]
})
/** A value these blocks cannot have becomes the plain one: a strange byte never keeps an area from opening. */
export function farmMeta(id:number,m:number) {
  if (id===B.crops) return kind(m)<CROPS.length ? m&~8 : 0
  if (id===B.cake) return m<=6 ? m : 0
  if (id===B.learning_table) return 0
  if (id===B.anvil) return m<3 ? m : 0
  return id===B.hay ? 0 : m
}

/** Name of a block with this meta (the kind's name for a family block). */
export const blockName = (id: number, meta = 0) => FAMILY_NAMES[id]?.[kind(meta)] ?? FAMILY_NAMES[id]?.[0] ?? BLOCKS[id]?.name ?? ''

export const OPAQUE = Uint8Array.from(BLOCKS, b => +b.opaque)
export const SOLID = Uint8Array.from(BLOCKS, b => +b.solid)
export const ABSORB = Uint8Array.from(BLOCKS, b => b.absorption)
export const EMIT = Uint8Array.from(BLOCKS, b => b.emission)
/** Blocks whose walking box rises past their cell (fence, closed gate): 1.5 blocks. */
export const TALL = Uint8Array.from(BLOCKS, b => +(b.shape==='fence' || b.shape==='gate'))
export const FACING = [4,1,5,0]
export function emission(id: number, meta: number) {
  if (id === B.spark_lamp) return meta & 1 ? 15 : 0
  if (id === B.spark_torch) return meta & 8 ? 0 : 7
  return meta & 4 && (id === B.furnace || id === B.pumpkin) ? 13 : EMIT[id]
}

// Bit 2: lit / bed head / upper door / upside-down stairs or slab. Door bit 3: open.
export const isDoor = (id: number) => BLOCKS[id]?.shape === 'door'
export function faceTile(id: number, meta: number, f: number, snowy = false) {
  if (FAMILY[id]) return FAMILY_TILE[id * 16 + ((meta >> 4) & 15)]
  const t = BLOCKS[id].tiles
  if (id === B.grass && (f >> 1) !== 1 && snowy) return TILE.snowy_grass_side
  if (id === B.spark_lamp) return meta & 1 ? TILE.spark_lamp_lit : t[0]
  if (id === B.spark_torch) return meta & 8 ? TILE.spark_torch_off : t[0]
  if (id === B.anvil && f === 3) return TILE.anvil_top + farmMeta(id,meta)
  if (id === B.repeater) return f === 3 ? repeaters[meta&31] : t[0]
  if (id === B.piston || id === B.sticky_piston) {
    if (f === (meta & 7)) return meta & 8 ? TILE.piston_inner : t[4]
    return f === ((meta & 7) ^ 1) ? TILE.piston_bottom : TILE.piston_side
  }
  if (id === B.piston_head) return f === (meta & 7) ? (meta & 8 ? TILE.piston_top_sticky : TILE.piston_top) : TILE.piston_side
  if (id === B.dispenser) return f === (meta & 7) ? ((meta & 7) >> 1 === 1 ? TILE.dispenser_front_vertical : t[4]) : f >> 1 === 1 ? TILE.furnace_top : TILE.furnace_side
  if (id === B.rail) return (meta & 15) > 5 && (meta & 15) < 10 ? TILE.rail_curved : t[0]
  if (id === B.driving_rail || id === B.feeling_rail) return meta & 8 ? TILE[BLOCKS[id].key + '_on'] : t[0]
  if (id === B.wheat) return TILE.wheat_0 + (meta & 7)
  if (id === B.crops) return CROP_TILE[meta]
  if (meta & 4 && BLOCKS[id].shape === 'door') return TILE[BLOCKS[id].key + '_upper']
  if (id === B.bed && meta & 4) return f === 3 ? TILE.bed_head_top : TILE.bed_head_side
  if (id === B.farmland && f === 3 && meta) return TILE.farmland_wet
  if (id === B.water && (meta || f !== 3)) return TILE.water_flow_0
  if (id === B.oak_log || id === B.birch_log || id === B.spruce_log)
    return (f >> 1) === (meta === 1 ? 0 : meta === 2 ? 2 : 1) ? t[3] : t[0]
  if (t[4] !== t[0] && (f >> 1) !== 1) {
    if (f !== FACING[meta & 3]) return t[0]
    if (meta & 4 && id === B.furnace) return TILE.furnace_front_lit
    if (meta & 4 && id === B.pumpkin) return TILE.pumpkin_face_lit
    return t[4]
  }
  return t[f]
}
