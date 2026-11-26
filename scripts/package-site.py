#!/usr/bin/env python3
"""Regenerate the PWA shell manifest and a self-contained HTML edition."""
from argparse import ArgumentParser
from base64 import b64encode
from hashlib import sha256
import json
import mimetypes
from pathlib import Path
import re
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"


def inline_json(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")


def data_uri(path):
    mime = mimetypes.guess_type(path)[0] or "application/octet-stream"
    return f"data:{mime};base64," + b64encode(path.read_bytes()).decode("ascii")


def inline_css(path):
    def resource(match):
        value = match[1].strip(" '\"")
        if value.startswith(("data:", "#", "http:", "https:")):
            return match[0]
        child = path.parent / unquote(value)
        if not child.is_file():
            raise FileNotFoundError(child)
        return "url('" + data_uri(child) + "')"

    return re.sub(r"url\(([^)]+)\)", resource, path.read_text())


def build(offline_file):
    source = (WEB / "app.html").read_text()
    files = set(re.findall(r'<(?:link|script)\b[^>]*(?:src|href)="([^"]+)"', source))
    files.update(("app.html", "index.html", "map.html", "manifest.webmanifest"))
    files.update(str(p.relative_to(WEB)) for p in (WEB / "assets/icons").glob("*.png"))
    files.update(str(p.relative_to(WEB)) for p in (WEB / "assets/vendor/leaflet/images").glob("*"))
    digest = sha256()
    for name in sorted(files):
        digest.update(name.encode() + b"\0" + (WEB/name).read_bytes())
    info = {"revision": digest.hexdigest()[:16], "files": sorted(files)}
    (WEB / "precache.js").write_text("self.TRIP_SHELL = " + json.dumps(info, indent=2) + ";\n")
    index = json.loads((ROOT/"data/cities.json").read_text())
    cities = {country["code"] + "/" + city["code"]: json.loads((ROOT/city["data"]).read_text())
              for country in index["countries"] for city in country["cities"]}
    embedded = "window.TripEmbedded=" + inline_json({"index": index, "cities": cities}) + ";"
    scripts = []
    def script(tag):
        code = (WEB/tag[1]).read_text()
        code = re.sub(r"(?im)^//# sourceMappingURL=.*$", "", code)
        scripts.append(re.sub(r"</script", lambda _: "<\\/script", code, flags=re.I))
        return ""
    source = re.sub(r'<script\s+defer\s+src="([^"]+)"\s*></script>', script, source)
    source = re.sub(r'<link\s+rel="stylesheet"\s+href="([^"]+)"\s*/?>', lambda m: "<style>"+inline_css(WEB/m[1])+"</style>", source)
    source = re.sub(r'<link rel="manifest"[^>]*>', "", source)
    source = re.sub(r'(<link rel="(?:icon|apple-touch-icon)" href=")([^"]+)', lambda m: m[1]+data_uri(WEB/m[2]), source)
    if re.search(r'<(?:link\b[^>]*rel="stylesheet"|script\b[^>]+src=)', source, re.I):
        raise ValueError("Offline build still contains external stylesheets or scripts")
    if len(scripts) != len([f for f in files if f.endswith(".js")]) or source.count("<style>") != len([f for f in files if f.endswith(".css")]):
        raise ValueError("Offline shell is incomplete")
    source = re.sub(r"(?m)^[ \t]+$", "", source)
    source = source.replace("</body>", "<script>"+embedded+"</script>\n" +
                            "\n".join("<script>"+s+"</script>" for s in scripts) + "\n</body>")
    offline_file.parent.mkdir(parents=True, exist_ok=True)
    offline_file.write_text(source)
    print(f"{len(cities)} cities, {offline_file.stat().st_size:,} bytes")


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--offline", type=Path, default=WEB/"downloads/xunce-offline.html",
                        help="write the standalone HTML here (default: web/downloads/xunce-offline.html)")
    build(parser.parse_args().offline)
