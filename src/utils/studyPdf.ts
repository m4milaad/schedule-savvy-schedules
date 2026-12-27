import jsPDF from "jspdf";
import { downloadBlob } from "@/lib/download";
import { timeRange } from "@/lib/clock";
import { formatDay } from "@/lib/examDates";

export interface Paper {
  date: string; start: string | null; end: string | null; course_id: string; code: string; name: string;
  semester: number | null; session: string; year: number | null; venue: string | null; seat: string | null;
}
export interface ExamStudent { name: string; enrollment: string; department: string | null; semester: number | null; photo: string | null }

const LEFT = 15;
const RIGHT = 195;
const BOTTOM = 280;
const day = (iso: string) => formatDay(iso, { weekday: "short", day: "numeric", month: "short", year: "numeric" });

// shortcut: the built-in PDF font has Latin letters only. Add a font file when names are kept in Urdu or Hindi script.
function page(title: string, note: string) {
  const doc = new jsPDF();
  doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(15, 122, 67).text("Acadex", LEFT, 18);
  doc.setTextColor(0).setFontSize(18).text(title, LEFT, 28);
  doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(90).text(note, LEFT, 34);
  doc.setTextColor(0);
  return doc;
}

/** Draws a table from `y` down, on as many pages as it needs. Returns where it ended. */
function table(doc: jsPDF, y: number, columns: [title: string, width: number][], rows: string[][]) {
  const head = () => {
    doc.setFont("helvetica", "bold").setFontSize(9);
    let x = LEFT;
    for (const [title, width] of columns) { doc.text(title, x, y); x += width; }
    doc.setDrawColor(0).setLineWidth(0.4).line(LEFT, y + 2.5, RIGHT, y + 2.5);
    doc.setFont("helvetica", "normal").setFontSize(9.5).setLineWidth(0.1).setDrawColor(190);
    y += 8;
  };
  head();
  for (const row of rows) {
    const cells = row.map((text, i) => doc.splitTextToSize(text, columns[i]![1] - 3) as string[]);
    const height = Math.max(...cells.map((c) => c.length)) * 4.6;
    if (y + height > BOTTOM) { doc.addPage(); y = 20; head(); }
    let x = LEFT;
    cells.forEach((lines, i) => { doc.text(lines, x, y); x += columns[i]![1]; });
    doc.line(LEFT, y + height - 1.8, RIGHT, y + height - 1.8);
    y += height + 3;
  }
  return y;
}

function facts(doc: jsPDF, y: number, rows: [string, string][]) {
  doc.setFontSize(10.5);
  for (const [label, value] of rows) {
    doc.setTextColor(90).text(label, LEFT, y);
    doc.setTextColor(0).text(doc.splitTextToSize(value, 100) as string[], LEFT + 34, y);
    y += 7;
  }
  return y;
}

const save = (doc: jsPDF, name: string) => downloadBlob(doc.output("blob"), name.replace(/[^\w.-]+/g, "-"));

/** The uploaded photo cut to passport shape. */
async function passport(url: string): Promise<string> {
  const reply = await fetch(`${url}?preview=1`, { credentials: "same-origin" });
  if (!reply.ok) throw Error("Your photo could not be loaded. Try again, or upload it once more in your profile.");
  const image = await createImageBitmap(await reply.blob());
  const canvas = document.createElement("canvas");
  canvas.width = 350;
  canvas.height = 450;
  const scale = Math.max(canvas.width / image.width, canvas.height / image.height);
  const width = image.width * scale, height = image.height * scale;
  canvas.getContext("2d")!.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 3, width, height);
  return canvas.toDataURL("image/jpeg", 0.88);
}

export async function saveHallTicket(student: ExamStudent, papers: Paper[]) {
  const doc = page("Hall ticket", [...new Set(papers.map((p) => p.session))].join(", "));
  facts(doc, 46, [
    ["Name", student.name], ["Enrolment no.", student.enrollment],
    ["Department", student.department ?? "Not set"], ["Semester", String(student.semester ?? "Not set")],
  ]);
  doc.setDrawColor(0).setLineWidth(0.2).rect(160, 14, 35, 45);
  if (student.photo) doc.addImage(await passport(student.photo), "JPEG", 160, 14, 35, 45);
  else doc.setFontSize(9).setTextColor(90).text(["Paste your", "photo here"], 177.5, 35, { align: "center" }).setTextColor(0);

  let y = table(doc, 82, [["Date", 34], ["Time", 40], ["Paper", 62], ["Venue", 28], ["Seat", 16]],
    papers.map((p) => [day(p.date), timeRange(p.start, p.end), `${p.code}\n${p.name}`, p.venue ?? "Not set yet", p.seat ?? "Not set yet"]));
  if (y > BOTTOM - 25) { doc.addPage(); y = 20; }
  doc.setFontSize(9.5).setTextColor(90).text(`Printed on ${new Date().toLocaleDateString("en-GB")}. Dates, venues and seats can change, so check Acadex before each exam.`, LEFT, y + 3);
  doc.setTextColor(0).setDrawColor(0).line(LEFT, y + 24, LEFT + 60, y + 24).line(RIGHT - 60, y + 24, RIGHT, y + 24);
  doc.text("Student's signature", LEFT, y + 29).text("Office signature and stamp", RIGHT - 60, y + 29);
  await save(doc, `hall-ticket-${student.enrollment}.pdf`);
}

export async function saveDateSheet(papers: Paper[]) {
  const doc = page("Date sheet", [...new Set(papers.map((p) => p.session))].join(", "));
  table(doc, 46, [["Date", 36], ["Time", 42], ["Paper", 60], ["Semester", 18], ["Venue", 24]],
    papers.map((p) => [day(p.date), timeRange(p.start, p.end), `${p.code}\n${p.name}`, String(p.semester ?? ""), p.venue ?? ""]));
  await save(doc, "date-sheet.pdf");
}

export async function saveResultSheet(student: { name: string; enrollment: string; programme: string }, semesters: {
  semester: number; sgpa: number | null; rows: { code: string; name: string; cia: number | null; ese: number | null; total: number | null; grade: string | null; credits: number | null }[];
}[], cgpa: number | null) {
  const doc = page("Result sheet", "Printed from Acadex. The official marks card is issued by the examination office.");
  let y = facts(doc, 46, [["Name", student.name], ["Enrolment no.", student.enrollment], ["Programme", student.programme], ["CGPA", cgpa?.toFixed(2) ?? "Not available"]]) + 5;
  for (const s of semesters) {
    if (y > BOTTOM - 40) { doc.addPage(); y = 20; }
    doc.setFont("helvetica", "bold").setFontSize(12).text(`Semester ${s.semester}`, LEFT, y);
    doc.setFont("helvetica", "normal").setFontSize(10.5).text(`SGPA ${s.sgpa?.toFixed(2) ?? "not available"}`, RIGHT, y, { align: "right" });
    y = table(doc, y + 8, [["Subject", 90], ["Credits", 18], ["CIA", 18], ["ESE", 18], ["Total", 18], ["Grade", 18]],
      s.rows.map((r) => [`${r.code}\n${r.name}`.trim(), ...[r.credits, r.cia, r.ese, r.total, r.grade].map((v) => String(v ?? "-"))])) + 6;
  }
  await save(doc, `result-${student.enrollment}.pdf`);
}
