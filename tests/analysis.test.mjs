import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parse,
  summarize,
  normalize,
  reweight,
  compare,
  interval,
  bootstrap,
} from "../src/analysis.mjs";
const example = (file) =>
  parse(readFileSync(new URL("../examples/" + file, import.meta.url), "utf8"));
const close = (actual, expected, epsilon = 1e-9) =>
  assert.ok(
    Math.abs(actual - expected) < epsilon,
    `${actual} should be near ${expected}`,
  );
const rows = example("lengths.csv"),
  stats = summarize(rows);
const flat = (key) => rows.flatMap((row) => row[key]);
const mean = (xs) => xs.reduce((a, b) => a + b) / xs.length;

test("the recorded averages match a direct mean of all rows", () => {
  close(stats.observed[0], mean(flat("before")), 1e-6);
  close(stats.observed[1], mean(flat("after")), 1e-6);
  assert.equal(stats.n, 444);
});
test("the measured reversal persists under any single workload", () => {
  assert.ok(stats.observed[0] < stats.observed[1]);
  rows.forEach((_, i) => {
    const result = compare(
      stats,
      rows.map((_, j) => Number(i === j)),
    );
    assert.ok(result.strictReversal && result.signFlip);
    close(result.before, stats.a[i]);
    close(result.after, stats.b[i]);
  });
  close(compare(stats, stats.midpoint).percent, -61.47207078672536);
});
test("a change in grouping alone can change the observed average", () => {
  const s = summarize([
    { before: [1, 1, 1, 1], after: [1, 1] },
    { before: [10, 10], after: [10, 10, 10, 10] },
  ]);
  assert.equal(s.within, 0);
  close(s.composition, 3);
  assert.equal(compare(s, [2, 5]).percent, 0);
});
test("within plus composition equals the gap, even with unbalanced counts", () => {
  for (let n = 2; n < 100; n++) {
    const s = summarize([
      { before: [0.4, 0.6, 2], after: Array(n).fill(7) },
      { before: [41, 39], after: [29, 31, 45] },
      { before: Array(n + 4).fill(4), after: [10, 12] },
    ]);
    close(s.within + s.composition, s.observed[1] - s.observed[0]);
    const r = compare(s, s.midpoint);
    close(r.after - r.before, s.within);
  }
});
test("cache example breaks even at two thirds hits", () => {
  const s = summarize(example("tradeoff.csv"));
  close(compare(s, [2, 1]).percent, 0);
  assert.equal(compare(s, [3, 1]).signFlip, true);
  assert.equal(compare(s, [3, 1]).strictReversal, false);
  assert.ok(compare(s, [1, 1]).percent > 0);
});
test("dragging a share preserves the ratios of the other workloads", () => {
  const next = reweight([1, 2, 3], 2, 0.4);
  close(next[0] / next[1], 0.5);
  close(next[2], 0.4);
  close(
    next.reduce((a, b) => a + b),
    1,
  );
  assert.deepEqual(reweight([1, 0, 0], 0, 0.5), [0.5, 0.25, 0.25]);
  for (const weights of [[0, 0], [-1, 1], [], [1, NaN], [1, Infinity]])
    assert.throws(() => normalize(weights), RangeError);
  assert.throws(() => compare(stats, [1, 2]), RangeError);
});
test("a zero-variance sample has a zero-width interval", () => {
  const groups = [
    { before: [10, 10], after: [5, 5] },
    { before: [20, 20], after: [10, 10] },
  ];
  assert.deepEqual(interval(bootstrap(groups, 15), [2, 3]), [-50, -50]);
});
test("resampling is deterministic and does not change the measured rows", () => {
  const r = structuredClone(rows);
  assert.deepEqual(bootstrap(r, 25, 8), bootstrap(r, 25, 8));
  assert.notDeepEqual(bootstrap(r, 25, 7), bootstrap(r, 25, 8));
  assert.deepEqual(r, rows);
});
test("CSV supports CRLF, a byte order mark and quoted fields", () => {
  const csv =
    "\uFEFFworkload,version,ns\r\n" +
    ['"a, ""b"""', "__proto__"]
      .flatMap((label) =>
        ["before", "after"].map(
          (v) => `${label},${v},1e2\r\n${label},${v},2.50`,
        ),
      )
      .join("\r\n");
  const groups = parse(csv);
  assert.ok(groups.some((g) => g.workload === 'a, "b"'));
  assert.deepEqual(groups[0].after, [100, 2.5]);
});
test("invalid data cannot silently drop a workload or contribute zero", () => {
  const h = "workload,version,ns\n";
  for (const row of [
    "x,before,0",
    "x,before,-3",
    "x,now,3",
    "x,before,NaN",
    "x,before,1x",
    "x,after,Infinity",
    "x,after,0x11",
    '"x,before,6',
    '",a"b,after,2',
    "x,after,4,5",
    ",after,2",
  ])
    assert.throws(() => parse(h + row), /Line 2/);
  assert.throws(() => parse("workload|version|ns\n"), /header/);
  assert.throws(() => parse(h + "x,before,2\ny,after,3"), /two samples/);
  assert.throws(() => parse(h + "x,before,2\n".repeat(10001)), /10,000/);
});
