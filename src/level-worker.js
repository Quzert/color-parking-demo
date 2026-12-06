import { generateLevel, solve } from './logic.js';

self.onmessage = (e) => {
  const { id, type, level, st, limit } = e.data || {};
  try {
    if (!Number.isInteger(id)) throw new Error('Invalid request id');
    if (type === 'generate') {
      if (!Number.isInteger(level)) throw new Error('Invalid level request');
      self.postMessage({ id, type, level, st: generateLevel(level) });
    } else if (type === 'solve') {
      if (!st || typeof st !== 'object' || !Array.isArray(st.tubes) || (limit !== undefined && !Number.isFinite(limit))) {
        throw new Error('Invalid solve request');
      }
      self.postMessage({ id, type: 'solve', plan: solve(st, limit || 200000) });
    } else {
      throw new Error('Unknown worker request');
    }
  } catch (error) {
    self.postMessage({ id, type, level, error: String(error) });
  }
};
