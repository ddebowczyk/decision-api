# Threshold Calibration (Effect TS Native)

Chooses a probability band from labelled examples instead of guessing one. Inspired by the threshold sweeps of [doeixd/discern](https://github.com/doeixd/discern).

## Pattern
- Asks one `Q.boolean` **once** per example in `examples.json`, then checks every candidate band in `calibration.json` on the same answers. Another candidate costs no request.
- `reportBand` gives the **coverage** (share of examples decided) and the **accuracy** (share of decided examples that were right). Uncertain and unanswered examples lower only the coverage.
- `selectBand` picks the highest coverage that reaches `targetAccuracy`, or nothing if no candidate does.

The offline examples and answers are made up. For a real choice, use many more examples from your own traffic, and check the selected band on examples that were not used to select it.

## Run
```sh
just cookbook techniques/threshold-calibration
just cookbook techniques/threshold-calibration --live
```
