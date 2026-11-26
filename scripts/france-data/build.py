"""Rebuild the French review layer and the Nice city file using Python 3.

Run from any directory. The two municipal snapshots were retrieved on 2026-11-26.
Paris CSV: https://opendata.paris.fr/api/explore/v2.1/catalog/datasets/sanisettesparis/exports/csv
Nice GeoJSON: MapServer/0/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&f=geojson
Layer definitions and review sources are kept with the generated features.
"""
import csv
import hashlib
import json
import math
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE.parents[1] / "data"
PARIS = "https://opendata.paris.fr/explore/dataset/sanisettesparis/"
NICE = "https://cartes.nicecotedazur.org/heberge2/rest/services/Equipements/Toilettes_publiques/MapServer/0"
PRICES = "https://www.nice.fr/ressources/recueils-des-tarifs-des-services-municipaux/"
SNAPSHOT = "2026-11-26"


def dump(path, value):
    path.parent.mkdir(exist_ok=True, parents=True)
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n")


def source(label, url):
    return {"label": label, "url": url}


def distance(a, b):
    lat = math.radians((a[1] + b[1]) / 2)
    return 111195 * math.hypot((a[0] - b[0]) * math.cos(lat), a[1] - b[1])


def normalize_hours(hours):
    if hours == "24/24h":
        return "24/7", ""
    if hours == "Horaires du parc":
        return None, "随公园开放。"
    if hours == "Fermé":
        return None, "市政时段栏写明关闭。"
    match = re.fullmatch(r"(\d{2})h(\d{2})\s*-\s*(\d{2})h(\d{2})", hours)
    if match:
        h1, m1, h2, m2 = map(int, match.groups())
        if (h2 * 60 + m2 - h1 * 60 - m1) % 1440 > 60:
            return f"{h1:02}:{m1:02}–{h2:02}:{m2:02}", ""
    return None, f"市政公布时段“{hours}”较短或格式异常，以设施标示为准。"


def paris_records():
    base = json.loads((DATA / "toilets/france/paris.geojson").read_text())["features"]
    osm = [f for f in base if f["properties"]["source"] == "osm"]
    with (HERE / f"paris-{SNAPSHOT}.csv").open(encoding="utf-8-sig") as stream:
        rows = list(csv.DictReader(stream, delimiter=";"))
    points = [json.loads(row["geo_shape"])["coordinates"] for row in rows]
    # A close pair must be one-to-one in both directions. Do not join a ground-level
    # city facility to a customer-only/indoor OSM point solely by distance.
    nearest = {}
    for i, coords in enumerate(points):
        candidates = sorted((distance(coords, f["geometry"]["coordinates"]), j) for j, f in enumerate(osm))
        d, j = candidates[0]
        props = osm[j]["properties"]
        if d <= 12 and (candidates[1][0] - d >= 3 or d <= 1.5) and props.get("access") not in {"customers", "private", "university"}:
            nearest.setdefault(j, []).append((d, i))
    matched = {min(pairs)[1]: osm[j]["properties"] for j, pairs in nearest.items()}
    records = []
    for i, row in enumerate(rows):
        coords = [round(x, 7) for x in points[i]]
        kind = row["type"]
        existing = matched.get(i) or {}
        stable = hashlib.sha256(f"{kind}|{coords[0]:.6f}|{coords[1]:.6f}".encode()).hexdigest()[:14]
        uid = existing.get("id") or "paris-ville/" + stable
        label = {"Sanisette": "街头自动公厕", "WC": "公厕", "Lavatory": "收费公厕",
                 "Urinoir": "小便池", "Urinoir femme": "女用小便池"}[kind]
        name = row["adresse"].strip()
        hours, hours_note = normalize_hours(row["horaire"])
        closed = row["statut"] == "Hors service" or row["horaire"] == "Fermé"
        status = "closed" if closed else "open"
        if existing.get("access") == "no" and not closed:
            status = "uncertain"
            hours_note += " OSM 标记限制进入，与市政资料有出入。"
        fee = {"Sanisette": "no", "Lavatory": "yes"}.get(kind, existing.get("fee"))
        sources = [source("巴黎市公厕开放数据", PARIS)]
        if existing:
            sources.append(source("OpenStreetMap 点位", "https://www.openstreetmap.org/" + uid))
        if row["url_fiche_equipement"]:
            sources.append(source("市政设施详情", row["url_fiche_equipement"]))
        access_note = "市政标注停用。" if closed else ""
        if kind == "Sanisette":
            access_note += "免费自动公厕，待清洁结束、可用指示灯亮起后进入。"
        r = dict(id=uid, name=(existing.get("name") or f"{kind} · {name}".strip(" ·")),
                 name_zh=f"{label} · {name}".strip(" ·"), address=", ".join(filter(None, [name, row["arrondissement"], "Paris"])),
                 coordinates=coords, source="paris-open-data", status=status, fee=fee,
                 opening_hours=hours, access_note=(access_note + hours_note).strip(),
                 sources=sources, reviewed_at=SNAPSHOT)
        if row["acces_pmr"] in ("Oui", "Non"):
            r["wheelchair"] = "yes" if row["acces_pmr"] == "Oui" else "no"
        if kind == "Sanisette":
            r["access"] = "yes"
            r["charge"] = None
        records.append(r)
    assert len(records) == len({r["id"] for r in records})
    return records


