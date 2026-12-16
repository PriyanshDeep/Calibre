'use strict';
// Calibration maths. Brier score = mean((forecast - outcome)^2); lower is better,
// and always answering 50% scores 0.25.
function compute(preds) {
  const resolved = preds.filter((p) => p.outcome !== null && p.outcome !== undefined);
  const buckets = Array.from({ length: 10 }, (_, i) => ({ lo: i * 10, hi: i * 10 + 10, count: 0, sumP: 0, hits: 0 }));
  let brier = 0, hits = 0, sumP = 0;
  for (const p of resolved) {
    const f = p.confidence / 100, o = p.outcome ? 1 : 0;
    brier += (f - o) ** 2; hits += o; sumP += f;
    const b = buckets[Math.min(9, Math.floor(p.confidence / 10))];
    b.count++; b.sumP += f; b.hits += o;
  }
  const n = resolved.length;
  const out = buckets.map((b) => ({
    lo: b.lo, hi: b.hi, count: b.count,
    avgConfidence: b.count ? b.sumP / b.count : null,
    hitRate: b.count ? b.hits / b.count : null,
  }));
  const today = new Date().toISOString().slice(0, 10);
  const open = preds.length - n;
  const due = preds.filter((p) => (p.outcome === null || p.outcome === undefined) && p.deadline <= today).length;
  const avgConfidence = n ? sumP / n : null;
  const hitRate = n ? hits / n : null;
  const brierScore = n ? brier / n : null;
  let grade = null, insight = null;
  if (n) grade = brierScore < 0.1 ? 'Sharp' : brierScore < 0.2 ? 'Solid' : brierScore < 0.25 ? 'Roughly a coin flip' : 'Worse than guessing 50%';
  if (n >= 5) {
    const gap = avgConfidence - hitRate;
    if (gap > 0.05) insight = `You lean overconfident: you average ${Math.round(avgConfidence * 100)}% confidence but ${Math.round(hitRate * 100)}% of your calls came true.`;
    else if (gap < -0.05) insight = `You lean underconfident: you average ${Math.round(avgConfidence * 100)}% confidence but ${Math.round(hitRate * 100)}% of your calls came true.`;
    else insight = 'Your confidence tracks reality closely. Keep logging to see whether it holds.';
  } else insight = 'Resolve at least 5 predictions to see where your confidence drifts from reality.';
  return { total: preds.length, resolved: n, open, due, brier: brierScore, grade, avgConfidence, hitRate, insight, buckets: out };
}
module.exports = { compute };