import { canonicalTarget, modelNearWindow } from './content.mjs';
import { verifyRound } from './verify.mjs';

export const attempts = 20;
export { modelNearWindow as nearWindow };

// Direct only the model's opening topic token. The model chooses the scene,
// operation within the topic, wording, answer and distractors.
export const challengeFamilies = {
  sharing: 'add', remaining: 'take', ranking: 'compare', neighbors: 'position',
  pattern: 'pattern', sorting: 'odd', twoclues: 'two', effects: 'effect',
};
const familiarTopics = [
  'animals', 'objects', 'food', 'routines', 'places', 'vehicles', 'shapes', 'colors',
  'counting', 'comparing', 'positions', 'sequence',
];

export function reasoningFamily(key) {
  const rule = key.split(':', 1)[0];
  return rule === 'neighbor' ? 'position' : rule;
}

// Prefer reasoning families that haven't appeared in the last few rounds,
// then unseen instances. An older correct round can keep play moving after
// the bounded search is exhausted.
export function generateRound(model, recent, random) {
  const seen = new Set(recent.map(item => canonicalTarget(item.key)));
  const near = recent.slice(-modelNearWindow);
  const keys = new Set(near.map(item => canonicalTarget(item.key)));
  const families = new Set([...keys].map(reasoningFamily));
  const topics = new Set(near.slice(-2).map(item => item.topic));
  const freshChallenges = Object.keys(challengeFamilies).filter(topic => !families.has(challengeFamilies[topic]));
  const wantChallenge = near.length < 2 || !near.slice(-2).every(item => Object.hasOwn(challengeFamilies, item.topic));
  const familiar = familiarTopics.filter(topic => !topics.has(topic));
  const preferred = new Set(wantChallenge && freshChallenges.length ? freshChallenges : familiar);
  const preferredList = [...preferred];
  let best = null, bestScore = Infinity, invalid = 0;
  for (let i = 1; i <= attempts; i++) {
    const item = verifyRound(model.generate(random, i <= 12 ? preferredList : undefined), random);
    if (!item) {
      invalid++;
      continue;
    }
    const key = canonicalTarget(item.key);
    if (keys.has(key)) continue;
    const score = 8 * Number(families.has(reasoningFamily(key))) + 4 * Number(seen.has(key))
      + 2 * Number(!preferred.has(item.topic)) + Number(topics.has(item.topic));
    if (score === 0) return { item, attempts: i, invalid };
    if (score < bestScore) {
      best = item;
      bestScore = score;
    }
  }
  return { item: best, attempts, invalid };
}
