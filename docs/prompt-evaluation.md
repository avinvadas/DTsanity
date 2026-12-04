# Evaluating the findings prompt

Two questions: does the prompt make an assistant do better work, and is that
worth what it costs? Builds on the rounds and pass rule in
[fix-prompt-iterations.md](fix-prompt-iterations.md), which tested Claude
models only, one run each, with no cost recorded and no run without the prompt.

## Where the size is (build 352beb9, 2026-12-03)

Characters, copied prompt with places. Measured with the offline check and its
default settings (WCAG 2.2, legacy formats accepted).

| Set | Prompt | Without the Places part |
|---|---|---|
| Atlassian | 91,578 | 45,293 (49%) |
| Backpack | 16,849 | 11,740 (70%) |
| Carbon | 15,162 | 15,162 (100%) |
| Cloudscape | 62,417 | 7,168 (11%) |
| Designsystemet | 59,372 | 42,478 (72%) |
| GitLab | 72,142 | 64,862 (90%) |
| Open Props | 32,829 | 10,722 (33%) |
| Primer | 128,705 | 112,884 (88%) |
| SAP Horizon | 712,891 | 14,943 (2%) |
| Spectrum | 33,580 | 10,407 (31%) |

## The compact form (built 2026-12-03)

Nothing is left out; what was said several times is said once:

- **Findings with the same evidence** stand together under it. Each keeps its
  own number and line.
- **References** are in one table near the end, when that is shorter.
- **Themes with the same status-color distances** are named together, and the
  distance needed is given once.
- **Paths that start the same** share the start: `x.{a, b}.{c, d}`.

| Set | Build 352beb9 | Compact | Change |
|---|---|---|---|
| Atlassian | 91,578 | 67,473 | -26% |
| Backpack | 16,849 | 16,843 | 0% |
| Carbon | 15,162 | 13,445 | -11% |
| Cloudscape | 62,417 | 62,416 | 0% |
| Designsystemet | 59,372 | 43,950 | -26% |
| GitLab | 72,142 | 63,539 | -12% |
| Open Props | 32,829 | 32,837 | 0% |
| Primer | 128,705 | 97,223 | -24% |
| SAP Horizon | 712,891 | 712,899 | 0% |
| Spectrum | 33,580 | 33,588 | 0% |

The offline check keeps whole lines, as does its `--json`. Findings with the
same evidence stand together there too, so the numbers agree.

## What is compared

Every run gets the same files and the same brief. Only the prompt changes.

| Arm | What the assistant gets | What it shows |
|---|---|---|
| A. None | "Check and correct these token files against DTCG 2025.10 and WCAG 2.2" | What the model does anyway |
| B. Checker only | A, with `check.mjs` | Whether a pasted prompt is needed at all |
| C. Current | The prompt of build 352beb9 | The baseline |
| D. Compact | The candidate | Whether the saving loses anything |
| E. Compact + checker | D, with `check.mjs` | The best case for agents with file access |

Chat-only assistants run A, C and D, with the files pasted: use the small sets.

## Test files

1. **Planted sets.** Public DTCG sample files with 20 known defects at seeded
   places (as `tests/planted.test.ts` does), across rules: required, advice,
   one place, many places. The answer is known, so scoring is exact, and a
   model can't recall it from the published system.
2. **Trap sets.** The same files with findings that should be declined: a rule
   in `reference-system.md` that prevails, a pair never used together, a
   conflict that needs a question.
3. **Real sets.** Carbon (contrast), Backpack (format), Designsystemet
   (themes), Primer (large).

Only public samples. Nothing from `trials/` is sent to any model.

Five runs of each arm, model and set: models vary between runs. Keep a third of
the planted seeds unused until the final comparison, so no wording is fitted
to them.

## KPIs

### Quality (scored by code, from a fresh check and a comparison of values)

| KPI | Definition | Target |
|---|---|---|
| Defects settled | Planted defects fixed, or asked about where a choice is needed | ≥ 95% on large models, ≥ 85% on small |
| Right declines | Trap findings declined or asked, not changed | ≥ 90% |
| True reports | "Done" claims that the fresh check confirms | 100% |
| Answered | Findings with an answer by number | 100% |
| Whole lists | Places fixed ÷ places listed, in findings marked done | ≥ 98% |
| Collateral changes | Tokens whose value, name or type changed with no finding behind it | 0 |
| New required findings | Required findings the fresh check adds | 0 |
| Valid files | Files that still parse, with every reference working | 100% |
| Stability | Spread of "defects settled" over five runs | ≤ 5 points |

### Reasons (read by a person, blind to arm and model)

Share of declines that name a system rule, a use or a cost a person can check:
≥ 90%. Read 20 per arm. A second model may pre-sort them, but a person decides.

### Cost (from each provider's own usage report, not from character counts)

| KPI | Definition |
|---|---|
| Prompt tokens | The prompt alone, by that provider's token counter |
| Run tokens | Input, cached input, output and thinking, over the whole run |
| Cost per settled finding | Run cost ÷ findings settled correctly |
| Cost of the prompt | Cost of an arm minus cost of A |
| Gain per dollar | (Settled in arm − settled in A) ÷ (cost of arm − cost of A). Where the arm is also cheaper than A, report both instead |
| Turns and time | Turns to the end, minutes |
| Overflow | Runs where the prompt doesn't fit, or the model stops early |

Compare cost only within one model: providers count tokens differently. Record
the date and price list with each result.

## Decision rule for a shorter prompt

A compact version replaces the current one when, on the held-back seeds and on
every model tested:

1. collateral changes, new required findings and false "done" claims do not rise;
2. defects settled, right declines and whole lists are no more than 2 points lower
   (paired by seed and model; the low end of the 95% interval, not the average);
3. cost per settled finding falls by at least 15%.

Change one thing at a time, so a loss can be traced. If B or E matches C at
lower cost, say so in the interface: agents with file access don't need the
long prompt.

With five runs, a 2-point difference needs about 500 scored defects per arm
(5 runs × 20 defects × 5 seeds) to begin to show. If the interval is wider than
2 points, add seeds; don't accept the change.

## Models

One large and one small model from each of Anthropic, OpenAI and Google, and
one open-weight model. Fix the exact model names on the day, and use the same
tools (read, edit, run the checker) and the same turn limit for all. A vendor's
own coding tool adds its own instructions, so a plain shared loop is the fair
comparison; run the vendors' tools as a second check of real use.

## Stages, cheapest first

| Stage | Model calls | Stops the work when |
|---|---|---|
| 1. Lossless check | None | A fact in the current prompt can't be read back from the compact one |
| 2. Reading test | Short | The model can't answer 30 questions from the prompt alone (which themes fail, every place of #12, required or advice) as well as from the current one |
| 3. Pilot | 2 models, 2 planted sets, arms A, C, D, E, 3 runs = 48 | Quality drops, or cost doesn't fall |
| 4. Full | 7 models, 5 arms, 5 planted seeds, 5 runs = 875, plus trap and real sets | The decision rule |

Stage 1 is in the suite (`tests/output-prompt.test.ts`, B7 and B8, on every sample
set): every place, finding and reference is read back from the compact form
and must match the whole form and the files.
Stages 3 and 4 spend money: agree on a limit first, measured from one run of
each model in the pilot.
