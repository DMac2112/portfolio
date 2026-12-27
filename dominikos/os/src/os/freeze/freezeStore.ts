// Which window is pretending to hang. Kept apart from the window store on purpose: a freeze
// never writes a window's position, size, title or state, so recovery has nothing to repair.
import { create } from 'zustand';

interface FreezeState {
  hungId: string | null;
  hang: (instanceId: string) => void;
  recover: () => void;
}

export const useFreeze = create<FreezeState>((set) => ({
  hungId: null,
  hang: (instanceId) => set((s) => (s.hungId ? s : { hungId: instanceId })),
  recover: () => set({ hungId: null }),
}));
