
import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Status } from "@/components/ui/status";
import { Button } from "@/components/ui/button";
import { Calendar, Clock, Book, User, RefreshCw } from "lucide-react";
import { api } from "@/integrations/django/client";
import { ExamScheduleItem } from "@/types/examSchedule";
import { TabLoader } from "@/components/ui/loading-screen";
import { ThemeToggle } from "@/components/ThemeToggle";
import { timeRange } from "@/lib/clock";
import { useToast } from "@/hooks/use-toast";
import logger from '@/lib/logger';


export const MobileScheduleViewer = () => {
  const [schedule, setSchedule] = useState<ExamScheduleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSemester, setSelectedSemester] = useState<number | null>(null);
  const { toast } = useToast();

  const fetchSchedule = async () => {
    try {
      setLoading(true);
      const { data, error } = await api.rpc('get_exam_schedule_data');

      if (error) throw error;

      if (data && data.length > 0) {
        const scheduleItems: ExamScheduleItem[] = (data as { course_code: string; exam_date: string; venue_name: string; start_time: string | null; end_time: string | null }[]).map((item, index) => ({
          id: `exam-${index}`,
          course_code: item.course_code,
          teacher_name: "TBD", // Will be populated from course-teacher mapping  
          exam_date: item.exam_date,
          day_of_week: new Date(item.exam_date).toLocaleDateString("en-US", { weekday: "long" }),
          start_time: item.start_time,
          end_time: item.end_time,
          semester: 1, // Default semester
          program_type: "B.Tech", // Default program type
          date: new Date(item.exam_date),
          courseCode: item.course_code,
          dayOfWeek: new Date(item.exam_date).toLocaleDateString("en-US", { weekday: "long" }),
          gap_days: 2,
          is_first_paper: false,
          venue_name: item.venue_name,
        }));

        // Mark first papers for each semester
        const semesterFirstPapers = new Set<number>();
        scheduleItems.forEach(exam => {
          if (!semesterFirstPapers.has(exam.semester)) {
            exam.is_first_paper = true;
            semesterFirstPapers.add(exam.semester);
          }
        });

        setSchedule(scheduleItems);
      } else {
        toast({
          title: "No Schedule Found", 
          description: "No exam schedule has been published yet",
          variant: "destructive",
        });
      }
    } catch (error) {
      logger.error("Error fetching schedule:", error);
      toast({
        title: "Error",
        description: "Failed to fetch exam schedule. Please check your internet connection.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSchedule();
  }, []);

  const semesters = [...new Set(schedule.map(item => item.semester))].sort((a, b) => a - b);
  const filteredSchedule = selectedSemester 
    ? schedule.filter(item => item.semester === selectedSemester)
    : schedule;

  const groupedSchedule = filteredSchedule.reduce((acc, exam) => {
    const dateKey = exam.date.toDateString();
    if (!acc[dateKey]) {
      acc[dateKey] = [];
    }
    acc[dateKey].push(exam);
    return acc;
  }, {} as { [key: string]: ExamScheduleItem[] });

  if (loading) return <main className="mx-auto min-h-screen max-w-md bg-background p-4"><TabLoader message="Loading exam schedule" /></main>;

  return (
    <div className="min-h-screen bg-background p-4">
      <div className="max-w-md mx-auto">
        <Card className="mb-6">
          <CardHeader className="text-center border-b">
            <div className="flex items-center justify-center mb-2">
              <img 
                src="/brand/acadex-icon-color.svg" 
                alt="Acadex" 
                className="w-8 h-8 mr-2"
              />
              <CardTitle className="flex items-center gap-2">
                <Calendar className="h-5 w-5" />
                Exam DateSheet
              </CardTitle>
            </div>
            <p className="text-muted-foreground text-sm">
              Acadex
            </p>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="flex items-center justify-between mb-4">
              <div className="flex gap-2">
                <ThemeToggle />
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={fetchSchedule}
                disabled={loading}
                className="flex items-center gap-2"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
              <p className="text-sm text-muted-foreground font-medium">
                {filteredSchedule.length} exam{filteredSchedule.length !== 1 ? 's' : ''}
              </p>
            </div>
            
            {semesters.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-2">
                <Button
                  variant={selectedSemester === null ? "default" : "outline"}
                  size="sm"
                  onClick={() => setSelectedSemester(null)}
                  className="text-xs"
                >
                  All Semesters
                </Button>
                {semesters.map(semester => (
                  <Button
                    key={semester}
                    variant={selectedSemester === semester ? "default" : "outline"}
                    size="sm"
                    onClick={() => setSelectedSemester(semester)}
                    className="text-xs"
                  >
                    Sem {semester}
                  </Button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4">
          {Object.keys(groupedSchedule)
            .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())
            .map((dateString, index) => {
              const date = new Date(dateString);
              const examsOnDate = groupedSchedule[dateString] ?? [];
              
              return (
                <Card 
                  key={dateString} 
                  className="shadow-sm"
                >
                  <CardHeader className="pb-3 border-b">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="font-semibold">
                          {date.toLocaleDateString('en-US', { 
                            weekday: 'long',
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric'
                          })}
                        </h3>
                        <p className="text-sm text-muted-foreground flex items-center gap-1 mt-1">
                          <Clock className="h-3 w-3" />
                          {[...new Set(examsOnDate.map((e) => timeRange(e.start_time, e.end_time)))].join(", ")}
                        </p>
                      </div>
                      <Badge variant="outline">
                        {examsOnDate.length} exam{examsOnDate.length > 1 ? 's' : ''}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="pt-3">
                    <div className="space-y-3">
                      {(examsOnDate || []).map((exam, examIndex) => (
                        <div
                          key={exam.id}
                          className="border rounded-lg p-3 bg-card"
                        >
                          <div className="flex items-start justify-between mb-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              <Badge variant="outline">
                                Sem {exam.semester}
                              </Badge>
                              {exam.is_first_paper && (
                                <Status tone="good" className="text-xs">First Paper</Status>
                              )}
                            </div>
                            <span className="text-xs text-muted-foreground font-medium">
                              {exam.program_type}
                            </span>
                          </div>
                          
                          <div className="space-y-2">
                            <div className="flex items-center gap-2">
                              <Book className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                              <span className="font-medium">{exam.course_code}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <User className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                              <span className="text-sm text-muted-foreground">
                                {exam.teacher_name}
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
        </div>

        {filteredSchedule.length === 0 && !loading && (
          <Card className="shadow-md">
            <CardContent className="text-center py-12">
              <Calendar className="h-16 w-16 mx-auto mb-4 text-muted-foreground" />
              <h3 className="text-lg font-medium mb-2">No Exams Scheduled</h3>
              <p className="text-muted-foreground mb-4">
                {selectedSemester 
                  ? `No exams found for Semester ${selectedSemester}`
                  : "No exam schedule has been published yet"
                }
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={fetchSchedule}
                className="flex items-center gap-2 mx-auto"
              >
                <RefreshCw className="h-4 w-4" />
                Check Again
              </Button>
            </CardContent>
          </Card>
        )}

        <div className="text-center mt-8 pb-4">
          <p className="text-xs text-muted-foreground">
            Developed by Milad Ajaz Bhat
          </p>
        </div>
      </div>
    </div>
  );
};
