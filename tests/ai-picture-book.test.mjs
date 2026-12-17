import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { chromium } from '../workers/persistent-counter/node_modules/playwright/index.mjs';
import { previewServer } from '../scripts/capture_screenshots.mjs';
import { prepare, portraitFile, stream } from '../scripts/ai-picture-book/sample.mjs';
import { developmentScore, effects, generateBook, hasNarrativeConflict, hasRepeatedAction, loadModel, modelByteLimit, modelURL, paginate, places, props, readings } from '../projects/ai-picture-book/model.mjs';

// Spaces mark model word boundaries, including particles and auxiliaries.
const conflict = text => hasNarrativeConflict(text.split(' '));

test('a dialogue turn cannot give the same speaker both sides of a question', () => {
  const question = '「 どうして ？ 」 と 魚 が 聞き まし た 。 ';
  assert.ok(conflict(question + '「 昔 から 」 と 魚 が 答え まし た 。'));
  assert.ok(!conflict(question + '「 昔 から 」 と $H が 答え まし た 。'));
  assert.ok(conflict('$F は 「 どこ ？ 」 と 尋ね た 。 $F が 「 森 」 と 答え た 。'));
  assert.ok(!conflict('$F は 「 どこ ？ 」 と 尋ね た 。 $H が 「 森 」 と 答え た 。'));
  assert.ok(conflict('小鳥 は 驚い て 、 小鳥 を 助け まし た 。'));
  assert.ok(!conflict('小鳥 は 驚い た 。 $H が 小鳥 を 助け まし た 。'));
});

test('the speaker tag can precede or follow either line of dialogue', () => {
  for (const question of [
    '「 あなた は 誰 ？ 」 と $H は 聞き まし た 。 ',
    '$H は 尋ね た 。 「 あなた は 誰 ？ 」 ',
  ]) {
    for (const reply of [
      '$H は 答え まし た 。 「 雨 だ よ ！ 」',
      '「 雨 だ よ ！ 」 と $H が 答え た 。',
      '$H は 、 「 雨 だ よ ！ 」 と 答え た 。',
    ]) {
      assert.ok(conflict(question + reply));
      assert.ok(!conflict(question + reply.replace('$H', '$F')));
    }
  }
});

test('calling to someone nearby needs a second participant', () => {
  const call = 'そこで 、 近く に いる $H に 声 を かけ まし た 。';
  assert.ok(conflict('$H は びっくり し た 。 ' + call));
  assert.ok(!conflict('$F は びっくり し た 。 ' + call));
  assert.ok(!conflict('$H は びっくり し た 。 ' + call.replace('$H', '$F')));
  assert.ok(conflict('$H は 近く に い た $H に 話しかけ た 。'));
  assert.ok(conflict('$H は $H に 近づい た 。'));
  assert.ok(conflict('$H は 困っ た が 、 そこ に 通り かかっ た $H が 声 を かけ た 。'));
  assert.ok(!conflict('$F は 困っ た が 、 そこ に 通り かかっ た $H が 声 を かけ た 。'));
  assert.ok(!conflict('$H は 走っ た 。 近く に いる $H に $F が 声 を かけ た 。'));
  assert.ok(!conflict('$H は 近く に い た 。 $F は $H に 話しかけ た 。'));
  assert.ok(!conflict('$H は 走っ た 。 $F は 近く に いる $H に 声 を かけ た 。'));
});

test('a narrated pair needs a second participant before the joint action', () => {
  const invitation = '$H は 言い まし た 。 「 大丈夫 、 一緒 に 歌お う ！ 」 ';
  const pair = '二 人 は 楽しく 歌い まし た 。';
  assert.ok(conflict('$H は 歌 が 大好き でし た 。 ' + invitation + pair));
  assert.ok(conflict(invitation + 'ふたり で 歌っ た 。 $F が 来 た 。'));
  assert.ok(conflict('$H は 一 人 で 「 友達 が ほしい 」 と 言っ た 。 ' + pair));
  assert.ok(!conflict('$H は 「 二 人 で 歌い たい 」 と 思っ た 。'));
  for (const intro of [
    '$H は $F と 出かけ た 。 ',
    '$H は 小鳥 を 見つけ た 。 ',
    'お母さん が 来 た 。 ',
    '宇宙 人 が 現れ まし た 。 ',
    'その 声 は 「 私 も 叩き たい 」 と 言い まし た 。 ',
    '「 こんにちは 」 と 木 が 言っ た 。 ',
    '星 が 言い まし た 。 「 こんにちは 」 ',
  ]) assert.ok(!conflict(intro + invitation + pair), intro);
  assert.ok(!conflict(invitation + '「 うん ！ 」 と 答え まし た 。 ' + pair));
});

test('the drum and diving verbs take their contextual readings', () => {
  const tokens = [['叩き', 'はたき'], ['たい', 'たい'], ['海', 'うみ'], ['に', 'に'], ['潜り', 'くぐり'], ['まし', 'まし']];
  assert.equal(readings(tokens).map(t => t[1]).join(''), 'たたきたいうみにもぐりまし');
});

test('pagination keeps dialogue together, preserves punctuation and never pads a short story', () => {
  const tokens = Array.from({ length: 16 }, () => [
    ['「', '「', false], ['あのね', 'あのね', false], ['、', '、', true],
    ['海', 'うみ', false], ['だよ', 'だよ', true], ['」', '」', true],
    ['と', 'と', true], ['$H', '$H', false], ['が', 'が', true], ['言った', 'いった', false], ['。', '。', true],
  ]).flat();
  const pages = paginate(tokens, 'くま');
  assert.equal(pages.length, 16);
  assert.ok(pages.every(p => p.line === '「あのね、　うみだよ」と　$Hが　いった。'));
  assert.equal(paginate(tokens.slice(0, 15 * 11), 'くま'), null);
});

test('an achievement may follow a plan or failed attempt, but cannot restart without a new event', () => {
  const built = '雪だるま を 作り まし た 。 ';
  const completed = '雪だるま が でき まし た 。';
  assert.ok(conflict(built + '「 やっ た 」 と $H が 言い まし た 。 ' + completed));
  assert.ok(conflict('船 を 作り まし た 。 $F と 船 を 作る こと に し まし た 。'));
  assert.ok(conflict('絵 を 描き 始め た 。 絵 を 描く こと に し た 。'));
  assert.ok(!conflict('雪だるま を 作る こと に し た 。 作れ なかっ た 。 ' + completed));
  assert.ok(!conflict(built + '船 が 完成 し まし た 。'));
  assert.ok(!conflict(built + '溶け て しまっ た 。 翌日 、 ' + completed));
  assert.ok(!conflict('「 雪だるま を 作っ た 。 」 と 言っ た 。 ' + completed));
});

test('ranking recognizes short repeated actions and circular decisions across clauses', () => {
  for (const text of [
    '貝殻 を 拾い上げ まし た 。 そこ に は 貝殻 が あり まし た 。 その 貝殻 を 拾い上げ 、',
    'それ を 持っ て 帰り 、 家 に 持ち帰り まし た 。',
    '太陽 の 光 を 浴び て 輝い て い た 。 光 を 浴び ながら 考え た 。',
    '森 を 守る ため に 、 勇気 を 出し て 森 を 守る こと に し た 。',
    '影 は 静か に 消え て いっ た 。 影 が 消え た が 、',
    '石 を 拾っ た 。 石 を 拾い まし た 。',
    '風船 が 空 に 飛ん で いく の を 見 た 。 風船 は 空 に 飛び まし た 。',
    '話 を 聞い て 考え まし た 。 「 私 も 、 影 に 会い たい ！ 」 と 。 $H は 、 おばあさん の 話 を 聞い て 、',
  ]) assert.ok(hasRepeatedAction(text.split(' ')), text);
});

