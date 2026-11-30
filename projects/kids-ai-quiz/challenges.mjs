// Shared picture vocabulary and closed world facts. Puzzle solutions below are
// derived from the stimulus and the requested operation, including unseen combinations.
import { modelRelations } from './content.mjs';

export const counters = new Map([
  ['りんご', '🍎'], ['いちご', '🍓'], ['ほし', '⭐'], ['さかな', '🐟'], ['ぼーる', '⚽'],
  ['みかん', '🍊'], ['くるま', '🚗'], ['きのこ', '🍄'], ['ばなな', '🍌'], ['はな', '🌷'],
  ['かさ', '☂️'], ['くつ', '👟'], ['えんぴつ', '✏️'], ['はっぱ', '🍁'],
  ['ほん', '📕'], ['ぼうし', '🧢'], ['ふね', '⛵'],
]);
export const positionIcons = new Map([...counters, ['さくらんぼ', '🍒'], ['ぶどう', '🍇']]);
export const number = value => /^[0-9]$/.test(value);
export const numberChoice = label => ({ label, kind: 'number' });
export const nearNumbers = (labels, answer) => labels.every(label => Math.abs(Number(label) - answer) <= 3);

// Use small objects that naturally take the counter こ.
export const storyObjects = ['りんご', 'いちご', 'みかん', 'きのこ', 'ばなな'];
const storyStart = '(?:おさら|かご)に ([^ ]+)が ([1-8])こ。';
const storyAdd = new RegExp('^' + storyStart + ' ([1-8])こ (?:たすと|ふやすと)、ぜんぶで (?:なんこ|いくつ)？$', 'u');
const storyTake = new RegExp('^' + storyStart + ' ([1-8])こ (?:たべると|とると)、のこりは (?:なんこ|いくつ)？$', 'u');

function story(picture, question, labels) {
  const add = storyAdd.exec(question);
  const match = add ?? storyTake.exec(question);
  if (!match || picture !== '-' || !storyObjects.includes(match[1]) || !labels.every(number)) return null;
  const a = Number(match[2]), b = Number(match[3]);
  const total = add ? a + b : a - b;
  if (total < 0 || total > 9 || !nearNumbers(labels, total)) return null;
  const parts = add ? [Math.min(a, b), Math.max(a, b)] : [a, b];
  const family = add ? 'add' : 'take';
  return { topic: add ? 'sharing' : 'remaining', key: [family, ...parts].join(':'),
    answer: String(total), choices: labels.map(numberChoice), clue: { icon: '🧺' } };
}

export const patternPrompt = 'おなじ ならびが つづくよ。はてなは なに？';
export const rhythms = ['ab', 'aab', 'abb', 'abc'];
const positionLabel = /^@[123]$/;
function pattern(picture, question, labels) {
  if (question !== patternPrompt || !labels.every(label => positionLabel.test(label))) return null;
  // The model supplies a gap, a repeating unit, and three candidate pictures.
  // Its answer references one of the pictures just as a position puzzle does.
  const [position, rhythm, ...tiles] = picture.split(' ');
  if (!/^[0-5]$/.test(position) || !rhythms.includes(rhythm) || tiles.length !== 3
    || new Set(tiles).size !== 3 || !tiles.every(name => positionIcons.has(name))) return null;
  const unit = [...rhythm].map(letter => tiles['abc'.indexOf(letter)]);
  const gap = Number(position);
  const names = Array.from({ length: 6 }, (_, i) => i === gap ? '?' : unit[i % unit.length]);

  // A competing taught period must not give a different solution.
  const validNames = new Set();
  for (const period of [2, 3]) {
    const motif = Array(period);
    let consistent = true;
    for (const [index, name] of names.entries()) {
      if (name === '?') continue;
      const slot = index % period;
      if (motif[slot] && motif[slot] !== name) consistent = false;
      motif[slot] = name;
    }
    if (consistent && new Set(motif).size > 1) validNames.add(motif[gap % period]);
  }
  if (validNames.size !== 1) return null;
  const [answer] = validNames;
  const spoken = names.map(name => name === '?' ? 'はてな' : name).join('、');
  return { topic: 'pattern', key: ['pattern', gap, ...unit].join(':'),
    answer: '@' + (tiles.indexOf(answer) + 1), choices: labels.map(label => {
      const name = tiles[Number(label[1]) - 1];
      return { label: name, icon: positionIcons.get(name) };
    }), clue: { icons: names.map(name => positionIcons.get(name) ?? '？'), spoken } };
}

const categoryNames = {
  fruit: 'くだもの', vegetable: 'やさい', drink: 'のみもの',
  air: 'そらを とぶ', rail: 'せんろを はしる', water: 'みずの うえを すすむ', road: 'みちを はしる',
};
export const categorySets = ['kind', 'travel'].map(family => {
  const groups = modelRelations.find(([, name]) => name === family)[4];
  return groups.map(([[id], members]) => ({
    id, members, wording: 'ふたつは ' + categoryNames[id] + (family === 'kind' ? '。' : 'よ。'),
  }));
});
export const oddEnding = 'なかま はずれは？';
const categoryRules = new Map(categorySets.flatMap(groups => {
  const catalog = new Map(groups.flatMap(({ id, members }) =>
    members.map(([key, label, icon]) => [label, { id, key, label, icon }])));
  return groups.map(({ id, wording }) => [wording + oddEnding, { id, catalog }]);
}));

