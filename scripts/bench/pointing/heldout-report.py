"""Report the paired gain and its exact percentile bootstrap across 20 cases."""
import json
import sys
from collections import Counter
from pathlib import Path
from statistics import median

here = Path(__file__).parent
cases = json.loads((here / "heldout-cases.json").read_text())
rows = [json.loads(line) for line in Path(sys.argv[1]).read_text(encoding="utf-8").splitlines()]
arms = ["baseline", "anchored"]
expected = {(c["id"], c["target"], c["kind"], arm, p) for c in cases for arm in arms for p in range(3)}
keys = [(r["id"], r["target"], r["kind"], r["arm"], r["pass"]) for r in rows]
if set(keys) != expected or len(keys) != len(expected) or len({(r["modelDigest"], r["digest"]) for r in rows}) != 1:
    raise ValueError("Incomplete or mixed trial")

print("| Arm | Correct /60 | Table correct /24 | Median first token / total (ms) | Hits / centre control (60) | Table hits / centre control (24) |")
print("| --- | ---: | ---: | ---: | ---: | ---: |")
counts = {}
for arm, label in zip(arms, ["Worded unmarked question", "Marked crop, answer only, rule pointer"]):
    group = [r for r in rows if r["arm"] == arm]
    tables = [r for r in group if r["kind"] == "table"]
    counts[arm] = Counter(r["id"] for r in group if r["correct"])
    times = " / ".join(str(round(median(r[k] for r in group))) for k in ["firstMs", "totalMs"])
    def hits(subset):
        return " / ".join(str(sum(r[k] == "hit" for r in subset)) for k in ["result", "geometry"])
    print(f"| {label} | {sum(counts[arm].values())} | {sum(r['correct'] for r in tables)} | {times} | {hits(group)} | {hits(tables)} |")

# Sum 20 draws with replacement. A draw retains all six observations for its case.
deltas = Counter(counts["anchored"][c["id"]] - counts["baseline"][c["id"]] for c in cases)
ways = {0: 1}
for _ in cases:
    nxt = Counter()
    for total, n in ways.items():
        for delta, m in deltas.items():
            nxt[total+delta] += n*m
    ways = nxt


def percentile(fortieths):
    cumulative = 0
    for total, n in sorted(ways.items()):
        cumulative += n
        if cumulative * 40 >= sum(ways.values()) * fortieths:
            return 100*total/60


gain = sum(delta*n for delta, n in deltas.items()) * 100/60
print(f"\nGain {gain:+.1f} points. Paired 95% bootstrap interval {percentile(1):+.1f} to {percentile(39):+.1f} points.")
print("Model SHA-256", rows[0]["modelDigest"])
print("Picture SHA-256", rows[0]["digest"])
