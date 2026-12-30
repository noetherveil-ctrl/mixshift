/** CSV rows, including escaped quotes and quoted commas. Line breaks end records. */
function fields(line, n) {
  const row = [];
  let value = "",
    quoted = false,
    closed = false;
  const invalid = () => {
    throw new Error(`Line ${n}: malformed quotes.`);
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c !== '"') value += c;
      else if (line[i + 1] === '"') {
        value += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (c === ",") {
      row.push(value.trim());
      value = "";
      closed = false;
    } else if (c === '"') {
      if (closed || value.trim()) invalid();
      quoted = true;
      value = "";
    } else if (!closed) value += c;
    else if (c.trim()) invalid();
  }
  if (quoted) invalid();
  row.push(value.trim());
  return row;
}

export function parse(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n?|\n/);
  const header = fields(lines[0], 1);
  if (header.length !== 3 || header.join("|") !== "workload|version|ns")
    throw new Error("Use the header workload,version,ns in that order.");
  const map = new Map();
  let rows = 0;
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    if (++rows > 10000) throw new Error("Choose up to 10,000 measurements.");
    const row = fields(lines[i], i + 1);
    const [workload, version, raw] = row;
    const fail = (reason) => {
      throw new Error(`Line ${i + 1}: ${reason}`);
    };
    if (row.length !== 3) fail("expected three columns.");
    if (!workload || workload.length > 48)
      fail("workload must be 1–48 characters.");
    if (version !== "before" && version !== "after")
      fail("version must be before or after.");
    if (
      !/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(raw) ||
      !(Number(raw) >= 1e-6 && Number(raw) <= 1e15)
    )
      fail("ns must be a positive number between 1e-6 and 1e15.");
    if (!map.has(workload))
      map.set(workload, { workload, before: [], after: [] });
    map.get(workload)[version].push(Number(raw));
  }
  if (map.size < 2 || map.size > 20)
    throw new Error("Include 2–20 distinct workloads.");
  const groups = [...map.values()];
  for (const group of groups) {
    if (Math.min(group.before.length, group.after.length) < 2)
      throw new Error(
        `Need at least two samples per version for “${group.workload}”.`,
      );
  }
  return groups.sort((a, b) =>
    a.workload.localeCompare(b.workload, "en", { numeric: true }),
  );
}

const sum = (a) => a.reduce((s, x) => s + x, 0);
const mean = (a) => sum(a) / a.length;
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
export function normalize(xs) {
  const total = sum(xs);
  if (
    !xs.length ||
    xs.some((x) => !Number.isFinite(x) || x < 0) ||
    !Number.isFinite(total) ||
    !total
  )
    throw new RangeError("Weights must have a positive, finite sum.");
  return xs.map((x) => x / total);
}

/** Symmetric two-factor decomposition of the difference of pooled means. */
export function summarize(groups) {
  const a = groups.map((g) => mean(g.before));
  const b = groups.map((g) => mean(g.after));
  const countA = groups.map((g) => g.before.length),
    countB = groups.map((g) => g.after.length);
  const before = normalize(countA),
    after = normalize(countB);
  const midpoint = before.map((x, i) => (x + after[i]) / 2);
  const observed = [dot(a, before), dot(b, after)];
  const within = dot(
    b.map((t, i) => t - a[i]),
    midpoint,
  );
  const composition = dot(
    after.map((p, i) => p - before[i]),
    a.map((x, i) => (x + b[i]) / 2),
  );
  return {
    a,
    b,
    before,
    after,
    midpoint,
    observed,
    within,
    composition,
    n: sum(countA) + sum(countB),
  };
}

export function reweight(mix, index, share) {
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= mix.length ||
    !(share >= 0 && share <= 1) ||
    mix.length < 2
  )
    throw new RangeError("Invalid workload share");
  const weights = normalize(mix);
  const rest = sum(weights.filter((_, i) => i !== index));
  return weights.map((w, i) =>
    i === index
      ? share
      : (1 - share) * (rest > 1e-12 ? w / rest : 1 / (mix.length - 1)),
  );
}

export function compare(stats, weights) {
  if (weights.length !== stats.a.length)
    throw new RangeError("One weight per workload required");
  const w = normalize(weights);
  const before = dot(stats.a, w),
    after = dot(stats.b, w);
  const observed = stats.observed[1] - stats.observed[0];
  const signFlip = observed * (after - before) < 0;
  const strictReversal = stats.a.every(
    (a, i) => observed * (stats.b[i] - a) < 0,
  );
  return {
    before,
    after,
    percent: 100 * (after / before - 1),
    signFlip,
    strictReversal,
  };
}

// A deterministic seed keeps interval changes attributable to the sliders.
export function bootstrap(groups, rounds = 1200, seed = 7391) {
  if (!Number.isInteger(rounds) || rounds < 2)
    throw new RangeError("Need at least two draws");
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const draw = (xs) => {
    let total = 0;
    for (let i = 0; i < xs.length; i++)
      total += xs[Math.floor(random() * xs.length)];
    return total / xs.length;
  };
  return Array.from({ length: rounds }, () => [
    groups.map((g) => draw(g.before)),
    groups.map((g) => draw(g.after)),
  ]);
}
export function interval(draws, weights) {
  const w = normalize(weights);
  const changes = draws
    .map(([a, b]) => 100 * (dot(b, w) / dot(a, w) - 1))
    .sort((x, y) => x - y);
  return [
    changes[Math.floor((changes.length - 1) * 0.025)],
    changes[Math.ceil((changes.length - 1) * 0.975)],
  ];
}
