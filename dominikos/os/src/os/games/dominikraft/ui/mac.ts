// Chrome and its kin on a Mac need the OK for the local network before two browsers can find each other.
export const MAC_LINE = 'On a Mac, Chrome needs your OK first: System Settings, Privacy & Security, Local Network.'

type Nav = { userAgent: string; platform?: string; maxTouchPoints?: number; userAgentData?: { platform?: string } }
export function macChromium(n: Nav): boolean {
  const mac = (n.userAgentData?.platform ?? n.platform ?? '').toLowerCase().includes('mac') || /Macintosh/.test(n.userAgent)
  if (!mac || (n.maxTouchPoints ?? 0) > 1) return false // an iPad says Macintosh too
  return /Chrome\/|Chromium\/|Edg\//.test(n.userAgent) && !/Firefox\//.test(n.userAgent)
}
export const macLine = (): string | undefined => (typeof navigator !== 'undefined' && macChromium(navigator) ? MAC_LINE : undefined)
