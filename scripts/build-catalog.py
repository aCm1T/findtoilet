#!/usr/bin/env python3
"""Build the city files used by the static app. Run with Python 3, no network.

data/toilets/<country>/<city>.geojson: raw municipal/OSM/UK imports.
data/community/*.json: original community records; these precede review edits.
data/review/*.json: reviewed additions and overrides grouped by country/city.
data/cities.json: registry and published paths. Register new cities with a center
and a base GeoJSON first. Use an empty FeatureCollection for a review-only city.
Run this script after importing new base data. It validates all cities before
publishing anything. A city with additional layers is served from data/catalog;
a city using its base unchanged keeps the data/toilets URL.
"""
from collections import defaultdict
from copy import deepcopy
from datetime import date
import json
import math
import os
from pathlib import Path
import re
import tempfile
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
LEGACY_SOURCE = "https://github.com/Jaime-Gu/findtoilet/blob/1052719bdd8a2655f3e1bf3313cc2efe86e663df/data/community/xhs-venues.json"
KINDS = {"reported", "condition", "success", "failure", "conflict"}


def read(path):
    return json.loads(path.read_text())


def write_atomic(path, value, indent=None):
    data = json.dumps(value, ensure_ascii=False, indent=indent,
                      separators=(",", ":") if indent is None else None) + "\n"
    if path.exists() and path.read_text() == data:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", dir=path.parent, delete=False, encoding="utf-8") as tmp:
        tmp.write(data)
    os.chmod(tmp.name, 0o644)
    os.replace(tmp.name, path)


def valid_url(url):
    return isinstance(url, str) and urlsplit(url).scheme in {"https", "http"} and bool(urlsplit(url).hostname)


def valid_report_date(value):
    if value == "":
        return True
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}(?:-\d{2})?", value):
        return False
    try:
        date.fromisoformat(value + "-01" if len(value) == 7 else value)
        return True
    except ValueError:
        return False


def validate(feature, city_key):
    prop = feature["properties"]
    uid = prop["id"]
    label = f"{city_key}: {uid}"
    if not isinstance(uid, str) or not uid or feature.get("type") != "Feature":
        raise ValueError(f"{label}: invalid feature or missing ID")
    geom = feature["geometry"]
    coords = geom["coordinates"]
    if geom["type"] != "Point" or len(coords) != 2 or not all(isinstance(x, (int, float)) and math.isfinite(x) for x in coords):
        raise ValueError(f"{label}: invalid coordinates")
    if abs(coords[0]) > 180 or abs(coords[1]) > 90:
        raise ValueError(f"{label}: coordinates outside WGS84")
    if prop.get("status") not in {None, "open", "closed", "uncertain"}:
        raise ValueError(f"{label}: invalid status")
    if prop.get("reviewed_at"):
        date.fromisoformat(prop["reviewed_at"])
    for ref in prop.get("sources", []):
        if not ref.get("label") or not valid_url(ref.get("url")):
            raise ValueError(f"{label}: invalid source")
    for report in prop.get("reports", []):
        if (report.get("kind") not in KINDS or not valid_report_date(report.get("date"))
                or not valid_url(report.get("url")) or not report.get("note")
                or (report.get("code") is not None and not isinstance(report["code"], str))):
            raise ValueError(f"{label}: invalid visitor report")
    if prop.get("password") is not None and not isinstance(prop["password"], str):
        raise ValueError(f"{label}: codes must be strings")


def layers(registry):
    community = defaultdict(dict)
    reviews = defaultdict(dict)
    for path in sorted((DATA / "community").glob("*.json")):
        for f in read(path):
            prop = f["properties"]
            key, uid = prop["city"], prop["id"]
            if key not in registry or uid in community[key]:
                raise ValueError(f"{path.name}: unregistered community city or duplicate {key}/{uid}")
            community[key][uid] = f
    for path in sorted((DATA / "review").glob("*.json")):
        for key, rows in read(path).items():
            if key not in registry:
                raise ValueError(f"{path.name}: register {key} in data/cities.json and provide its base GeoJSON")
            for row in rows:
                uid = row["id"]
                if uid in reviews[key]:
                    raise ValueError(f"{path.name}: conflicting review entries for {key}/{uid}")
                reviews[key][uid] = row
    return community, reviews


