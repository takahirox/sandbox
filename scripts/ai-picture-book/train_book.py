"""Original synthetic Japanese story teacher and offline GRU training for issue 78."""
from pathlib import Path
import random
import sys

import torch
from torch.nn import functional as F

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "kids-ai-quiz"))
from train import LanguageModel, encode, export  # share the QGR1 codec and architecture

rng = random.Random(78)
pick = rng.choice


def example():
    start, end = rng.sample("もり うみべ おか はなばたけ ゆきやま くものうえ".split(), 2)
    friend = pick("うさぎ くま ねこ きつね ぱんだ たぬき".split())
    prop = pick("ほし りんご どんぐり ぼうし ふうせん はな".split())
    rows = [f"@{start} >{end} +{friend} *{prop}"]

    def page(place, pose, effect, words):
        side = pick(["left", "right", "close"])
        rows.append(f"{len(rows)} {place} {pose} {effect} {side} {words} 。")

    time = pick(["あるひ 、", "あさ はやく 、", "よく はれた ひ 、", "おさんぽ の とちゅう 、"])
    meet = pick(["であい ました", "あい ました", "ばったり _ あい ました"])
    page("here", "wave", "clear", f"{time} _ $H は _ $A で _ $F に _ {meet}")

    problem = pick(["lost", "rain", "party", "fly", "sleep", "grow", "lonely", "gift"])
    if problem == "lost":
        page("here", "look", "clear", pick(["「 $P が _ ない よ 」 _ $F が _ きょろきょろ",
                                         "$F の _ だいじ な $P が _ みあたり ません"]))
        page("there", "run", "clear", pick(["「 さがそう 」 _ $H は _ $B まで _ はしり ました",
                                           "ふたり は _ $B まで _ かけて いき ました"]))
        page("there", "look", "item", pick(["「 あっ 、 $P だ 」 _ $H が _ みつけ ました",
                                           "おや 、 _ あんな ところ に _ $P が _ あり ました"]))
        page("there", "give", "item", "「 はい 、 どうぞ 」 _ $F は _ " + pick(["にっこり", "おおよろこび"]))
    elif problem == "rain":
        page("here", "look", "rain", pick(["ぽつん 、 ぽつん 。 _ あめ が _ ふって き ました",
                                          "とつぜん _ あめ です 。 _ $F は _ しょんぼり"]))
        if rng.random() < .5:
            page("here", "jump", "rain", "$H は _ " + pick(["みずたまり で _ ぴょん", "あめ の なか で _ くるり"]))
            page("here", "jump", "bubbles", "はねた _ しずく が _ しゃぼんだま に _ なり ました")
        else:
            page("here", "wave", "notes", "$H は _ " + pick(["あめ の うた を _ うたい ました", "あめ に あわせて _ て を _ たたき ました"]))
            page("here", "jump", "notes", "ぽろん 、 ぽろん 。 _ あまおと が _ うた に _ なり ました")
        page("there", "run", "rainbow", "あめ が _ やんで 、 _ $B に _ にじ が _ かかり ました")
    elif problem == "fly":
        page("here", "look", "clear", pick(["「 そら を _ とびたい な 」 _ $F が _ いい ました",
                                           "$F は _ そら を _ みあげて _ ためいき を _ つき ました"]))
        magic(page)
        page("there", "fly", "bubbles", pick(["ふわり 。 _ ふたり は _ $B まで _ とび ました",
                                             "「 とべた よ 」 _ もう _ $B です"]))
    elif problem == "sleep":
        page("here", "look", "sleep", "$F は _ " + pick(["ぐっすり _ ゆめ の なか", "おひるね ちゅう です"]))
        page("here", "look", "bubbles", pick(["ゆめ が _ ぷくぷく _ ふくらみ ました",
                                             "まあるい _ ゆめ が _ うかび ました"]))
        page("there", "fly", "stars", "$H も _ ゆめ の なか へ 。 _ ここ は _ $B です")
        page("there", "jump", "many", "$P が _ " + pick(["そら から _ ふって き ました", "いっぱい 。 _ ふたり は _ おおはしゃぎ"]))
    elif problem == "grow":
        page("here", "look", "seed", pick(["ちいさな _ め が _ でて い ました", "「 なん の _ め かな 」 _ $H は _ わくわく"]))
        page("here", "wave", "notes", pick(["「 おおきく なあれ 」 _ ふたり は _ うたい ました",
                                           "$H は _ め に _ うた を _ きかせ ました"]))
        page("here", "look", "tree", "ぐんぐん _ のびて 、 _ " + pick(["おおきな _ き に _ なり ました", "き に _ $P が _ なり ました"]))
        page("here", "jump", "many", "ぽこぽこ 、 _ $P が _ いっぱい 。 _ " + pick(["ふたり で _ あつめ ました", "$F も _ びっくり"]))
    elif problem == "gift":
        page("here", "give", "item", pick(["$F が _ $P を _ くれ ました", "「 どうぞ 」 _ $F から _ $P の _ おくりもの です"]))
        page("here", "look", "item", "$H が _ $P を _ " + pick(["なでる と _ ぴかり", "みみ に _ あてる と _ ふしぎ な _ おと"]))
        effect, noun = pick([("notes", "おんがく"), ("bubbles", "しゃぼんだま"), ("stars", "ひかり")])
        page("here", "jump", effect, f"$P から _ {noun} が _ あふれ だし ました")
        page("there", "run", effect, f"{noun} を _ おいかけて _ $B へ _ いき ました")
    else:
        if problem == "lonely":
            page("here", "look", "clear", "「 ひとり は _ さびしい な 」 _ $F が _ つぶやき ました")
        else:
            page("here", "wave", "item", "きょう は _ $P の _ おまつり 。 _ " + pick(["「 なに を _ しよう か 」", "$F は _ そわそわ"]))
        page("there", "run", "clear", pick(["「 あそぼう 」 _ ふたり は _ $B へ _ かけだし ました",
                                           "$H は _ $F を _ $B に _ さそい ました"]))
        if rng.random() < .5:
            page("there", "wave", "notes", "$H が _ " + pick(["うたう と 、 _ $F も _ うたい ました", "て を _ たたく と _ おんがく が _ なり ました"]))
            page("there", "jump", "notes", pick(["たのしい _ おどり が _ はじまり ました", "ららら 。 _ ふたり は _ おどり ました"]))
        else:
            page("there", "give", "item", "「 そおれ 」 _ $H は _ $P を _ そら に _ なげ ました")
            page("there", "jump", "many", "$P が _ " + pick(["どんどん _ ふえて _ そら いっぱい", "ふたつ 、 みっつ 。 _ ふたり は _ おおわらい"]))

    ending = pick(["「 また _ あした 」 _ ふたり は _ て を _ ふり ました",
                   "$H と _ $F は _ ずっと _ ともだち です",
                   "「 たのしかった ね 」 _ ふたり は _ にっこり",
                   "$H と _ $F は _ なかよく _ おうち へ _ かえり ました"])
    page("here", "wave", "sunset", ending)
    return rows