test('ranking catches completed outcomes restated as abilities or across clauses', () => {
  for (const text of [
    '$H は 新しい 友達 を 作る こと が でき まし た 。 $H は 、 貝殻 を 持っ て 、 海 の 中 で 友達 を 作り まし た 。',
    '友達 を 作っ た 。 生き物 たち と 友達 に なり 、 毎日 遊ん だ 。',
    '船 を 作り 、 船 を 作っ た 。',
    '宝物 を 見つけ た 。 宝物 を 見つける こと が でき た の です 。',
    '島 は 揺れ 、 島 が 揺れ まし た 。',
    '風船 は 高く 高く 、 高く 上がっ て いき まし た 。',
  ]) assert.ok(hasRepeatedAction(text.split(' ')), text);
});

test('ranking allows quoted echoes, changes of actor or object, plans and restarts', () => {
  for (const text of [
    '$H は 友達 を 作る こと が でき た 。 $F も 友達 を 作っ た 。',
    '船 を 作る こと が でき なかっ た 。 船 を 作っ た 。',
    '友達 を 作る こと に し た 。 友達 に なっ た 。',
    '「 友達 を 作っ た よ ！ 」 友達 に なっ た 。',
    '島 は 揺れ 、 船 が 揺れ まし た 。',
    '島 が 揺れ た 。 もう一度 島 が 揺れ た 。',
    '風船 は 高く 高く 、 空 に 上がっ た 。',
    '「 光 を 浴び た ！ 」 と 言っ た 。 光 を 浴び ながら 笑っ た 。',
    '$H は 光 を 浴び た 。 $F は 光 を 浴び た 。',
    '小鳥 が 森 へ 飛ん だ 。 小鳥 は 山 へ 飛ん だ 。',
    '貝殻 を 拾い上げ 、 石 を 拾い上げ た 。',
    '森 を 守る ため に 、 木 を 植える こと に し た 。',
    '石 を 拾う こと に し た 。 石 を 拾っ た 。',
    '石 を 拾い たかっ た 。 石 を 拾い まし た 。',
    '影 が 消え た 。 影 が 現れ 、 また 影 が 消え た 。',
    '貝殻 を 拾い上げ た 。 落とし て 、 貝殻 を 拾い上げ た 。',
    '「 うん 」 と $H が 言っ た 。 「 うん 」 と $H が 言っ た 。',
  ]) assert.ok(!hasRepeatedAction(text.split(' ')), text);
});

test('inflection checks distinguish a malformed past from a wish or a different verb', () => {
  assert.ok(conflict('空 へ 飛ん で いき た 。'));
  assert.ok(conflict('海 に 行き た 。'));
  assert.ok(!conflict('空 へ 飛ん で いっ た 。'));
  assert.ok(!conflict('海 に 行き たい 。 空 へ 飛ん で いき まし た 。'));
  assert.ok(!conflict('長く 生き た 。'));
  assert.ok(conflict('空 は 赤く て い て 、'));
  assert.ok(!conflict('空 は 赤く て 美しかっ た 。'));
  assert.ok(!conflict('空 は 赤く なっ て い て 、'));
});

const development = text => developmentScore(text.split(' '));

test('an intention needs a subsequent narrated result involving the right object', () => {
  const plan = '船 を 作る こと に し た 。 ';
  assert.ok(development(plan + '船 が 完成 し た 。') > 0);
  for (const ending of ['「 船 が でき た 。 」', '家 を 作っ た 。', '船 を 作り たい 。', '船 を 作れ なかっ た 。']) {
    assert.ok(development(plan + ending) < 0, ending);
  }
  assert.ok(development('石 を 見つけ た 。 石 を 探し 始め た 。') < 0);
  assert.ok(development('「 私 を 助け て ！ 」 と 鳥 が 言っ た 。 $H は 鳥 を 助け た 。') > 0);
  const rescue = '花 を 助ける ため に 水 を あげ た 。 ';
  assert.ok(development(rescue + '花 は 元気 に なっ た 。') > 0);
  assert.ok(development(rescue + '鳥 は 元気 に なっ た 。') < 0);
  assert.ok(development('「 山 へ 行き たい 」 山 に 着い た 。') > 0);
  assert.ok(development('「 未来 へ 行き たい 」 過去 の 世界 に 着い た 。') < 0);
});

test('ranking tracks changes to the same object across dialogue and intervening actions', () => {
  const found = '池 の 中 で 石 を 見つけ た 。 ';
  const restore = '石 を 池 に 戻し た 。 ';
  assert.ok(development(found + restore) < 0);
  assert.ok(development(found + '石 を 拾っ た 。 ' + restore) >= 0);
  assert.ok(development(restore + '水 を 家 に 運ん だ 。 石 を 庭 に 戻し た 。') < 0);
  assert.ok(development(restore + '石 を 家 に 運ん だ 。 ' + restore) >= 0);
  const reading = '手紙 を 読ん で い た 。 「 すごい ！ 」 ';
  assert.ok(development(reading + '手紙 を 開い た 。') < 0);
  assert.ok(development(reading + '本 を 開い た 。') >= 0);
  assert.ok(development(reading + '手紙 を 閉じ た 。 手紙 を 開い た 。') >= 0);
  assert.ok(development('氷 が 溶け た 。 「 氷 が 溶け ちゃう ！ 」') < 0);
  assert.ok(development('「 氷 が 溶け ちゃう ！ 」 氷 が 溶け た 。') >= 0);
  assert.ok(development('友達 に なっ た 。 「 友達 に なろ う ！ 」') < 0);
  assert.ok(development('友達 に なっ た 。 二 人 は 友達 に なり まし た 。') < 0);
  assert.ok(development('「 友達 に なろ う ！ 」 友達 に なっ た 。') >= 0);
});

test('ranking distinguishes earlier actions from future plans across verb forms', () => {
  assert.ok(development('描い た 絵 を 描く こと に し た 。') < 0);
  assert.ok(development('描い た 絵 を 飾る こと に し た 。') >= 0);
  assert.ok(development('踊り 始め た 。 踊る こと に し た 。') < 0);
  assert.ok(development('踊り 始め た 。 翌日 、 踊る こと に し た 。') >= 0);
  assert.ok(development('花 が 咲き まし た 。 花 が 咲く の を 楽しみ に し た 。') < 0);
  assert.ok(development('花 が 咲く の を 楽しみ に し た 。 花 が 咲い た 。') >= 0);
});

test('an offer is not a revelation and the source should not become the pupil', () => {
  const claim = '鳥 たち が $H に 「 道 を 知っ て いる よ 」 と 言っ た 。 ';
  assert.ok(development(claim + '$H は 鳥 たち に 道 を 教え た 。') < 0);
  assert.ok(development(claim + '鳥 たち は $H に 道 を 教え た 。') > 0);
  const offer = '「 秘密 を 教え て あげる 」 ';
  assert.ok(development(offer + '妖精 は 消え た 。') < 0);
  assert.ok(development(offer + '妖精 は 秘密 を 教え て くれ た 。') > 0);
});

test('results persist through a long book until the story establishes a restart', () => {
  const trip = '島 へ 行き まし た 。 ';
  const plan = '「 島 に 行き たい ！ 」';
  assert.ok(development(trip + plan) < 0);
  assert.ok(development(trip + '翌日 、 ' + plan + ' 島 に 着い た 。') > 0);
  const open = '本 を 開い て 、 ';
  assert.ok(development(open + '光 が 出 た 。 ' + open) < 0);
  assert.ok(development(open + '本 を 閉じ た 。 ' + open) >= 0);
  const search = '「 宝物 を 探そ う ！ 」 ';
  assert.ok(development(search + '箱 の 中 に 金貨 が 入っ て い た 。') > 0);
  assert.ok(development(search + '「 箱 の 中 に 金貨 が 入っ て い た 。 」') < 0);
  assert.ok(conflict('「 本当に ？ 」 と $H は 聞き まし た 。 「 もちろん ！ 」 と $H は 言い まし た 。'));
});

