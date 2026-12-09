import type { Rng } from './core/types';

export const cryptoRng: Rng = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
