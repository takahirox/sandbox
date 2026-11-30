// Original supervision for a small Japanese quiz language model. Only the
// offline teacher constructs gold rows. The browser samples every field.
import { fileURLToPath } from 'node:url';
import { modelRelations } from '../../projects/kids-ai-quiz/content.mjs';

import {
  counters, positionIcons, storyObjects, categorySets, oddEnding, paints, silhouettes,
  effects, effectEnding, patternPrompt, rhythms,
} from '../../projects/kids-ai-quiz/challenges.mjs';
import { rankPrompt } from '../../projects/kids-ai-quiz/verify.mjs';

const countersList = [...counters.keys()];
const names = [...positionIcons.keys()];

const countPrompts = {
  count: ['いくつ ある？', 'ぜんぶで なんこ？'],
  add: ['あわせて なんこ？', 'ぜんぶで いくつ？'],
  take: ['ばつの ものを とると、いくつ のこる？', 'ばつの ものを へらすと、のこりは なんこ？'],
};
const positionPrompts = [
  ['ひだりの はしは どれ？', 'いちばん ひだりに あるのは？'],
  ['まんなかは どれ？', 'まんなかに あるのは？'],
  ['みぎの はしは どれ？', 'いちばん みぎに あるのは？'],
];
const sequencePrompts = [
  'おなじ ぶんずつ へるよ。つぎの かずは？',
  'おなじ ぶんずつ ふえるよ。つぎの かずは？',
];
const comparePrompts = [['いちばん すくないのは？', 'どれが いちばん すくない？'],
  ['いちばん おおいのは？', 'どれが いちばん おおい？']];

function factPrompts(family, wording, name) {
  const question = wording.replace('{subject}', name);
  if (question.endsWith('のは？')) return [question, question.replace(/のは？$/, 'のは どれ？')];
  if (question.endsWith('のは どれ？')) return [question, question.replace(/のは どれ？$/, 'のは？')];
  if (family === 'shape') return [question, 'この かたちと おなじなのは？'];
  if (family === 'color') return [question, 'この いろと おなじなのは？'];
  if (family === 'corners') return [question, 'かどは なんこ ある？'];
  return [question];
}

export function seeded(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

export function memoryStorage() {
  const data = new Map();
  return { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) };
}

export function heldOut(key) {
  const [rule, a, b, c, d] = key.split(':');
  if (rule === 'add') return (3 * Number(a) + Number(b)) % 7 === 1;
  if (rule === 'take' || rule === 'select') return (3 * Number(a) + Number(b)) % 7 === 3;
  if (rule === 'compare') {
    const values = d === undefined ? [a, b, c] : [b, c, d];
    return (Number(values[0]) + 3 * Number(values[1]) + Number(values[2])) % 7 === 0;
  }
  if (rule === 'sequence') return (Number(a) + Number(b) + 2) % 7 === 0;
  if (rule === 'position') return names.indexOf(b) % 5 === Number(a);
  if (rule === 'neighbor') return b === 'はな' && c === 'ほし';
  if (rule === 'pattern') return a === '1' && b === 'りんご';
  return false;
}