test('slow devices finish a usable book before spending more time ranking', () => {
  const proposals = [null, { score: 1 }, { score: 3 }];
  const book = generateBook({ generate: () => proposals.shift() }, [], Math.random, () => true);
  assert.deepEqual(book, { score: 1, attempts: 2 });
  assert.equal(proposals.length, 1);
});

test('v8 rejects contradictory scenes and unfinished endings', () => {
  for (const text of [
    '雨 が 降っ て い た 。 「 雨 が 降る かも しれ ない 」',
    '$H と $F は すぐ に $F の 後 を 追っ た 。',
    '山 の 頂上 に 着い た 。 二 人 は 登り 続け た 。',
    '$H は 考え た 。 近く に い た $H が 声 を かけ た 。',
    'かくれんぼ や かくれんぼ を し た 。',
    '果たして 帰れる の でしょ う か 。',
  ]) assert.ok(conflict(text), text);
  assert.ok(!conflict('頂上 に 着い た 。 翌日 、 次 の 山 を 登り 続け た 。'));
  assert.equal(readings([['を', 'を'], ['後', 'ご'], ['に', 'に']])[1][1], 'あと');
  assert.equal(readings([['水', 'すい'], ['を', 'を']])[0][1], 'みず');
});

test('the shipped Transformer samples personalized, illustrated pages within the reading bounds', async () => {
  const model = loadModel(Uint8Array.from(await readFile(modelURL)).buffer);
  const recent = [];
  for (const seed of [1, 2, 3]) {
    const book = generateBook(model, recent, stream(seed));
    assert.ok(book.pages.length >= 16 && book.pages.length <= 24);
    assert.match(book.pages.at(-1).line, /。$/u);
    const whole = book.pages.map(p => p.line).join('').replace(/[　…]/gu, '');
    assert.ok(whole.includes(book.title));
    assert.ok(whole.length > 340);
    assert.equal(whole.split('「').length, whole.split('」').length);
    assert.equal(new Set(book.pages.map(p => p.line)).size, book.pages.length);
    assert.ok(!recent.includes(book.titleId));
    recent.push(book.titleId);
    assert.match(book.title, /^[ぁ-んー]+$/u);
    assert.ok(book.pages[0].line.includes('$H'));
    let introduced = false;
    for (const p of book.pages) {
      introduced ||= p.line.includes(book.friend);
      if (!introduced) assert.equal(p.together, false);
      assert.equal(p.friend, book.friend);
      assert.match(p.line.replaceAll('$H', 'そら'), /^[ぁ-んー「」、。！？　]{8,62}$/u);
      assert.match(p.line, /[。、」！？]$/u);
      assert.equal(p.line.split('「').length, p.line.split('」').length);
      assert.ok(p.line.replaceAll('$H', 'あ'.repeat(12)).length <= 82);
      assert.ok(places.includes(p.place));
      assert.ok(p.effect === 'item' ? props.includes(p.prop) : effects.includes(p.effect));
    }
  }
});

test('both sentence stops and the end of the book come from the neural output layer', async () => {
  const bytes = Uint8Array.from(await readFile(modelURL));
  const view = new DataView(bytes.buffer);
  const vocab = JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + view.getUint32(4, true))));
  const stop = vocab.findIndex(([word]) => word === '。');
  assert.ok(stop > 3);
  assert.ok(loadModel(bytes.buffer).generate(stream(2)));
  // QT01 ends in one float32 output bias per token. Suppressing this
  // particular logit must prevent completion even with the same RNG.
  for (const id of [stop, vocab.indexOf('<end>')]) {
    const offset = bytes.length - (vocab.length - id) * 4;
    const bias = view.getFloat32(offset, true);
    view.setFloat32(offset, -1000, true);
    assert.equal(loadModel(bytes.buffer).generate(stream(2)), null);
    view.setFloat32(offset, bias, true);
  }
});

test('a matching teacher fingerprint vetoes a completed neural sample', async () => {
  const bytes = Uint8Array.from(await readFile(modelURL));
  const view = new DataView(bytes.buffer);
  const start = 12 + view.getUint32(4, true);
  assert.equal(view.getUint32(start, true), 86910);
  const book = loadModel(bytes.buffer).generate(stream(2));
  const text = book.reading.replace(/[　…。、「」！？]/gu, '');
  let hash = 2166136261;
  for (const c of text) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  view.setUint32(start + 4, hash, true);
  assert.equal(loadModel(bytes.buffer).generate(stream(2)), null);
});

test('sampling retries an invalid proposal, then fails closed after eight attempts', () => {
  let calls = 0;
  const model = { generate: () => ++calls === 2 ? { title: 'ほし', score: 3 } : null };
  assert.deepEqual(generateBook(model, []), { attempts: 2, title: 'ほし', score: 3 });
  assert.equal(generateBook(model, []), null);
  assert.equal(calls, 10);
});

test('ranking keeps a usable earlier book when later attempts score lower or fail', () => {
  const proposals = [{ score: 1 }, { score: 2 }, null, { score: 0 }, null, null, null, null];
  assert.deepEqual(generateBook({ generate: () => proposals.shift() }, []), { score: 2, attempts: 8 });
  assert.equal(proposals.length, 0);
});

test('reject malformed, oversized and truncated weights', async () => {
  assert.throws(() => loadModel(new ArrayBuffer(24)));
  assert.throws(() => loadModel(new ArrayBuffer(modelByteLimit + 1)));
  const bytes = Uint8Array.from(await readFile(modelURL));
  assert.throws(() => loadModel(bytes.buffer.slice(0, -1)));
});

let browser, preview;
const root = '/sandbox/projects/ai-picture-book/';
before(async () => {
  preview = await previewServer('.');
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await preview?.close();
});

async function open(t, init, model) {
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 412, height: 820 } });
  page.setDefaultTimeout(46000);
  const errors = [], paths = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('websocket', () => errors.push('WebSocket'));
  await page.context().route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const file = url.pathname.slice(root.length);
    if (url.origin !== preview.origin || !url.pathname.startsWith(root) || url.search
        || !['', 'app.mjs', 'shelf.mjs', 'portrait.mjs', 'character.mjs', 'art.mjs', 'style.css',
          'limits.mjs', 'model.mjs', 'worker.mjs', 'story-v8.bin', 'narration.mjs'].includes(file) || req.method() !== 'GET') {
      errors.push('unexpected network request');
      return route.abort();
    }
    paths.push(file);
    if (model && file === 'story-v8.bin') return model(route);
    if (file === 'worker.mjs') {
      // Fix only the worker's random stream, still running the real trained weights.
      const response = await route.fetch();
      return route.fulfill({ response, body:
        'let seed=78; Math.random=()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32;\n' + await response.text() });
    }
    return route.continue();
  });
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  if (init) await page.addInitScript(init);
  await page.goto(preview.origin + root);
  return { page, paths };
}

async function fits(page, width, height, count) {
  await page.setViewportSize({ width, height });
  await page.waitForFunction(n => document.querySelectorAll('article').length === n, count);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  const pic = await page.locator('article img').first().boundingBox();
  const text = await page.locator('article p').first().boundingBox();
  assert.ok(pic.width > 220 && pic.height > 140 && text.y >= pic.y + pic.height - 1);
  for (const button of await page.locator('#narration button:visible').all()) {
    const box = await button.boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= width);
  }
}

function speechFixture() {
  const local = { lang: 'ja-JP', localService: true };
  const voices = [{ lang: 'ja-JP', localService: false, default: true },
    { lang: 'ja' }, { lang: 'en-US', localService: true }, local];
  window.SpeechSynthesisUtterance = class {
    constructor(text) { this.text = text; }
  };
  const speech = window.speech = {
    voices, log: [], violations: [], current: null,
    getVoices() { return this.voices; },
    speak(u) {
      if (this.current) this.violations.push('overlap');
      if (u.voice !== local || u.lang !== 'ja-JP' || !(u.rate > .5 && u.rate < 1)) this.violations.push('voice');
      if (this.broken) throw Error();
      this.log.push(u.text);
      // Keep copies to simulate events already queued before cancellation.
      this.current = { end: u.onend, error: u.onerror };
    },
    cancel() {
      if (this.current) {
        this.late = this.current;
        this.current = null;
        this.late.error();
      }
    },
    finish() {
      const done = this.current;
      this.current = null;
      done.end();
      done.end();
      done.error();
    },
  };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: speech });
}

