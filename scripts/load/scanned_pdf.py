"""Rasterize synthetic coursework at about 104 dpi. All page content is image-only."""
from io import BytesIO
from pathlib import Path
import math
import random
import pikepdf
import pypdfium2 as pdfium
from reportlab.pdfgen.canvas import Canvas

root = Path(__file__).resolve().parent
out = root / "scans.local"
out.mkdir(exist_ok=True)
buf = BytesIO()
c = Canvas(buf, pagesize=(595,842),invariant=1)
for trial in range(1,19):
    c.setFillColorRGB(.05,.33,.34)
    c.setFont("Helvetica-Bold",12)
    c.drawString(46,785,"LABORATORY NOTEBOOK    /    THERMAL PHYSICS")
    c.drawRightString(548,785,f"TRIAL   {trial:02}")
    c.setFillColorRGB(.10,.16,.23)
    c.setFont("Helvetica-Bold",25)
    c.drawString(46,724,"Temperature measurements")
    c.setFont("Helvetica",11)
    c.drawString(46,691,"Plate temperature and model residuals at one-minute intervals in still air.")
    c.drawString(46,672,"Room temperature 22 C     /     Initial temperature 82 C     /     Sampling period 20 min")
    c.setFont("Helvetica-Bold",10)
    xs=[50,171,305,437]
    for x,text in zip(xs,["Minute","Observed (C)","Model (C)","Residual (C)"]):
        c.drawString(x,616,text)
    rng=random.Random(trial)
    errors=[]
    for k in range(21):
        y=587-20*k
        model=22+60*math.exp(-.1*k)
        error=rng.uniform(-.35,.35)
        errors.append(error)
        c.setStrokeColorRGB(.8,.84,.85)
        c.line(46,y+14,548,y+14)
        c.setFont("Courier",10)
        for x,text in zip(xs,[str(k),f"{model+error:.2f}",f"{model:.2f}",f"{error:+.2f}"]):
            c.drawString(x,y,text)
    c.setFont("Helvetica-Bold",12)
    c.drawString(46,122,f"Mean absolute residual    {sum(map(abs,errors))/21:.3f} C")
    c.setFont("Helvetica",10)
    c.drawString(46,68,"Synthetic measurements   /   Cooling a metal plate")
    c.drawRightString(548,68,str(trial+2))
    c.showPage()
c.save()
lab=pdfium.PdfDocument((root/"assignment.pdf").read_bytes())
extra=pdfium.PdfDocument(buf.getvalue())
doc=pikepdf.Pdf.new()
doc.docinfo["/Author"]="ACX00000"
for n in range(1,21):
    src=lab[n-1] if n<=2 else extra[n-3]
    bitmap=src.render(scale=1.45,grayscale=True)
    raster=bitmap.to_pil().convert("L").resize((860,1217))
    page=doc.add_blank_page(page_size=(595,842))
    image=doc.make_stream(raster.tobytes())
    image.Type=pikepdf.Name.XObject
    image.Subtype=pikepdf.Name.Image
    image.Width,image.Height=raster.size
    image.ColorSpace=pikepdf.Name.DeviceGray
    image.BitsPerComponent=8
    page.Resources=pikepdf.Dictionary(XObject=pikepdf.Dictionary(Scan=image))
    page.Contents=doc.make_stream(b"q 595 0 0 842 0 0 cm /Scan Do Q")
    if n not in (1,5,10,15,20):
        continue
    fp=BytesIO()
    doc.save(fp,compress_streams=False)
    data=fp.getvalue()
    diff=n*1024**2-len(data)
    assert 0<=diff<n*2000,(len(data),diff)
    # Exact-size tests use legal whitespace before startxref, after the xref table.
    a,b=data.rsplit(b"startxref",1)
    data=a+b" "*diff+b"startxref"+b
    assert data.count(b"ACX00000")==1
    with pikepdf.Pdf.open(BytesIO(data),attempt_recovery=False) as verify:
        assert len(verify.pages)==n and not verify.check_pdf_syntax()
    rendered=pdfium.PdfDocument(data)
    for i in range(n):
        current=rendered[i]
        assert current.get_textpage().count_chars()==0
        preview=current.render(scale=.65).to_pil()
        if i in (0,1,19):
            preview.save(out/f"preview-{i}.png")
    (out/f"{n}.pdf").write_bytes(data)
    print(n,len(data))
