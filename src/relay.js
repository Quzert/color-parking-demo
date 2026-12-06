// Чистая логика кольцевой эстафеты G-04 (2–3 последовательные парковки с checkpoint'ами). Без DOM.
import { cloneState, generateBoard, levelParams } from './logic.js';
import { levelModels } from './meta.js';

// Параметры отдельной стоянки эстафеты: бодрые раскладки с нарастанием от 1-й к последней.
export function relayStageParams(level, stageIndex, totalStages) {
  const p = levelParams(level);
  const base = Math.max(4, Math.min(p.colors - (totalStages >= 3 ? 2 : 1), 6));
  const colors = Math.max(4, Math.min(p.colors, 9, base + stageIndex));
  const empty = 2;
  const hidden = level >= 33 && stageIndex >= 1 && p.hidden;
  const hiddenLanes = hidden ? Math.min(2, Math.floor((colors + empty) / 3)) : 0;
  return {
    colors,
    empty,
    rest: false,
    boss: null,
    hidden,
    hiddenDepth: hidden ? 1 : 0,
    hiddenLanes,
    frozen: false,
    freezeNeed: 0,
    brokenCount: 0,
  };
}

// Генерирует все площадки эстафеты по детерминированным под-seed'ам (D2-B).
export function generateRelayStages(level) {
  const totalStages = levelParams(level).relayStages;
  if (totalStages < 2) return null;
  const stages = [];
  for (let i = 0; i < totalStages; i++) {
    stages.push(generateBoard(level, relayStageParams(level, i, totalStages), (i + 1) * 31337));
  }
  return stages;
}

// Создаёт начальное состояние эстафеты, фиксируя модели всех площадок на старте уровня (D2-B).
export function createRelayState(level, save, pregeneratedStages = null) {
  const totalStages = levelParams(level).relayStages;
  if (totalStages < 2) return null;
  const rawStages = Array.isArray(pregeneratedStages) && pregeneratedStages.length === totalStages
    ? pregeneratedStages.map(cloneState)
    : generateRelayStages(level);
  return {
    stageIndex: 0,
    totalStages,
    completedStages: [],
    checkpointCoins: 0,
    stageExtraUsed: Array(totalStages).fill(false),
    stages: rawStages.map((st, idx) => ({
      st: cloneState(st),
      models: levelModels(save, level, st.tubes, idx),
    })),
  };
}

export function cloneRelayState(relay) {
  if (!relay) return null;
  return {
    stageIndex: relay.stageIndex,
    totalStages: relay.totalStages,
    completedStages: relay.completedStages.slice(),
    checkpointCoins: relay.checkpointCoins,
    stageExtraUsed: relay.stageExtraUsed.slice(),
    stages: relay.stages.map((stage) => ({
      st: cloneState(stage.st),
      models: stage.models.map((row) => row.slice()),
    })),
  };
}
