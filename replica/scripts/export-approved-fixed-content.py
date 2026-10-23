#!/usr/bin/env python3
"""Extract only the approved fixed tea copy into a small, provenance-recorded fixture."""
from __future__ import annotations

import hashlib
import json
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "out" / "run-2026-10-21T005439-ff10" / "raw" / "blobs"
OUT = ROOT / "replica" / "fixtures" / "content"
DEVELOPMENTS = ROOT.parent
TEA_UI = DEVELOPMENTS / "茶叶网页" / ".local" / "native-gapfill-20261022" / "03-making.ax.txt"
ISSUE68_EVIDENCE = DEVELOPMENTS / "茶叶网页" / "research" / "ticket-68" / "evidence.json"

SOURCES = {
    "teaCalendar": {
        "file": "body-79763e69.txt",
        "sha256": "79763e69425f96feb12181a7755bd6978532d315d88c6ed330a019118eb84559",
        "bodySeq": 145,
        "rows": 14,
        "fields": ["id", "TeaGrowingPeriod", "EndTime", "TeaAffair", "WeatherCharacteristics", "Period", "SolarTerms", "BeginTime"],
    },
    "riskGuides": {
        "file": "body-620e1142.txt",
        "sha256": "620e114280667132fe11214f6346527708d9337508c68c71a4392dea82210687",
        "bodySeq": 147,
        "rows": 5,
        "fields": ["id", "Disaster", "ProtectionGuide"],
    },
    "introductions": {
        "file": "body-af2b3d45.txt",
        "sha256": "af2b3d45fcbcc1240b0011dca76c008edeeb72616f0ea7c7ea599f765522b281",
        "bodySeq": 172,
        "rows": 70,
        "fields": ["id", "stationname", "Introduction"],
    },
}
GARDEN_IDS = [79, 77, 76, 75, 74, 73, 62, 59]
CALENDAR_FIELDS = SOURCES["teaCalendar"]["fields"]
GUIDE_FIELDS = SOURCES["riskGuides"]["fields"]
INTRO_FIELDS = SOURCES["introductions"]["fields"]


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def read_json(source: dict[str, Any]) -> tuple[dict[str, Any], str]:
    path = RAW / source["file"]
    raw = path.read_bytes()
    actual_hash = digest(raw)
    if actual_hash != source["sha256"]:
        raise SystemExit(f"Approved source hash mismatch: {source['file']}")
    document = json.loads(raw)
    if not isinstance(document, dict) or not isinstance(document.get("data"), dict):
        raise SystemExit(f"Approved source body shape is invalid: {source['file']}")
    return document["data"], actual_hash


