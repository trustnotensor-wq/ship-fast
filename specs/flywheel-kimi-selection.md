# Kimi Ratings in Video Flywheel Selection

The hourly video flywheel keeps its existing deterministic HTML ranker, top-eight shortlist, and rendered visual gate. Stored Kimi vision-judge results can improve selection; they are optional and never make a candidate ineligible. Recognized model IDs are the current Moonshot `k3`/`k3-256k` and Wafer `Kimi-K3`, plus the historical Moonshot aliases in the judge pricing catalog (`kimi-k3`, `kimi-k2.7-code`, `kimi-k2.7-code-highspeed`).

Among candidates that already occupy Kimi-judged positions, selection orders findings by fewest `fail` verdicts, then fewest `warn` verdicts, then highest valid 0–10 score. Unjudged or invalidly judged candidates retain their original positions, so no Kimi ratings preserves the old rank/screen order exactly. The same rule applies to the existing shortlist fallback when the visual screen endpoint is unavailable. If the screen runs and passes nobody, the run still skips.

This is selection only: it reuses persisted judgements, makes no judge call, does not change generation, and does not repair or rewrite generated pages. Source behavior is documented; production/staging execution and publication remain **Not proven**.
