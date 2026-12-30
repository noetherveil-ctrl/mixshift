# Mixshift

I timed two ways of adding up the lengths of a list of words.

```python
sum(len(w) for w in words)  # before
sum(map(len, words))        # after
```

The second version took less time at every batch size I tried. Then I averaged all the runs and it looked almost three times slower.

I set this up on purpose. Of the 222 measurements for the first version, only 12 used the biggest batch. For the second version, 120 did. I wanted to see how much of the difference I could explain just by counting which batches got timed.

**[Download Mixshift](https://github.com/noetherveil-ctrl/mixshift/releases/download/v1.0.0/mixshift.html)** and open the HTML file in a browser. Everything runs locally, including CSV imports. Try the *Cache trade-off* example and drag the hit rate past two thirds.

![A Python benchmark where every row gets faster but the overall time goes up](docs/preview.jpg)

## Which average would I use?

| Mean time per call | First version | Second version | Change |
| --- | ---: | ---: | ---: |
| As measured | 90.78 µs | 263.84 µs | +190.6% |
| Same mix of batch sizes | 387.78 µs | 149.40 µs | −61.5% |

The first row tells me how long the average call took in each run. The second asks what would happen if both versions did the same mix of work. I used the midpoint of the two workload distributions here. If I knew what next week's traffic would look like, I'd use those weights instead.

The [444 measurements](examples/lengths.csv) came from CPython 3.13.5 on Windows. Each row is the mean time per call in one timed loop. The [script](examples/measure.py) warms up both versions and shuffles the loops. Run `python examples/measure.py timings.csv` to try it on your machine. Pick a new filename each time.

## The arithmetic

For each workload, let `a` and `b` be the two mean times, and `p` and `q` its share of the measurements before and after. Sum these terms across workloads.

```text
change within workloads = Σ (b − a) × (p + q) / 2     −238.38 µs
change in workload mix  = Σ (q − p) × (a + b) / 2     +411.44 µs
observed change         = Σ (q × b − p × a)           +173.06 µs
```

The first two terms add up to the third. They stay fixed when you move a slider because they're explaining the original observations. The right-hand chart answers the new question.

The 95% interval uses 1,200 bootstrap draws with replacement within each workload and version, holding the chosen mix fixed. It assumes independent rows. If a laptop got hot halfway through a run, I'd rerun the benchmark before trusting that interval.

## Bring your own timings

Use a UTF-8 CSV with the exact header `workload,version,ns`. Each row needs a workload name, `before` or `after`, and a positive time in nanoseconds. Include 2–20 workloads and at least two rows per version in each. The importer accepts up to 10,000 rows and 2 MB. [Here's a small example.](examples/tradeoff.csv)

**Export JSON** saves the group means, counts, selected weights, comparison and interval. Keep the CSV if you want to repeat the analysis.

## Development

I use Node 24 and pnpm 11.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm test
pnpm build
```

Open `dist/index.html`. Run `pnpm snapshot` to update the single-file copy in `docs/`. The [analysis module](src/analysis.mjs) has no browser dependencies, so you can also run `node --test` on its own.
