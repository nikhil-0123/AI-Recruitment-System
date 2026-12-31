from __future__ import annotations

from collections.abc import Iterable, Iterator
from typing import BinaryIO

import docx
from docx.table import Table
from docx.text.paragraph import Paragraph

from ai_engine.exceptions import ParserError
from ai_engine.parsers.base_parser import BaseParser


def _iter_text(blocks: Iterable[Paragraph | Table]) -> Iterator[str]:
    """Yield non-empty paragraphs in document order, including those in tables."""
    for block in blocks:
        if isinstance(block, Paragraph):
            if text := block.text:
                yield text
            continue

        seen_cells = set()
        for row in block.rows:
            for cell in row.cells:
                if cell._tc in seen_cells:
                    continue
                seen_cells.add(cell._tc)
                yield from _iter_text(cell.iter_inner_content())


class DocxParser(BaseParser):
    """
    Parser for DOCX documents.
    """

    def parse(self, file_obj: BinaryIO) -> str:
        try:
            document = docx.Document(file_obj)
            return "\n".join(_iter_text(document.iter_inner_content()))
        except Exception as e:
            raise ParserError(f"Failed to parse DOCX document: {str(e)}") from e
