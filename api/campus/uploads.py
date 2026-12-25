"""Limit accepted classroom formats before committing any bytes."""
from io import BytesIO
from pathlib import PurePosixPath
from zipfile import BadZipFile, ZipFile

from django.core.exceptions import ValidationError

OFFICE = {"docx": "word/document.xml", "pptx": "ppt/presentation.xml", "xlsx": "xl/workbook.xml"}


def office_matches(data, main):
    try:
        with ZipFile(BytesIO(data)) as archive:
            items = archive.infolist()
            if len(items) > 1500 or sum(i.file_size for i in items) > 64*1024*1024:
                return False
            for item in items:
                path = PurePosixPath(item.filename.replace("\\", "/"))
                if (path.is_absolute() or ".." in path.parts or item.flag_bits & 1
                        or path.name.lower().endswith((".bin", ".exe", ".js", ".vbs", ".dll"))
                        or item.compress_type not in (0, 8)):
                    return False
            return main in archive.namelist() and "[Content_Types].xml" in archive.namelist()
    except (BadZipFile, ValueError, UnicodeError):
        return False


def classroom_pdf(data):
    """Inspect parsed objects, including indirect and nested action dictionaries."""
    import pikepdf

    blocked = {"/JS", "/JavaScript", "/AA", "/Launch", "/EmbeddedFiles", "/XFA",
               "/RichMedia", "/EF", "/Collection", "/Filespec", "/SubmitForm"}
    actions = {"/JavaScript", "/Launch", "/SubmitForm", "/ImportData", "/Rendition", "/GoToE"}
    if not data.startswith(b"%PDF-") or b"%%EOF" not in data[-1024:]:
        return False
    try:
        with pikepdf.Pdf.open(BytesIO(data), attempt_recovery=False) as doc:
            if doc.is_encrypted or not 1 <= len(doc.pages) <= 1000 or len(doc.objects) > 50000:
                return False
            stack = list(doc.objects)
            seen = set()
            budget = 250000
            while stack:
                obj = stack.pop()
                if not isinstance(obj, (pikepdf.Dictionary, pikepdf.Stream, pikepdf.Array)):
                    continue
                if obj.is_indirect:
                    if obj.objgen in seen:
                        continue
                    seen.add(obj.objgen)
                budget -= len(obj) if isinstance(obj, pikepdf.Array) else len(obj.keys())
                if budget < 0:
                    return False
                if isinstance(obj, pikepdf.Array):
                    stack.extend(obj)
                else:
                    if blocked.intersection(obj.keys()):
                        return False
                    for key in ("/S", "/Type"):
                        val = obj.get(key)
                        if isinstance(val, pikepdf.Name) and str(val) in actions | {"/EmbeddedFile", "/Filespec"}:
                            return False
                    stack.extend(value for _, value in obj.items())
            return True
    except (pikepdf.PdfError, ValueError, TypeError, RuntimeError, OSError, RecursionError):
        return False


FORMATS = {"jpg": "JPEG", "jpeg": "JPEG", "png": "PNG", "webp": "WEBP"}


def without_details(data, ext):
    """Rewrite a photo without its hidden details, such as where and when it was taken."""
    from PIL import Image, ImageOps
    try:
        with Image.open(BytesIO(data), formats=[FORMATS[ext]]) as image:
            if image.width * image.height > 60_000_000:  # about 180 MB in memory
                raise ValidationError("Use a photo of 60 megapixels or less.")
            if getattr(image, "is_animated", False) and image.format != "MPO":
                raise ValidationError("Animated pictures are not supported.")
            # The sideways flag is one of those details, so turn the pixels themselves.
            turned = image.getexif().get(0x0112, 1) != 1
            colours = image.info.get("icc_profile")
            clean = ImageOps.exif_transpose(image) if turned else image
            options = {"icc_profile": colours, "exif": b""}
            if FORMATS[ext] == "JPEG":
                keep = image.format == "JPEG" and not turned
                options.update(quality="keep" if keep else 92, comment=b"")
            elif FORMATS[ext] == "WEBP":
                options.update(quality=92, xmp=b"")
            else:
                clean.load()
                clean.info = {k: v for k, v in clean.info.items() if k == "transparency"}
            output = BytesIO()
            clean.save(output, FORMATS[ext], **options)
            return output.getvalue()
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):
        raise ValidationError("This picture is damaged. Save it again and retry.") from None


def checked_file(file):
    name = file.name
    if (not 0 < file.size <= 20*1024*1024 or len(name) > 200
            or not name.isprintable() or any(c in name for c in "/\\:") or name.startswith(".")):
        raise ValidationError("Choose a file with a valid name up to 20 MB.")
    data = file.read()
    ext = PurePosixPath(name).suffix[1:].lower()
    if ext in OFFICE:
        valid = office_matches(data, OFFICE[ext])
    elif ext == "pdf":
        valid = classroom_pdf(data)
    elif ext in ("jpg", "jpeg"):
        valid = data.startswith(b"\xff\xd8\xff") and data.endswith(b"\xff\xd9")
    elif ext == "png":
        valid = data.startswith(b"\x89PNG\r\n\x1a\n") and b"IEND" in data[-16:]
    elif ext in ("mp4", "mov"):
        valid = data[4:8] == b"ftyp"
    elif ext in ("webp", "avi"):
        valid = data.startswith(b"RIFF") and data[8:12] == (b"WEBP" if ext == "webp" else b"AVI ")
    elif ext == "webm":
        valid = data.startswith(b"\x1a\x45\xdf\xa3")
    elif ext == "txt":
        try:
            valid = "\x00" not in data.decode("utf-8")
        except UnicodeError:
            valid = False
    else:
        valid = False
    if not valid:
        raise ValidationError("Unsupported or invalid file. Use PDF, modern Office, plain text, image or video.")
    return without_details(data, ext) if ext in FORMATS else data
