"""Streaming reader for the XLSX registry exports that state bodies publish."""
import re
import xml.etree.ElementTree as ET
import zipfile
from collections.abc import Iterator

_NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
_REL_ID = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"


def _norm(text: str | None) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def _shared_strings(z: zipfile.ZipFile) -> list[str]:
    if "xl/sharedStrings.xml" not in z.namelist():
        return []
    strings = []
    for _, el in ET.iterparse(z.open("xl/sharedStrings.xml")):
        if el.tag == _NS + "si":
            strings.append("".join(t.text or "" for t in el.iter(_NS + "t")))
            el.clear()
    return strings


def _sheet_files(z: zipfile.ZipFile) -> list[tuple[str, str]]:
    """(sheet name, path inside the zip) in workbook order."""
    targets = {rel.get("Id"): rel.get("Target", "") for rel in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))}
    sheets = []
    for sheet in ET.fromstring(z.read("xl/workbook.xml")).iter(_NS + "sheet"):
        target = targets.get(sheet.get(_REL_ID), "")
        sheets.append((sheet.get("name", ""), target.lstrip("/") if target.startswith("/") else "xl/" + target))
    return sheets


def xlsx_sheets(path: str) -> Iterator[tuple[str, dict[str, str]]]:
    """(sheet name, {column letter: text}) for every row of every sheet, streamed.

    Raises zipfile.BadZipFile for a file that is not a complete XLSX (a download
    cut short), so a truncated export cannot pass for an empty one.
    """
    with zipfile.ZipFile(path) as z:
        shared = _shared_strings(z)
        for name, member in _sheet_files(z):
            for _, el in ET.iterparse(z.open(member)):
                if el.tag != _NS + "row":
                    continue
                row = {}
                for cell in el.iter(_NS + "c"):
                    value, inline = cell.find(_NS + "v"), cell.find(_NS + "is")
                    if inline is not None:
                        text = "".join(t.text or "" for t in inline.iter(_NS + "t"))
                    elif value is not None and cell.get("t") == "s":
                        text = shared[int(value.text)]
                    else:
                        text = value.text if value is not None else ""
                    row[re.match(r"[A-Z]+", cell.get("r", "A")).group(0)] = _norm(text)
                el.clear()
                yield name, row
