"""Shared helpers: polite cached fetching, row schema, text utilities."""
from __future__ import annotations

import csv
import datetime as dt
import hashlib
import re
import time
from dataclasses import dataclass, field, asdict, fields
from pathlib import Path
from typing import Optional

import requests

ROOT = Path(__file__).resolve().parent.parent


def _load_dotenv() -> None:
    """Load KEY=VALUE lines from ROOT/.env (gitignored) without overriding real env vars."""
    import os
    env = ROOT / ".env"
    if env.exists():
        for line in env.read_text().splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip())


_load_dotenv()
RAW = ROOT / "data" / "raw"
MANUAL = Path(__file__).resolve().parent / "adapters" / "manual"
TODAY = dt.date.today().isoformat()

UA = "Mozilla/5.0 (compatible; personal-nutrition-db/1.0; non-commercial)"
_session = requests.Session()
_session.headers["User-Agent"] = UA
_last_request = [0.0]

# Set by build.py --refresh. When False, cached raw files are reused if present.
REFRESH = {"on": False}

# Every fetched document is logged here so build.py can write the sources table.
SOURCE_LOG: list[dict] = []


def fetch(url: str, source: str, *, binary: bool = False, delay: float = 1.0,
          timeout: int = 30) -> bytes | str:
    """GET a URL politely (1 req/s), caching the raw response under data/raw/<source>/."""
    key = hashlib.sha1(url.encode()).hexdigest()[:16]
    ext = ".bin" if binary else ".html"
    m = re.search(r"\.(pdf|xml|json|csv)(\?|$)", url, re.I)
    if m:
        ext = "." + m.group(1).lower()
    folder = RAW / source
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{key}{ext}"
    if path.exists() and not REFRESH["on"]:
        data = path.read_bytes()
    else:
        wait = delay - (time.time() - _last_request[0])
        if wait > 0:
            time.sleep(wait)
        r = _session.get(url, timeout=timeout)
        _last_request[0] = time.time()
        r.raise_for_status()
        data = r.content
        path.write_bytes(data)
        (folder / f"{key}.url").write_text(f"{url}\nretrieved={TODAY}\n")
    SOURCE_LOG.append({
        "source": source, "url": url, "raw_path": str(path.relative_to(ROOT)),
        "sha1": hashlib.sha1(data).hexdigest(),
        "retrieved": _retrieved_date(folder / f"{key}.url"),
    })
    return data if binary else data.decode("utf-8", errors="replace")


def _retrieved_date(url_file: Path) -> str:
    if url_file.exists():
        for line in url_file.read_text().splitlines():
            if line.startswith("retrieved="):
                return line.split("=", 1)[1]
    return TODAY


@dataclass
class Item:
    restaurant_id: str
    item_name: str
    calories_kcal: Optional[float]
    protein_g: Optional[float]
    carbs_g: Optional[float]
    fat_g: Optional[float]
    confidence: str                     # Official | Calculated | Estimated
    region: str                         # market the figures come from: SG, AU, US, JP...
    source_name: str
    source_url: str
    source_type: str = "official"       # official | government | third_party
    variant: str = ""
    category: str = ""
    description: str = ""
    serving_size_g: Optional[float] = None
    serving_size_ml: Optional[float] = None
    basis: str = "per_serving"          # per_serving | per_100ml | per_100g
    sat_fat_g: Optional[float] = None
    sugar_g: Optional[float] = None
    fibre_g: Optional[float] = None
    sodium_mg: Optional[float] = None
    source_doc_date: str = ""
    last_verified: str = TODAY
    method_note: str = ""
    notes: str = ""
    item_id: str = ""
    is_sg_specific: int = 0
    validation_flags: str = ""

    def finalize(self) -> "Item":
        self.item_name = clean(self.item_name)
        self.variant = clean(self.variant)
        self.is_sg_specific = 1 if self.region == "SG" else 0
        if not self.item_id:
            parts = [self.restaurant_id, slug(self.item_name)]
            if self.variant:
                parts.append(slug(self.variant))
            if self.region != "SG":
                parts.append(self.region.lower())
            if self.source_type == "third_party":
                parts.append("3p")
            self.item_id = "__".join(parts)
        return self


ITEM_FIELDS = [f.name for f in fields(Item)]
# Column order for CSV export (most useful first).
ITEM_COLUMNS = [
    "item_id", "restaurant_id", "item_name", "variant", "category", "description",
    "serving_size_g", "serving_size_ml", "basis",
    "calories_kcal", "protein_g", "carbs_g", "fat_g",
    "sat_fat_g", "sugar_g", "fibre_g", "sodium_mg",
    "confidence", "region", "is_sg_specific", "source_type",
    "source_name", "source_url", "source_doc_date", "last_verified",
    "method_note", "notes", "validation_flags",
]
assert set(ITEM_COLUMNS) == set(ITEM_FIELDS)


def clean(s: str) -> str:
    s = (s or "").replace("®", "").replace("™", "").replace(" ", " ")
    s = s.replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    return re.sub(r"\s+", " ", s).strip()


def slug(s: str) -> str:
    s = clean(s).lower().replace("&", " and ").replace("'", "")
    # \w keeps non-Latin letters (e.g. Japanese item names) so they don't collapse to "".
    return re.sub(r"[^\w]+|_", "-", s).strip("-")


def num(s) -> Optional[float]:
    """Parse '12.3', '<0.5', '1,269', '-' -> float or None ('<x' -> x/2 is NOT done; returns 0)."""
    if s is None:
        return None
    if isinstance(s, (int, float)):
        return float(s)
    s = str(s).strip().replace(",", "")
    if s in ("", "-", "–", "N/A", "n/a", "NA"):
        return None
    if s.startswith("<"):
        return 0.0
    m = re.search(r"-?\d+(?:\.\d+)?", s)
    return float(m.group()) if m else None


def read_manual_csv(name: str) -> list[dict]:
    path = MANUAL / name
    if not path.exists():
        return []
    with path.open(newline="", encoding="utf-8") as f:
        return [r for r in csv.DictReader(f) if not (r.get("item_name") or "").startswith("#")]


def item_from_manual(row: dict, **defaults) -> Item:
    """Build an Item from a manual CSV row whose headers match Item field names."""
    data = dict(defaults)
    for k, v in row.items():
        if k not in ITEM_FIELDS or v is None or v == "":
            continue
        data[k] = v
    numeric = {"calories_kcal", "protein_g", "carbs_g", "fat_g", "serving_size_g", "serving_size_ml",
               "sat_fat_g", "sugar_g", "fibre_g", "sodium_mg"}
    for k in numeric:
        data[k] = num(data.get(k))
    data.setdefault("calories_kcal", None)
    for k in ("protein_g", "carbs_g", "fat_g"):
        data.setdefault(k, None)
    return Item(**data)


def as_dict(item: Item) -> dict:
    return asdict(item)