def legacy_context(props):
    if not props.get("password"):
        return
    props.setdefault("sources", [{"label": "原项目收录的社区记录", "url": LEGACY_SOURCE}])
    description = props.get("description") or ""
    if "该店关闭" in description:
        props["status"] = "uncertain"
        note = "原项目转述该店可能已关闭。开放情况待核，建议优先选择其他设施。"
    elif "已取消密码" in description:
        note = "原项目转述已取消密码，保留旧值供辨认。请以现场入口为准。"
    elif "轮换" in description or "定期更换" in description:
        note = "已有更换门禁码的反馈，使用前请向店员确认。"
    else:
        note = "原项目收录的历史门禁资料，当前可用性待核。"
    props.setdefault("access_note", note)


def build_city(key, raw, community, reviews):
    if raw.get("type") != "FeatureCollection":
        raise ValueError(f"{key}: base must be a FeatureCollection")
    features = {}
    base_ids = set()
    for f in raw["features"]:
        p = f["properties"]
        if p["id"] in base_ids:
            raise ValueError(f"{key}: duplicate base ID {p['id']}")
        base_ids.add(p["id"])
        # Early upstream base snapshots already contain a copy of the XHS rows.
        # data/community is canonical, so an item removed there must stay removed.
        if p.get("source") != "xhs":
            features[p["id"]] = f
    for uid, f in community.items():
        features[uid] = deepcopy(f)
        if uid not in reviews:
            legacy_context(features[uid]["properties"])
    for uid, row in reviews.items():
        feature = features.get(uid)
        if not feature:
            if not row.get("coordinates"):
                raise ValueError(f"{key}: new review entry {uid} needs coordinates; check base import/ID")
            feature = {"type": "Feature", "properties": {"id": uid, "source": "review"}}
            features[uid] = feature
        feature["properties"].update({k: v for k, v in row.items() if k != "coordinates"})
        if "coordinates" in row:
            feature["geometry"] = {"type": "Point", "coordinates": row["coordinates"]}
    for f in features.values():
        validate(f, key)
    return {**raw, "features": list(features.values())}


def main():
    index_path = DATA / "cities.json"
    index = read(index_path)
    registry = {}
    for country in index["countries"]:
        for city in country["cities"]:
            key = country["code"] + "/" + city["code"]
            if not re.fullmatch(r"[a-z0-9-]+/[a-z0-9-]+", key) or key in registry:
                raise ValueError(f"Invalid or repeated city key: {key}")
            registry[key] = city
    community, reviews = layers(registry)
    writes = {}
    total = 0
    for key, city in registry.items():
        base_path = DATA / "toilets" / f"{key}.geojson"
        if not base_path.exists():
            raise ValueError(f"Missing base for registered city {key}: {base_path}")
        raw = read(base_path)
        # Re-read before merging; the results can share geometry or properties
        # with the working copy, while the raw input is still needed for comparison.
        result = build_city(key, deepcopy(raw), community[key], reviews[key])
        target = base_path
        if community[key] or reviews[key] or result != raw or (DATA / "catalog" / f"{key}.geojson").exists():
            target = DATA / "catalog" / f"{key}.geojson"
            credits = []
            if any(p["properties"].get("source") == "paris-open-data" for p in result["features"]):
                credits.append("Ville de Paris · Toilettes publiques (ODbL)")
            if community[key] or reviews[key]:
                credits.append("逐点来源见设施详情 / See individual facility sources")
            result["attribution"] = " · ".join(filter(None, [raw.get("attribution"), *credits]))
            writes[target] = result
        city["count"] = len(result["features"])
        city["data"] = target.relative_to(ROOT).as_posix()
        total += city["count"]
    # All layers passed validation. The index is replaced after every referenced
    # city file exists. Re-runs change only files whose bytes differ.
    for path, result in writes.items():
        write_atomic(path, result)
    write_atomic(index_path, index, indent=2)
    print(f"{len(registry)} cities, {total} facilities, {len(writes)} published city layers")


if __name__ == "__main__":
    main()
