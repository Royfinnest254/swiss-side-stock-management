"""Create preview menu data from the provided tab-separated menu."""
import json
import re
import sys
from pathlib import Path

weeks = {}
week = meal = None
for line in Path(sys.argv[1]).read_text(encoding="utf-8-sig").splitlines():
    match = re.search(r"WEEK\s*(\d+)\s*MENU", line, re.I)
    if match:
        week = match.group(1)
        weeks[week] = {}
        meal = None
        continue
    first = line.split("\t")[0].strip().lower()
    if first in ("breaksfast", "breakfast", "lunch", "dinner") and week:
        meal = "Breakfast" if first.startswith("break") else first.title()
        weeks[week][meal] = [[] for _ in range(7)]
    elif week and meal and line.startswith("\t"):
        cells = line.split("\t")[1:8]
        if cells and cells[0].strip().lower() in ("monday", "monady", "monday ", "monday "):
            continue
        for index, cell in enumerate(cells):
            name = " ".join(cell.split())
            if name:
                weeks[week][meal][index].append(name)
out = Path(__file__).resolve().parents[1] / "src" / "data" / "decemberMenu.json"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(weeks, ensure_ascii=False, indent=2), encoding="utf-8")