class GuideTextParser(HTMLParser):
    """Accept only source spans and line breaks; emit text, never HTML."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.span_depth = 0
        self.errors: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "span" and not attrs:
            self.span_depth += 1
        elif tag == "br" and not attrs:
            self.parts.append("\n")
        else:
            self.errors.append(f"unsupported start tag: {tag}")

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "br" and not attrs:
            self.parts.append("\n")
        else:
            self.errors.append(f"unsupported self-closing tag: {tag}")

    def handle_endtag(self, tag: str) -> None:
        if tag == "span" and self.span_depth > 0:
            self.span_depth -= 1
        else:
            self.errors.append(f"unsupported end tag: {tag}")

    def handle_data(self, data: str) -> None:
        self.parts.append(data)

    def handle_comment(self, data: str) -> None:
        self.errors.append("comments are not allowed")


def safe_guide_text(value: Any) -> str:
    if not isinstance(value, str):
        raise SystemExit("ProtectionGuide must remain a string.")
    parser = GuideTextParser()
    parser.feed(value)
    parser.close()
    if parser.errors or parser.span_depth:
        raise SystemExit(f"Guide HTML failed the strict text conversion: {parser.errors}")
    lines = [" ".join(line.split()) for line in "".join(parser.parts).splitlines()]
    return "\n".join(line for line in lines if line)


def exact_rows(data: dict[str, Any], expected_count: int, fields: list[str], label: str) -> list[dict[str, Any]]:
    rows = data.get("Rows")
    if not isinstance(rows, list) or len(rows) != expected_count:
        raise SystemExit(f"{label} row count mismatch.")
    selected: list[dict[str, Any]] = []
    for row in rows:
        if not isinstance(row, dict) or any(field not in row for field in fields):
            raise SystemExit(f"{label} row does not contain its allowlist.")
        selected.append({field: row[field] for field in fields})
    return selected


def write_json(path: Path, value: Any) -> str:
    raw = (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    path.write_bytes(raw)
    return digest(raw)


def main() -> None:
    calendar_data, calendar_hash = read_json(SOURCES["teaCalendar"])
    guide_data, guide_hash = read_json(SOURCES["riskGuides"])
    intro_data, intro_hash = read_json(SOURCES["introductions"])

    calendar = exact_rows(calendar_data, 14, CALENDAR_FIELDS, "Tea calendar")
    guides = exact_rows(guide_data, 5, GUIDE_FIELDS, "Risk guide")
    all_introductions = exact_rows(intro_data, 70, INTRO_FIELDS, "Garden introduction")
    selected_intros = [row for row in all_introductions if row["id"] in GARDEN_IDS]
    if [row["id"] for row in selected_intros] != GARDEN_IDS:
        raise SystemExit("The eight registered garden introductions are incomplete or out of order.")

    introductions = [
        {"id": row["id"], "stationname": row["stationname"], "text": row["Introduction"]}
        for row in selected_intros
    ]
    for entry in introductions:
        if not isinstance(entry["stationname"], str) or not isinstance(entry["text"], str):
            raise SystemExit("Introduction values must remain strings.")

    safe_guides = [
        {"id": row["id"], "disaster": row["Disaster"], "text": safe_guide_text(row["ProtectionGuide"])}
        for row in guides
    ]
    if any(not isinstance(row["disaster"], str) for row in safe_guides):
        raise SystemExit("Risk guide category values must remain strings.")

    active_stage_source = TEA_UI.read_bytes()
    active_stage_hash = digest(active_stage_source)
    active_stage_text = active_stage_source.decode("utf-8")
    required_stage_text = ["晚秋茶期", "10月上旬至10月下旬", "寒露", "霜降", "夏茶后浅锄", "秋茶采摘", "防治病虫害"]
    if any(term not in active_stage_text for term in required_stage_text):
        raise SystemExit("The approved native UI record no longer proves the fixed late-autumn display state.")
    active_stage_id = 12
    if not any(row["id"] == active_stage_id for row in calendar):
        raise SystemExit("The approved tea calendar does not contain the displayed stage.")

    content = {
        "introductions": introductions,
        "teaCalendar": calendar,
        "activeTeaStageId": active_stage_id,
        "riskGuides": safe_guides,
    }
    content_hash = write_json(OUT / "fixed-content.json", content)

    evidence = json.loads(ISSUE68_EVIDENCE.read_text(encoding="utf-8"))
    index_records = evidence["runs"]["runD"]["index"]["gridResponses"]
    products_by_name = {item["product"]: item for item in index_records}
    index_products = []
    for name, label in [("picking", "采摘指数"), ("making", "制茶指数")]:
        source = products_by_name[name]
        if source["signature"] != "GridInt16" or source["decoded"] is not False:
            raise SystemExit(f"{name} index evidence no longer matches the approved unparsed GridInt16 status.")
        index_products.append({
            "id": name,
            "label": label,
            "status": "sampled-unparsed",
            "predictionTime": "2026-10-22 20:00:00",
            "validHours": 24,
        })
    index_hash = write_json(OUT / "index-products.json", {"products": index_products})

    manifest = {
        "schema": "jcyb-fixed-content-manifest/v1",
        "sources": [
            {
                "purpose": "teaCalendar",
                "runId": "run-2026-10-21T005439-ff10",
                "bodySeq": 145,
                "relativeFile": "out/run-2026-10-21T005439-ff10/raw/blobs/body-79763e69.txt",
                "sourceSha256": calendar_hash,
                "rowCount": 14,
                "fieldAllowlist": CALENDAR_FIELDS,
                "processing": "selected only the listed fields and retained JSON values and types",
            },
            {
                "purpose": "riskGuides",
                "runId": "run-2026-10-21T005439-ff10",
                "bodySeq": 147,
                "relativeFile": "out/run-2026-10-21T005439-ff10/raw/blobs/body-620e1142.txt",
                "sourceSha256": guide_hash,
                "rowCount": 5,
                "fieldAllowlist": GUIDE_FIELDS,
                "processing": "selected only the listed fields; ProtectionGuide permits only span and br with no attributes, removes span tags, maps br to newline, decodes entities, trims/collapses whitespace per line, and emits plain text",
            },
            {
                "purpose": "introductions",
                "runId": "run-2026-10-21T005439-ff10",
                "bodySeq": 172,
                "relativeFile": "out/run-2026-10-21T005439-ff10/raw/blobs/body-af2b3d45.txt",
                "sourceSha256": intro_hash,
                "rowCount": 70,
                "selectedGardenIds": GARDEN_IDS,
                "fieldAllowlist": INTRO_FIELDS,
                "processing": "selected only the eight registered garden ids and copied their listed text fields with JSON types unchanged",
            },
            {
                "purpose": "fixedCalendarDisplayState",
                "evidence": "approved native UI accessibility record",
                "relativeFile": "茶叶网页/.local/native-gapfill-20261022/03-making.ax.txt",
                "sourceSha256": active_stage_hash,
                "selectedStageId": active_stage_id,
                "processing": "the approved view shows late-autumn tea stage; this fixed display state is not derived from the page clock",
            },
            {
                "purpose": "indexProducts",
                "evidence": "ticket-68 Run D index metadata",
                "source": {
                    name: {
                        "elementCode": products_by_name[name]["elementCode"],
                        "returnType": products_by_name[name]["returnType"],
                        "predictionTime": "2026-10-22 20:00:00",
                        "sourceBodySha256": products_by_name[name]["bodySha256"],
                        "decoded": False,
                    }
                    for name in ("picking", "making")
                },
                "processing": "recorded the two approved sampled-unparsed states only; GridInt16 bytes are not copied into this ticket",
            },
        ],
        "outputs": {
            "fixed-content.json": content_hash,
            "index-products.json": index_hash,
        },
    }
    write_json(OUT / "manifest.json", manifest)
    print(json.dumps(manifest["outputs"], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
