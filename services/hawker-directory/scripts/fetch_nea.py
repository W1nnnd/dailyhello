"""Download NEA hawker data from data.gov.sg and write the normalised snapshot into ../data.

Standard library only. Run once, commit the output:  python scripts/fetch_nea.py
"""
import csv
import io
import json
import math
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import date, datetime
from pathlib import Path

CENTRES_DATASET = "d_4a086da0a5553be1d89383cd90d07ecd"
CLOSURES_DATASET = "d_bda4baa634dd1cc7a6c7cad5f19e2d68"
POLL = "https://api-open.data.gov.sg/v1/public/api/datasets/{}/poll-download"
DATA_DIR = Path(__file__).resolve().parent.parent / "data"
MATCH_RADIUS_M = 150


def _get(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "dailyhello-fetch/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def download(dataset_id: str) -> bytes:
    """Ask data.gov.sg for a signed URL (retrying while rate limited), then fetch the file."""
    for attempt in range(7):
        try:
            body = json.loads(_get(POLL.format(dataset_id)))
        except urllib.error.HTTPError as e:  # the API may signal the limit as HTTP 429 too
            if e.code != 429 or attempt == 6:
                raise
            time.sleep(12)
            continue
        if body.get("code") == 0:
            return _get(body["data"]["url"])
        if body.get("code") == 24 and attempt < 6:
            time.sleep(12)
            continue
        raise RuntimeError(f"data.gov.sg refused {dataset_id}: {body}")
    raise RuntimeError("unreachable")


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def norm_name(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


def haversine_m(lat1, lon1, lat2, lon2) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(a))


def address_of(p: dict) -> str:
    """ADDRESS_MYENV, or the same shape built from block/street/postal when NEA left it null (newer centres)."""
    if p.get("ADDRESS_MYENV"):
        return p["ADDRESS_MYENV"]
    return f"{p['ADDRESSBLOCKHOUSENUMBER']}, {p['ADDRESSSTREETNAME'].title()}, Singapore {p['ADDRESSPOSTALCODE']}"


def build_centres(geojson: dict) -> list[dict]:
    centres, seen = [], set()
    for f in geojson["features"]:
        p = f["properties"]
        if p["STATUS"] == "Under Construction":
            continue
        base = slug(p["NAME"])
        cid, n = base, 1
        while cid in seen:
            n += 1
            cid = f"{base}-{n}"
        seen.add(cid)
        lon, lat = f["geometry"]["coordinates"]
        centres.append({
            "id": cid, "name": p["NAME"], "address": address_of(p), "postal": p["ADDRESSPOSTALCODE"],
            "x": float(p["LANDXADDRESSPOINT"]), "y": float(p["LANDYADDRESSPOINT"]),
            "lat": lat, "lon": lon,  # only used to match closure rows
        })
    return centres


def _iso(s: str) -> str | None:
    s = (s or "").strip()
    if not s or s.upper() == "NA":
        return None
    try:
        d, m, y = (int(v) for v in s.split("/"))
        return date(y, m, d).isoformat()
    except ValueError:  # "TBC" and other non-dates are skipped like NA
        return None


def build_closures(csv_text: str, centres: list[dict]) -> tuple[list[dict], list[str]]:
    by_name = {norm_name(c["name"]): c for c in centres}
    closures, unmatched = [], []
    for row in csv.DictReader(io.StringIO(csv_text)):
        centre = by_name.get(norm_name(row["name"]))
        if centre is None:
            try:
                lat, lon = float(row["latitude_hc"]), float(row["longitude_hc"])
                dist, near = min((haversine_m(lat, lon, c["lat"], c["lon"]), c) for c in centres)
                if dist <= MATCH_RADIUS_M:
                    centre = near
            except ValueError:
                pass
        if centre is None:
            unmatched.append(row["name"])
            continue
        spans = [("cleaning", row[f"q{q}_cleaningstartdate"], row[f"q{q}_cleaningenddate"], row[f"remarks_q{q}"])
                 for q in range(1, 5)]
        spans.append(("other_works", row["other_works_startdate"], row["other_works_enddate"], row["remarks_other_works"]))
        for kind, start, end, remarks in spans:
            s, e = _iso(start), _iso(end)
            if s and e:
                rem = remarks.strip()
                closures.append({"centre_id": centre["id"], "start": s, "end": e, "kind": kind,
                                 "remarks": "" if rem.lower() in ("nil", "na") else rem})
    return closures, unmatched


def main() -> None:
    DATA_DIR.mkdir(exist_ok=True)
    geo = json.loads(download(CENTRES_DATASET))
    centres = build_centres(geo)
    csv_text = download(CLOSURES_DATASET).decode("utf-8-sig")
    closures, unmatched = build_closures(csv_text, centres)
    (DATA_DIR / "hawker_centres.json").write_text(json.dumps(centres, indent=1, ensure_ascii=False) + "\n")
    (DATA_DIR / "hawker_closures.json").write_text(json.dumps(closures, indent=1, ensure_ascii=False) + "\n")
    print(f"{datetime.now().date()} centres={len(centres)} closures={len(closures)} unmatched_rows={len(unmatched)}")
    for n in unmatched:
        print("UNMATCHED:", n)


if __name__ == "__main__":
    sys.exit(main())
