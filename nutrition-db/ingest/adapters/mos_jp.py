"""MOS Burger: JAPAN official nutrition table PDF (fallback, region=JP).

MOS Burger Singapore publishes no nutrition. mos.jp publishes a per-item table (lab-analysed,
updated 2026-11-11) with weight in grams. Japanese recipes and portions may differ from SG.
Item names are Japanese as published. For core items that also sell in Singapore, we add an
English name (our translation) and keep the Japanese original in `description`.
Cold-drink values exclude ice (as stated by MOS).
"""
from __future__ import annotations

import io
import re

import pdfplumber

from ..common import Item, fetch, num

SRC = "mos_jp"
RID = "mos-burger"
URL = "https://www.mos.jp/menu/pdf/nutrition.pdf"
PAGE = "https://www.mos.jp/menu/nutrition/"
# Our English names for items common to the SG menu (exact Japanese match).
EN = {
    "モスバーガー": "MOS Burger", "モスチーズバーガー": "MOS Cheeseburger", "テリヤキバーガー": "Teriyaki Burger",
    "テリヤキチキンバーガー": "Teriyaki Chicken Burger", "モス野菜バーガー": "MOS Vegetable Burger",
    "海老カツバーガー": "Ebi (Prawn) Katsu Burger", "ハンバーガー": "Hamburger", "チーズバーガー": "Cheeseburger",
    "フィッシュバーガー": "Fish Burger", "ダブルモスバーガー": "Double MOS Burger",
    "ダブルモスチーズバーガー": "Double MOS Cheeseburger", "ダブルテリヤキバーガー": "Double Teriyaki Burger",
    "モスライスバーガー焼肉": "MOS Rice Burger Yakiniku", "モスライスバーガー海鮮かきあげ（塩だれ）": "MOS Rice Burger Seafood Kakiage",
    "モスライスバーガーきんぴら": "MOS Rice Burger Kinpira", "スパイシーモスバーガー": "Spicy MOS Burger",
    "スパイシーモスチーズバーガー": "Spicy MOS Cheeseburger", "モスチキン": "MOS Chicken",
    "チキンナゲット（５個入り）": "Chicken Nuggets (5 pcs)", "フレンチフライポテトＳ": "French Fries (S)",
    "フレンチフライポテトＭ": "French Fries (M)", "フレンチフライポテトＬ": "French Fries (L)",
    "オニオンフライ": "Onion Rings", "コーンスープ": "Corn Soup", "クラムチャウダー": "Clam Chowder",
    "ホットドッグ": "Hot Dog", "チリドッグ": "Chili Dog", "スパイシーチリドッグ": "Spicy Chili Dog",
    "ロースカツバーガー": "Pork Loin Katsu Burger", "チキンバーガー": "Chicken Burger",
    "とびきりチーズ～北海道チーズ～": "Tobikiri Cheese Burger (Hokkaido Cheese)",
}
CAT_EN = {"ハンバーガー": "Burgers", "モスカフェ 専用メニュー": "MOS Cafe only", "サイドメニュー": "Sides",
          "デザート": "Desserts", "朝モス": "Breakfast", "店舗限定": "Store-limited", "ワイワイセット": "Kids set",
          "ドリンク": "Drinks", "低アレルゲンセット": "Low-allergen set", "ホットドッグ": "Hot dogs", "スープ": "Soups",
          "とびきりバーガー": "Tobikiri burgers", "モスライスバーガー": "Rice burgers", "夜モス": "Evening menu",
          "金曜日限定": "Friday-only", "モスの菜摘": "Natsumi (lettuce-wrapped)", "ソイパティ": "Soy patty"}
HEAD = {"重量": "serving_g", "エネルギー": "calories_kcal", "たんぱく質": "protein_g", "脂質": "fat_g",
        "炭水化物": "carbs_g", "ナトリウム": "sodium_mg", "食物繊維": "fibre_g"}


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").replace("\n", " ")).strip()


def collect() -> list[Item]:
    pdf = pdfplumber.open(io.BytesIO(fetch(URL, SRC, binary=True)))
    first = pdf.pages[0].extract_text() or ""
    m = re.search(r"更新日\s*(\d{4})年(\d{1,2})月(\d{1,2})日", first)
    doc_date = f"{m.group(1)}-{int(m.group(2)):02d}-{int(m.group(3)):02d}" if m else ""
    items = []
    section = ""          # section headings carry across page breaks
    for page in pdf.pages:
        for table in page.extract_tables():
            if not table:
                continue
            hdr = [_norm(h).replace(" ", "") for h in table[0]]
            cmap = {}
            for i, h in enumerate(hdr):
                for jp, key in HEAD.items():
                    if h.startswith(jp):
                        cmap[i] = key
            if "calories_kcal" not in cmap.values():
                continue
            for r in table[1:]:
                name = _norm(r[0])
                if not name:
                    continue
                if all(c in (None, "") for c in r[1:]):
                    sm = re.match(r"【(.+?)】", name)
                    if sm:
                        section = sm.group(1)
                    continue
                vals = {k: num(r[i]) for i, k in cmap.items() if i < len(r)}
                if vals.get("calories_kcal") is None:
                    continue
                per100 = "100ｇ当たり" in name or "100g当たり" in name
                en = EN.get(name.replace(" ", ""), EN.get(name))
                items.append(Item(
                    restaurant_id=RID, item_name=en or name, category=CAT_EN.get(section, section),
                    description=(f"Japanese name: {name}" if en else ""),
                    basis="per_100g" if per100 else "per_serving",
                    serving_size_g=100 if per100 else vals.get("serving_g"),
                    calories_kcal=vals.get("calories_kcal"), protein_g=vals.get("protein_g"),
                    carbs_g=vals.get("carbs_g"), fat_g=vals.get("fat_g"), fibre_g=vals.get("fibre_g"),
                    sodium_mg=vals.get("sodium_mg"),
                    confidence="Official", region="JP", source_type="official",
                    source_name="MOS Burger Japan nutrition table (PDF)", source_url=URL, source_doc_date=doc_date,
                    method_note="As published by MOS Food Services (Japan). Cold drinks exclude ice."
                                + (" English name is our translation." if en else ""),
                    notes="JAPAN figures. MOS Burger Singapore publishes no nutrition; SG recipes/portions may differ."))
    return items