async function speechState(page) {
  const { log, playing, violations } = await page.evaluate(() =>
    ({ log: speech.log, playing: !!speech.current, violations: speech.violations }));
  assert.deepEqual(violations, []);
  return [log, playing];
}

test('only a gesture narrates a new book, pause retains progress and turns or exit cancel stale speech', async t => {
  const { page } = await open(t, speechFixture);
  await prepare(page);
  await page.click('#make');
  await page.click('#next');
  const count = await page.getAttribute('progress', 'max');
  const second = await page.textContent('article p');
  assert.deepEqual(await speechState(page), [[], false]);
  await page.clock.install();
  await page.getByRole('button', { name: 'よみきかせ' }).click();
  await page.click('#narrate');
  assert.deepEqual(await speechState(page), [[second], false]);
  await page.getByRole('button', { name: 'つづきから' }).click();
  await page.evaluate(() => speech.late.end());
  await page.clock.fastForward(1000);
  assert.deepEqual(await speechState(page), [[second, second], true]);
  await page.evaluate(() => {
    speech.finish();
    document.querySelector('#narrate').click();
  });
  await page.clock.fastForward(31000);
  assert.equal(await page.textContent('#position'), '2 / ' + count);
  await page.click('#narrate');
  const third = await page.textContent('article p');
  assert.equal(await page.textContent('#position'), '3 / ' + count);
  await page.keyboard.press('ArrowLeft');
  assert.deepEqual(await speechState(page), [[second, second, third], false]);
  await page.click('#narrate');
  await page.click('#stop');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'narrate');
  await page.evaluate(() => speech.late.end());
  await page.clock.fastForward(1000);
  assert.deepEqual(await speechState(page), [[second, second, third, second], false]);
  await page.click('#narrate');
  await page.click('#library');
  assert.equal((await speechState(page))[1], false);
  await page.click('#resume');
  await page.evaluate(() => speech.late.end());
  await page.clock.fastForward(1000);
  assert.equal(await page.textContent('#position'), '2 / ' + count);
  assert.equal(await page.textContent('#narrate'), 'よみきかせ');
  await page.click('#narrate');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  assert.ok(await page.isHidden('#reader'));
  assert.deepEqual(await speechState(page), [[second, second, third, second, second, second], false]);
});

test('saved books narrate both sides in order through rotation and an odd last page, then replay', async t => {
  const { page, paths } = await open(t, speechFixture);
  const lines = await page.evaluate(async () => {
    const shelf = await import('./shelf.mjs');
    const image = await new Promise(r => document.querySelector('#preview').toBlob(r, 'image/jpeg'));
    const texts = Array.from({ length: 21 }, (_, i) => 'ほし'.repeat(i + 1));
    await shelf.store({ title: 'かず', pages: texts.map(text => ({ text, image })) });
    await shelf.store({ title: 'よる', pages: [{ text: 'おやすみ', image }] });
    return texts;
  });
  await page.click('#library');
  await page.getByRole('button', { name: 'かず', exact: true }).click();
  await fits(page, 820, 412, 2);
  await page.click('#next');
  assert.deepEqual(await speechState(page), [[], false]);
  await page.clock.install();
  await page.click('#narrate');
  for (let index = 2; index < lines.length; index++) {
    assert.deepEqual(await speechState(page), [lines.slice(2, index + 1), true]);
    assert.equal(await page.textContent('article[aria-current=page] p'), lines[index]);
    if (index === 2) await fits(page, 820, 412, 2);
    if (index === 3) {
      assert.equal(await page.textContent('#position'), '3–4 / 21');
      await fits(page, 320, 640, 1);
      assert.equal(await page.textContent('#position'), '4 / 21');
      await fits(page, 1280, 720, 2);
    }
    await page.evaluate(() => speech.finish());
    await page.clock.fastForward(1000);
  }
  assert.equal(await page.textContent('#position'), '21 / 21');
  assert.ok(await page.isDisabled('#next'));
  assert.equal(await page.locator('article').count(), 1);
  await page.clock.fastForward(60000);
  assert.deepEqual(await speechState(page), [lines.slice(2), false]);
  await page.getByRole('button', { name: 'もういちど', exact: true }).click();
  assert.equal(await page.textContent('#position'), '1–2 / 21');
  await page.evaluate(() => {
    speech.finish();
    document.querySelector('#next').click();
  });
  await page.clock.fastForward(2000);
  assert.deepEqual(await speechState(page), [[...lines.slice(2), lines[0]], false]);
  await page.click('#narrate');
  await page.evaluate(() => document.dispatchEvent(new Event('freeze')));
  assert.equal(await page.textContent('#narrate'), 'つづきから');
  assert.equal((await speechState(page))[1], false);
  await page.click('#narrate');
  await page.click('#library');
  await page.getByRole('button', { name: 'よる', exact: true }).click();
  await page.waitForSelector('#reader');
  assert.equal(await page.textContent('#position'), '1 / 1');
  assert.equal((await speechState(page))[1], false);
  await page.click('#narrate');
  await page.evaluate(() => { speech.late.end(); speech.late.error(); });
  await page.clock.fastForward(1000);
  assert.deepEqual(await speechState(page), [[...lines.slice(2), lines[0], lines[2], lines[2], 'おやすみ'], true]);
  await page.evaluate(() => speech.finish());
  assert.equal(await page.textContent('#speech-status'), 'おしまい');
  assert.ok(!paths.some(path => /worker|model|bin/.test(path)));
});

test('no API, remote or missing voices, thrown, failed and stalled speech leave manual reading usable', async t => {
  const { page } = await open(t, speechFixture);
  await prepare(page);
  await page.click('#make');
  await page.waitForSelector('article img');
  const count = await page.getAttribute('progress', 'max');
  await page.clock.install();
  const first = await page.textContent('article p');
  await page.evaluate(() => { delete window.speechSynthesis; });
  await page.click('#narrate');
  assert.ok(await page.textContent('#speech-status'));
  await page.evaluate(() => {
    window.speechSynthesis = speech;
    speech.local = speech.voices.pop();
  });
  await page.click('#narrate');
  assert.deepEqual(await speechState(page), [[], false]);
  await page.evaluate(() => { speech.voices.push(speech.local); speech.broken = true; });
  await page.click('#narrate');
  await page.evaluate(() => { speech.broken = false; });
  await page.click('#narrate');
  await page.evaluate(() => speech.current.error());
  assert.ok(await page.textContent('#speech-status'));
  await page.click('#narrate');
  await page.clock.fastForward(31000);
  assert.ok(await page.textContent('#speech-status'));
  await page.click('#narrate');
  await page.evaluate(() => { speech.voices.pop(); speech.finish(); });
  await page.clock.fastForward(1000);
  assert.deepEqual(await speechState(page), [[first, first, first], false]);
  assert.ok(await page.textContent('#speech-status'));
  await page.click('#next');
  assert.equal(await page.textContent('#position'), '2 / ' + count);
  assert.equal(await page.textContent('#speech-status'), '');
});

async function snapshot(page) {
  await page.waitForSelector('article img');
  return page.evaluate(async () => {
    const image = document.querySelector('article img');
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 720;
    canvas.getContext('2d').drawImage(image, 0, 0);
    const bytes = canvas.getContext('2d').getImageData(0, 0, 960, 720).data;
    return [document.querySelector('article p').textContent,
      [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]];
  });
}

