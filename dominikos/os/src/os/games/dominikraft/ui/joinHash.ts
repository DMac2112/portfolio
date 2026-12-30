// Is a friend's link waiting? Cheap on purpose: nothing of net/ is loaded to ask. The key itself is read and
// checked later, by friend().start() in together.ts, which stores it in the tab under this name.
export const JOIN_STORE = 'dominikraft.join'
export const joinHash = (hash: string): boolean => hash.startsWith('#join=')
export function joinWanted(hash: string, tab: { getItem(k: string): string | null } | undefined): boolean {
  if (joinHash(hash)) return true
  try { return !!tab?.getItem(JOIN_STORE) } catch { return false }
}
