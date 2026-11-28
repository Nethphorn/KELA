#!/usr/bin/env python3
"""Train the optional cluster n-gram LM used by beam-search decoding (ctc_decoding.ClusterLM).

    .venv-speech/bin/python speech/build_cluster_lm.py --out models/asr-lm/kela-cluster-4gram.json \\
        --exclude data/asr/synth/val.csv data/asr/synth/test.csv data/asr/fleurs/guard.csv

Text sources (all text, no audio):
  * data/asr/texts.json            KELA's own lesson questions, answer options, general and child-message pools
  * build_asr_synth.templates()    maths / everyday sentence templates
  * curriculum/**.json             every Khmer string in the curriculum
  * data/asr/fleurs/train.csv      general read Khmer (keeps the LM from being maths-only)
  * --extra FILE...                any UTF-8 text, one sentence per line (e.g. transcripts of real children's TRAIN set)

Leakage guard: every sentence that appears (after asr_text normalisation) in an --exclude manifest is dropped, so a
test set never helps its own LM. ALWAYS pass every evaluation manifest you will report numbers on.

Text is written in spoken form (numbers as Khmer words), the way a child says it.
"""
import argparse, csv, json, random, re, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import asr_text  # noqa: E402
from ctc_decoding import ClusterLM  # noqa: E402

ROOT = HERE.parent
KHMER = re.compile(r"[ក-៿]")


def khmer_strings(obj):
    if isinstance(obj, str):
        if KHMER.search(obj):
            yield obj
    elif isinstance(obj, dict):
        for v in obj.values():
            yield from khmer_strings(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from khmer_strings(v)


def manifest_texts(path):
    path = Path(path)
    if path.suffix == ".jsonl":
        return [json.loads(l)["text"] for l in path.read_text().splitlines() if l.strip()]
    with open(path, newline="", encoding="utf-8") as f:
        return [r.get("reference_text") or r.get("text") or "" for r in csv.DictReader(f)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=ROOT / "models/asr-lm/kela-cluster-4gram.json")
    ap.add_argument("--vocab", type=Path, default=ROOT / "models/khm-asr-ft/vocab.json")
    ap.add_argument("--order", type=int, default=4)
    ap.add_argument("--exclude", nargs="*", default=[], help="manifests (CSV/JSONL) whose sentences must NOT be in the LM")
    ap.add_argument("--extra", nargs="*", default=[], help="text files, one sentence per line")
    ap.add_argument("--no-fleurs", action="store_true")
    a = ap.parse_args()

    sys.path.insert(0, str(HERE / "vendor" / "Omnilingual-ASR-Khm"))
    from omnilingual_asr_khm.preprocess import ClusterTokenizer
    import build_asr_synth as synth
    tok = ClusterTokenizer.from_file(a.vocab)

    sources: dict[str, list[str]] = {}
    texts = json.loads((ROOT / "data/asr/texts.json").read_text())
    sources["kela_texts"] = [t for k in ("lesson", "options", "general", "child") for t in texts.get(k, [])]
    sources["templates"] = synth.templates(random.Random(11))
    sources["curriculum"] = [s for p in sorted((ROOT / "curriculum").rglob("*.json")) for s in khmer_strings(json.loads(p.read_text()))]
    if not a.no_fleurs:
        sources["fleurs_train"] = manifest_texts(ROOT / "data/asr/fleurs/train.csv")
    for p in a.extra:
        sources[f"extra:{Path(p).name}"] = [l for l in Path(p).read_text().splitlines() if l.strip()]

    banned = {asr_text.for_cer_num(t) for p in a.exclude for t in manifest_texts(p)}
    seqs, report, seen = [], {}, set()
    for name, items in sources.items():
        kept = dropped = 0
        for t in items:
            spoken = synth.reference(t)  # numbers as words, no punctuation
            # split long curriculum paragraphs into sentence-sized pieces
            for piece in re.split(r"\s{2,}|\n", spoken):
                piece = asr_text.clean(piece)
                key = asr_text.for_cer_num(piece)
                if not key:
                    continue
                if key in banned:
                    dropped += 1; continue
                if key in seen:
                    continue
                seen.add(key)
                ids = tok.encode(piece)
                if ids and tok.unk_id not in ids:
                    seqs.append(ids); kept += 1
        report[name] = {"sentences": kept, "dropped_as_eval": dropped}

    random.Random(0).shuffle(seqs)
    held = seqs[: max(1, len(seqs) // 20)]
    lm_dev = ClusterLM.train(seqs[len(held):], a.order, tok.vocab_size)
    ppl = lm_dev.perplexity(held)
    lm = ClusterLM.train(seqs, a.order, tok.vocab_size, meta={
        "sources": report, "order": a.order, "excluded_manifests": a.exclude, "heldout_cluster_perplexity": round(ppl, 2),
        "text_policy": asr_text.POLICY_VERSION, "vocab": str(a.vocab)})
    a.out.parent.mkdir(parents=True, exist_ok=True)
    lm.save(a.out)
    print(json.dumps(lm.meta, indent=2, ensure_ascii=False))
    print(f"{len(seqs)} sentences -> {a.out} ({a.out.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