test('local portrait, literal name, turns, rotation, atomic save, reload without inference and deletion', async t => {
  const { page, paths } = await open(t);
  assert.ok(await page.isDisabled('#make'));
  const name = '<b>そら</b>';
  const before = await page.locator('#preview').evaluate(canvas => canvas.toDataURL());
  await prepare(page, name);
  assert.ok(await page.locator('#preview').evaluate((canvas, prev) => canvas.toDataURL() !== prev, before));
  await page.click('#make');
  await page.waitForSelector('article img');
  assert.ok(await page.isHidden('#name'));
  assert.equal(await page.locator('article b').count(), 0);
  const first = await snapshot(page);
  assert.ok(first[0].includes(name));
  assert.deepEqual(await page.evaluate(() => indexedDB.databases()), []);
  await fits(page, 390, 800, 1);
  const count = Number(await page.getAttribute('progress', 'max'));
  assert.ok(count >= 16 && count <= 24);
  assert.equal(await page.getAttribute('progress', 'value'), String(count));
  const session = await page.context().newCDPSession(page);
  const touch = (type, points) => session.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  await touch('touchStart', [{ x: 320, y: 285 }]);
  await touch('touchMove', [{ x: 60, y: 290 }]);
  await touch('touchEnd', []);
  await session.detach();
  assert.equal(await page.textContent('#position'), '2 / ' + count);
  await page.keyboard.press('ArrowRight');
  await fits(page, 820, 412, 2);
  assert.equal(await page.textContent('#position'), '3–4 / ' + count);
  for (let i = 4; i < count; i += 2) await page.keyboard.press('ArrowRight');
  assert.ok(await page.isDisabled('#next'));
  assert.equal(await page.textContent('#position'), (count % 2 ? count : (count - 1) + '–' + count) + ' / ' + count);
  await fits(page, 1280, 720, count % 2 || 2);
  await page.click('#prev');
  await page.click('#save');
  await page.getByText('ほぞんずみ').waitFor();
  assert.equal(paths.filter(path => path === 'story-v8.bin').length, 1);
  const savedKeys = await page.evaluate(async () => {
    const shelf = await import('./shelf.mjs');
    const [cover] = await shelf.list();
    const book = await shelf.read(cover.id);
    return [Object.keys(cover).sort(), Object.keys(book).sort(),
      ...book.pages.map(p => [...Object.keys(p).sort(), p.image.type])];
  });
  assert.deepEqual(savedKeys, [['id', 'image', 'title'], ['pages', 'title'],
    ...Array(count).fill(['alt', 'image', 'text', 'image/jpeg'])]);
  paths.length = 0;
  await page.reload();
  await page.click('#library');
  await page.click('.cover');
  assert.deepEqual(await snapshot(page), first);
  assert.ok(await page.isDisabled('#save'));
  assert.ok(!paths.includes('worker.mjs') && !paths.includes('story-v8.bin'));
  await page.click('#library');
  page.once('dialog', d => d.dismiss());
  await page.click('.remove');
  page.once('dialog', d => d.accept());
  await page.click('.remove');
  await page.getByText('まだ えほんが ないよ').waitFor();
});

test('camera follows a gesture and stops on capture, cancel, late permission and page exit', async t => {
  const { page } = await open(t, () => {
    window.tracks = [];
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = window.cameraFrame;
      const stream = canvas.captureStream();
      window.tracks.push(...stream.getTracks());
      canvas.getContext('2d').fillRect(0, 0, 5, 5);
      if (window.delay) await new Promise(resolve => { window.release = resolve; });
      return stream;
    };
  });
  const file = await portraitFile(page);
  await page.evaluate(async bytes => {
    const frame = window.cameraFrame = document.createElement('canvas');
    frame.width = frame.height = 384;
    const bitmap = await createImageBitmap(new Blob([bytes]));
    frame.getContext('2d').drawImage(bitmap, 0, 0);
    bitmap.close();
  }, new Uint8Array(file.buffer));
  const states = () => page.evaluate(() => tracks.map(t => t.readyState));
  assert.deepEqual(await states(), []);
  await page.click('#take');
  await page.click('#snap');
  await page.click('#use');
  assert.deepEqual(await states(), ['ended']);
  await page.fill('#name', 'そら');
  assert.ok(await page.isEnabled('#make'));
  await page.click('#take');
  await page.keyboard.press('Escape');
  await page.evaluate(() => { window.delay = true; });
  await page.click('#take');
  await page.click('#dismiss');
  await page.evaluate(() => { window.release(); window.delay = false; });
  assert.deepEqual(await states(), ['ended', 'ended', 'ended']);
  await page.click('#take');
  await page.waitForSelector('#snap:enabled');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  assert.equal((await states()).at(-1), 'ended');
  assert.ok(await page.isDisabled('#make'));
});

test('corrupt weights fail closed, retry generates, quota and blocked shelf preserve reading', async t => {
  let bad = true;
  const { page } = await open(t, null, route => bad ? route.fulfill({ body: 'bad model' }) : route.continue());
  await prepare(page);
  await page.click('#make');
  await page.waitForSelector('#error:not(:empty)');
  assert.equal(await page.locator('article').count(), 0);
  bad = false;
  await page.click('#make');
  await page.waitForSelector('#save');
  await page.evaluate(() => {
    IDBObjectStore.prototype.add = function () { if (this.name === 'covers') this.transaction.abort(); };
  });
  await page.click('#save');
  await page.getByText('ほぞん できませんでした。').waitFor();
  assert.ok(await page.isEnabled('#save'));
  await page.click('#again');
  await page.waitForSelector('#reader');
  await page.evaluate(() => {
    indexedDB.open = () => { throw new DOMException('blocked', 'SecurityError'); };
  });
  await page.click('#library');
  await page.getByText('ほんだなを ひらけませんでした。').waitFor();
});

test('cancel and timeout both terminate a stalled worker', async t => {
  const { page } = await open(t, () => {
    window.stops = 0;
    window.Worker = class {
      postMessage() {}
      terminate() { window.stops++; }
    };
    const timer = window.setTimeout;
    window.setTimeout = (fn, ms, ...args) => {
      if (ms === 45000) window.expire = fn;
      return timer(fn, ms, ...args);
    };
  });
  await prepare(page);
  await page.click('#make');
  await page.click('#cancel');
  await page.click('#make');
  await page.evaluate(() => window.expire());
  assert.equal(await page.evaluate(() => window.stops), 2);
  assert.ok(await page.isEnabled('#make'));
  assert.ok(await page.textContent('#error'));
});

test('cancelling during encoding discards the late JPEG and a failed encoder allows retry', async t => {
  const { page } = await open(t);
  await prepare(page);
  await page.evaluate(() => {
    const encode = HTMLCanvasElement.prototype.toBlob;
    window.calls = 0;
    HTMLCanvasElement.prototype.toBlob = function (done, ...args) {
      if (++window.calls === 2) encode.call(this, image => { window.release = () => done(image); }, ...args);
      else if (window.calls > 2) done(null);
      else encode.call(this, done, ...args);
    };
  });
  await page.click('#make');
  await page.waitForFunction(() => window.release);
  assert.equal(await page.getAttribute('progress', 'value'), '1');
  await page.click('#cancel');
  await page.evaluate(() => window.release());
  assert.equal(await page.evaluate(() => window.calls), 2);
  assert.ok(await page.isHidden('#reader'));
  assert.equal(await page.textContent('#error'), '');
  await page.click('#make');
  await page.waitForSelector('#error:not(:empty)');
  assert.ok(await page.isEnabled('#make'));
  assert.deepEqual(await page.evaluate(() => indexedDB.databases()), []);
});

test('shelf rejects excess pages, image bytes and per-book totals without leaving a cover', async t => {
  const { page } = await open(t);
  const rejected = await page.evaluate(async () => {
    const shelf = await import('./shelf.mjs');
    const results = [];
    for (const [count, size] of [[25, 1], [6, shelf.pageLimit + 1], [24, shelf.pageLimit]]) {
      const image = new Blob([new Uint8Array(size)], { type: 'image/jpeg' });
      const pages = Array(count).fill({ text: 'はな', image });
      results.push(await shelf.store({ title: 'そら', pages }).then(() => false, () => true));
    }
    return [...results, (await shelf.list()).length];
  });
  assert.deepEqual(rejected, [true, true, true, 0]);
});