function oddOneOut(picture, question, labels) {
  const rule = categoryRules.get(question);
  if (!rule || picture !== '-') return null;
  const options = labels.map(label => rule.catalog.get(label));
  if (options.some(option => !option)) return null;
  const outside = options.filter(option => option.id !== rule.id);
  if (outside.length !== 1) return null;
  const [target] = outside;
  return { topic: 'sorting', key: 'odd:' + rule.id + ':' + target.key, answer: target.label,
    choices: options.map(({ label, icon }) => ({ label, icon })), clue: { icon: '🔍' } };
}

export const paints = new Map([
  ['あかい', 'red'], ['あおい', 'blue'], ['みどりの', 'green'], ['むらさきの', 'purple'], ['おれんじの', 'orange'],
]);
export const silhouettes = new Map([
  ['まる', '●'], ['さんかく', '▲'], ['しかく', '■'], ['ほし', '★'], ['はーと', '♥'],
]);
function twoClues(picture, question, labels) {
  const match = /^([^ ]+) ([^ ]+)は (?:どれ|どれかな)？$/u.exec(question);
  if (picture !== '-' || !match) return null;
  const [, paint, shape] = match;
  const answer = paint + ' ' + shape;
  const options = labels.map(label => label.split(' '));
  if (!options.every(parts => parts.length === 2 && paints.has(parts[0]) && silhouettes.has(parts[1]))
    || !options.some(([color, form]) => color === paint && form !== shape)
    || !options.some(([color, form]) => color !== paint && form === shape)) return null;
  return { topic: 'twoclues', key: 'two:' + paints.get(paint) + ':' + shape, answer, clue: { icon: '🔍' },
    choices: options.map(([color, form], i) => ({
      label: labels[i], icon: silhouettes.get(form), color: paints.get(color), kind: 'shape',
    })) };
}

// Contrasts use outcomes of comparable kinds. Each premise is independent
// of the offered choices, and the qualifiers in it make the answer defensible.
export const effects = [
  ['ice', 'こおりを あたたかい へやに おくと', 'みずに なる', 'もっと かたく なる', 'おおきく なる'],
  ['freeze', 'みずを こおらせると', 'こおりに なる', 'ゆげに なる', 'みずの まま'],
  ['dry', 'ぬれた たおるを ひに ほすと', 'かわく', 'もっと ぬれる', 'こおる'],
  ['soak', 'かわいた たおるを みずに つけると', 'ぬれる', 'かわいた まま', 'こおる'],
  ['mix', 'あかと きいろの えのぐを まぜると', 'おれんじに なる', 'みどりに なる', 'むらさきに なる'],
  ['shade', 'ひなたから ひかげに はいると', 'ひかりが よわく なる', 'ひかりが つよく なる', 'かわらない'],
  ['light', 'くらい へやで でんきを つけると', 'あかるく なる', 'もっと くらく なる', 'かわらない'],
  ['bell', 'すずを ふると', 'りんりん なる', 'どんどん なる', 'ぴーっと なる'],
  ['whistle', 'ふえを ふくと', 'ぴーっと なる', 'りんりん なる', 'どんどん なる'],
  ['drum', 'たいこを ばちで たたくと', 'どんどん なる', 'ぴーっと なる', 'りんりん なる'],
  ['paper', 'かみを はんぶんに おると', 'おりめが つく', 'きれめが できる', 'ひらいた まま'],
  ['stone', 'おもい いしを みずに いれると', 'そこに しずむ', 'うえに うかぶ', 'みずに とける'],
  ['sponge', 'みずを すった すぽんじを しぼると', 'みずが でる', 'みずを もっと すう', 'かわらない'],
  ['block', 'つんだ つみきの したを ぬくと', 'うえの つみきが おちる', 'うえの つみきが のぼる', 'そのまま うかぶ'],
  ['seeds', 'たねを まいて そだてると', 'めが でる', 'ちいさく なる', 'かわらない'],
];
export const effectEnding = '、どうなる？';
const outcomes = new Map(effects.map(([id, premise, answer, ...wrong]) =>
  [premise + effectEnding, { id, answer, allowed: [answer, ...wrong] }]));

function consequence(picture, question, labels) {
  const rule = outcomes.get(question);
  if (!rule || picture !== '-' || !labels.every(label => rule.allowed.includes(label))) return null;
  return { topic: 'effects', key: 'effect:' + rule.id, answer: rule.answer,
    choices: labels.map(label => ({ label })), clue: { icon: '💭' } };
}

export function verifyChallenge(picture, question, labels) {
  return story(picture, question, labels) ?? pattern(picture, question, labels)
    ?? oddOneOut(picture, question, labels) ?? twoClues(picture, question, labels)
    ?? consequence(picture, question, labels);
}
