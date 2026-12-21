"""將文字或 Markdown 文件送入本機知識庫。

Index a text or Markdown document into the local knowledge store.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def main() -> None:
    """送出文件內容與來源中繼資料。 / Submit document content and source metadata."""
    parser = argparse.ArgumentParser(description="索引知識文件 / Index a knowledge document")
    parser.add_argument("document", type=Path)
    parser.add_argument("--api-url", default="http://127.0.0.1:8000")
    parser.add_argument("--title")
    parser.add_argument("--source-type", default="synthetic_maintenance_guide")
    parser.add_argument("--revision", default="1.0")
    parser.add_argument("--equipment-type", default="rotating_equipment")
    args = parser.parse_args()
    try:
        content = args.document.read_text(encoding="utf-8")
        title = args.title or args.document.stem.replace("-", " ").replace("_", " ").title()
        payload = {
            "source_name": args.document.name,
            "title": title,
            "source_type": args.source_type,
            "revision": args.revision,
            "equipment_type": args.equipment_type,
            "content": content,
        }
        request = Request(
            args.api_url.rstrip("/") + "/v1/knowledge/documents",
            data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
            method="POST",
            headers={"Accept": "application/json", "Content-Type": "application/json"},
        )
        with urlopen(request, timeout=30) as response:
            print(json.dumps(json.loads(response.read().decode("utf-8")), ensure_ascii=False, indent=2))
    except HTTPError as exc:
        parser.error(f"API HTTP {exc.code}: {exc.read().decode('utf-8', errors='replace')}")
    except (OSError, URLError, ValueError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