test('gallery is inert, deterministic and never consults a camera, model or player storage', async t => {
  const { page, paths } = await open(t, () => {
    window.__sandboxCapture = true;
    window.access = [];
    for (const key of ['localStorage', 'sessionStorage', 'indexedDB', 'Worker', 'speechSynthesis', 'SpeechSynthesisUtterance']) {
      Object.defineProperty(window, key, { get() { window.access.push(key); } });
    }
    navigator.mediaDevices.getUserMedia = () => window.access.push('camera');
  });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.reload();
  const images = () => page.evaluate(() => Array.from(document.querySelectorAll('article canvas'), c => c.toDataURL()));
  const original = await images();
  assert.equal(original.length, 2);
  assert.ok(await page.evaluate(() => document.body.inert));
  assert.ok(await page.isHidden('#narrate'));
  assert.deepEqual(await page.evaluate(() => window.access), []);
  await page.reload();
  assert.ok((await images()).every((img, i) => img === original[i]));
  assert.ok(!paths.some(path => /worker|model|bin/.test(path)));
});

test('concurrent saves respect the shelf limit and a deleted slot can be reused', async t => {
  const { page } = await open(t);
  const result = await page.evaluate(async () => {
    const shelf = await import('./shelf.mjs');
    const image = await new Promise(resolve => document.querySelector('#preview').toBlob(resolve, 'image/jpeg', .3));
    const book = { title: 'そら', pages: Array(6).fill({ text: 'そら', image }) };
    const writes = await Promise.all(Array.from({ length: shelf.bookLimit + 1 }, () => shelf.store(book)));
    const items = await shelf.list();
    await shelf.remove(items[0].id);
    return [writes.filter(Boolean).length, items.length, await shelf.store(book), (await shelf.list()).length];
  });
  assert.deepEqual(result, [12, 12, true, 12]);
});

async function narrateAll(page, lines) {
  await page.clock.install();
  await page.click('#narrate');
  for (const text of lines) {
    assert.equal(await page.textContent('article[aria-current=page] p'), text);
    await page.evaluate(() => speech.finish());
    await page.clock.fastForward(1000);
  }
  await page.clock.fastForward(30000);
  assert.deepEqual(await speechState(page), [lines, false]);
  assert.equal(await page.textContent('#speech-status'), 'おしまい');
  assert.ok(await page.isDisabled('#next'));
}

test('a full shelf lets the reader free space and explicitly save the same illustrated book', async t => {
  const { page, paths } = await open(t, speechFixture);
  const limit = await page.evaluate(async () => {
    const shelf = await import('./shelf.mjs');
    const image = await new Promise(resolve => document.querySelector('#preview').toBlob(resolve, 'image/jpeg', .3));
    const pages = Array(6).fill({ text: 'もり', image });
    await Promise.all(Array.from({ length: shelf.bookLimit }, (_, i) => shelf.store({ title: 'もり' + i, pages })));
    return shelf.bookLimit;
  });
  async function readAll() {
    const pages = [await snapshot(page)];
    while (await page.isEnabled('#next')) {
      assert.ok(pages.length < 24);
      await page.click('#next');
      pages.push(await snapshot(page));
    }
    return pages;
  }
  await prepare(page);
  await page.click('#make');
  const original = await readAll();
  const title = await page.textContent('#reader h1');
  paths.length = 0;
  await page.click('#save');
  await page.getByText('ほんだなが いっぱいです。').waitFor();
  await page.click('#library');
  page.once('dialog', d => d.accept());
  await page.locator('.remove').first().click();
  await page.waitForFunction(n => document.querySelectorAll('.cover').length === n, limit - 1);
  await page.getByRole('button', { name: 'えほんに もどる' }).click();
  assert.equal(await page.textContent('#position'), original.length + ' / ' + original.length);
  assert.deepEqual(await snapshot(page), original.at(-1));
  const remaining = await page.evaluate(async () => {
    const shelf = await import('./shelf.mjs');
    return (await shelf.list()).map(item => item.title);
  });
  assert.equal(remaining.length, limit - 1);
  assert.ok(!remaining.includes(title));
  await page.click('#save');
  await page.getByText('ほぞんずみ').waitFor();
  await page.click('#library');
  assert.ok(await page.isHidden('#resume'));
  await page.reload();
  await page.click('#library');
  await page.getByRole('button', { name: title, exact: true }).click();
  assert.deepEqual(await readAll(), original);
  await page.click('#library');
  await page.getByRole('button', { name: title, exact: true }).click();
  await narrateAll(page, original.map(([line]) => line));
  assert.ok(!paths.includes('worker.mjs') && !paths.includes('story-v8.bin'));
});

test('denied camera, bad file and canceled decode allow local recovery', async t => {
  const { page } = await open(t, () => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('denied', 'NotAllowedError'); };
  });
  await page.click('#take');
  await page.waitForSelector('#error:not(:empty)');
  await page.locator('#file').setInputFiles({ buffer: Buffer.from('bad'), name: 'bad.jpg', mimeType: 'image/jpeg' });
  await page.waitForSelector('#error:not(:empty)');
  await page.evaluate(() => {
    const decode = window.createImageBitmap;
    window.createImageBitmap = () => new Promise(resolve => {
      window.createImageBitmap = decode;
      window.resume = () => resolve({ close() { window.released = true; } });
    });
  });
  await page.locator('#file').setInputFiles({ buffer: Buffer.from('late'), name: 'late.png', mimeType: 'image/png' });
  await page.click('#dismiss');
  await page.evaluate(() => window.resume());
  assert.ok(await page.evaluate(() => window.released));
  await prepare(page);
  assert.ok(await page.isEnabled('#make'));
});

// Exercise the renderer independently of which words the language model samples.
function scene(effect, overrides = {}) {
  return { place: 'おか', friend: 'ねこ', pose: 'look', side: 'left', effect, ...overrides };
}

const tower = ['darkClock', 'starClock', 'starClockLater']
  .map(effect => scene(effect, { place: 'まち', night: true }));

test('the night tower hides its hands until two stars light the tips and move', async t => {
  const scenes = tower;
  const { page } = await open(t);
  const views = await page.evaluate(async scenes => {
    const { paint } = await import('./art.mjs');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    function matches(x, y, rgb) {
      const pixel = ctx.getImageData(x, y, 1, 1).data;
      return rgb.every((v, i) => Math.abs(pixel[i] - v) < 17);
    }
    const cream = [255, 243, 207], gold = [255, 187, 41];
    return scenes.map((scene, i) => {
      paint(canvas, scene, null, [1, 16, 17][i]);
      // Probe the rim, the dial center and both hands at 10:10 and 10:15.
      return [matches(481, 232, cream), matches(481, 296, [57, 59, 109]),
        matches(455, 278, gold) && matches(472, 290, cream),
        matches(518, 274, gold) && matches(500, 285, cream),
        matches(524, 296, gold) && matches(502, 296, cream)];
    });
  }, scenes);
  assert.deepEqual(views, [
    [true, true, false, false, false],
    [true, false, true, true, false],
    [true, false, true, false, true],
  ]);
});

test('the ordinary tower reads one and the blue tower hides its hands until the stars arrive', async t => {
  const clocks = ['left', 'right', 'close'].map(side => scene('clock', { place: 'まち', side }));
  const pages = [clocks[0], ...tower];
  const { page } = await open(t);
  const result = await page.evaluate(async ({ clocks, pages }) => {
    const { paint } = await import('./art.mjs');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    // The dial center is (481, 221). Check the hands along the 12 and 1
    // o'clock radii, their relative lengths, and the formerly wrong quadrant.
    function ink(x, y) {
      const [r, g, b] = ctx.getImageData(x, y, 1, 1).data;
      return Math.max(r, g, b) < 110;
    }
    function readsOne(scene, i = 0) {
      paint(canvas, scene, null, i);
      return ink(481, 199) && ink(488, 208) && !ink(492, 201) && !ink(496, 225);
    }
    return {
      ordinary: clocks.every(scene => readsOne(scene)),
      // The opening dial is a positive control. Page 3 used to repeat it.
      blueTower: pages.flatMap((scene, i) => readsOne(scene, i) ? [i + 1] : []),
    };
  }, { clocks, pages });
  assert.deepEqual(result, { ordinary: true, blueTower: [1] });
});

