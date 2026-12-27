
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { CalendarIcon, CalendarDays, AlertTriangle } from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { Holiday } from "@/types/examSchedule";

interface DateRangeInfo {
  totalDays: number;
  workingDays: number;
  weekendDays: number;
  holidaysInRange: Holiday[];
  holidayCount: number;
}

interface MinimumDaysInfo {
  totalCourses: number;
  minimumDays: number;
  studentBreakdown: Array<{
    courseCode: string;
    studentCount: number;
    gapDays: number;
  }>;
}

interface ScheduleSettingsProps {
  startDate?: Date;
  endDate?: Date;
  holidays: Date[];
  dateRangeInfo: DateRangeInfo | null;
  minimumDaysInfo: MinimumDaysInfo | null;
  isScheduleGenerated: boolean;
  loading: boolean;
  onStartDateChange: (date: Date | undefined) => void;
  onEndDateChange: (date: Date | undefined) => void;
  onGenerateSchedule: () => void;
  onSaveSchedule: () => void;
  onDownloadExcel: () => void;
}

export const ScheduleSettings = ({
  startDate,
  endDate,
  dateRangeInfo,
  minimumDaysInfo,
  loading,
  onStartDateChange,
  onEndDateChange,
  onGenerateSchedule,
}: ScheduleSettingsProps) => {
  const isInsufficientDays = dateRangeInfo && minimumDaysInfo &&
    dateRangeInfo.workingDays < minimumDaysInfo.minimumDays;

  return (
    <Card className="linear-surface overflow-hidden lg:col-span-1">
      <CardHeader>
        <CardTitle className="text-base">Exam window</CardTitle>
        <CardDescription>Pick the first and last exam day.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label>Exam Start Date</Label>
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                className={cn(
                  "w-full justify-start text-left font-normal bg-card",
                  !startDate && "text-muted-foreground"
                )}
              >
                <CalendarIcon className="mr-2 h-4 w-4" />
                {startDate ? format(startDate, "PPP") : "Pick start date"}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0">
              <Calendar
                mode="single"
                selected={startDate}
                onSelect={onStartDateChange}
                initialFocus
                disabled={(date) => { const today = new Date(); today.setHours(0,0,0,0); return date < today; }}
                className="pointer-events-auto"
              />
            </PopoverContent>
          </Popover>
        </div>

        <div className="space-y-2">
          <Label>Exam End Date</Label>
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                className={cn(
                  "w-full justify-start text-left font-normal bg-card",
                  !endDate && "text-muted-foreground"
                )}
              >
                <CalendarIcon className="mr-2 h-4 w-4" />
                {endDate ? format(endDate, "PPP") : "Pick end date"}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0">
              <Calendar
                mode="single"
                selected={endDate}
                onSelect={onEndDateChange}
                initialFocus
                disabled={(date) => { const today = new Date(); today.setHours(0,0,0,0); return date < today; }}
                className="pointer-events-auto"
              />
            </PopoverContent>
          </Popover>
        </div>

        {/* Date Range Information */}
        {dateRangeInfo && (
          <div className="space-y-3 pt-4 border-t">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-muted-foreground" />
              <Label className="text-sm font-medium">Days in this window</Label>
            </div>

            <div className="border p-3 rounded-lg space-y-2">
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Total Days:</span>
                  <span className="font-medium">{dateRangeInfo.totalDays}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Weekends:</span>
                  <span className="font-medium">{dateRangeInfo.weekendDays}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Holidays:</span>
                  <span className="font-medium">{dateRangeInfo.holidayCount}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-medium">Working Days:</span>
                  <span className="font-bold">{dateRangeInfo.workingDays}</span>
                </div>
              </div>

              {dateRangeInfo.holidaysInRange.length > 0 && (
                <div className="mt-3 pt-2 border-t ">
                  <div className="text-xs font-medium mb-2">Holidays in Range:</div>
                  <div className="max-h-20 overflow-y-auto space-y-1">
                    {dateRangeInfo.holidaysInRange.map((holiday, index) => (
                      <div key={index} className="text-xs rounded border p-1">
                        <div className="font-medium">{new Date(holiday.holiday_date).toLocaleDateString()}</div>
                        <div className="text-muted-foreground">{holiday.holiday_name}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Minimum Days Requirement */}
        {minimumDaysInfo && (
          <div className="space-y-3 pt-4 border-t">
            <div className="flex items-center gap-2">
              {isInsufficientDays ? (
                <AlertTriangle className="h-4 w-4 text-red-600 dark:text-red-400" />
              ) : (
                <CalendarDays className="h-4 w-4 text-muted-foreground" />
              )}
              <Label className={`text-sm font-medium ${isInsufficientDays ? 'text-red-700 dark:text-red-400' : ''}`}>
                Days needed
              </Label>
            </div>

            <div className={`p-3 rounded-lg space-y-2 border ${isInsufficientDays ? 'border-destructive/50' : ''}`}>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Total Courses:</span>
                  <span className="font-medium">{minimumDaysInfo.totalCourses}</span>
                </div>
                <div className="flex justify-between">
                  <span className={`font-medium ${isInsufficientDays ? 'text-red-700 dark:text-red-400' : ''}`}>
                    Min Days Needed:
                  </span>
                  <span className={`font-bold ${isInsufficientDays ? 'text-red-700 dark:text-red-400' : ''}`}>
                    {minimumDaysInfo.minimumDays}
                  </span>
                </div>
              </div>

              {isInsufficientDays && dateRangeInfo && (
                <div className="mt-2 p-2 bg-destructive/15 border border-destructive/30 rounded text-xs text-destructive">
                  <div className="font-medium">Not enough days</div>
                  <div>Need {minimumDaysInfo.minimumDays - dateRangeInfo.workingDays} more working days</div>
                </div>
              )}
            </div>
          </div>
        )}

        <Button
          onClick={onGenerateSchedule}
          className="w-full"
          disabled={loading || !!isInsufficientDays}
        >
          Generate New Schedule
        </Button>


      </CardContent>
    </Card>
  );
};
