import { useSystem } from '../../context/SystemContext'
import { useProgramVisible } from '../../hooks/useProgramVisible'
import { useOSStore } from '../../store/osStore'
import { useUser } from '../../users'
import type { AppProps } from '../../types'
import Dominikraft from './Dominikraft'

// The DominikOS window around the game: it only says when the game is in front and who is signed in.
export default function DominikraftApp({focused,windowId,close}:AppProps) {
  const {input,prefs}=useSystem()
  const visible=useProgramVisible()
  const minimized=useOSStore(s=>s.windows[windowId]?.state==='minimized')
  const user=useUser()
  return <Dominikraft active={focused && visible && !minimized} touch={input==='touch'} muted={prefs.muted}
    who={{id:user.id,name:user.name}} onQuit={close}/>
}
