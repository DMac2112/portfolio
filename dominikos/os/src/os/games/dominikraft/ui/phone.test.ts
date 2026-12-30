import { describe, expect, it } from 'vitest'
import { OPTIONS_LINE, optionsLine, playLink, showFullscreenButton, showHomeScreenTip, showQuit, tapToPlayEntersFullscreen } from './phone'

const base = { page: true, touch: true, canFullscreen: true, iPhone: false, homeScreen: false, hasWorlds: false, seenTip: false }

describe('phone decisions', () => {
  it('quit is hidden only on the page opened from the home screen', () => {
    expect(showQuit({ page: true, homeScreen: true })).toBe(false)
    expect(showQuit({ page: true, homeScreen: false })).toBe(true)
    expect(showQuit({ page: false, homeScreen: true })).toBe(true)
  })
  it('full screen needs the page, touch and support', () => {
    expect(tapToPlayEntersFullscreen(base)).toBe(true)
    expect(tapToPlayEntersFullscreen({ ...base, page: false })).toBe(false)
    expect(tapToPlayEntersFullscreen({ ...base, touch: false })).toBe(false)
    expect(tapToPlayEntersFullscreen({ ...base, canFullscreen: false })).toBe(false)
  })
  it('the button goes away once full', () => {
    expect(showFullscreenButton({ ...base, fullscreen: false })).toBe(true)
    expect(showFullscreenButton({ ...base, fullscreen: true })).toBe(false)
    expect(showFullscreenButton({ ...base, page: false, fullscreen: false })).toBe(false)
  })
  it('the home screen tip shows once to a new iPhone player', () => {
    const f = { ...base, iPhone: true }
    expect(showHomeScreenTip(f)).toBe(true)
    expect(showHomeScreenTip({ ...f, homeScreen: true })).toBe(false)
    expect(showHomeScreenTip({ ...f, hasWorlds: true })).toBe(false)
    expect(showHomeScreenTip({ ...f, seenTip: true })).toBe(false)
    expect(showHomeScreenTip({ ...f, page: false })).toBe(false)
    expect(showHomeScreenTip(base)).toBe(false)
  })
  it('the options line is for iPhone Safari on the page', () => {
    expect(optionsLine({ ...base, iPhone: true })).toBe(OPTIONS_LINE)
    expect(optionsLine({ ...base, iPhone: true, homeScreen: true })).toBeUndefined()
    expect(optionsLine(base)).toBeUndefined()
  })
  it('the play link is for DominikOS on a phone', () => {
    expect(playLink({ page: false, touch: true })).toBe(true)
    expect(playLink({ page: false, touch: false })).toBe(false)
    expect(playLink({ page: true, touch: true })).toBe(false)
  })
})
