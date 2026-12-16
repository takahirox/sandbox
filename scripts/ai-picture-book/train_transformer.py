"""Train and export a causal picture-book Transformer with MLX."""
import json
import math
import struct
import sys
import time
from pathlib import Path

import mlx.core as mx
import mlx.nn as nn
import mlx.optimizers as optim
import numpy as np

from stories import LIMIT, fingerprint

WIDTH, HEADS, DEPTH = 192, 6, 4


class Block(nn.Module):
    def __init__(self):
        super().__init__()
        self.norm = nn.RMSNorm(WIDTH)
        self.qkv = nn.Linear(WIDTH, 3*WIDTH, bias=False)
        self.rope = nn.RoPE(WIDTH//HEADS, traditional=True)
        self.out = nn.Linear(WIDTH, WIDTH, bias=False)
        self.pre = nn.RMSNorm(WIDTH)
        self.up = nn.Linear(WIDTH, 3*WIDTH, bias=False)
        self.down = nn.Linear(3*WIDTH, WIDTH, bias=False)

    def __call__(self, x):
        b, t, d = x.shape
        q, k, v = self.qkv(self.norm(x)).reshape(b, t, 3, HEADS, d//HEADS).transpose(2, 0, 3, 1, 4)
        y = mx.fast.scaled_dot_product_attention(self.rope(q), self.rope(k), v,
                                                scale=(d//HEADS)**-.5, mask='causal')
        x = x + self.out(y.transpose(0, 2, 1, 3).reshape(b, t, d))
        return x + self.down(nn.silu(self.up(self.pre(x))))


class Transformer(nn.Module):
    def __init__(self, size):
        super().__init__()
        self.embedding = nn.Embedding(size, WIDTH)
        self.dropout = nn.Dropout(.10)
        self.blocks = [Block() for _ in range(DEPTH)]
        self.norm = nn.RMSNorm(WIDTH)
        self.head = nn.Linear(WIDTH, size)

    def __call__(self, ids):
        x = self.dropout(self.embedding(ids))
        for block in self.blocks:
            x = block(x)
        return self.head(self.norm(x))


def export(model, vocab, path, teacher=()):
    # QT01 has little-endian row scales followed by signed bytes per matrix.
    def floats(a):
        f.write(np.asarray(a.astype(mx.float32), dtype='<f4').tobytes())

    def matrix(layer):
        w = layer.weight.astype(mx.float32)
        scale = mx.maximum(mx.max(mx.abs(w), axis=1), 1e-7)/127
        floats(scale)
        f.write(np.array(mx.round(w/scale[:, None]).astype(mx.int8)).tobytes())

    with path.open('wb') as f:
        f.write(struct.pack('<4sIHBB', b'QT01', len(vocab), WIDTH, DEPTH, HEADS))
        f.write(vocab)
        # Only fingerprints leave the training environment.
        hashes = [fingerprint(''.join(w[1] for w in tokens)) for _, tokens, _ in teacher]
        f.write(struct.pack('<I', len(hashes)))
        f.write(np.asarray(hashes, dtype='<u4').tobytes())
        matrix(model.embedding)
        for layer in model.blocks:
            floats(layer.norm.weight)
            matrix(layer.qkv)
            matrix(layer.out)
            floats(layer.pre.weight)
            matrix(layer.up)
            matrix(layer.down)
        floats(model.norm.weight)
        matrix(model.head)
        floats(model.head.bias)


def train(cache, distill):
    mx.random.seed(92)
    rng = np.random.default_rng(92)
    vocab = (cache/'vocab.json').read_bytes()
    rows = np.load(cache/'rows.npy')
    model = Transformer(len(json.loads(vocab)))
    steps, peak, name = 4000, .0015, 'base'
    teacher = []
    if distill:
        from stories import references, target
        model.load_weights(str(cache/'base.safetensors'))
        teacher = list(references())
        index = {tuple(w) if i >= 4 else w: i for i, w in enumerate(json.loads(vocab))}
        steps, peak, name = 950, .00055, 'student'
    opt = optim.AdamW(learning_rate=.001, weight_decay=.05)

    def loss(model, batch, starts):
        tokens = batch[:, :-1]
        if distill:
            # Vary the visible prefix across passes over the same references.
            drop = mx.random.bernoulli(.085, tokens.shape) & (mx.arange(LIMIT) >= 4)
            tokens = mx.where(drop, 0, tokens)
        logits = model(tokens)
        labels = batch[:, 1:]
        mask = ((labels != 0) & (mx.arange(LIMIT) >= starts[:, None])).astype(mx.float32)
        return (nn.losses.cross_entropy(logits, labels) * mask).sum() / mask.sum()

    state = [model.state, opt.state, mx.random.state]

    def update(batch, starts, lr):
        opt.learning_rate = lr
        value, grad = nn.value_and_grad(model, loss)(model, batch, starts)
        grad, _ = optim.clip_grad_norm(grad, 1.)
        opt.update(model, grad)
        return value

    update = mx.compile(update, inputs=state, outputs=state)
    start = time.monotonic()
    for step in range(1, steps+1):
        lr = peak * min(step/(12 if distill else 150), .55 + .45 * math.cos(math.pi*step/steps))
        batch = rows[rng.integers(len(rows), size=24)]
        starts = np.zeros(len(batch), dtype=np.int32)
        if distill:
            sample = rng.choice(len(teacher), 12, replace=False)
            half = len(teacher) // 2
            for j, i in enumerate(sample):
                other = (i + half) % len(teacher)
                batch[j], starts[j] = target(teacher[i], teacher[other], index, rng)
        value = update(mx.array(batch), mx.array(starts), mx.array(lr))
        mx.eval(value, state)
        if step in (1, 10) or step % 100 == 0:
            print(step, float(value), round(time.monotonic()-start, 2), flush=True)

    model.save_weights(str(cache/f'{name}.safetensors'))
    export(model, vocab, cache/f'{name}.bin', teacher)


if __name__ == '__main__':
    train(Path(sys.argv[1]), '--distill' in sys.argv)
