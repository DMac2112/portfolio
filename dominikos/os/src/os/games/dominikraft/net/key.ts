// Dominikraft, the link and the password. Pure functions, no network, no Trystero here.
// The KEY lives in the #fragment of the link, which a browser never sends to any server.

const B64 = /^[A-Za-z0-9_-]{22}$/

const bytes64url = (b: Uint8Array): string => {
  let s = ''
  for (const x of b) s += String.fromCharCode(x)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** 128 random bits as 22 characters of base64url. */
export function newKey(): string {
  return bytes64url(crypto.getRandomValues(new Uint8Array(16)))
}

/** The key from "#join=KEY". Strict: nothing before, nothing after, exactly 22 base64url characters. */
export function keyIn(hash: string): string | undefined {
  if (typeof hash !== 'string' || !hash.startsWith('#join=')) return undefined
  const k = hash.slice(6)
  return B64.test(k) ? k : undefined
}

export function linkFor(key: string): string {
  return location.origin + '/os/play/#join=' + key
}

// Short, plain, friendly English words (1,158 of them, nothing rude alone or in any pair).
export const WORDS: readonly string[] = `
  able acorn actor admit adult agree ahead aim air alarm album alert alive alley allow almond
  alone alpine amber ample amuse anchor angel angle ankle anvil apple apricot april apron arbor
  arch arena arrive arrow artist ash aspen aster atlas atom attic aunt autumn avid award away
  axis azure baby back bacon badge badger bagel bagpipe baker ball balloon bamboo banjo barley
  barn barrel basalt basil basin basket bath beach beacon bean beard beat beaver bee beet beetle
  bell belt bench berry bike birch bird bison blank blanket blaze blend bliss block bloom blossom
  blue board boat bobbin bold bone bonfire bonus book boot border bottle bound bowl brave bread
  breeze brick bridge bright brisk bronze brook broom brown brush bubble bucket buddy build
  bundle bunny buoy burst butter button cabin cable cactus cairn cake calm camel camera camp
  canal candle candy canoe canvas canyon cape captain carafe caramel card cargo carpet carrot
  cart carton castle cat cave cedar chair chalk charm cheer cheery cheese cherry chess chestnut
  chick chime chimney chip chisel cinnamon circle circus citrus city clam classic clay clean
  clear clever cliff clock cloud clover coast cobble cobweb cocoa coffee coin collar comet
  compass cookie copper coral cork corn cosy cottage cotton couch cow crab cradle craft crane
  crayon cream creek crevice cricket crisp crispy crown crumb crystal cube cup curl curry cushion
  cycle daisy dance dandy dapper daring dawn dazzle deer delta denim desert desk dew diamond
  diary dice diner dinghy dino dish dock doll dolly dolphin dome donkey donut door dove dragon
  drawn dream dreamy drift drizzle drum duck dune dusk dust eager eagle early earth easel east
  easy echo echoing eel egg elbow elder elegant elephant elf elm ember emerald empty end energy
  engine envoy epic equal even evening ever exact extra fable face fair fairy faithful falcon
  fall famous fancy farm fast feast feather feline fern ferret ferry fiddle field fig film finch
  fine finger fir fire firefly first fish fizzy flag flagon flame flannel flash flax fleet flint
  float flock flood floor flour flower fluffy flurry flute fly foam fog folk food forest forge
  fork fort fossil fox frame freckle fresh friend frog frost frosty fruit fudge fun fur fuzzy
  gable gadget gala galaxy galley gallop game garden garlic gate gazebo gazelle gear gem genial
  gentle ghost giant gift giggle ginger giraffe glacier glad glass gleaming glen glide glimmer
  globe glossy glove glow goat goblet gold golden golf good goose gopher gourd grace grain
  granite grape grass gravel gravy great green grid grin grizzly grove guest guide guitar gull
  gust habit hail half hall ham hammer hammock hand happy harbor hare harp harvest hat hatch hawk
  hay hazel hazelnut heart hearty heat hedge helm hen herb hero heron hiking hill hinge hive
  hobby hollow holly home honey hood hoop hope horizon horn horse hotel hour house hug humble
  hummus hurry hush hut ice iceberg icing icy idea igloo inch ink inn iris iron island isle ivory
  ivy jade jaguar jam jar jasmine jazz jazzy jelly jersey jet jetty jewel jig jigsaw jingle
  jogger jolly journey jovial joy jubilee judge jug juice jumbo jump june jungle juniper kangaroo
  kayak keen kelp kernel kettle key kiln kind kindly king kiosk kit kitchen kite kitten kiwi
  knack knee knit knob knot koala lab lace ladder lady lagoon lake lamb lamp land lane lantern
  lark laser lasso latch lattice laugh lava lavender lawn leaf legend lemon lemonade lens leopard
  lilac lily lime linden linen lintel lion list little lively lizard llama lobby locket lodge log
  lollipop loom lotus loud lucky lullaby lunar lunch lush lynx lyric magic magnet mallet mango
  mantel mantle maple marble march marmot marsh marvel mask mast match meadow meerkat mellow
  melody melon mermaid mesa metal meteor midnight mighty mild milk mill mimic minnow mint minty
  mirror mist misty mitten mocha model mole monarch mongoose monkey moon mooring moose mosaic
  moss moth motor mound mountain mouse mud mug mule mushroom music mustard nail name nap napkin
  narrow nature navy neat nectar needle nest net new nickel night nimble noble noodle north nose
  note nozzle nugget nutmeg nutty oak oar oasis oat oatmeal ocean ochre octopus olive onion opal
  open orange orbit orchard orchid ostrich otter outdoor oval oven owl ox oxygen oyster pace
  paddle paddock paddy page paint pair pajama palm panda pansy panther paper paprika parade park
  parrot parsley party pasta pasture patch path pavilion paw peace peach pear pearl pebble pecan
  pelican pen penguin penny pepper peppy perky petal pewter piano pickle picnic pie pig pigeon
  pillar pillow pilot pine pink pipe pixel pizza plain plan planet plant plate platypus play
  plinth plucky plum plush pocket poem polar pomelo pond pony pool popcorn poppy porch post pot
  potato pouch prairie pretty pretzel prism prize proud pudding puddle puffin pulley pumpkin
  puppy purple puzzle quail quarry quartz queen quest quick quiet quilt quince quirky quokka
  rabbit raccoon race radio radish raft rafter rail rain rainbow raisin rambler rampart ranch
  rattle raven reed reef relay rhubarb rhyme ribbon rice riddle ridge ring river road robin rock
  rocket roll roof rook room rooster rope rose rosemary rosy round royal ruby rudder rug rush
  rustic rye saddle safe saffron sage sail sailor salad salmon salt sand sandal sapphire sardine
  sassy satchel satin sauce scarf school sconce scone scooter scout sea seagull seal seashell
  seed shade shamrock shape shark sheep shell shimmer shine ship shirt shoe shop shore shuffle
  shuttle shy sigh silk silver sing skate sketch ski sky sled sleep sleepy slice slipper slope
  small smile smoke snack snail snappy snow snug soap sock soda sofa soft solar song sound soup
  south space spark sparrow speed spice spider spinach spiral spire splash sponge spoon spring
  sprinkle spruce spry square squid squirrel stable staff stage stamp star starfish steam steel
  stem step stew stick sticker stirrup stone stool storm story stove straw stream stripe sturdy
  sugar summer sun sunbeam sundae sunlit sunny sunrise sunset surf swallow swan sweet swim swing
  syrup table tadpole tail tall tango tape taste tea teal team teapot tent thatch thimble thistle
  thorn thumb thunder thyme tickle tide tidy tiger tile timber tinsel tiny toast toasty toffee
  tomato tool tooth top topaz torch towel tower town toy tractor trail train tray tree trellis
  trout trowel truck trumpet trusty tulip tumble tuna tunnel turnip turret turtle twig twin twirl
  umbrella umpire uncle under unicorn unity up upbeat upper urban valley vanilla vase velvet
  velvety verdant vessel vest vibrant village vine vinegar violet violin visit vivid voice vortex
  voyage waffle wagon wall wallaby walnut walrus waltz wander warble warm wave wax weasel weave
  web whale wharf wheat wheel whisk whistle white wide wiggle wigwam wild willow winch wind
  windmill window wing winter wire wise wish witty wizard wobble wolf wombat wonder wood wool
  world wren wriggle yacht yam yard yarn year yellow yodel yoga yogurt yoke yonder young zany
  zebra zephyr zero zest zesty zigzag zinc zippy zone zoom zucchini
`.trim().split(/\s+/)

/** A starting password: two random words with a space between. */
export function twoWords(): string {
  const pick = (): string => {
    // rejection sampling, so every word is equally likely
    const limit = Math.floor(0x100000000 / WORDS.length) * WORDS.length
    const a = new Uint32Array(1)
    do crypto.getRandomValues(a); while (a[0] >= limit)
    return WORDS[a[0] % WORDS.length]
  }
  return pick() + ' ' + pick()
}

const te = new TextEncoder()
const hex = (b: ArrayBuffer): string => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')

/** What was typed, made the same on every device: NFKC, lower case, one space between words, no outer spaces. */
export const normalise = (p: string): string => p.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * room: SHA-256 over a fixed word and KEY. It does not depend on the password, so a wrong password
 *       meets the right room and can be told apart from an empty one.
 * link: SHA-256 over another fixed word and KEY. Trystero gets this as its password, so only someone who
 *       holds the link can even connect (and the relays cannot read the offers).
 * password: PBKDF2-SHA-256, 600,000 rounds, over the typed password with KEY as salt. It is never sent:
 *       the two browsers prove to each other over the connection that they know it (see `proof`).
 * KEY itself never leaves the browser.
 */
export async function secrets(key: string, password: string): Promise<{ room: string; link: string; password: string }> {
  const room = hex(await crypto.subtle.digest('SHA-256', te.encode('dominikraft-room ' + key)))
  const link = hex(await crypto.subtle.digest('SHA-256', te.encode('dominikraft-link ' + key)))
  const base = await crypto.subtle.importKey('raw', te.encode(normalise(password)), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode(key), iterations: 600_000 }, base, 256)
  return { room, link, password: bytes64url(new Uint8Array(bits)) }
}

/** HMAC-SHA-256 of `nonce` under the password secret: what a friend sends to show it knows the password. */
export async function proof(password: string, nonce: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(password), nonce as BufferSource))
}
export async function proofOk(password: string, nonce: Uint8Array, given: Uint8Array): Promise<boolean> {
  return crypto.subtle.verify('HMAC', await hmacKey(password), given as BufferSource, nonce as BufferSource) // constant time
}
const hmacKey = (password: string): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', te.encode(password), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
