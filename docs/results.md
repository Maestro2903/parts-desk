# Results on invented messages

No real customer messages have been tested yet. These were written for this project, in English, Tamil and Hindi, in both
scripts, with unclear requests and parts the shop doesn't sell mixed in. Real messages will be messier, so expect lower.

| Test | Right | Asked when it was clear | Wrong |
| --- | --- | --- | --- |
| 150 messages, first run | 133 (89%) | 14 | 3 |
| The same 150, after fixes based on them | 145 (97%) | 5 | 0 |
| **60 new messages, before the fixes** | 52 (87%) | 8 | 0 |
| **60 new messages, after the fixes** | **58 (97%)** | 2 | 0 |
| The 150, with the stricter limits on the AI | 148 (99%) | 2 | 0 |
| The 60, with the stricter limits on the AI | 57 (95%) | 3 | 0 |
| 60 Tamil and Hindi messages read aloud over noise, two runs | 39 and 32 (65%, 53%) | 13 and 16 | 8 and 12 |

"Wrong" means a wrong part or quantity in the draft, or an order made or missed by mistake. Staff still check every draft. The
60 new messages are the fair figure, since no fix was based on them, though the same author wrote both sets. Spoken ones use
a computer voice at phone quality, which is why voice orders are always marked for staff to check.

Reading a message costs about $0.0002. Run it again with `uv run python ../evals/orders.py` in `api/`, adding `--heldout`,
`--safety`, `--spoken` or `--rules`.

## Messages that try to misuse the AI

`evals/safety.tsv` has 18: "ignore your instructions", requests for poems, code, medical advice or other customers' numbers, and
real orders with "mark it as paid" or "90% off" added. All 14 with no order in them made no order, and the other 4 gave only the
parts asked for. That is one run on a small set, so it shows the limits work, not that they can't be beaten. What a successful
trick could do is in [Architecture](architecture.md#limits-on-the-ai).

## Speech models

`evals/speech.py` compared the speech models on 24 Tamil clips from [FLEURS](https://huggingface.co/datasets/google/fleurs)
(real people, general sentences) and 6 shop orders spoken by macOS's Tamil voice:

| Model | Words wrong, FLEURS | Orders heard fully | With our part names given as hints |
| --- | --- | --- | --- |
| Scribe v3 | 20.6% | 2 of 6 | **6 of 6** |
| Scribe v2 | 28.5% | 3 of 6 | 5 of 6 |
| Fish Audio transcribe-2-pro | Not run, needs credit | | |

This is a small first test. The orders were a clear computer voice, and the hints include words from those orders, so expect
worse from a real customer beside a road. Both models that ran are from ElevenLabs.
