export const SIDE = 3;
export const solvedOrder = Object.freeze(Array.from({ length: SIDE ** 2 }, (_, index) => index));

export function isSolved(order) {
  return order.length === solvedOrder.length && order.every((piece, position) => piece === position);
}

export function swap(order, first, second) {
  [order[first], order[second]] = [order[second], order[first]];
}

export function shuffledOrder(random = Math.random) {
  const order = [...solvedOrder];
  for (let index = order.length - 1; index > 0; index--) {
    swap(order, index, Math.floor(random() * (index + 1)));
  }
  if (isSolved(order)) swap(order, 0, order.length - 1);
  return order;
}
