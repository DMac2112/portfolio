// The shapes the play-together flow shares with the parts that may be missing from a build.
// Trouble, Meeting and meet are copies of what net/link.ts declares; keep them equal by hand.
export type Happening =
  | { type: 'joined'; name: string }
  | { type: 'left'; name: string; why: 'bye' | 'cut' | 'broken' | 'removed' }
  | { type: 'refused'; why: 'name' | 'version' }
  | { type: 'quiet'; on: boolean }

export interface Line {
  receive(bytes: Uint8Array): void
  ready(yes: boolean): void
  cut(): void
  bye(): void
  remove(): void
}

export type Trouble = 'password' | 'nobody' | 'full' | 'network' | 'relays'
export interface Meeting {
  send(bytes: Uint8Array): void
  leave(): void
}
export type MeetOn = {
  open(): void
  bytes(b: Uint8Array): void
  lost(): void
  ready(yes: boolean): void
  trouble(t: Trouble): void
}
export type Meet = (role: 'host' | 'friend', key: string, password: string, on: MeetOn) => Promise<Meeting>
