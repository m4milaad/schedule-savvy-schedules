import { createServer } from "node:http";
import { generateEnhancedSchedule } from "../src/utils/scheduleAlgorithm";
import { arrangeSeats } from "../src/utils/seatingCore";

createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json");
  try {
    let body = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 2000000) throw Error();
    }
    const data = JSON.parse(body);
    if (req.url === "/schedule") {
      const dates = generateEnhancedSchedule(
        data.courses,
        new Date(data.start),
        new Date(data.end),
        data.holidays.map((day) => new Date(day)),
        data.roster,
      );
      return res.end(
        JSON.stringify(dates.map(({ id, exam_date }) => ({ id, exam_date }))),
      );
    }
    if (req.url !== "/seats") throw Error();
    const result = arrangeSeats(data.students, data.venues);
    if (result.unassigned.length) throw Error();
    res.end(
      JSON.stringify(
        result.venues.flatMap((v) =>
          v.seats
            .flat()
            .filter(Boolean)
            .map((s) => ({
              student_id: s.student_id,
              course_id: s.course_id,
              venue_id: v.venue_id,
              row_number: s.seat.row,
              column_number: s.seat.column,
              seat_label: s.seat.label,
            })),
        ),
      ),
    );
  } catch {
    res.writeHead(422).end("{}");
  }
}).listen(8002);
