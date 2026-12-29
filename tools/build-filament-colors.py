#!/usr/bin/env python3
"""Rebuilds yeffoprint-core/includes/data/filament-colors.tsv.gz, the list the
dashboard's filament search reads (class-filament-colors.php).

Sources, both MIT licensed:
  Open Filament Database  https://openfilamentdatabase.org  (SimplyPrint)
  SpoolmanDB              https://github.com/Donkie/SpoolmanDB  (c) 2024 Donkie

One row per color: brand, type, color name, hex (several with / between for a
multi-color one), empty spool grams, product page. Run: python3 -I tools/build-filament-colors.py
"""
import collections
import csv
import gzip
import io
import json
import re
import urllib.request
from pathlib import Path

OFD = "https://api.openfilamentdatabase.org/csv/%s.csv"
SPOOLMAN = "https://donkie.github.io/SpoolmanDB/filaments.json"
OUT = Path(__file__).resolve().parent.parent / "yeffoprint-core/includes/data/filament-colors.tsv.gz"


def get(url):
    request = urllib.request.Request(url, headers={"User-Agent": "filament-colors-build/1.0"})
    with urllib.request.urlopen(request, timeout=60) as answer:
        return answer.read().decode("utf-8")


def table(name):
    return list(csv.DictReader(io.StringIO(get(OFD % name))))


def clean(text):
    return re.sub(r"\s+", " ", str(text or "")).strip()


def brand_key(brand):
    return re.sub(r"(?<=...)(3d|filaments?)+$", "", re.sub(r"[^a-z0-9]", "", brand.lower()))


def words(text):
    text = text.lower().replace("+", " plus ").replace("grey", "gray")
    return frozenset(w for w in re.split(r"[^a-z0-9]+", text) if w)


def hexes(*values):
    found = []
    for value in values:
        found = [h.lower() for h in re.findall(r"(?<![0-9a-fA-F])[0-9a-fA-F]{6}(?=(?:[0-9a-fA-F]{2})?(?![0-9a-fA-F]))", str(value or ""))]
        if found:
            break
    return "/".join(found[:5])


def page(urls):
    """The product's own page on a shop that publishes a picture per color (Shopify: /products/)."""
    urls = [u.split("?")[0] for u in urls if re.match(r"https://[a-z0-9.-]+(/collections/[^/]+)?/products/[a-z0-9-]+", u)]
    urls.sort(key=lambda u: (not re.match(r"https://(us\.|store\.|shop\.|www\.)?[^/]+\.com/", u), len(u)))
    return re.sub(r"/collections/[^/]+", "", urls[0]) if urls else ""


def main():
    found = {}

    def add(brand, line, name, color, tare, url):
        brand, line, name = clean(brand), clean(line), clean(name)
        key = (brand_key(brand), words(line + " " + name))
        if not (brand and name and color):
            return
        # The second list only adds what the first one leaves out.
        row = found.setdefault(key, [brand, line, name, color, "", ""])
        row[4] = row[4] or (str(int(float(tare))) if tare else "")
        row[5] = row[5] or url

    brands = {b["id"]: b["name"] for b in table("brands")}
    fff = {m["id"] for m in table("materials") if m["material_class"] == "FFF"}
    filaments = {f["id"]: f for f in table("filaments") if f["material_id"] in fff}
    links = collections.defaultdict(list)
    for link in table("purchase_links"):
        links[link["size_id"]].append(link["url"])
    sizes = collections.defaultdict(list)
    for size in table("sizes"):
        sizes[size["variant_id"]].append(size)

    for v in table("variants"):
        f = filaments.get(v["filament_id"])
        if not f:
            continue
        # The empty spool of a 1 kg one; other sizes come on other spools.
        tare = next((s["empty_spool_weight"] for s in sizes[v["id"]] if s["empty_spool_weight"] and float(s["filament_weight"] or 0) == 1000), "")
        line = f["name"] if f["material"].split("-")[0].lower() in f["name"].lower() else f["material"] + " " + f["name"]
        add(brands[f["brand_id"]], line, v["name"], hexes(v["color_hexes"], v["color_hex"]), tare, page([u for s in sizes[v["id"]] for u in links[s["id"]]]))

    for f in sorted(json.loads(get(SPOOLMAN)), key=lambda f: f["weight"] != 1000):
        name = f["name"]
        if f.get("finish") == "matte" and "matte" not in name.lower():
            name = "Matte " + name
        add(f["manufacturer"], f["material"], name, hexes(f.get("color_hexes"), f.get("color_hex")), f["spool_weight"] if f["weight"] == 1000 else "", "")

    rows = sorted(found.values(), key=lambda r: tuple(c.lower() for c in r))
    text = "".join("\t".join(r) + "\n" for r in rows)
    with open(OUT, "wb") as raw, gzip.GzipFile(filename="", mode="wb", fileobj=raw, mtime=0, compresslevel=9) as out:
        out.write(text.encode("utf-8"))
    print(len(rows), "colors,", len({r[0] for r in rows}), "brands,", OUT.stat().st_size // 1024, "KB")


main()
