"""Prepares the terrain of a level: one small file, read by the engine and by the page.

    uv run --group source python terrain.py

The map is turned so that the route runs along its x axis: x is the distance
along the great circle from the start, y the distance to its left. Close to that
line, plane distances are true distances: at 75 km from it, x is stretched by 0.007 %.
Each cell keeps the highest of the source heights found in it, rounded up.
"""

import gzip
import json
import math
import os
import struct
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

SOURCE = "https://copernicus-dem-90m.s3.amazonaws.com"
EARTH = 6_371_000.0
PUBLIC = Path(__file__).parent.parent / "web" / "public"
STEP = 4  # metres per unit in the file

LONDON, JURA, BERGAMO = (51.52, -0.63), (47.36, 7.81), (45.70, 9.58)
LEVELS = {
    "alps": dict(start=JURA, end=BERGAMO, cell=180, before=8_000, after=8_000, side=50_000),
    "full": dict(start=LONDON, end=BERGAMO, cell=360, before=20_000, after=20_000, side=75_000),
}
PLACES = {
    "alps": {
        "Berne": (46.948, 7.447), "Lucerne": (47.050, 8.306), "Zurich": (47.377, 8.541), "Lugano": (46.005, 8.952),
        "Finsteraarhorn": (46.537, 8.126), "Gotthard": (46.556, 8.562), "Davos": (46.802, 9.836),
        "Como": (45.810, 9.085), "Interlaken": (46.686, 7.863),
    },
    "full": {
        "Calais": (50.951, 1.858), "Lille": (50.629, 3.057), "Reims": (49.258, 4.032), "Metz": (49.119, 6.176),
        "Strasbourg": (48.573, 7.752), "Zurich": (47.377, 8.541), "Milano": (45.464, 9.190), "Brighton": (50.822, -0.137),
        "Luxembourg": (49.611, 6.130), "Nancy": (48.692, 6.184),
    },
}  # fmt: skip


def unit(place):
    la, lo = map(math.radians, place)
    return np.array([math.cos(la) * math.cos(lo), math.cos(la) * math.sin(lo), math.sin(la)])


class Frame:
    """The plane of a level, and back to latitudes."""

    def __init__(self, start, end):
        self.a = unit(start)
        b = unit(end)
        self.length = EARTH * math.acos(float(self.a @ b))
        left = np.cross(self.a, b)
        self.left = left / np.linalg.norm(left)
        self.ahead = np.cross(self.left, self.a)

    def place(self, x, y):
        """Latitude and longitude in degrees of points given in metres."""
        u, v = x / EARTH, y / EARTH
        p = [np.cos(v) * (np.cos(u) * self.a[k] + np.sin(u) * self.ahead[k]) + np.sin(v) * self.left[k] for k in range(3)]
        return np.degrees(np.arcsin(p[2])), np.degrees(np.arctan2(p[1], p[0]))

    def plane(self, place):
        p = unit(place)
        y = EARTH * math.asin(float(p @ self.left))
        return EARTH * math.atan2(float(p @ self.ahead), float(p @ self.a)), y


def tile(key):
    import rasterio

    la, lo = key
    name = f"Copernicus_DSM_COG_30_{'N' if la >= 0 else 'S'}{abs(la):02d}_00_{'E' if lo >= 0 else 'W'}{abs(lo):03d}_00_DEM"
    try:
        with rasterio.open(f"/vsicurl/{SOURCE}/{name}/{name}.tif") as d:
            return key, d.read(1)
    except rasterio.errors.RasterioIOError as e:
        if "404" not in str(e) and "not recognized" not in str(e) and "does not exist" not in str(e):
            raise
        return key, None  # open sea has no tile


def heights(frame, cell, x0, y0, cols, rows, fine):
    """The highest source height in each cell, looked up at fine x fine points."""
    offset = (np.arange(cols * fine) + 0.5) / fine
    down = (np.arange(rows * fine) + 0.5) / fine
    la, lo = frame.place(*np.meshgrid(x0 + offset * cell, y0 - down * cell))
    key_la, key_lo = np.floor(la).astype(int), np.floor(lo).astype(int)
    out = np.zeros(la.shape, np.float32)
    keys = [tuple(map(int, k)) for k in np.unique(np.stack([key_la.ravel(), key_lo.ravel()], 1), axis=0)]
    with ThreadPoolExecutor(8) as pool:
        for (a, o), data in pool.map(tile, keys):
            if data is None:
                print("no tile, taken as sea:", a, o)
                continue
            here = (key_la == a) & (key_lo == o)
            r = np.clip(((a + 1 - la[here]) * data.shape[0]).astype(int), 0, data.shape[0] - 1)
            c = np.clip(((lo[here] - o) * data.shape[1]).astype(int), 0, data.shape[1] - 1)
            out[here] = data[r, c]
    return out.reshape(rows, fine, cols, fine).max((1, 3))


def pack(top, cell, start, end):
    """Header, then the low bytes and the high bytes of the differences along each row."""
    q = np.maximum(0, np.ceil(top / STEP)).astype(np.int16)
    d = np.diff(q, axis=1, prepend=np.int16(0)).astype("<i2").tobytes()
    head = struct.pack("<4s8i", b"FTF1", q.shape[1], q.shape[0], cell, STEP, *start, *end)
    return gzip.compress(head + d[0::2] + d[1::2], 9, mtime=0)


def main():
    os.environ.update(AWS_NO_SIGN_REQUEST="YES", GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR")
    maps = {}
    for name, level in LEVELS.items():
        frame, cell = Frame(level["start"], level["end"]), level["cell"]
        cols = math.ceil((level["before"] + frame.length + level["after"]) / cell)
        rows = 2 * (level["side"] // cell) + 1
        x0, y0 = -level["before"], rows * cell / 2
        top = heights(frame, cell, x0, y0, cols, rows, max(3, cell // 60))

        def spot(x, y, reach=0, x0=x0, y0=y0, cell=cell, top=top):
            """The cell of a point, or the highest one within `reach` cells."""
            c, r = int((x - x0) // cell), int((y0 - y) // cell)
            if reach:
                near = top[r - reach : r + reach + 1, c - reach : c + reach + 1]
                i, j = np.unravel_index(near.argmax(), near.shape)
                c, r = c - reach + int(j), r - reach + int(i)
            return c, r

        start, end = spot(0, 0, 1500 // cell), spot(frame.length, 0)
        data = pack(top, cell, start, end)
        (PUBLIC / f"{name}.bin").write_bytes(data)
        north = frame.plane((level["start"][0] + 0.5, level["start"][1]))
        maps[name] = {
            "north": round(math.degrees(math.atan2(north[1], north[0]))),
            "places": [[p, *spot(*frame.plane(where))] for p, where in PLACES[name].items()],
        }
        print(f"{name}: {cols} x {rows}, {len(data) / 1e6:.2f} MB, start {start} {top[start[::-1]]:.0f} m,"
              f" end {end} {top[end[::-1]]:.0f} m, highest {top.max():.0f} m, {frame.length / 1000:.1f} km")  # fmt: skip
        inside = [p for p in maps[name]["places"] if 0 <= p[1] < cols and 0 <= p[2] < rows]
        maps[name]["places"] = inside
    (PUBLIC.parent / "src" / "places.json").write_text(json.dumps(maps, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main()
