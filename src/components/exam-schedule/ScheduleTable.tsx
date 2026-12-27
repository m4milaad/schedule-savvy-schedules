import { useRef } from "react";
import { useArrival } from "@/components/ui/motion";
import { Badge } from "@/components/ui/badge";
import { Status } from "@/components/ui/status";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DragDropContext, Droppable, Draggable, DropResult } from "react-beautiful-dnd";
import { GripVertical } from "lucide-react";
import { ExamScheduleItem } from "@/types/examSchedule";
import { timeRange } from "@/lib/clock";

interface ScheduleTableProps {
  generatedSchedule: ExamScheduleItem[];
  onDragEnd: (result: DropResult) => void;
  /** Changes each time a new date sheet is generated, so its days drop into place. */
  run: number;
}

export const ScheduleTable = ({
  generatedSchedule,
  onDragEnd,
  run,
}: ScheduleTableProps) => {
  const table = useRef<HTMLDivElement>(null);
  useArrival(table, "tbody tr", run);

  const scheduleByDate = generatedSchedule.reduce((acc, exam) => {
    const dateKey = exam.date.toDateString();
    if (!acc[dateKey]) acc[dateKey] = [];
    acc[dateKey].push(exam);
    return acc;
  }, {} as { [key: string]: ExamScheduleItem[] });

  const sortedDates = Object.keys(scheduleByDate).sort((a, b) =>
    new Date(a).getTime() - new Date(b).getTime()
  );

  return (
    <div>
      {/* Legend */}
      <div className="px-4 py-3 border-b text-xs text-muted-foreground flex flex-wrap items-center gap-4">
        <span>Drag &amp; drop to reschedule · Max 4 exams/day · No student overlaps</span>
        <Status tone="good" className="text-xs">First Paper</Status>
        <Status tone="info" className="text-xs">Custom gap</Status>
      </div>

      <DragDropContext onDragEnd={onDragEnd}>
        <div ref={table} className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[140px]">Date</TableHead>
                <TableHead className="w-[110px]">Day</TableHead>
                <TableHead className="w-[160px]">Time</TableHead>
                <TableHead>Exams (Max 4)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sortedDates.map(dateString => {
                const date = new Date(dateString);
                const examsOnDate = scheduleByDate[dateString] ?? [];
                const examCount = examsOnDate.length;

                return (
                  <TableRow key={dateString}>
                    <TableCell className="font-medium">
                      {date.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" }).replace(/\//g, "-")}
                    </TableCell>
                    <TableCell>{date.toLocaleDateString("en-US", { weekday: "long" })}</TableCell>
                    <TableCell>{[...new Set(examsOnDate.map((e) => timeRange(e.start_time, e.end_time)))].join(", ")}</TableCell>
                    <TableCell>
                      <Droppable droppableId={`date-${dateString}`} direction="horizontal">
                        {(provided, snapshot) => (
                          <div
                            ref={provided.innerRef}
                            {...provided.droppableProps}
                            className={`flex gap-2 flex-wrap min-h-[40px] p-2 rounded transition-colors ${
                              snapshot.isDraggingOver ? "border-2 border-dashed border-foreground/30 bg-muted/60" : ""
                            } ${examCount >= 4 ? "bg-red-50/50" : ""}`}
                          >
                            {(examsOnDate || []).map((exam, index) => (
                              <Draggable key={exam.id} draggableId={exam.id} index={index}>
                                {(provided, snapshot) => (
                                  <div
                                    ref={provided.innerRef}
                                    {...provided.draggableProps}
                                    {...provided.dragHandleProps}
                                    className={snapshot.isDragging ? "shadow-lg" : ""}
                                  >
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <Badge
                                          variant="outline"
                                          className={`cursor-move gap-1 py-1 text-foreground ${snapshot.isDragging ? "rotate-3" : ""}`}
                                        >
                                          <GripVertical className="h-3 w-3 text-muted-foreground" />
                                          {/* Same dots as the legend. Two days is the normal gap. */}
                                          {exam.is_first_paper || exam.gap_days !== 2
                                            ? <Status tone={exam.is_first_paper ? "good" : "info"} className="text-xs">S{exam.semester}: {exam.courseCode}</Status>
                                            : <>S{exam.semester}: {exam.courseCode}</>}
                                        </Badge>
                                      </TooltipTrigger>
                                      <TooltipContent>
                                        <div className="text-xs space-y-0.5">
                                          <div><strong>{exam.courseCode}</strong> — {exam.teacher_name}</div>
                                          <div>Semester {exam.semester} ({exam.program_type})</div>
                                          <div>Gap: {exam.gap_days} days</div>
                                          {exam.is_first_paper && <div className="text-green-600">First Paper</div>}
                                          {exam.gap_days !== 2 && <div className="text-muted-foreground">Custom Gap</div>}
                                        </div>
                                      </TooltipContent>
                                    </Tooltip>
                                  </div>
                                )}
                              </Draggable>
                            ))}
                            {provided.placeholder}
                            <span className="flex items-center text-xs text-muted-foreground ml-1">
                              {examCount}/4 slots
                            </span>
                          </div>
                        )}
                      </Droppable>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </DragDropContext>
    </div>
  );
};
