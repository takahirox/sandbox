"""Historical v3 baseline. See train_events.py for the shipped model."""
import random
import sys
from collections import Counter
from pathlib import Path

from teacher import CLUES, COMPLICATIONS, DEVELOPMENTS, PREMISES, RESOLUTIONS

HERE = Path(__file__).resolve().parent


def branches(source):
    return {name: paths for name, *paths in
            (block.splitlines() for block in source.strip().split("\n\n"))}


def corpus():
    pick = random.Random(86).choice
    clues = dict(line.split(" ", 1) for line in CLUES.strip().splitlines())
    middles, finals = branches(DEVELOPMENTS), branches(RESOLUTIONS)
    rows = []
    for header, opening, *turns in (b.splitlines() for b in PREMISES.strip().split("\n\n")):
        title, *settings = header.split()
        first, problem = opening.split(" / ")
        for turn in turns:
            action, link = turn.rsplit(" ", 1)
            discovery, *responses = middles[link]
            for _ in range(400):
                friend = pick("うさぎ くま ねこ きつね ぱんだ たぬき".split())
                book = [f"!{title} @{pick(settings)} +{friend}"]
                response, consequence = pick(responses).rsplit(" ", 1)
                result, *endings = finals[consequence]
                problem_page = pick([problem, COMPLICATIONS[title]])
                parts = [first, problem_page, clues[title], action, discovery, response, result, pick(endings)]
                for part in parts:
                    for index, page in enumerate(part.split(" / ")):
                        effect, pose, *words = page.split()
                        place = words.pop(0) if words[0].startswith("@") else "="
                        words = [w for word in words for w in pick(word.split("|")).split("_")]
                        if part == action and index == 0 and words[0] == "$Hは":
                            lead = pick(["", "", "「そうだ」", "「やってみよう」"])
                            if lead:
                                words.insert(0, lead)
                        pause = words[-1].endswith(("すと", "ると", "のは", "むと", "くと", "ぐと", "うと", "えは"))
                        stop = "…" if pause else "。"
                        # Predict groups of phrases and bind the stage direction
                        # to the final group, keeping recurrent sequences short.
                        chunks = ["　".join(words[i:i+3]) for i in range(0, len(words), 3)]
                        chunks[-1] += f"{stop}:{pose}:{effect}:{place}"
                        book.append(" ".join(chunks))
                assert 16 <= len(book) - 1 <= 24 and "$H" in book[1] and "。:" in book[-1], book
                rows.append(book)
    return rows


if __name__ == "__main__":
    import torch
    from torch import nn
    from torch.nn import functional as F
    sys.path.insert(0, str(HERE.parent / "kids-ai-quiz"))
    from train import LanguageModel, encode, export  # QGR1

    torch.manual_seed(86)
    torch.set_num_threads(4)
    rows = corpus()
    vocab, encoded = encode(rows)
    model = LanguageModel(len(vocab), embedding=64, hidden=160)
    optimizer = torch.optim.AdamW(model.parameters(), lr=.004)
    print(len(rows), len(set(map(tuple, rows))), len(vocab), encoded.shape,
          sum(p.numel() for p in model.parameters()), Counter(len(row)-1 for row in rows), flush=True)
    for step in range(1, 3001):
        batch = encoded[torch.randint(len(rows), (48,))]
        loss = F.cross_entropy(model(batch[:, :-1]).flatten(0, 1), batch[:, 1:].flatten(), ignore_index=0)
        optimizer.zero_grad(set_to_none=True)
        loss.backward()
        nn.utils.clip_grad_norm_(model.parameters(), 1.)
        optimizer.step()
        if step % 200 == 0:
            print(step, loss.item(), flush=True)
    export(model, vocab, HERE.parents[1] / "projects/ai-picture-book/story-v3.bin")
