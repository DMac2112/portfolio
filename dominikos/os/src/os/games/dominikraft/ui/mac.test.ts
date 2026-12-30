import { describe, expect, it } from 'vitest'
import { macChromium } from './mac'

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) '
describe('the Mac Chromium line', () => {
  it('shows in Chrome and Edge on a Mac', () => {
    expect(macChromium({ userAgent: MAC + 'Chrome/126.0 Safari/537.36', platform: 'MacIntel' })).toBe(true)
    expect(macChromium({ userAgent: MAC + 'Chrome/126.0 Safari/537.36 Edg/126.0', platform: 'MacIntel' })).toBe(true)
  })
  it('does not show in Safari, Firefox, on Windows or on an iPad', () => {
    expect(macChromium({ userAgent: MAC + 'Version/17 Safari/605.1.15', platform: 'MacIntel' })).toBe(false)
    expect(macChromium({ userAgent: 'Mozilla/5.0 (Macintosh; rv:128.0) Gecko/20100101 Firefox/128.0', platform: 'MacIntel' })).toBe(false)
    expect(macChromium({ userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/126.0 Safari/537.36', platform: 'Win32' })).toBe(false)
    expect(macChromium({ userAgent: MAC + 'Chrome/126.0 Safari/537.36', platform: 'MacIntel', maxTouchPoints: 5 })).toBe(false)
  })
})
