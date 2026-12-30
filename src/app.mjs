import {
  parse,
  summarize,
  compare,
  reweight,
  bootstrap,
  interval,
} from "./analysis.mjs";
import lengths from "../examples/lengths.csv";
import tradeoff from "../examples/tradeoff.csv";

const $ = (id) => document.getElementById(id);
const escapeHTML = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const signed = (x) => (x > 0 ? "+" : x < 0 ? "−" : "");
const pct = (x) =>
  Math.abs(x) < 0.05
    ? "0.0%"
    : signed(x) +
      (Math.abs(x) > 99999
        ? Math.abs(x).toExponential(1)
        : Math.abs(x).toFixed(1)) +
      "%";
const fmt = (x, sign = false) => {
  const val = Math.abs(x);
  const units =
    val < 1000
      ? ["ns", 1]
      : val < 1e6
        ? ["µs", 1e3]
        : val < 1e9
          ? ["ms", 1e6]
          : ["s", 1e9];
  const v = val / units[1];
  const label =
    v > 0 && v < 0.01
      ? v.toPrecision(2)
      : v.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return (sign ? signed(x) : "") + label + " " + units[0];
};
const color = (x) => (x < 0 ? "faster" : x > 0 ? "slower" : "dim");
const presets = ["midpoint", "before", "after", "even"];
let csv, groups, stats, mix, draws, selected, source;

function choose(raw, name, kind) {
  const data = parse(raw);
  const summary = summarize(data);
  const samples = bootstrap(data);
  csv = raw;
  groups = data;
  stats = summary;
  draws = samples;
  source = name;
  $("summary").textContent =
    `${stats.n.toLocaleString("en-US")} measurements  /  ${groups.length} workloads  /  less time is better`;
  $("explanation").textContent =
    kind === "words"
      ? "Measured Python timings. The batch mix changed on purpose."
      : kind === "cache"
        ? "Synthetic example. Try setting hits above 67%."
        : `Loaded locally from ${name}`;
  const rows = groups
    .map(
      (g, i) => `
    <div class="entry">
      <div class="work"><strong>${escapeHTML(g.workload)}</strong><small>${g.before.length} → ${g.after.length} samples</small></div>
      <div class="slide"><input type="range" min="0" max="10000" step="1" id="share${i}" aria-label="Share of ${escapeHTML(g.workload)}"><output for="share${i}" id="weight${i}"></output></div>
      <div class="num"><small>Before</small>${fmt(stats.a[i])}</div>
      <div class="num"><small>After</small>${fmt(stats.b[i])}</div>
      <div class="num ${color(stats.b[i] - stats.a[i])}"><small>Change</small>${pct((stats.b[i] / stats.a[i] - 1) * 100)}</div>
    </div>`,
    )
    .join("");
  $("table").innerHTML =
    `<div class="entry head"><span>Workload</span><span>Common share</span><span>Before</span><span>After</span><span>Change</span></div>${rows}`;
  groups.forEach((_, i) => {
    const slider = $("share" + i);
    slider.oninput = () => {
      mix = reweight(mix, i, Number(slider.value) / 10000);
      selected = "custom";
      refresh();
    };
  });
  const [a, b] = stats.observed;
  $("breakdown").innerHTML = `
    <h3>What moved the original average?</h3>
    <div class="equation">
      <div><small>Time per workload</small><b class="${color(stats.within)}">${fmt(stats.within, true)}</b></div><span>+</span>
      <div><small>Change in mix</small><b class="${color(stats.composition)}">${fmt(stats.composition, true)}</b></div><span>=</span>
      <div><small>Observed change</small><b>${fmt(b - a, true)}</b></div>
    </div>
    <p class="dim hints">Fixed midpoint decomposition, in time per call. Components are rounded independently.</p>`;
  setMix("midpoint");
}
function setMix(label) {
  selected = label;
  mix =
    label === "even" ? groups.map(() => 1 / groups.length) : [...stats[label]];
  refresh();
}
function chart(title, a, b, delta, w, caption) {
  return `<div class="row"><h3>${title}</h3><strong class="delta ${color(delta)}">${pct(delta)}</strong></div>
    ${[a, b].map((x, i) => `<div class="bars"><span>${i ? "After" : "Before"}</span><div class="track"><div class="bar ${i ? "new" : ""}" style="width:${(100 * x) / w}%"></div></div><b>${fmt(x)}</b></div>`).join("")}
    <p class="dim">${caption}</p>`;
}
function refresh() {
  const result = compare(stats, mix);
  const ci = interval(draws, mix);
  presets.forEach((id) =>
    $(id).setAttribute("aria-pressed", String(id === selected)),
  );
  mix.forEach((share, i) => {
    const label = (share * 100).toFixed(1) + "%";
    $("weight" + i).value = label;
    const slider = $("share" + i);
    slider.value = Math.round(share * 10000);
    slider.setAttribute("aria-valuetext", label);
    slider.style.setProperty("--amount", share * 100 + "%");
  });
  const [a, b] = stats.observed;
  const extent = Math.max(a, b, result.before, result.after);
  $("original").innerHTML = chart(
    "Observed",
    a,
    b,
    100 * (b / a - 1),
    extent,
    "Each version uses its recorded workload shares.",
  );
  $("adjusted").innerHTML = chart(
    "Matched mix",
    result.before,
    result.after,
    result.percent,
    extent,
    `95% bootstrap interval &nbsp; ${pct(ci[0])} to ${pct(ci[1])}`,
  );
  $("verdict").textContent = result.strictReversal
    ? result.percent < 0
      ? "Faster in every group. Slower overall."
      : "Slower in every group. Faster overall."
    : result.signFlip
      ? "Changing the mix reverses the result."
      : Math.abs(result.percent) < 0.05
        ? "About even on the same work."
        : result.percent < 0
          ? "Faster on the same work."
          : "Slower on the same work.";
}

