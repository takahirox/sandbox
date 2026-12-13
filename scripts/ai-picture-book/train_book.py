"""Train a Japanese next-token model on paths through the offline teacher."""
import random
import sys
from pathlib import Path

import torch
from torch import nn
from torch.nn import functional as F

from teacher import COMPLICATIONS, ENDINGS, PREMISES

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "kids-ai-quiz"))
from train import LanguageModel, encode, export  # QGR1


def corpus():
    pick = random.Random(81).choice
    rows = []
    for block in PREMISES.strip().split("\n\n"):
        header, opening, *turns = block.splitlines()
        title, *settings = header.split()
        first, problem = opening.split(" / ")
        for turn in turns:
            action, link = turn.rsplit(" ", 1)
            for _ in range(400):
                friend = pick("うさぎ くま ねこ きつね ぱんだ たぬき".split())
                book = [f"!{title} @{pick(settings)} +{friend}"]
                setup = first + " / " + pick([problem, COMPLICATIONS[title]])
                for pair in (setup, action, pick(ENDINGS[link])):
                    for page in pair.split(" / "):
                        effect, pose, *words = page.split()
                        place = words.pop(0) if words[0].startswith("@") else "="
                        words = [part for w in words for part in pick(w.split("|")).split("_")]
                        if len(book) == 3 and words[0] == "$Hは":
                            lead = pick(["", "", "「そうだ」", "「やってみよう」"])
                            if lead:
                                words.insert(0, lead)
                        # Let a page turn complete a clause.
                        pause = words[-1].endswith(("すと", "ると", "のは", "むと", "くと", "ぐと", "うと"))
                        stop = "…" if pause and len(book) < 6 else "。"
                        side = pick(["left", "right", "close"])
                        # Bunsetsu-like phrases, then joint stage direction.
                        book.append(" ".join([*words, stop, f"{pose}:{effect}", place, side]))
                assert len(book) == 7 and "$H" in book[1]
                rows.append(book)
    return rows


if __name__ == "__main__":
    torch.manual_seed(81)
    torch.set_num_threads(4)
    rows = corpus()
    vocab, encoded = encode(rows)
    model = LanguageModel(len(vocab), embedding=64, hidden=160)
    optimizer = torch.optim.AdamW(model.parameters(), lr=.004)
    print(len(rows), len(set(map(tuple, rows))), len(vocab), encoded.shape,
          sum(p.numel() for p in model.parameters()), flush=True)
    for step in range(1, 3001):
        batch = encoded[torch.randint(len(rows), (48,))]
        loss = F.cross_entropy(model(batch[:, :-1]).flatten(0, 1), batch[:, 1:].flatten(), ignore_index=0)
        optimizer.zero_grad(set_to_none=True)
        loss.backward()
        nn.utils.clip_grad_norm_(model.parameters(), 1.)
        optimizer.step()
        if step % 200 == 0:
            print(step, loss.item(), flush=True)
    export(model, vocab, HERE.parents[1] / "projects/ai-picture-book/story-v2.bin")
