import assert from 'node:assert/strict';
import test from 'node:test';
import { isSolved, shuffledOrder, solvedOrder, swap } from '../projects/photo-puzzle/puzzle.mjs';

test('shuffle always produces all nine pieces in a non-solved order', () => {
  let seed = 31;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  for (let run = 0; run < 100; run++) {
    const order = shuffledOrder(random);
    assert.equal(isSolved(order), false);
    assert.deepEqual([...order].sort(), solvedOrder);
  }
  // A Fisher–Yates pass which picks every piece in place still produces a puzzle.
  const order = shuffledOrder(() => 0.999);
  assert.equal(isSolved(order), false);
  assert.deepEqual([...order].sort(), solvedOrder);
});

test('any two positions can be swapped and completion requires every piece in place', () => {
  assert.equal(isSolved([]), false);
  assert.equal(isSolved(solvedOrder), true);
  for (let first = 0; first < solvedOrder.length; first++) {
    for (let second = first + 1; second < solvedOrder.length; second++) {
      const order = [...solvedOrder];
      swap(order, first, second);
      assert.deepEqual(order, solvedOrder.map(position =>
        position === first ? second : position === second ? first : position));
      assert.equal(isSolved(order), false);
      swap(order, first, second);
      assert.equal(isSolved(order), true);
    }
  }
});