def nice_file():
    raw = json.loads((HERE / f"nice-{SNAPSHOT}.geojson").read_text())
    features = []
    kinds = {1: "自动公厕", 2: "特许经营公厕", 3: "移动公厕"}
    for feature in raw["features"]:
        p = feature["properties"]
        hours = [p[k] for k in ["HORAIRES_1", "HORAIRES_2"] if p[k]]
        seasonal = len(hours) == 1 and "15/05 au 15/10" in hours[0]
        uid = str(p["IDENT"] or f"oid-{p['OBJECTID']}")
        name = " ".join(p["NOM"].split())
        sources = [source("尼斯都会区公厕图层", NICE), source("尼斯市政费率", PRICES)]
        if seasonal:
            note = "市政只公布 5 月 15 日至 10 月 15 日开放时段，11 月核查时不在公布季节内。"
        else:
            note = "开放时间依季节与设施公告，现场可能因维护暂停。"
        props = dict(id="nice-ville/" + uid, source="nice-open-data", name=name,
                     name_zh=kinds[p["TYPE"]] + " · " + name,
                     address=p["ADRESSE"], access="yes", fee="no" if p["PAYANT"] == 2 else "yes",
                     charge="€0.50" if p["TARIF"] == "0.50€" else None,
                     wheelchair={1: "yes", 2: "no"}.get(p["PMR"]), opening_hours=" / ".join(hours),
                     access_note=note, status="closed" if seasonal or p["OUVERTURE"] == 2 else "open",
                     sources=sources, reviewed_at=SNAPSHOT)
        features.append(dict(type="Feature", geometry=feature["geometry"], properties=props))
    assert len(features) == len({f["properties"]["id"] for f in features})
    return dict(type="FeatureCollection", attribution="Métropole Nice Côte d’Azur · Toilettes publiques",
                generated_at=SNAPSHOT, features=features)


def main():
    review = json.loads((HERE / "venues.json").read_text())
    # Keep explicit operator updates for named facilities such as Lavatory Madeleine.
    city = {r["id"]: r for r in paris_records()}
    for record in review["france/paris"]:
        uid = record["id"]
        if uid in city:
            combined = {**city[uid], **record}
            refs = city[uid]["sources"] + record.get("sources", [])
            combined["sources"] = list({s["url"]: s for s in refs}.values())
            city[uid] = combined
        else:
            city[uid] = record
    review["france/paris"] = list(city.values())
    dump(DATA / "review/france.json", review)
    dump(DATA / "toilets/france/nice.geojson", nice_file())


if __name__ == "__main__":
    main()
