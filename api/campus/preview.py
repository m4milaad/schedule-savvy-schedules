"""Bounded, local document previews. Never send student files to a conversion service."""
from io import BytesIO
import re
from xml.etree import ElementTree
from zipfile import BadZipFile, ZipFile

from django.http import HttpResponse


def preview(upload):
    data = bytes(upload.content)
    ext = upload.name.rsplit(".", 1)[-1].lower()
    for types, prefix, mime in [
        ({"pdf"}, b"%PDF-", "application/pdf"),
        ({"png"}, b"\x89PNG\r\n\x1a\n", "image/png"),
        ({"jpg","jpeg"}, b"\xff\xd8\xff", "image/jpeg"),
        ({"webp"}, b"RIFF", "image/webp"),
    ]:
        if ext in types and data.startswith(prefix) and (ext != "webp" or data[8:12] == b"WEBP"):
            return HttpResponse(data, content_type=mime)
    if ext in ("docx", "pptx"):
        try:
            with ZipFile(BytesIO(data)) as archive:
                parts = [p for p in archive.infolist() if p.filename == "word/document.xml"
                         or re.fullmatch(r"ppt/slides/slide\d+\.xml", p.filename)]
                parts.sort(key=lambda p: (len(p.filename), p.filename))
                if len(parts) > 200 or sum(p.file_size for p in parts) > 5_000_000:
                    return HttpResponse(status=415)
                paragraphs = []
                for part in parts:
                    xml = archive.read(part).decode("utf-8-sig")
                    if "<!" in xml or "\x00" in xml:
                        return HttpResponse(status=415)
                    root = ElementTree.fromstring(xml)
                    for para in root.iterfind(".//{*}p"):
                        text = "".join(t.text or "" for t in para.iterfind(".//{*}t"))
                        if text.strip():
                            paragraphs.append(text)
                if paragraphs:
                    return HttpResponse("\n".join(paragraphs), content_type="text/plain; charset=utf-8")
        except (BadZipFile, UnicodeError, RuntimeError, ValueError, ElementTree.ParseError):
            pass
    return HttpResponse(status=415)