export function* dataset(seed = 70, examplesPerTopic = 1250) {
  const random = seeded(seed);
  const pick = values => values[Math.floor(random() * values.length)];
  const examples = new Map();
  const add = (topic, make) => {
    if (!examples.has(topic)) examples.set(topic, []);
    examples.get(topic).push(make);
  };
  const integers = Array.from({ length: 10 }, (_, i) => String(i));
  const negatives = (correct, options) => {
    const pool = options.filter(value => value !== correct);
    const one = pool.splice(Math.floor(random() * pool.length), 1)[0];
    return [correct, one, pick(pool)];
  };

  const numeric = answer => negatives(String(answer), integers.filter(label => Math.abs(Number(label) - answer) <= 3));

  for (const [topic, family, wording, illustration, groups] of modelRelations) {
    const options = groups.map(([[, label]]) => label);
    for (const [[, correct], subjects] of groups) {
      for (const [, name] of subjects) {
        add(topic, () => [topic, illustration ? '-' : name, pick(factPrompts(family, wording, name)),
          ...negatives(correct, options)]);
      }
    }
  }

  for (let a = 1; a <= 9; a++) {
    add('counting', () => ['counting', pick(countersList) + ' ' + a, pick(countPrompts.count),
      ...numeric(a)]);
    for (let b = 1; b <= 9; b++) {
      if (a + b <= 9 && !heldOut('add:' + Math.min(a, b) + ':' + Math.max(a, b))) {
        add('counting', () => ['counting', pick(countersList) + ' ' + a + ' + ' + b, pick(countPrompts.add),
          ...numeric(a + b)]);
      }
      if (b <= a && !heldOut('take:' + a + ':' + b)) {
        add('counting', () => ['counting', pick(countersList) + ' ' + a + ' - ' + b, pick(countPrompts.take),
          ...numeric(a - b)]);
      }
    }
  }

  for (let wanted = 1; wanted <= 8; wanted++) {
    for (let other = 1; wanted + other <= 9; other++) {
      if (heldOut('select:' + wanted + ':' + other)) continue;
      add('select', () => {
        const name = pick(countersList);
        const distractor = pick(countersList.filter(candidate => candidate !== name));
        const groups = [name + ' ' + wanted, distractor + ' ' + other];
        if (random() < 0.5) groups.reverse();
        const question = name + ' は ' + pick(['なんこ？', 'いくつ ある？']);
        return ['counting', groups.join(' + '), question, ...numeric(wanted)];
      });
    }
  }

  for (let a = 1; a <= 5; a++) {
    for (let b = a + 1; b <= 6; b++) {
      for (let c = b + 1; c <= 7; c++) {
        for (let direction = 0; direction < 2; direction++) {
          if (heldOut(['compare', direction, a, b, c].join(':'))) continue;
          const values = [String(a), String(b), String(c)];
          add('comparing', () => ['comparing', pick(countersList), pick(comparePrompts[direction]),
            ...negatives(values[direction ? 2 : 0], values)]);
        }
      }
    }
  }

  for (let index = 0; index < positionPrompts.length; index++) {
    for (const target of names) {
      if (heldOut('position:' + index + ':' + target)) continue;
      add('positions', () => {
        const labels = negatives(target, names);
        const picture = labels.slice(1);
        picture.splice(index, 0, target);
        return ['positions', picture.join(' '), pick(positionPrompts[index]),
          ...labels.map(label => '@' + (picture.indexOf(label) + 1))];
      });
    }
  }

  for (let a = 0; a <= 9; a++) {
    for (const step of [-2, -1, 1, 2]) {
      const next = a + 3 * step;
      if (next < 0 || next > 9 || heldOut('sequence:' + a + ':' + step)) continue;
      add('sequence', () => ['sequence', [a, a + step, a + 2 * step].join(' '), sequencePrompts[Number(step > 0)],
        ...numeric(next)]);
    }
  }

  for (let a = 1; a <= 8; a++) {
    for (let b = 1; b <= 8; b++) {
      const start = () => pick(['おさら', 'かご']) + 'に ' + pick(storyObjects) + 'が ' + a + 'こ。 ' + b + 'こ ';
      if (a + b <= 9 && !heldOut('add:' + Math.min(a, b) + ':' + Math.max(a, b))) {
        add('sharing', () => ['sharing', '-', start() + pick(['たすと', 'ふやすと'])
          + '、ぜんぶで ' + pick(['なんこ？', 'いくつ？']), ...numeric(a + b)]);
      }
      if (a >= b && !heldOut('take:' + a + ':' + b)) {
        add('remaining', () => ['remaining', '-', start() + pick(['たべると', 'とると'])
          + '、のこりは ' + pick(['なんこ？', 'いくつ？']), ...numeric(a - b)]);
      }
    }
  }

  for (let low = 1; low <= 5; low++) {
    for (let mid = low + 1; mid <= 6; mid++) {
      for (let high = mid + 1; high <= 7; high++) {
        if (heldOut(['compare', low, mid, high].join(':'))) continue;
        add('ranking', () => ['ranking', pick(countersList), rankPrompt,
          ...negatives(String(mid), [String(low), String(mid), String(high)])]);
      }
    }
  }

  for (const direction of ['l', 'r']) {
    for (const anchor of names) {
      for (const neighbor of names) {
        if (anchor === neighbor || heldOut(['neighbor', direction, anchor, neighbor].join(':'))) continue;
        add('neighbors', () => {
          const pair = direction === 'l' ? [neighbor, anchor] : [anchor, neighbor];
          const extra = pick(names.filter(name => !pair.includes(name)));
          const scene = random() < 0.5 ? [extra, ...pair] : [...pair, extra];
          return ['neighbors', scene.join(' '), anchor + 'の すぐ ' + (direction === 'l' ? 'ひだり' : 'みぎ')
            + 'は どれ？', ...negatives('@' + (scene.indexOf(neighbor) + 1), ['@1', '@2', '@3'])];
        });
      }
    }
  }

  for (const rhythm of rhythms) {
    for (let gap = 0; gap < 6; gap++) {
      for (const first of names) {
        if (heldOut(['pattern', gap, first].join(':'))) continue;
        add('pattern', () => {
          const tiles = negatives(first, names);
          const answer = '@' + ('abc'.indexOf(rhythm[gap % rhythm.length]) + 1);
          return ['pattern', [gap, rhythm, ...tiles].join(' '), patternPrompt,
            ...negatives(answer, ['@1', '@2', '@3'])];
        });
      }
    }
  }

  for (const groups of categorySets) {
    for (const right of groups) {
      for (const outsider of groups.filter(group => group !== right).flatMap(group => group.members)) {
        add('sorting', () => ['sorting', '-', right.wording + oddEnding,
          ...negatives(outsider[1], right.members.map(([, name]) => name))]);
      }
    }
  }

  for (const paint of paints.keys()) {
    for (const shape of silhouettes.keys()) {
      add('twoclues', () => {
        const sameColor = paint + ' ' + pick([...silhouettes.keys()].filter(value => value !== shape));
        const sameShape = pick([...paints.keys()].filter(value => value !== paint)) + ' ' + shape;
        return ['twoclues', '-', paint + ' ' + shape + 'は ' + pick(['どれ？', 'どれかな？']),
          paint + ' ' + shape, ...(random() < 0.5 ? [sameColor, sameShape] : [sameShape, sameColor])];
      });
    }
  }

  for (const [, premise, answer, ...wrong] of effects) {
    add('effects', () => ['effects', '-', premise + effectEnding, ...negatives(answer, wrong)]);
  }

  for (const makers of examples.values()) {
    for (let i = 0; i < examplesPerTopic; i++) yield pick(makers)();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify([...dataset()]));
}