test('the blue flower stays visible in and above the water', async t => {
  const flowers = ['left', 'right', 'close'].map(side =>
    ['item', 'item', 'stream'].map(effect => scene(effect, { prop: 'あおいはな', side })));
  const { page } = await open(t);
  const blue = await page.evaluate(async flowers => {
    const { paint } = await import('./art.mjs');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    function bluePixels(y, height) {
      const pixels = ctx.getImageData(416, y, 128, height).data;
      let count = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const [r, g, b] = pixels.subarray(i, i + 3);
        if (b > 185 && b > g + 65 && b > r + 100) count++;
      }
      return count;
    }
    return flowers.every(pages => pages.every((scene, i) => {
      paint(canvas, scene);
      return i < 2 ? bluePixels(185, 340) > 3000
        : bluePixels(490, 132) > 3000 && bluePixels(645, 75) > 1200;
    }));
  }, flowers);
  assert.ok(blue);
});

test('counted objects, colors, tree silhouette and worn glasses reach the canvas', async t => {
  const scenes = [
    scene('hangingSeed'), scene('leafSeed'), scene('seedStar'), scene('fruitPair'),
    scene('whiteBird'), scene('silverOak'), scene('treeShadow'), scene('glasses', { pose: 'wave' }),
    ...['left', 'close', 'right'].map(side => scene('sprout', { side })),
    scene('sprout', { pose: 'wave' }), scene('sprout', { pose: 'give' }), scene('seed'),
  ].map((s, i) => [s, i]);
  const { page } = await open(t);
  const result = await page.evaluate(async scenes => {
    const { paint } = await import('./art.mjs');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const draw = i => paint(canvas, scenes[i][0], null, scenes[i][1]);
    // Allow for the paper grain. Probe the foreground independently of the cue names.
    function pixels(x, y, width, height, rgb) {
      const data = ctx.getImageData(x, y, width, height).data;
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (rgb.every((v, j) => Math.abs(data[i + j] - v) < 17)) count++;
      }
      return count;
    }
    const grain = [150, 88, 44], red = [231, 74, 49], navy = [37, 71, 88];
    const singles = [0, 1].every(i => {
      draw(i);
      const area = pixels(400, 495, 160, 90, grain);
      return area > 800 && area < 1300;
    });
    draw(2);
    const star = [[480, 462], [524, 494], [507, 545], [453, 545], [436, 494]]
      .every(([x, y]) => pixels(x - 12, y - 12, 24, 24, grain) > 300)
      && pixels(470, 498, 20, 20, grain) === 0;
    draw(3);
    const fruit = [442, 536].every(x => pixels(x - 25, 170, 50, 50, red) > 1800)
      && [381, 597].every(x => pixels(x - 15, 170, 30, 50, [121, 83, 62]) > 550);
    draw(4);
    const bird = pixels(465, 123, 65, 65, [255, 255, 255]) > 2000;
    draw(5);
    const silver = pixels(400, 105, 180, 130, [185, 201, 218]) > 16000;
    draw(6);
    const shade = [68, 57, 81];
    const tree = pixels(470, 480, 20, 40, shade) > 650 && pixels(375, 570, 210, 55, shade) > 9500;
    draw(7);
    const glasses = [275, 345].every(x => pixels(x - 15, 324, 30, 10, navy) > 100);
    const sprouts = [8, 9, 10, 11, 12].every(i => {
      draw(i);
      return pixels(485, 460, 40, 40, [108, 173, 88]) > 900 && pixels(420, 520, 130, 35, grain) === 0;
    });
    draw(13);
    const seeds = pixels(420, 520, 130, 50, grain) > 3000;
    return { singles, star, fruit, bird, silver, tree, glasses, sprouts, seeds };
  }, scenes);
  assert.deepEqual(result, { singles: true, star: true, fruit: true, bird: true, silver: true, tree: true, glasses: true,
    sprouts: true, seeds: true });
});

test('three ants cross the branch and only the last leap puts two carp in the sky', async t => {
  const spreads = effects => effects.map((effect, i) =>
    [scene(effect, { pose: ['wave', 'look', 'give', 'wave'][i] }), i]);
  const ants = spreads(['ants', 'ants', 'antBridge', 'antBridge']);
  const carp = spreads(['pondCarp', 'pondCarp', 'carpKite', 'carpLeap']);
  const { page } = await open(t);
  const result = await page.evaluate(async ({ ants, carp }) => {
    const { paint } = await import('./art.mjs');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const ink = [66, 47, 50];
    function pixels(x, y, width, height, color) {
      const data = ctx.getImageData(x, y, width, height).data;
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (color.every((v, j) => Math.abs(data[i + j] - v) <= 14)) count++;
      }
      return count;
    }
    const crossing = ants.map(([scene, i]) => {
      paint(canvas, scene, null, i);
      // Count separate silhouettes along the entire bank, including the bridge.
      const bodies = [];
      for (let x = 0; x < canvas.width; x += 4) {
        if (pixels(x, 630, 4, 36, ink) < 20) continue;
        if (!bodies.length || x - bodies.at(-1) > 8) bodies.push(x);
        else bodies[bodies.length - 1] = x;
      }
      return [bodies.length, bodies[0] > 500, pixels(400, 678, 160, 8, [151, 83, 44]) > 1000];
    });
    const flight = carp.map(([scene, i]) => {
      paint(canvas, scene, null, i);
      // The kite has a blue body, forked tail and eye. Locate the real
      // carp by its orange fin at the pond or in the sky above it.
      const kite = pixels(408, 66, 180, 110, [23, 97, 173]) > 7000
        && pixels(350, 82, 65, 110, [33, 172, 189]) > 2000
        && pixels(531, 89, 22, 22, ink) > 200;
      const fin = [255, 148, 57];
      const pond = pixels(380, 440, 210, 270, fin);
      const sky = pixels(380, 170, 210, 180, fin);
      // Bound the total area to one set of fins and reject the old school of red fish.
      const single = pond + sky > 2000 && pond + sky < 2500;
      const extraFish = pixels(0, 0, 960, 180, [231, 74, 49]) > 1000;
      return [kite, single && !extraFish, sky > 1500];
    });
    return { crossing, flight };
  }, { ants, carp });
  assert.deepEqual(result.crossing, [[3, false, false], [3, false, false], [3, false, true], [3, true, true]]);
  assert.deepEqual(result.flight, [[false, true, false], [false, true, false], [true, true, false], [true, true, true]]);
});

test('all scene cues render distinctly on a fixed stage and fit the saved JPEG limit', async t => {
  const { page } = await open(t);
  const result = await page.evaluate(async ({ places, props, effects }) => {
    const { paint, sample } = await import('./art.mjs');
    const { pageLimit } = await import('./shelf.mjs');
    const canvas = document.createElement('canvas');
    const hashes = new Set();
    const scenes = [
      ...places.map(place => ({ place })),
      ...props.map(prop => ({ prop, effect: 'item' })),
      ...effects.filter(effect => effect !== 'clear').map(effect => ({ effect, prop: 'りんご' })),
    ];
    for (const scene of scenes) {
      paint(canvas, { ...sample, ...scene });
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .9));
      if (!blob || blob.size > pageLimit) return scene;
      const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
      hashes.add(String(new Uint8Array(hash)));
    }
    return hashes.size === scenes.length;
  }, { places, props, effects });
  assert.equal(result, true);
});

