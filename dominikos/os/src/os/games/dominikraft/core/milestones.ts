import type { CreatureView } from '../creatures/types'
import { I, ITEMS, type Stack } from './items'
import type { Body } from './physics'

export interface Milestone {
  id: string
  name: string
  line: string
  icon: string
}

export interface MilestoneState {
  done: string[]
  sawNight?: boolean
}

export const MILESTONES: readonly Milestone[] = [
  { id: 'first_log', name: 'Timber!', line: 'Chop your first log.', icon: 'oak_log' },
  { id: 'first_table', name: 'Bench Work', line: 'Craft a crafting table.', icon: 'crafting_table' },
  { id: 'first_pickaxe', name: 'Strike the Earth', line: 'Make your first pickaxe.', icon: 'wood_pickaxe' },
  { id: 'stone_age', name: 'Cobble Quarry', line: 'Mine stone for cobblestone.', icon: 'cobblestone' },
  { id: 'furnace', name: 'Warm Hearth', line: 'Build a furnace.', icon: 'furnace' },
  { id: 'iron_ingot', name: 'Heavy Metal', line: 'Smelt an iron ingot.', icon: 'iron_ingot' },
  { id: 'iron_armour', name: 'Suited Up', line: 'Wear a piece of iron armour.', icon: 'iron_chestplate' },
  { id: 'first_night', name: 'Made It Till Dawn', line: 'Survive your first night.', icon: 'torch' },
  { id: 'sleep', name: 'Sweet Dreams', line: 'Sleep through a night in a bed.', icon: 'bed' },
  { id: 'bread', name: 'Fresh Loaf', line: 'Bake a loaf of bread.', icon: 'bread' },
  { id: 'milk', name: 'Morning Pour', line: 'Milk a cow or a goat.', icon: 'milk_bucket' },
  { id: 'shears', name: 'Warm Fleece', line: 'Shear wool from a sheep.', icon: 'shears' },
  { id: 'tame_dog', name: 'Loyal Friend', line: 'Tame a dog with a bone.', icon: 'bone' },
  { id: 'capy_duo', name: 'Mandarin Club', line: 'Stand near two capybaras at once.', icon: 'melon' },
  { id: 'ladder_ride', name: 'Long Way Down', line: 'Climb down 20 blocks on a ladder.', icon: 'ladder' },
  { id: 'diamond', name: 'Deep Sparkle', line: 'Find your first diamond.', icon: 'diamond' },
  { id: 'diamond_tool', name: 'Sharpest Edge', line: 'Craft a diamond tool or sword.', icon: 'diamond_pickaxe' },
  { id: 'long_shot', name: 'Bullseye', line: 'Hit a creature with an arrow from 20 blocks.', icon: 'bow' },
  { id: 'fizzler_dodge', name: 'Close Call', line: 'Let a fizzler blow up without hurting you.', icon: 'gunpowder' },
  { id: 'obsidian', name: 'Volcanic Glass', line: 'Mine a block of obsidian.', icon: 'obsidian' },
  { id: 'first_level', name: 'First Level', line: 'Reach experience level 1.', icon: 'lamp' },
  { id: 'level_10', name: 'Seasoned', line: 'Reach experience level 10.', icon: 'golden_apple' },
  { id: 'dungeon_chest', name: 'Dungeon Raider', line: 'Open a chest inside a dungeon.', icon: 'mossy_cobblestone' },
  { id: 'meet_villager', name: 'Hello Neighbour', line: 'Meet a villager.', icon: 'oak_door' },
  { id: 'first_swap', name: 'Fair Deal', line: 'Make your first swap with a villager.', icon: 'gold_ingot' },
  { id: 'root_cellar', name: 'Root Cellar', line: 'Harvest a ripe carrot, potato or beetroot.', icon: 'carrot' },
  { id: 'bite', name: 'Bite on the Line', line: 'Catch a fish.', icon: 'silverfin' },
  { id: 'seven_slices', name: 'Seven Slices', line: 'Eat a slice of cake.', icon: 'cake' },
  { id: 'soft_landing', name: 'Soft Landing', line: 'Land on hay after a long fall.', icon: 'hay' },
  { id: 'sail', name: 'Smooth Sailing', line: 'Sail a boat across the water.', icon: 'oak_boat' },
  { id: 'tame_horse', name: 'Horse Sense', line: 'Win the trust of a wild horse.', icon: 'saddle' },
  { id: 'long_ride', name: 'Long Ride', line: 'Ride a saddled horse 100 blocks.', icon: 'saddle' },
  { id: 'make_map', name: 'Cartographer', line: 'Make a map.', icon: 'map' },
] as const

const VALID = new Set(MILESTONES.map((m) => m.id))
const LOGS = new Set([I.oak_log, I.birch_log, I.spruce_log])
const PICKAXES = new Set([I.wood_pickaxe, I.stone_pickaxe, I.iron_pickaxe, I.gold_pickaxe, I.diamond_pickaxe])
const DIAMOND_GEAR = new Set([I.diamond_sword, I.diamond_pickaxe, I.diamond_axe, I.diamond_shovel, I.diamond_hoe])

export class MilestoneTracker {
  private readonly done = new Set<string>()
  private sawNight = false
  private ladderTop = NaN
  private ticks = 0
  private rideAt: [number, number] | undefined
  private sailed = 0
  private ridden = 0
  private cachedList: string[] = []

