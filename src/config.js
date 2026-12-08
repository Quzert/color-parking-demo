// Все числа экономики — здесь. Правятся без изменения логики.

// Цвета машин (ключ сортировки). Индекс = цвет в логике.
export const COLORS = ['#e63946', '#f4a261', '#ffd60a', '#2a9d8f', '#80ed99', '#4895ef',
  '#7b2cbf', '#f72585', '#ff8fab', '#8d5524', '#e9ecef', '#00f5d4'];

// Классы: цвет рамки, монет за машину на уровне, доход в час, ценность
export const CLASSES = {
  common:    { color: '#9aa5b1', coin: 1,  income: 3,   value: 1000 },
  uncommon:  { color: '#4caf50', coin: 2,  income: 8,   value: 3000 },
  rare:      { color: '#2f80ed', coin: 3,  income: 20,  value: 9000 },
  epic:      { color: '#a855f7', coin: 5,  income: 45,  value: 30000 },
  legendary: { color: '#f5b301', coin: 8,  income: 100, value: 100000 },
};
export const CLASS_ORDER = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

// Модели: id совпадает с артом в cars.js. k — множитель внутри класса.
export const MODELS = [
  { id: 'sedan', cls: 'common', k: 1 },
  { id: 'hatch', cls: 'common', k: 1.1 },
  { id: 'van', cls: 'common', k: 1.2 },
  { id: 'icecream', cls: 'common', k: 1.3 },
  { id: 'pickup', cls: 'uncommon', k: 1 },
  { id: 'crossover', cls: 'uncommon', k: 1.05 },
  { id: 'taxi', cls: 'uncommon', k: 1.1 },
  { id: 'wagon', cls: 'uncommon', k: 1.15 },
  { id: 'ambulance', cls: 'uncommon', k: 1.2 },
  { id: 'towtruck', cls: 'uncommon', k: 1.25 },
  { id: 'business', cls: 'rare', k: 1 },
  { id: 'suv', cls: 'rare', k: 1.05 },
  { id: 'muscle', cls: 'rare', k: 1.1 },
  { id: 'police', cls: 'rare', k: 1.15 },
  { id: 'buggy', cls: 'rare', k: 1.2 },
  { id: 'sport', cls: 'epic', k: 1 },
  { id: 'limo', cls: 'epic', k: 1.05 },
  { id: 'cabrio', cls: 'epic', k: 1.1 },
  { id: 'rally', cls: 'epic', k: 1.15 },
  { id: 'firetruck', cls: 'epic', k: 1.2 },
  { id: 'super', cls: 'legendary', k: 1 },
  { id: 'hyper', cls: 'legendary', k: 1.1 },
  { id: 'monster', cls: 'legendary', k: 1.15 },
  { id: 'gold', cls: 'legendary', k: 1.25 },
];
export const MODEL = Object.fromEntries(MODELS.map((m) => [m.id, m]));
export const STARTER = ['sedan', 'hatch', 'van'];

export const MAX_CAR_LEVEL = 10;
export const MAXED_REFUND = { common: 30, uncommon: 60, rare: 120, epic: 250, legendary: 500 }; // < цены кейса
export const levelMult = (lvl) => 1 + 0.15 * (lvl - 1); // дубликат = +15 %

// Кейсы: цена и шансы по классам (в процентах, сумма 100)
export const CASES = {
  common: { price: 400, odds: { common: 55, uncommon: 33, rare: 10, epic: 2, legendary: 0 } },
  rare:   { price: 2000, odds: { common: 0, uncommon: 40, rare: 42, epic: 15, legendary: 3 } },
};
export const FREE_CASE_COOLDOWN_MIN = 30; // бесплатный обычный кейс за рекламу

export const LEVEL_BONUS = (level) => 10 + Math.min(30, Math.floor(level / 2)); // бонус за прохождение уровня
export const BOSS_BONUS = (level) => 20 + Math.min(40, Math.floor(level / 2)); // дополнительный бонус за босса
export const RELAY_BONUS = (level, stages) => (stages > 1 ? (stages - 1) * (15 + Math.min(25, Math.floor(level / 3))) : 0); // бонус за кольцевую эстафету
export const TOW_ROPE_PRICE = 150; // цена спасательного троса за монеты
export const MAX_ROPES = 99;
export const COMBO_WINDOW_MS = 4500; // окно быстрой сборки рядов подряд
export const COMBO_BONUS = (streak) => (streak >= 2 ? Math.min(20, (streak - 1) * 5) : 0);
export const PASSIVE_CAP_HOURS = 8;
export const INTERSTITIAL_EVERY = 2; // межстраничная реклама между уровнями, начиная с 4-го
