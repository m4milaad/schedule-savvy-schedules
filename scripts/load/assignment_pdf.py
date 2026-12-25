"""Generate a deterministic two-page assignment PDF with replaceable student number."""
from pathlib import Path
from io import BytesIO
from math import exp, sin
import random
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.utils import ImageReader
from PIL import Image
from pikepdf import Pdf
from pypdfium2 import PdfDocument

out = Path(__file__).with_name("assignment.pdf")
rng = random.Random(17)
image = Image.new("RGB", (460, 180))
for x in range(image.width):
    for y in range(image.height):
        t = x / 460
        v = max(0, min(1, exp(-2*t) * (.75 + .24*sin(y/32)) + rng.uniform(-.06,.06)))
        image.putpixel((x,y), (int(19+215*v),int(54+125*v),int(99+45*v)))
c = Canvas(str(out),pagesize=(595,842),pageCompression=0,invariant=1)
c.setTitle("Heat transfer laboratory | Cooling a metal plate")
c.setAuthor("Acadex synthetic student")
def label(x,y,s,font="Helvetica",size=11,color="#233954"):
    c.setFillColor(color)
    c.setFont(font,size)
    c.drawString(x,y,s)
def head(n,title):
    label(48,786,"THERMAL PHYSICS     /     EXPERIMENT 04","Helvetica-Bold",10,"#00796b")
    label(425,786,"Student  ACX00000","Helvetica-Bold",10)
    label(48,713,title,"Helvetica-Bold",26)
    c.setStrokeColor("#b7ced9")
    for y in (764,75):
        c.line(48,y,547,y)
    label(48,51,"Synthetic coursework   /   Physics laboratory",size=9)
    label(490,51,f"{n}   /   2","Helvetica-Bold",9)
def lines(y,items):
    for s in items:
        label(48,y,s)
        y-=18
head(1,"Cooling a metal plate")
lines(673,["How quickly does a plate lose heat in still air? I recorded a simulated temperature trace",
           "at a constant ambient temperature of 22 degrees Celsius. The initial temperature was 82 C."])
label(48,600,"01     Method","Helvetica-Bold",15)
lines(573,["I sampled the plate at two-minute intervals and averaged the central sensor readings.",
           "The image below represents 20 minutes of cooling. Each row follows one sensor position.",
           "I used a fixed colour range so that snapshots could be compared directly."])
c.drawImage(ImageReader(image),48,310,499,195)
label(48,288,"0 minutes   /   hotter","Helvetica-Bold",10)
label(445,288,"20 minutes   /   cooler","Helvetica-Bold",10)
label(48,231,"02     Observations","Helvetica-Bold",15)
lines(202,["The temperature fell fastest during the first four minutes. The gradient was smaller",
           "near the end, when the plate had approached room temperature. Sensor noise was",
           "most visible in the cooler regions. I used the mean trace for the model on page two."])
c.showPage()
head(2,"Testing the cooling model")
lines(675,["I fitted the model T(t) = 22 + 60 exp(-0.1t), where time is measured in minutes.",
           "The excess temperature should halve every ln(2) / 0.1 = 6.93 minutes."])
for j in range(5):
    y=405+j*45
    c.setStrokeColor("#d1e2e6")
    c.line(78,y,533,y)
    label(52,y-3,str(20+20*j),size=10)
for j in range(0,21,4):
    label(75+j*22.75,382,str(j),size=10)
    label(75+j*22.75,333,f"{22+60*exp(-.1*j):.1f}",size=10)
c.setStrokeColor("#008678")
c.setLineWidth(2.5)
path=c.beginPath()
for j in range(201):
    x=78+j*2.275
    y=405+2.25*(2+60*exp(-.01*j))
    (path.lineTo if j else path.moveTo)(x,y)
c.drawPath(path)
label(78,606,"Temperature (C)","Helvetica-Bold",10)
label(433,362,"Time (minutes)",size=10)
label(75,308,"Predicted readings at four-minute intervals (C)",size=10)
label(48,247,"03     Conclusion","Helvetica-Bold",15)
lines(217,["The model predicts 30.1 C after twenty minutes. The plate is still warmer than its",
           "surroundings, but it has lost approximately 86% of the initial excess temperature.",
           "A follow-up experiment could test how air speed changes the fitted cooling constant."])
c.showPage()
c.save()
raw=out.read_bytes()
assert raw.count(b"ACX00000")==2
with Pdf.open(BytesIO(raw),attempt_recovery=False) as pdf:
    assert len(pdf.pages)==2
if __name__=="__main__":
    doc=PdfDocument(raw)
    for i in range(len(doc)):
        doc[i].render(scale=.65).to_pil().save(out.with_suffix(f".{i}.png"))
    print(len(raw))
