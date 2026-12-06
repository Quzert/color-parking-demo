import { generateLevel, levelParams, solve, solveHint } from './logic.js';
import { generateRelayStages } from './relay.js';

self.onmessage = (e) => {
  const { id, type, level, st, limit, mode, maxMoves } = e.data || {};
  try {
    if (!Number.isInteger(id)) throw new Error('Invalid request id');
    if (type === 'generate') {
      if (!Number.isInteger(level)) throw new Error('Invalid level request');
      const generated = generateLevel(level);
      const relayStages = levelParams(level).relayStages >= 2 ? generateRelayStages(level) : null;
      self.postMessage({ id, type, level, st: generated, ...(relayStages ? { relayStages } : {}) });
    } else if (type === 'solve') {
      if (!st || typeof st !== 'object' || !Array.isArray(st.tubes) || (limit !== undefined && !Number.isFinite(limit))) {
        throw new Error('Invalid solve request');
      }
      const budget = limit || 200000;
      const max = Number.isFinite(maxMoves) ? maxMoves : Infinity;
      const plan = mode === 'hint' ? solveHint(st, { limit: budget, maxMoves: max }) : solve(st, budget);
      self.postMessage({ id, type: 'solve', plan });
    } else {
      throw new Error('Unknown worker request');
    }
  } catch (error) {
    self.postMessage({ id, type, level, error: String(error) });
  }
};