  constructor(saved: MilestoneState | undefined, private readonly onUnlock: (id: string) => void) {
    if (saved?.done) {
      for (const id of saved.done) if (VALID.has(id)) this.done.add(id)
    }
    this.sawNight = Boolean(saved?.sawNight)
    this.cachedList = [...this.done]
  }

  has(id: string): boolean {
    return this.done.has(id)
  }

  list(): string[] {
    return this.cachedList
  }

  save(): MilestoneState {
    return { done: [...this.done], sawNight: this.sawNight }
  }

  unlock(id: string): boolean {
    if (!VALID.has(id) || this.done.has(id)) return false
    this.done.add(id)
    this.cachedList = [...this.done]
    this.onUnlock(id)
    return true
  }

  checkBag(pack: Stack[], armour: Stack[]): void {
    for (let i = 0; i < pack.length; i++) {
      const id = pack[i].id
      if (!id) continue
      if (LOGS.has(id)) this.unlock('first_log')
      else if (id === I.crafting_table) this.unlock('first_table')
      else if (id === I.cobblestone) this.unlock('stone_age')
      else if (id === I.furnace) this.unlock('furnace')
      else if (id === I.iron_ingot) this.unlock('iron_ingot')
      else if (id === I.bread) this.unlock('bread')
      else if (id === I.milk_bucket) this.unlock('milk')
      else if (id === I.diamond) this.unlock('diamond')
      else if (id === I.obsidian) this.unlock('obsidian')
      else if (id === I.map) this.unlock('make_map')
      if (PICKAXES.has(id)) this.unlock('first_pickaxe')
      if (DIAMOND_GEAR.has(id)) this.unlock('diamond_tool')
    }
    for (let i = 0; i < armour.length; i++) {
      const id = armour[i].id
      if (id && ITEMS[id]?.key.startsWith('iron_')) this.unlock('iron_armour')
    }
  }

  checkTick(day: number, player: Body, pack: Stack[], armour: Stack[], creatures?: CreatureView[]): void {
    this.ticks++

    // First night survived (without sleeping or dying: saw deep night, reached morning)
    if (!this.done.has('first_night')) {
      if (day >= 0.58) this.sawNight = true
      else if (this.sawNight && day < 0.25) {
        this.sawNight = false
        this.unlock('first_night')
      }
    }

    // 20-block continuous descent on a ladder
    if (!this.done.has('ladder_ride')) {
      if (player.ladder) {
        if (Number.isNaN(this.ladderTop) || player.y > this.ladderTop) this.ladderTop = player.y
        else if (this.ladderTop - player.y >= 20) this.unlock('ladder_ride')
      } else {
        this.ladderTop = NaN
      }
    }

    // Periodic bag and creature proximity checks (every 10 ticks = 2 Hz)
    if (this.ticks % 10 === 0) {
      this.checkBag(pack, armour)
      if (creatures?.length) {
        let capys = 0
        for (let i = 0; i < creatures.length; i++) {
          const c = creatures[i]
          if (c.kind === 'dog' && c.tame) this.unlock('tame_dog')
          if (c.kind === 'villager') {
            if (Math.hypot(c.x - player.x, c.y - player.y, c.z - player.z) <= 6) this.unlock('meet_villager')
          }
          if (c.kind === 'capybara') {
            const d = Math.hypot(c.x - player.x, c.y - player.y, c.z - player.z)
            if (d <= 6) capys++
          }
        }
        if (capys >= 2) this.unlock('capy_duo')
      }
    }
  }

  /** Once a tick with the rider's mount (or nothing): boats count the distance sailed, saddled horses the distance ridden. */
  onRide(ride: { kind: string; horse?: { saddle: boolean } } | undefined, x: number, z: number): void {
    const was = this.rideAt
    if (!ride) { this.rideAt = undefined; return }
    this.rideAt = [x, z]
    if (!was) return
    const d = Math.hypot(x - was[0], z - was[1])
    if (d > 4) return
    if (ride.kind === 'boat') { this.sailed += d; if (this.sailed >= 10) this.unlock('sail') }
    else if (ride.horse?.saddle) { this.ridden += d; if (this.ridden >= 100) this.unlock('long_ride') }
  }
  onSleep(): void { this.unlock('sleep') }
  onShear(): void { this.unlock('shears') }
  onMilk(): void { this.unlock('milk') }
  onTame(kind: string): void { if (kind === 'dog') this.unlock('tame_dog'); else if (kind === 'horse') this.unlock('tame_horse') }
  onBowHit(distance: number): void { if (distance >= 20) this.unlock('long_shot') }
  onFizzlerBlast(hurtPlayer: boolean, distance: number): void {
    if (!hurtPlayer && distance <= 12) this.unlock('fizzler_dodge')
  }
  onLevel(level: number): void {
    if (level >= 1) this.unlock('first_level')
    if (level >= 10) this.unlock('level_10')
  }
  onDungeonChest(): void { this.unlock('dungeon_chest') }
  onMeetVillager(): void { this.unlock('meet_villager') }
  onSwap(): void { this.unlock('first_swap') }
  onHarvest(): void { this.unlock('root_cellar') }
  onCatch(): void { this.unlock('bite') }
  onCake(): void { this.unlock('seven_slices') }
  onHay(fall: number): void { if (fall > 3) this.unlock('soft_landing') }
  onDeath(): void {
    this.sawNight = false
    this.ladderTop = NaN
  }
}
