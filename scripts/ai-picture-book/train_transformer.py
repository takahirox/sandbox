"""Train and export a causal picture-book Transformer with MLX."""
import json
import math
import re
import struct
import sys
import time
from pathlib import Path

import mlx.core as mx
import mlx.nn as nn
import mlx.optimizers as optim
import numpy as np

from long_stories import checkpoint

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


def batches(rows, rng, size, full=False):
    # Shuffle within length buckets to avoid computing most padding logits.
    lengths = np.count_nonzero(rows, axis=1) - 1
    batches = []
    if full:
        # Sort a shuffled permutation by length, then shuffle whole batches.
        # Only the final batch can be short. Include every literary passage.
        order = rng.permutation(len(rows))
        order = order[np.argsort(lengths[order], kind='stable')]
        for i in range(0, len(order), size):
            group = order[i:i+size]
            batches.append((group, (lengths[group].max()+31)//32*32))
    else:
        for limit in range(64, rows.shape[1], 32):
            indices = rng.permutation(np.flatnonzero((lengths <= limit) & (lengths > limit-32)))
            for i in range(0, len(indices)-size+1, size):
                batches.append((indices[i:i+size], limit))
    rng.shuffle(batches)
    for indices, limit in batches:
        yield rows[indices, :limit+1]


def restore(model, base, vocab):
    """Initialize MLX from the pinned row-quantized QT01 browser export."""
    if base[12:12+len(vocab)] != vocab:
        raise ValueError('unexpected v7 checkpoint or vocabulary')
    count, = struct.unpack_from('<I', base, 12+len(vocab))
    offset = 16+len(vocab)+4*count

    def read(n, dtype='<f4'):
        nonlocal offset
        a = np.frombuffer(base, dtype, n, offset)
        offset += a.nbytes
        return mx.array(a)

    def matrix(layer):
        rows, cols = layer.weight.shape
        scale = read(rows)
        layer.weight = scale[:, None] * read(rows*cols, 'i1').reshape(rows, cols)

    matrix(model.embedding)
    for block in model.blocks:
        block.norm.weight = read(WIDTH)
        matrix(block.qkv)
        matrix(block.out)
        block.pre.weight = read(WIDTH)
        matrix(block.up)
        matrix(block.down)
    model.norm.weight = read(WIDTH)
    matrix(model.head)
    model.head.bias = read(len(model.head.bias))
    if offset != len(base):
        raise ValueError('incorrect checkpoint layout')


def concrete(row, vocab):
    text = ''.join(vocab[i][0] for i in row[4:] if i >= 4)
    late = text[len(text)//2:]
    return (not re.search('心が|気づ|感じ|学び|夢|大切|幸せ|忘れ|思い出|決心|決め|誓|勇気|信じ', late)
            and re.search('見つ|助け|直し|戻|帰|ついに|やっと|とうとう|できま|ようやく|咲|見え|出来|元気|渡し|あげ|返し|くれ|ありがとう|贈|喜|届|笑顔|笑っ|笑い', late)
            and ('$F' not in text or '$F' in text[:len(text)*2//3]))


def train(cache, refine, mixed=False):
    seed = 96 if mixed else 94
    mx.random.seed(seed)
    rng = np.random.default_rng(seed)
    vocab = (cache/'vocab.json').read_bytes()
    model = Transformer(len(json.loads(vocab)))
    if mixed:
        restore(model, checkpoint(cache), vocab)
        rows = np.concatenate([np.load(cache/f'long-{k}.npy') for k in ('train', 'literature')])
        test = np.load(cache/'long-test.npy')
        hashes = np.fromfile(cache/'long-copies', dtype='<u4')
        epochs, peak, warmup, prefix = 3, .00035, 35, 'mixed'
        if refine:
            model.load_weights(str(cache/'mixed3.safetensors'))
            tokens = json.loads(vocab)
            rows = np.array([r for r in np.load(cache/'long-train.npy') if concrete(r, tokens)])
            epochs, peak, warmup, prefix = 2, .00020, 8, 'concrete'
    else:
        rows = np.load(cache/'train.npy')
        test = np.load(cache/'test.npy')
        hashes = np.fromfile(cache/'copies', dtype='<u4')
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
    if mixed:
        steps = math.ceil(len(rows)/size) * epochs
    step = 0
    for epoch in range(1, epochs+1):
        draws = 0
        for batch in batches(rows, rng, size, mixed):
            step += 1
            draws += len(batch)
            lr = peak * min(step/warmup, .55 + .45 * math.cos(math.pi*step/steps))
            value = update(mx.array(batch), mx.array(lr))
            mx.eval(value, state)
            if step in (1, 10) or step % 200 == 0:
                print(step, float(value), round(time.monotonic()-start, 2), flush=True)

        model.eval()
        losses = [float(loss(model, mx.array(batch))) for batch in batches(test, rng, size, mixed)]
        print('epoch', epoch, draws, 'held out', np.mean(losses), flush=True)
        model.save_weights(str(cache/f'{prefix}{epoch}.safetensors'))
        export(model, vocab, cache/f'{prefix}{epoch}.bin', hashes)
        model.train()


if __name__ == '__main__':
    train(Path(sys.argv[1]), '--refine' in sys.argv, '--mixed' in sys.argv)