function download(text, filename, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
$("export").onclick = () => {
  const report = {
    source,
    unit: "ns",
    workloads: groups.map((g) => g.workload),
    sampleCounts: groups.map((g) => [g.before.length, g.after.length]),
    summary: stats,
    mix: selected,
    weights: mix,
    comparison: compare(stats, mix),
    bootstrap: {
      rounds: 1200,
      seed: 7391,
      intervalPercent: interval(draws, mix),
    },
  };
  download(
    JSON.stringify(report, null, 2) + "\n",
    "mixshift.json",
    "application/json",
  );
};
$("sample").onclick = () => download(csv, "workloads.csv", "text/csv");
presets.forEach((id) => ($(id).onclick = () => setMix(id)));
$("help").onclick = () => $("method").showModal();
$("load").onclick = () => {
  $("error").textContent = "";
  $("file").value = "";
  $("import").showModal();
};
$("use").onclick = async () => {
  const file = $("file").files[0];
  if (!file) {
    $("error").textContent = "Choose a CSV file first.";
    return;
  }
  if (file.size > 2000000) {
    $("error").textContent = "The file exceeds 2 MB.";
    return;
  }
  try {
    const contents = new TextDecoder("utf-8", { fatal: true }).decode(
      await file.arrayBuffer(),
    );
    choose(contents, file.name, "local");
    $("local")?.remove();
    const label = new Option(file.name, "local", true, true);
    label.id = "local";
    $("dataset").add(label);
    $("dataset").value = "local";
    $("import").close();
  } catch (err) {
    $("error").textContent = err.message;
  }
};
$("dataset").onchange = () => {
  const kind = $("dataset").value;
  if (kind === "local") return;
  $("local")?.remove();
  if (kind === "words") choose(lengths, "lengths.csv", kind);
  else choose(tradeoff, "tradeoff.csv", kind);
};
choose(lengths, "lengths.csv", "words");
