// Decisions for the phone and the page. Plain inputs in, a yes or no out, so each one can be tested.
export interface PhoneFacts {
  page: boolean          // the game is the whole page, not a DominikOS window
  touch: boolean
  canFullscreen: boolean
  iPhone: boolean
  homeScreen: boolean
  hasWorlds: boolean
  seenTip: boolean
}

export const TIP_KEY = 'dominikraft.hometip'

export const OPTIONS_LINE = 'Whole screen: tap Share, then Add to Home Screen. To take a world along, keep it as a file and open the file there.'

/** Opened from the home screen there is nowhere to go back to. */
export const showQuit = (f: { page: boolean; homeScreen: boolean }): boolean => !(f.page && f.homeScreen)

export const tapToPlayEntersFullscreen = (f: Pick<PhoneFacts, 'page' | 'touch' | 'canFullscreen'>): boolean =>
  f.page && f.touch && f.canFullscreen

export const showFullscreenButton = (f: Pick<PhoneFacts, 'page' | 'touch' | 'canFullscreen'> & { fullscreen: boolean }): boolean =>
  tapToPlayEntersFullscreen(f) && !f.fullscreen

export const showHomeScreenTip = (f: Pick<PhoneFacts, 'page' | 'iPhone' | 'homeScreen' | 'hasWorlds' | 'seenTip'>): boolean =>
  f.page && f.iPhone && !f.homeScreen && !f.hasWorlds && !f.seenTip

export const optionsLine = (f: Pick<PhoneFacts, 'page' | 'iPhone' | 'homeScreen'>): string | undefined =>
  f.page && f.iPhone && !f.homeScreen ? OPTIONS_LINE : undefined

/** DominikOS on a phone offers the page of its own. */
export const playLink = (f: Pick<PhoneFacts, 'page' | 'touch'>): boolean => !f.page && f.touch

/** The second touch button next to jump: Get off while riding (it is sneak, as on the keyboard), Fly down while flying. */
export const sideButton = (f: { riding: boolean; flying: boolean }): 'Get off' | 'Fly down' | undefined =>
  f.riding ? 'Get off' : f.flying ? 'Fly down' : undefined

export const tipSeen = (): boolean => {
  try { return localStorage.getItem(TIP_KEY) === '1' } catch { return false }
}
export const rememberTip = (): void => {
  try { localStorage.setItem(TIP_KEY, '1') } catch { /* asked again next time */ }
}
