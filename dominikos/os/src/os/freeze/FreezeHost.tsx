// The only part of the joke that loads with the desktop.
import { Suspense, lazy } from 'react';
import { useFreeze } from './freezeStore';

const FreezeOverlay = lazy(() => import('./FreezeOverlay'));

export function FreezeHost() {
  const hungId = useFreeze((s) => s.hungId);
  if (!hungId) return null;
  return (
    <Suspense fallback={null}>
      <FreezeOverlay key={hungId} instanceId={hungId} />
    </Suspense>
  );
}
