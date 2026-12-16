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

from stories import LIMIT

WIDTH, HEADS, DEPTH = 256, 4, 6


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


def export(model, vocab, path, hashes):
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


def batches(rows, rng, size):
    # Shuffle within length buckets to avoid computing most padding logits.
    lengths = np.count_nonzero(rows, axis=1) - 1
    batches = []
    for limit in range(64, LIMIT+1, 32):
        indices = rng.permutation(np.flatnonzero((lengths <= limit) & (lengths > limit-32)))
        for i in range(0, len(indices)-size+1, size):
            batches.append((indices[i:i+size], limit))
    rng.shuffle(batches)
    for indices, limit in batches:
        yield rows[indices, :limit+1]


def train(cache, refine):
    mx.random.seed(94)
    rng = np.random.default_rng(94)
    vocab = (cache/'vocab.json').read_bytes()
    rows = np.load(cache/'train.npy')
    test = np.load(cache/'test.npy')
    hashes = np.fromfile(cache/'copies', dtype='<u4')
    model = Transformer(len(json.loads(vocab)))
    epochs, peak, warmup, prefix = 5, .0015, 200, 'epoch'
    if refine:
        model.load_weights(str(cache/'epoch5.safetensors'))
        rows = np.load(cache/'refine.npy')
        hashes = np.unique(np.concatenate([hashes, np.fromfile(cache/'refine-copies', dtype='<u4')]))
        epochs, peak, warmup, prefix = 2, .00035, 30, 'adapt'
    opt = optim.AdamW(learning_rate=.001, weight_decay=.05)

    def loss(model, batch):
        logits = model(batch[:, :-1])
        labels = batch[:, 1:]
        mask = (labels != 0).astype(mx.float32)
        return (nn.losses.cross_entropy(logits, labels) * mask).sum() / mask.sum()

    state = [model.state, opt.state, mx.random.state]

    def update(batch, lr):
        opt.learning_rate = lr
        value, grad = nn.value_and_grad(model, loss)(model, batch)
        grad, _ = optim.clip_grad_norm(grad, 1.)
        opt.update(model, grad)
        return value

    update = mx.compile(update, inputs=state, outputs=state)
    start = time.monotonic()
    size = 32
    steps = len(rows)//size * epochs
    step = 0
    for epoch in range(1, epochs+1):
        draws = 0
        for batch in batches(rows, rng, size):
            step += 1
            draws += len(batch)
            lr = peak * min(step/warmup, .55 + .45 * math.cos(math.pi*step/steps))
            value = update(mx.array(batch), mx.array(lr))
            mx.eval(value, state)
            if step in (1, 10) or step % 200 == 0:
                print(step, float(value), round(time.monotonic()-start, 2), flush=True)

        model.eval()
        losses = [float(loss(model, mx.array(batch))) for batch in batches(test, rng, size)]
        print('epoch', epoch, draws, 'held out', np.mean(losses), flush=True)
        model.save_weights(str(cache/f'{prefix}{epoch}.safetensors'))
        export(model, vocab, cache/f'{prefix}{epoch}.bin', hashes)
        model.train()


if __name__ == '__main__':
    train(Path(sys.argv[1]), '--refine' in sys.argv)
