| System | Real speech CER | CER (numbers as words) | WER (khmercut) | Synthetic KELA CER | Math-term recall | Math terms inserted (not said) | Child CER | Code-switch CER (n) | Short <3s | 3-8s | >8s | Noise SNR20 | SNR10 | SNR5 | p50 ms | p95 ms | RTF | Peak RAM MB |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A0_hf_original / greedy | **10.2%** | 10.1% | 24.2% | 60.7% | 20.8% | 6 | – | 15.8% (20) | 58.0% | 43.8% | 12.5% | 15.0% | 22.9% | 34.3% | 813 | 1346 | 0.083 | 4447 |
| A0_hf_original / beam | **10.2%** | 10.0% | 24.3% | 60.7% | 20.8% | 6 | – | 15.7% (20) | 58.0% | 43.7% | 12.5% | 15.1% | 22.9% | 34.4% | 835 | 1384 | 0.086 | 4447 |
| A0_hf_original / lm:0.3:1.0 | **10.2%** | 10.2% | 22.8% | 47.8% | 39.6% | 6 | – | 14.9% (20) | 49.0% | 34.4% | 11.8% | 14.6% | 22.0% | 32.9% | 841 | 1392 | 0.087 | 4447 |
| A0_hf_original / lm:0.5:1.5 | **10.9%** | 11.1% | 23.6% | 43.4% | 48.1% | 6 | – | 16.9% (20) | 47.6% | 30.5% | 12.4% | 15.5% | 22.7% | 33.5% | 838 | 1390 | 0.086 | 4447 |
| A_current_ft / greedy | **10.3%** | 10.3% | 24.2% | 43.9% | 30.2% | 6 | – | 16.9% (20) | 48.5% | 30.4% | 12.0% | 15.1% | 23.0% | 34.2% | 859 | 1547 | 0.091 | 3865 |
| A_current_ft / beam | **10.3%** | 10.3% | 24.1% | 43.8% | 30.2% | 6 | – | 16.9% (20) | 48.0% | 30.4% | 12.0% | 15.1% | 23.0% | 34.3% | 873 | 1568 | 0.093 | 3865 |
| A_current_ft / lm:0.3:1.0 | **10.9%** | 11.2% | 23.4% | 35.5% | 54.7% | 5 | – | 18.6% (20) | 40.2% | 25.7% | 12.0% | 15.6% | 23.1% | 33.4% | 878 | 1573 | 0.094 | 3865 |
| A_current_ft / lm:0.5:1.5 | **11.6%** | 12.1% | 24.4% | 33.1% | 66.0% | 6 | – | 19.2% (20) | 39.7% | 23.2% | 12.6% | 16.2% | 23.5% | 34.1% | 877 | 1572 | 0.094 | 3865 |

- Evaluation data: data/asr/fleurs/guard.csv, data/asr/synth/test.csv; noisy copies of data/asr/fleurs/guard.csv at SNR [20.0, 10.0, 5.0] dB (pink + babble, seeded).
- Real speech = FLEURS Khmer held-out (83 clips, adult read speech). Synthetic = KELA sentences spoken by TTS (95 clips; sentences never trained on).
- Child CER: – = no real child recordings in the evaluation data. Synthetic 'child' category is TTS, not children.
- Text policy kela-asr-text-v1 (speech/asr_text.py). Latency on cpu with 4 threads, per clip, includes the acoustic model.

## B: seanghay/Qwen3-ASR-0.6B-Khmer (2026-11-27)

Same clips and text policy, scored through `speech/qwen_asr_server.py` (MPS, float16) with `asr_eval.py --http`. Run: `eval/asr/runs/B_qwen3_asr_khmer`.

| System | Real speech CER | CER (numbers as words) | Synthetic KELA CER | Math-term recall (clean) | Short <3s | 3-8s | >8s | Pink SNR20 / 10 / 5 | Babble SNR20 / 10 / 5 | p50 ms | p95 ms |
|---|---|---|---|---|---|---|---|---|---|---|---|
| A_current_ft / greedy | **10.3%** | 10.3% | 43.9% | 43% | 48.5% | 30.4% | 12.0% | 11.1 / 15.2 / 20.8% | 19.1 / 30.8 / 47.6% | 859 | 1547 |
| B_qwen3_asr_khmer | **15.3%** | 13.4% | 63.9% | 42% | 67.4% | 46.7% | 17.1% | 17.7 / 27.0 / 35.5% | 26.6 / 40.5 / 67.1% | 3482 | 7224 |

- Qwen is behind on every group here. Caveats: the synthetic set favours A (A was fine-tuned on KELA TTS speech; Qwen was trained on real recordings), and FLEURS may overlap the Omnilingual base model's training data. Neither set is a child or the actual user's voice, so the deciding test is real recordings (`speech/mic_test.py --compare`).
- Qwen latency includes HTTP and was measured on MPS; A on CPU (4 threads) in-process. On 2-4 s clips Qwen measured 0.6-1.2 s.
- Qwen writes numbers as Khmer words (4892 -> បួនពាន់ប្រាំបីរយកៅសិបពីរ) and sometimes appends words that were not said on hard clips.

## C: KELA fine-tune v1, epoch 3 (models/qwen-asr-kela-v1/merged-ep3), 2026-11-28

LoRA on seanghay/Qwen3-ASR-0.6B-Khmer, 3 epochs, train = FLEURS train x2 + KELA synthetic x1 (+4% noise-only).
Both rows: same server (speech/qwen_asr_server.py, same guards), same 178 clips, clean audio only.

| set | base Qwen (guarded) | fine-tune ep3 |
|---|---|---|
| FLEURS guard, real adults (83) | **16.0%** | 18.8% |
| KELA synthetic TTS test (95) | 52.3% | **23.0%** |
| math-term recall (134 in refs) | 43% | **85%** |
| math terms inserted but not said | **13** | 26 |

Verdict: NOT promoted. It learned the app's vocabulary from the synthetic voice but got worse on real human speech
and invents math terms twice as often. Next: train v2 with the user's own recordings (data/asr/me) weighted up and
less synthetic data, and accept it only if real-speech CER is not worse than the base.
