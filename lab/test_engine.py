"""The engine, checked by a second program that shares no code with it."""

import gzip
import math
import os
import struct
import subprocess
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).parent.parent
BUILD = Path(os.environ.get("FIBRE_BUILD", ROOT / "build" / "gcc"))


@pytest.fixture(scope="session")
def alps(tmp_path_factory):
    data = gzip.decompress((ROOT / "web/public/alps.bin").read_bytes())
    raw = tmp_path_factory.mktemp("terrain") / "alps.raw"
    raw.write_bytes(data)
    cols, rows, cell, step, *ends = struct.unpack("<8i", data[4:36])
    n = cols * rows
    low, high = np.frombuffer(data, "u1", n, 36), np.frombuffer(data, "u1", n, 36 + n)
    d = (low.astype("u2") | high.astype("u2") << 8).view("i2").reshape(rows, cols)
    return raw, d.cumsum(1).astype(float) * step, cell, ends


def margin(top, cell, a, b):
    """Room under the beam, written from the formulas and not from the C++."""
    a, b = np.array(a, float), np.array(b, float)
    steps = int(np.abs(b - a).max())
    metres = cell * math.hypot(*(b - a))
    if steps == 0:
        return 50.0
    skip = max(1, math.ceil(300 / metres * steps))
    u = np.arange(skip, steps - skip + 1) / steps
    at = a + (b - a) * u[:, None]
    ground = np.max(
        [top[f(at[:, 1]).astype(int), g(at[:, 0]).astype(int)]
         for f in (lambda v: np.floor(v + 1e-9), lambda v: np.ceil(v - 1e-9))
         for g in (lambda v: np.floor(v + 1e-9), lambda v: np.ceil(v - 1e-9))], 0)  # fmt: skip
    ends = [top[int(p[1]), int(p[0])] + 50 for p in (a, b)]
    beam = ends[0] + (ends[1] - ends[0]) * u
    d1, d2 = metres * u, metres * (1 - u)
    earth = d1 * d2 / (2 * 4 / 3 * 6371000)
    zone = 0.6 * np.sqrt(299792458 / 6e9 * d1 * d2 / metres)
    return (beam - ground - earth - zone).min() if len(u) else 50.0


def test_every_hop_of_a_thousand_routes(alps):
    raw, top, cell, _ = alps
    lines = subprocess.run([BUILD / "fibre_links", raw], capture_output=True, text=True, check=True).stdout.splitlines()
    assert len(lines) > 5000
    clear = 0
    for line in lines:
        c0, r0, c1, r1, near, ok, metres, room = map(float, line.split())
        mine = margin(top, cell, (c0, r0), (c1, r1))
        assert mine == pytest.approx(room, abs=1e-6), line
        assert (0 < metres <= 45000) == bool(near)
        assert (mine >= 0 and 0 < metres <= 45000) == bool(ok)
        clear += int(ok)
    assert 200 < clear < len(lines) - 200


def test_the_programs_routes_hold(alps):
    raw, top, cell, ends = alps
    out = subprocess.run([BUILD / "fibre_routes", raw, "45000", "180", "28"], capture_output=True, text=True, check=True)
    offers = [line for line in out.stdout.splitlines() if "towers:" in line]
    assert len(offers) >= 10
    times = []
    for line in offers:
        credits, time, rest = int(line.split()[0]), float(line.split()[2]), line.split("towers:")[1]
        towers = [tuple(map(int, w.split("(")[0].split(","))) for w in rest.split()]
        chain = [tuple(ends[:2]), *towers, tuple(ends[2:])]
        hops = list(zip(chain, chain[1:], strict=False))
        assert all(math.dist(a, b) * cell <= 45000 and margin(top, cell, a, b) >= 0 for a, b in hops)
        assert time == pytest.approx(sum(math.dist(a, b) for a, b in hops) * cell / 299.792458, abs=0.01)
        assert credits == sum(10 + round(12 * max(0, top[r, c] - 1000) ** 2 / 1e6) for c, r in towers) <= 180
        times.append(time)
    assert times == sorted(times, reverse=True)
