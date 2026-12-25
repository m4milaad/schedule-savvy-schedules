"""Read legacy bulk-import formats for the local adapter. No file persistence."""
import csv
import io
import re
import math

from django.core.exceptions import ValidationError
import xlrd

INVALID = "Expected a UTF-8 CSV or Excel 97-2003 workbook with a unique header row."


def excel_rows(raw):
    if not raw.startswith(b"\xd0\xcf\x11\xe0"):
        raise ValidationError(INVALID)
    book = xlrd.open_workbook(file_contents=raw, on_demand=True, ragged_rows=True)
    try:
        sheet = book.sheet_by_index(0)
        if sheet.nrows > 10001 or sheet.ncols > 100 or sheet.nrows * sheet.ncols > 200000:
            raise ValidationError("Workbook exceeds the import limit.")
        for row in range(sheet.nrows):
            cells = []
            for cell in sheet.row(row):
                value = cell.value
                if cell.ctype == xlrd.XL_CELL_DATE:
                    value = xlrd.xldate_as_datetime(value, book.datemode).date().isoformat()
                elif cell.ctype == xlrd.XL_CELL_BOOLEAN:
                    value = bool(value)
                elif cell.ctype == xlrd.XL_CELL_ERROR or isinstance(value, float) and not math.isfinite(value):
                    raise ValidationError(INVALID)
                elif isinstance(value, float) and value.is_integer():
                    value = int(value)
                cells.append(value)
            yield cells
    finally:
        book.release_resources()


def read_sheet(upload):
    if not 0 < upload.size <= 4*1024*1024:
        raise ValidationError("Choose a file of up to 4 MiB.")
    raw = upload.read()
    try:
        if upload.name.lower().endswith(".csv"):
            rows = csv.reader(io.StringIO(raw.decode("utf-8-sig"), newline=""), strict=True)
        elif upload.name.lower().endswith(".xls"):
            rows = excel_rows(raw)
        else:
            raise ValidationError(INVALID)
        headers = [str(value).strip() for value in next(rows)]
        if (not 1 <= len(headers) <= 100 or len(set(headers)) != len(headers)
                or any(not re.fullmatch(r"[\w ()/.,%+:-]{1,128}", h) or
                       h in ("__proto__", "constructor", "prototype") for h in headers)):
            raise ValidationError(INVALID)
        result = []
        for index, row in enumerate(rows,1):
            if index>10000 or len(row)>len(headers) or index*len(headers)>200000:
                raise ValidationError(INVALID)
            cells = {k:v for k,v in zip(headers,row) if v != ""}
            if cells:
                result.append(cells)
        return {"headers":headers, "data":result}
    except ValidationError:
        raise
    except (StopIteration, UnicodeError, csv.Error, xlrd.XLRDError, ValueError, IndexError, OSError, AssertionError):
        raise ValidationError(INVALID) from None