def magic(page):
    pose, words = pick([("jump", "おもいきり _ とびはね ました"), ("wave", "まほう の _ うた を _ うたい ました"),
                        ("wave", "おおきく _ て を _ ふり ました")])
    page("here", pose, "notes" if "うた" in words else "clear", "$H は _ " + words)
    page("here", "fly", "bubbles", pick(["しゃぼんだま が _ ふたり を _ つつみ ました",
                                        "ぷかぷか 。 _ しゃぼんだま と _ いっしょ に _ うかび ました"]))


if __name__ == "__main__":
    torch.manual_seed(78)
    torch.set_num_threads(4)
    rows = [example() for _ in range(16000)]
    vocab, encoded = encode(rows)
    model = LanguageModel(len(vocab))
    optimizer = torch.optim.AdamW(model.parameters(), lr=.004)
    print(len(set(map(tuple, rows))), len(vocab), encoded.shape, sum(p.numel() for p in model.parameters()))
    for step in range(2500):
        batch = encoded[torch.randint(len(rows), (48,))]
        logits = model(batch[:, :-1])
        loss = F.cross_entropy(logits.flatten(0, 1), batch[:, 1:].flatten(), ignore_index=0)
        optimizer.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.)
        optimizer.step()
        if step % 250 == 0:
            print(step, loss.item(), flush=True)
    export(model, vocab, HERE.parents[1] / "projects/ai-picture-book/story-v1.bin")
