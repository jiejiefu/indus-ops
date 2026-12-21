"""本機文件切塊與 BM25 詞彙檢索。 / Local chunking and BM25 lexical retrieval."""

from __future__ import annotations

import math
import re
from collections import Counter
from typing import Any


def split_chunks(content: str, max_chars: int = 1_000, overlap_chars: int = 120) -> list[dict[str, Any]]:
    """依原文字元位置切塊並保留少量重疊，讓引用能定位回來源。

    Split at paragraph boundaries where possible and preserve source character offsets.
    """
    if not content.strip():
        return []
    if max_chars < 200 or not 0 <= overlap_chars < max_chars:
        raise ValueError("invalid chunk size or overlap")
    chunks = []
    start = 0
    while start < len(content):
        end = min(len(content), start + max_chars)
        if end < len(content):
            boundary = content.rfind("\n\n", start + max_chars // 2, end)
            if boundary > start:
                end = boundary
        text = content[start:end].strip()
        if text:
            left_trim = len(content[start:end]) - len(content[start:end].lstrip())
            right_trim = len(content[start:end].rstrip())
            chunks.append({"chunk_index": len(chunks), "start_char": start + left_trim, "end_char": start + right_trim, "content": text})
        if end >= len(content):
            break
        start = max(start + 1, end - overlap_chars)
    return chunks


def tokenize(text: str) -> list[str]:
    """將英文詞與中文字元 n-gram 轉成不需外部分詞器的檢索詞。

    Tokenize English words and Chinese character n-grams without an external tokenizer.
    """
    lowered = text.lower()
    tokens = re.findall(r"[a-z0-9]+(?:[_-][a-z0-9]+)*", lowered)
    for run in re.findall(r"[\u3400-\u9fff]+", lowered):
        if len(run) == 1:
            tokens.append(run)
        else:
            tokens.extend(run[index : index + 2] for index in range(len(run) - 1))
    return tokens


def search_chunks(query: str, chunks: list[dict[str, Any]], limit: int = 5, equipment_type: str | None = None) -> list[dict[str, Any]]:
    """以 BM25 排序，回傳內容和逐筆來源引用，不生成或改寫維修建議。

    Rank chunks with BM25 and return source citations without generating advice.
    """
    query_terms = set(tokenize(query))
    candidates = [item for item in chunks if not equipment_type or not item.get("equipment_type") or item.get("equipment_type") == equipment_type]
    tokenized = [tokenize(item["content"]) for item in candidates]
    if not query_terms or not candidates:
        return []
    lengths = [len(tokens) for tokens in tokenized]
    avg_length = max(sum(lengths) / len(lengths), 1.0)
    document_frequency = Counter(term for tokens in tokenized for term in set(tokens))
    count = len(candidates)
    ranked = []
    for item, tokens, length in zip(candidates, tokenized, lengths):
        frequencies = Counter(tokens)
        score = 0.0
        for term in query_terms:
            frequency = frequencies[term]
            if not frequency:
                continue
            inverse_frequency = math.log(1 + (count - document_frequency[term] + 0.5) / (document_frequency[term] + 0.5))
            denominator = frequency + 1.5 * (1 - 0.75 + 0.75 * length / avg_length)
            score += inverse_frequency * frequency * 2.5 / denominator
        if score > 0:
            ranked.append({**item, "score": score})
    ranked.sort(key=lambda item: (-item["score"], item["title"], item["chunk_index"]))
    return ranked[:limit]
