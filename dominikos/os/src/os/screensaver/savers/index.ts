import type { SaverId } from '../settings';
import type { SaverFactory } from './types';
import { createPipes } from './pipes';
import { createStars } from './stars';
import { createCorner } from './corner';
import { createSilk } from './silk';

export const SAVERS: ReadonlyArray<{ id: SaverId; name: string; create: SaverFactory }> = [
  { id: 'pipes', name: 'Plumbing', create: createPipes },
  { id: 'stars', name: 'Star Drive', create: createStars },
  { id: 'corner', name: 'Corner', create: createCorner },
  { id: 'silk', name: 'Silk', create: createSilk },
];
