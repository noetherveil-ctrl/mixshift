"""A controlled change in the batch mix, with actual timings from this machine."""

import csv
import random
import sys
from pathlib import Path
from time import perf_counter_ns


def before(words):
    return sum(len(w) for w in words)


def after(words):
    return sum(map(len, words))


def measure():
    rng = random.Random(402)
    functions = {"before": before, "after": after}
    sizes = [64, 512, 4096, 32768]
    # Deliberately shift the workload toward large batches after the change.
    counts = {"before": [120, 60, 30, 12], "after": [12, 30, 60, 120]}
    batches = {n: tuple("a" * rng.randrange(1, 28) for _ in range(n)) for n in sizes}
    jobs = []
    for size, words in batches.items():
        assert before(words) == after(words)
        for tag, fn in functions.items():
            for _ in range(12):
                fn(words)
            jobs.extend([(size, tag)] * counts[tag][sizes.index(size)])
    rng.shuffle(jobs)
    for size, version in jobs:
        fn = functions[version]
        batch = batches[size]
        calls = max(5, 65536 // size)
        start = perf_counter_ns()
        for _ in range(calls):
            fn(batch)
        elapsed = perf_counter_ns() - start
        yield (f"{size} words", version, round(elapsed / calls, 2))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: python examples/measure.py timings.csv")
    with Path(sys.argv[1]).open("x", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream, lineterminator="\n")
        writer.writerow(("workload", "version", "ns"))
        writer.writerows(measure())
