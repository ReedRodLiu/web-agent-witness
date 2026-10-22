#!/usr/bin/env python3
"""Export the ticket-72 allowlisted samples from the two approved local runs."""
from __future__ import annotations

import argparse
import hashlib
import json
import math
from pathlib import Path
from typing import Any

RUN_IDS = {
    "A": "run-2026-10-21T005439-ff10",
    "D": "run-2026-10-22T162213-4d46",
}
REGISTRY = ("A", 134, 165, 172, "af2b3d45fcbcc1240b0011dca76c008edeeb72616f0ea7c7ea599f765522b281")
GARDEN_IDS = [79, 77, 76, 75, 74, 73, 62, 59]
REGISTRY_FIELDS = ["id", "stationname", "stationcode", "Lon", "Lat"]
OBSERVATION_FIELDS = [
    "stationCode", "airtemp_current_happenTime", "airtemp_current_value",
    "rh_current_happenTime", "rh_current_value", "vis_min_1h_beginTime",
    "vis_min_1h_endTime", "vis_min_1h_happenTime", "vis_min_1h_value",
    "wind_current_happenTime", "wind_current_dir_value", "wind_current_speed_value",
    "wind_current_power_value", "rain_sum_1h_beginTime", "rain_sum_1h_endTime",
    "rain_sum_1h_value",
]
OBSERVATION_TYPES = [
    "String", "DateTime", "Decimal", "DateTime", "Decimal", "DateTime",
    "DateTime", "DateTime", "Decimal", "DateTime", "Decimal", "Decimal",
    "Decimal", "DateTime", "DateTime", "Decimal",
]
OBSERVATION_ATTRS = {
    "airtemp_current_percent", "airtemp_current_count", "rh_current_count",
    "wind_current_count", "rh_current_percent", "wind_current_percent",
}
FORECAST_FIELDS = {
    "hourly": [
        "10uv_power_value", "tea_flight_value", "10uv_dir_value", "timeSplit", "lon",
        "dataCode", "t2m_value", "vis_value", "rh2m_value", "10uv_speed_value",
        "10uv_dir_desc_value", "rain_value", "weatherdesc_current_value", "lat", "levels",
    ],
    "daily": [
        "10uv24_speed_value", "10uv24_dir_desc_value", "timeSplit", "lon",
        "airtemp_max_24h_value", "dataCode", "tea_rainy24_value", "10uv24_power_value",
        "tea_hightemp24_value", "tea_drought24_value", "tea_freeze24_value",
        "10uv24_dir_value", "lat", "levels", "airtemp_min_24h_value",
    ],
    "twelve-hour": ["weatherdesc_max_12h_value", "timeSplit", "lon", "dataCode", "lat", "levels"],
}
FORECAST_SPECS = {
    79: {"hourly": ("A", 175, 198, 199, "65d1864f6c1bab88f13a4bff4ffe86f1eb55128b22ebdc62a68c5f64e6f77536"), "daily": ("A", 181, 191, 192, "f02efefae96f6372833085ff7466b532725bbc9da8b938fafca71c762dacbbce"), "twelve-hour": ("A", 190, 193, 195, "e89f06ccd4f390c3c4869142958485147e00090ff360d9b42c66f3425e4a6e92")},
    77: {"hourly": ("A", 207, 217, 218, "f87c1067334c317b0295fe3940b6f0fe7f524455fb8b6d2e6574c919adcd60b2"), "daily": ("A", 211, 213, 216, "76dca8234b6c9e2cbea94e473646b11000a2ba3fb9460ff0780d62889422d84e"), "twelve-hour": ("A", 214, 219, 221, "22b832bafc547f34fcaa2e4d205df236875828f1b4a9470b5dc382f6de4ecc46")},
    76: {"hourly": ("A", 230, 239, 240, "f14a1b463e332459e125b6b2ef1d399153816364b7eb102f4f3ed900deb1a676"), "daily": ("A", 233, 242, 243, "1fb6a22532980368acb7917bba91fcd225aeed5c5309051545c2b96bd09bde1a"), "twelve-hour": ("A", 241, 245, 247, "072bcd45ace3b4fa7f5f8020df05debc7800cf4fcb01a6395f3e6fa148f9107c")},
    75: {"hourly": ("A", 267, 276, 277, "f9bcdf15de8a14c1f61d6e3c724253327244e0967db1711f6ad80c7c4abf5581"), "daily": ("A", 255, 259, 260, "bd18c7b6d3c0b5e9740bf5f3b8659ded3a173fdf87cb685eb8ebddd0a753e9a9"), "twelve-hour": ("A", 258, 261, 263, "1eaf495cfa6bf7978d41346951445cb5d845fed1cb711ff3abe50098be3fd826")},
    74: {"hourly": ("A", 278, 284, 285, "2d40d8bef14ec066ba09dbf01cc66168ed25b049d10ca346d121021ebf9fe593"), "daily": ("A", 287, 290, 291, "7d4dea31abd362e2be72e9b6364037016754d84fed5e622aafe8e8ee21cdc04a"), "twelve-hour": ("A", 289, 293, 295, "49bc1427192e9f65dbcf9546150503fc3b253a800bede51c7aa497e7dd0d9824")},
    73: {"hourly": ("A", 306, 313, 314, "88ba47ce3a716f8701ffb467bcccef3fa574749f34cdd512536caf479aa8373a"), "daily": ("A", 303, 309, 311, "e2eb0fbc70ff7189b49f1231f0754135a812169c7017ac133725d03994b44533"), "twelve-hour": ("A", 310, 316, 318, "3a3adac13380208ad8e8f339961a02a98167e80abc94ac4402c42b8a96f83eb7")},
    59: {"hourly": ("A", 355, 362, 363, "ab4ac69c125b151637a1b71ec826a1cf09f318725352456646feadf758afecc6"), "daily": ("A", 352, 359, 360, "af53f92fcb8f1bf289c5b37e767f051eb01b63cbc86bc3b8cd73678439905711"), "twelve-hour": ("A", 358, 365, 367, "47f9475de381021c8f6ddf75cb89223435a8aff57db6ad3f028fe02387af3d5b")},
    62: {"hourly": ("D", 184, 185, 186, "84154802a918b4ff5872345375f5c2c6aae312b91a6256856fa5bb0ea4d9d94e"), "daily": ("D", 193, 194, 195, "7f574089e3ec4723516665fc80f87e890db3b874621b160e4b5238226179af63"), "twelve-hour": ("D", 202, 203, 204, "d3819a8b8eb88f9bbfb4f2c874cdf48a040c32c805b2097e4c7bbf12cb267c88")},
}
OBSERVATION_SPECS = {
    "58722": ("A", [(127, 157, 160, "d3e8b01250c130f77554dcc8696ddeb348c6595f0fe600710e645aa738355b35")]),
    "F9236": ("A", [(201, 205, 206, "816ae7e444eb21513777cab6415428211862a049588b82f45103201fb7bc3bb4")]),
    "F9272": ("A", [(226, 236, 237, "6df74e722b4099d2dfefab6ea5ce6470162a551d6d72c223625a44fa71ce1abe")]),
    "F9271": ("A", [(249, 253, 254, "68987ce0df4e2a11067b56e59871d2b6b5852240938ce7c5ef8a99f2b1c90648"), (320, 324, 325, "68987ce0df4e2a11067b56e59871d2b6b5852240938ce7c5ef8a99f2b1c90648")]),
    "F9290": ("A", [(271, 281, 282, "816ae7e444eb21513777cab6415428211862a049588b82f45103201fb7bc3bb4")]),
    "F9265": ("A", [(297, 301, 302, "1a4edb046c095fe3baabed150fe428f778296bc9dd050a60144059efa998402d")]),
    "F9273": ("A", [(346, 350, 351, "852ca6ef33ef66b2e8bfb1897caffe1bec35c6b61a04fa7cb0131586387aef31")]),
}
ENVELOPE_KEYS = ["code", "msg", "requestTime", "responseTime", "costTime"]


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def canonical_bytes(value: Any) -> bytes:
    return (json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode("utf-8")


def load_timeline(root: Path) -> dict[int, dict[str, Any]]:
    rows = [json.loads(line) for line in (root / "raw/timeline.ndjson").read_text(encoding="utf-8").splitlines() if line.strip()]
    return {row["seq"]: row for row in rows}


def read_sample(roots: dict[str, Path], timelines: dict[str, dict[int, dict[str, Any]]], spec: tuple[str, int, int, int, str]) -> tuple[dict[str, Any], dict[str, Any]]:
    run_key, request_seq, response_seq, body_seq, expected_sha = spec
    root = roots[run_key]
    timeline = timelines[run_key]
    request, response, body_event = timeline[request_seq], timeline[response_seq], timeline[body_seq]
    if request.get("kind") != "net.request" or response.get("kind") != "net.response" or body_event.get("kind") != "net.body":
        raise ValueError("selected event kinds do not match")
    if response.get("status") != 200 or response.get("requestId") != request.get("requestId"):
        raise ValueError("selected response does not match request")
    if body_event.get("forSeq") != request_seq or body_event.get("requestId") != request.get("requestId") or body_event.get("truncated") is not False:
        raise ValueError("selected response body does not match request")
    body_ref = body_event.get("ref")
    if not isinstance(body_ref, dict) or not isinstance(body_ref.get("file"), str):
        raise ValueError("selected body ref is missing")
    raw_root = (root / "raw").resolve()
    body_path = (raw_root / body_ref["file"]).resolve()
    if not body_path.is_relative_to(raw_root):
        raise ValueError("body ref leaves approved raw directory")
    raw_bytes = body_path.read_bytes()
    source_sha = digest(raw_bytes)
    if source_sha != expected_sha or source_sha != body_event.get("sha256") or source_sha != body_ref.get("sha256"):
        raise ValueError("selected source body hash mismatch")
    source = json.loads(raw_bytes)
    if not isinstance(source, dict) or source.get("code") != "0":
        raise ValueError("selected body is not the expected string-code success envelope")
    meta = {
        "runId": RUN_IDS[run_key], "requestSeq": request_seq,
        "responseSeq": response_seq, "bodySeq": body_seq,
        "sourceBody": body_ref["file"], "sourceBodySha256": source_sha,
        "httpStatus": response["status"],
    }
    return source, meta


def write_fixture(output: Path, relative: str, value: Any) -> str:
    target = output / relative
    target.parent.mkdir(parents=True, exist_ok=True)
    data = canonical_bytes(value)
    target.write_bytes(data)
    return digest(data)


def envelope(source: dict[str, Any], data: dict[str, Any]) -> dict[str, Any]:
    if set(source) != set(ENVELOPE_KEYS + ["data"]):
        raise ValueError("source envelope keys changed")
    return {key: source[key] for key in ENVELOPE_KEYS} | {"data": data}


def export(registry_root: Path, run_d_root: Path, output: Path) -> list[dict[str, Any]]:
    roots = {"A": registry_root, "D": run_d_root}
    for key, root in roots.items():
        if root.name != RUN_IDS[key] or not (root / "raw/timeline.ndjson").is_file():
            raise ValueError(f"approved Run {key} directory does not match the expected identity")
    output_resolved = output.resolve()
    if any(output_resolved == root.resolve() or output_resolved.is_relative_to(root.resolve()) for root in roots.values()):
        raise ValueError("output directory cannot be inside an approved source run")
    if output.exists() and (not output.is_dir() or any(output.iterdir())):
        raise ValueError("output directory must be empty")
    output.mkdir(parents=True, exist_ok=True)
    timelines = {key: load_timeline(root) for key, root in roots.items()}
    records: list[dict[str, Any]] = []

    source, meta = read_sample(roots, timelines, REGISTRY)
    data = source.get("data")
    if not isinstance(data, dict) or not isinstance(data.get("Rows"), list):
        raise ValueError("registry source shape changed")
    selected = [row for row in data["Rows"] if isinstance(row, dict) and row.get("id") in GARDEN_IDS]
    if len(selected) != len(GARDEN_IDS):
        raise ValueError("selected garden registry rows are incomplete")
    by_id = {row["id"]: row for row in selected}
    if list(by_id) != GARDEN_IDS:
        # Source order is not contract order; rebuild below and only check exact ids.
        if set(by_id) != set(GARDEN_IDS):
            raise ValueError("selected garden registry ids changed")
    safe_rows = []
    for garden_id in GARDEN_IDS:
        row = by_id[garden_id]
        if not set(REGISTRY_FIELDS).issubset(row):
            raise ValueError("registry row is missing allowlisted fields")
        safe_rows.append({key: row[key] for key in REGISTRY_FIELDS})
    registry = {"httpStatus": meta["httpStatus"], "body": envelope(source, {"Rows": safe_rows})}
    output_sha = write_fixture(output, "registry.json", registry)
    records.append({"kind": "registry", "file": "registry.json", **meta, "outputSha256": output_sha, "fieldAllowlist": REGISTRY_FIELDS})

    for station_code, (run_key, refs) in OBSERVATION_SPECS.items():
        loaded = [read_sample(roots, timelines, (run_key, *ref)) for ref in refs]
        source, meta = loaded[0]
        if any(digest(canonical_bytes(item[0])) != digest(canonical_bytes(source)) for item in loaded[1:]):
            raise ValueError("shared-station duplicate responses differ")
        data = source.get("data")
        if not isinstance(data, dict) or set(data) - {"attrs", "fieldNames", "fieldTypes", "fieldValues", "rowCount"}:
            raise ValueError("observation source shape changed")
        if data.get("fieldNames") != OBSERVATION_FIELDS or data.get("fieldTypes") != OBSERVATION_TYPES:
            raise ValueError("observation field contract changed")
        values, count = data.get("fieldValues"), data.get("rowCount")
        if not isinstance(values, list) or isinstance(count, bool) or not isinstance(count, int) or count != len(values) or count not in (0, 1):
            raise ValueError("observation row shape changed")
        if any(not isinstance(row, list) or len(row) != len(OBSERVATION_FIELDS) for row in values):
            raise ValueError("observation row width changed")
        safe_data = {"fieldNames": OBSERVATION_FIELDS, "fieldTypes": OBSERVATION_TYPES, "fieldValues": values, "rowCount": count}
        attrs = data.get("attrs")
        if attrs is not None:
            if not isinstance(attrs, dict) or not set(attrs).issubset(OBSERVATION_ATTRS):
                raise ValueError("observation attrs contain non-allowlisted fields")
            if any(isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) for value in attrs.values()):
                raise ValueError("observation attrs contain non-finite values")
            safe_data["attrs"] = attrs
        fixture = {"httpStatus": meta["httpStatus"], "body": envelope(source, safe_data)}
        relative = f"observations/{station_code}.json"
        output_sha = write_fixture(output, relative, fixture)
        source_refs = [{"runId": m["runId"], "requestSeq": m["requestSeq"], "responseSeq": m["responseSeq"], "bodySeq": m["bodySeq"], "sourceBody": m["sourceBody"], "sourceBodySha256": m["sourceBodySha256"]} for _, m in loaded]
        records.append({"kind": "observation", "stationCode": station_code, "file": relative, **meta, "sharedSourceRefs": source_refs if len(source_refs) > 1 else None, "outputSha256": output_sha, "fieldAllowlist": OBSERVATION_FIELDS, "attrsAllowlist": sorted(OBSERVATION_ATTRS)})
        if records[-1]["sharedSourceRefs"] is None:
            del records[-1]["sharedSourceRefs"]

    for garden_id in GARDEN_IDS:
        for product, spec in FORECAST_SPECS.get(garden_id, {}).items():
            source, meta = read_sample(roots, timelines, spec)
            data = source.get("data")
            if not isinstance(data, dict) or set(data) != {"datas", "attrs"}:
                raise ValueError("forecast source envelope changed")
            attrs = data.get("attrs")
            if not isinstance(attrs, dict) or set(attrs) != {"predictionTime", "timeInterval", "beginTime", "endTime"}:
                raise ValueError("forecast attrs changed")
            points = data.get("datas")
            if not isinstance(points, list) or len(points) != 1 or not isinstance(points[0], dict):
                raise ValueError("forecast point count changed")
            expected_fields = FORECAST_FIELDS[product]
            if set(points[0]) != set(expected_fields):
                raise ValueError("forecast point field contract changed")
            lengths = {"hourly": 24, "daily": 5, "twelve-hour": 10}
            array_lengths = [len(value) for value in points[0].values() if isinstance(value, list)]
            if not array_lengths or any(length != lengths[product] for length in array_lengths):
                raise ValueError("forecast value array lengths changed")
            for value in points[0].values():
                if isinstance(value, list) and any(isinstance(item, float) and not math.isfinite(item) for item in value):
                    raise ValueError("forecast contains non-finite values")
            relative = f"forecasts/{garden_id}-{product}.json"
            fixture = {"httpStatus": meta["httpStatus"], "body": source}
            output_sha = write_fixture(output, relative, fixture)
            records.append({"kind": "forecast", "gardenId": garden_id, "product": product, "file": relative, **meta, "outputSha256": output_sha, "fieldAllowlist": ENVELOPE_KEYS + ["data.attrs." + key for key in ("predictionTime", "timeInterval", "beginTime", "endTime")] + ["data.datas[*]." + key for key in expected_fields]})

    manifest = {
        "schemaVersion": 1,
        "scope": "ticket-72 approved representative weather samples; not a complete archive",
        "sourceRuns": sorted(set(record["runId"] for record in records)),
        "gardenOrder": GARDEN_IDS,
        "sampleCounts": {"registry": 1, "observationFixtures": len(OBSERVATION_SPECS), "uniqueObservationStations": len(OBSERVATION_SPECS), "forecastFixtures": sum(len(v) for v in FORECAST_SPECS.values())},
        "transformation": "retain allowlisted source envelope and wire values; filter registry rows/fields and weather fields; do not coerce values or timestamps",
        "fixtures": records,
    }
    write_fixture(output, "manifest.json", manifest)
    return records


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--run-a-root", type=Path, required=True)
    parser.add_argument("--run-d-root", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    records = export(args.run_a_root, args.run_d_root, args.output_dir)
    print(json.dumps({"fixtureCount": len(records), "registry": 1, "uniqueObservationStations": len(OBSERVATION_SPECS), "forecastFixtures": sum(len(v) for v in FORECAST_SPECS.values()), "outputHashes": sorted({record["outputSha256"] for record in records})}, separators=(",", ":")))


if __name__ == "__main__":
    main()
