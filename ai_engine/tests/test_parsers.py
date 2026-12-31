import io
from unittest.mock import MagicMock, patch

import docx
import pytest
from docx.document import Document

from ai_engine.parsers.pdf_parser import PdfParser
from ai_engine.parsers.docx_parser import DocxParser
from ai_engine.exceptions import ParserError

@patch('ai_engine.parsers.pdf_parser.PdfReader')
def test_pdf_parser(mock_pdf_reader):
    mock_page_1 = MagicMock()
    mock_page_1.extract_text.return_value = "Page 1 text."
    
    mock_page_2 = MagicMock()
    mock_page_2.extract_text.return_value = "Page 2 text."
    
    mock_reader_instance = MagicMock()
    mock_reader_instance.pages = [mock_page_1, mock_page_2]
    mock_pdf_reader.return_value = mock_reader_instance

    parser = PdfParser()
    dummy_file = io.BytesIO(b"dummy pdf content")
    text = parser.parse(dummy_file)

    assert text == "Page 1 text.\nPage 2 text."

@patch('ai_engine.parsers.pdf_parser.PdfReader')
def test_pdf_parser_error(mock_pdf_reader):
    mock_pdf_reader.side_effect = Exception("Corrupt PDF")
    
    parser = PdfParser()
    dummy_file = io.BytesIO(b"corrupt")
    
    with pytest.raises(ParserError):
        parser.parse(dummy_file)


def _parse_docx(document: Document) -> str:
    stream = io.BytesIO()
    document.save(stream)
    stream.seek(0)
    return DocxParser().parse(stream)


def test_docx_parser() -> None:
    document = docx.Document()
    document.add_paragraph("Paragraph 1")
    document.add_paragraph()
    document.add_paragraph("Paragraph 2")

    assert _parse_docx(document) == "Paragraph 1\nParagraph 2"


def test_docx_parser_preserves_table_text_in_document_order() -> None:
    document = docx.Document()
    document.add_paragraph("Experience")
    table = document.add_table(rows=2, cols=2)
    table.cell(0, 0).text = "Engineer"
    table.cell(0, 1).text = "Python"
    table.cell(0, 1).add_paragraph("SQL")
    table.cell(1, 0).text = "Analyst"
    table.cell(1, 1).text = "SQL"
    document.add_paragraph("Education")

    assert _parse_docx(document) == (
        "Experience\nEngineer\nPython\nSQL\nAnalyst\nSQL\nEducation"
    )


def test_docx_parser_reads_nested_tables_in_merged_cells_once() -> None:
    document = docx.Document()
    table = document.add_table(rows=2, cols=3)
    cell = table.cell(0, 0).merge(table.cell(1, 1))
    table.cell(0, 2).text = "First"
    table.cell(1, 2).text = "Second"
    cell.text = "Skills"
    nested = cell.add_table(rows=1, cols=2)
    nested.cell(0, 0).text = "Python"
    nested.cell(0, 1).text = "SQL"

    assert _parse_docx(document) == "Skills\nPython\nSQL\nFirst\nSecond"


@patch('ai_engine.parsers.docx_parser.docx.Document')
def test_docx_parser_error(mock_docx_document):
    mock_docx_document.side_effect = Exception("Corrupt DOCX")
    
    parser = DocxParser()
    dummy_file = io.BytesIO(b"corrupt")
    
    with pytest.raises(ParserError):
        parser.parse(dummy_file)