test('legacy shelf records open, narrate unchanged and delete without the generator', async t => {
  const { page, paths } = await open(t, speechFixture);
  await page.evaluate(async () => {
    const image = await new Promise(resolve => document.querySelector('#preview').toBlob(resolve, 'image/jpeg'));
    const title = 'そらと うさぎ';
    const pages = ['そらは　うさぎに　あいました。', 'おはよう。', 'どうぞ。', 'ありがとう。', 'またね。', 'おやすみ。']
      .map(text => ({ image, text, alt: 'もりの そらと うさぎ' }));
    await new Promise((resolve, reject) => {
      const req = indexedDB.open('sandbox-picture-books', 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('books').add({ title, pages }, 'old');
        req.result.createObjectStore('covers').add({ title, image, id: 'old' }, 'old');
      };
      req.onerror = reject;
      req.onsuccess = () => { req.result.close(); resolve(); };
    });
  });
  await page.click('#library');
  await page.click('.cover');
  assert.equal(await page.textContent('article p'), 'そらは　うさぎに　あいました。');
  assert.equal(await page.getAttribute('article img', 'alt'), 'もりの そらと うさぎ');
  await narrateAll(page, ['そらは　うさぎに　あいました。', 'おはよう。', 'どうぞ。', 'ありがとう。', 'またね。', 'おやすみ。']);
  await page.click('#library');
  page.once('dialog', dialog => dialog.accept());
  await page.click('.remove');
  await page.getByText('まだ えほんが ないよ').waitFor();
  assert.ok(!paths.some(path => /worker|model|bin/.test(path)));
});

test('changing the portrait changes the illustration but preserves the seeded story', async t => {
  const { page } = await open(t);
  async function firstPage(index) {
    await prepare(page, 'そら', index);
    await page.click('#make');
    const [text, pixels] = await snapshot(page);
    return { title: await page.textContent('#reader h1'), text, pixels };
  }
  const bob = await firstPage(0);
  await page.reload(); // Clear recent titles so the worker repeats the same draw.
  const curls = await firstPage(2);
  assert.equal(bob.title, curls.title);
  assert.equal(bob.text, curls.text);
  assert.notDeepEqual(bob.pixels, curls.pixels);
});

test('repeat books vary even with the same seed and send only recent token IDs', async t => {
  const { page } = await open(t, () => {
    window.starts = [];
    window.Worker = class extends Worker {
      postMessage(...args) {
        window.starts.push(structuredClone(args));
        super.postMessage(...args);
      }
    };
  });
  await prepare(page);
  const titles = new Set();
  for (let i = 0; i < 3; i++) {
    await page.click(i ? '#again' : '#make');
    await page.waitForSelector('article img');
    titles.add(await page.textContent('#reader h1'));
  }
  assert.equal(titles.size, 3);
  const messages = await page.evaluate(() => window.starts);
  assert.ok(messages.every(args => args.length === 1 && Array.isArray(args[0])));
  const starts = messages.map(([ids]) => ids);
  assert.deepEqual(starts.map(ids => ids.length), [0, 1, 2]);
  assert.ok(starts.flat().every(Number.isInteger));
  assert.deepEqual(await page.evaluate(async () => [localStorage.length, sessionStorage.length, ...await indexedDB.databases()]), [0, 0]);
});

test('four crops produce distinct, stable drawing parameters and scene-driven expressions', async t => {
  const { page } = await open(t);
  const portraits = [];
  for (let i = 0; i < 4; i++) {
    await page.locator('#file').setInputFiles(await portraitFile(page, i));
    await page.waitForSelector('#use:enabled');
    const result = await page.evaluate(async () => {
      const { fromCrop } = await import('./character.mjs');
      const { paint, sample, expression } = await import('./art.mjs');
      const crop = document.querySelector('.frame canvas');
      const character = fromCrop(crop);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      ctx.drawImage = () => { throw Error('bitmap pasted on page'); };
      const scenes = [sample, { ...sample, pose: 'look', effect: 'rain' },
        { ...sample, pose: 'look', effect: 'item' }, { ...sample, effect: 'sleep' },
        { ...sample, pose: 'jump' }, { ...sample, effect: 'notes' }];
      const moods = scenes.map(expression);
      async function face(scene) {
        paint(canvas, scene, character);
        const bytes = ctx.getImageData(237, 312, 140, 106).data;
        return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].join();
      }
      const first = await face(sample);
      // Singing changes the mouth without changing the body or framing.
      const singing = await face(scenes.at(-1));
      scenes.forEach((scene, n) => paint(canvas, scene, character, n));
      return { character, repeat: fromCrop(crop), frozen: Object.isFrozen(character),
        first, singing, last: await face(sample), moods };
    });
    assert.ok(result.character && result.frozen);
    assert.deepEqual(result.character, result.repeat);
    assert.deepEqual(result.moods, ['smile', 'concern', 'surprise', 'sleep', 'joy', 'sing']);
    assert.equal(result.first, result.last);
    assert.notEqual(result.first, result.singing);
    portraits.push(result);
    await page.click('#use');
    assert.ok(await page.isHidden('#portrait'));
    assert.ok(await page.locator('.frame canvas').evaluate(c =>
      c.getContext('2d').getImageData(0, 0, 384, 384).data.every(v => v === 0)));
  }
  assert.equal(new Set(portraits.map(p => p.first)).size, 4);
  assert.deepEqual(portraits.map(p => p.character.style), ['bangs', 'tuft', 'curls', 'swept']);
  assert.ok(portraits[0].character.jaw > portraits[1].character.jaw);
  assert.ok(portraits[2].character.spacing > portraits[0].character.spacing);
  assert.equal(portraits[3].character.length, 'long');
});

test('poor framing and unavailable pixel access give a recoverable retry', async t => {
  const { page } = await open(t);
  await page.fill('#name', 'そら');
  await page.locator('#file').setInputFiles(await portraitFile(page));
  await page.waitForSelector('#use:enabled');
  await page.locator('.frame canvas').evaluate(c => c.getContext('2d').fillRect(0, 0, 384, 384));
  await page.click('#use');
  assert.ok(await page.isVisible('#retry:not(:empty)'));
  assert.ok(await page.isDisabled('#make'));
  await page.locator('input[type=range]').press('ArrowRight');
  await page.evaluate(() => {
    const original = CanvasRenderingContext2D.prototype.getImageData;
    CanvasRenderingContext2D.prototype.getImageData = function () {
      CanvasRenderingContext2D.prototype.getImageData = original;
      throw new DOMException('unavailable');
    };
  });
  await page.click('#use');
  assert.ok(await page.isVisible('#error:not(:empty)'));
  assert.ok(await page.isDisabled('#make'));
  await prepare(page);
  assert.ok(await page.isEnabled('#make'));
});

test('a pre-illustration shelf book opens byte-for-byte without portrait or story processing', async t => {
  const { page, paths } = await open(t);
  const oldImage = await readFile(new URL('../docs/portrait-before1.jpg', import.meta.url));
  await page.evaluate(async bytes => {
    const shelf = await import('./shelf.mjs');
    const image = new Blob([bytes], { type: 'image/jpeg' });
    await shelf.store({ title: 'そら', pages: Array(6).fill({ text: 'もり', alt: 'そら', image }) });
  }, new Uint8Array(oldImage));
  await page.reload();
  await page.evaluate(() => {
    CanvasRenderingContext2D.prototype.getImageData = () => { throw Error('unexpected readback'); };
    const create = URL.createObjectURL;
    window.images = new Map();
    URL.createObjectURL = blob => {
      const url = create(blob);
      window.images.set(url, blob);
      return url;
    };
  });
  await page.click('#library');
  await page.click('.cover');
  const bytes = await page.locator('article img').evaluate(async image =>
    new Uint8Array(await window.images.get(image.src).arrayBuffer()));
  assert.ok(oldImage.equals(bytes));
  assert.equal(await page.textContent('article p'), 'もり');
  assert.ok(!paths.includes('worker.mjs') && !paths.includes('story-v8.bin'));
});
