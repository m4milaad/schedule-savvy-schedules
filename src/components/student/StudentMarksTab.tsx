import { streamConnected } from '@/integrations/django/client';
import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/integrations/django/client';
import { useToast } from '@/hooks/use-toast';
import { BookOpen, TrendingUp } from 'lucide-react';
import { TabLoader } from '@/components/ui/loading-screen';
import { MarkQuestions } from '@/components/shared/MarkQuestions';
import logger from '@/lib/logger';
import { maxOf, readRow } from '@/components/teacher/awardRoll';


interface StudentMarksTabProps {
  studentId: string;
}

interface Mark {
  id: string;
  course_id: string;
  semester: number;
  total_marks: number | null;
  grade: string | null;
  course?: {
    course_code: string;
    course_name: string;
  };
}

export const StudentMarksTab: React.FC<StudentMarksTabProps> = ({ studentId }) => {
  const [marks, setMarks] = useState<Mark[]>([]);
  const [loading, setLoading] = useState(true);
  const { toast } = useToast();

  useEffect(() => {
    void loadMarks();
    const refresh = () => { if (!document.hidden) void loadMarks(); };
    window.addEventListener("acadex:marks", refresh);
    const timer = window.setInterval(() => { if (!streamConnected()) refresh(); }, 30000 + Math.random() * 30000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener("acadex:marks", refresh);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [studentId]);

  const loadMarks = async () => {
    try {
      const { data, error } = await api
        .from('student_marks')
        .select(`
          *,
          course:course_id (course_code, course_name)
        `)
        .eq('student_id', studentId)
        .order('semester', { ascending: false });

      if (error) throw error;
      setMarks(data || []);
    } catch (error: unknown) {
      logger.error('Error loading marks:', error);
      toast({
        title: 'Error',
        description: 'Failed to load marks',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return <TabLoader message="Loading marks..." />;
  }

  const calculateOverallPercentage = () => {
    if (marks.length === 0) return 0;
    const validMarks = marks.filter(m => m.total_marks !== null);
    if (validMarks.length === 0) return 0;
    const percent = (m: Mark) => (m.total_marks! * 100) / maxOf(readRow(m as unknown as Record<string, unknown>).scheme);
    return (validMarks.reduce((sum, m) => sum + percent(m), 0) / validMarks.length).toFixed(1);
  };

  return (
    <div className="space-y-6">
      <Card className="linear-surface overflow-hidden">
        <CardHeader className="linear-toolbar flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="linear-kicker">Assessment</div>
              <CardTitle className="text-base font-semibold">
                Subject-wise Marks
              </CardTitle>
            </div>
            {marks.length > 0 && (
              <div className="linear-pill">
                <TrendingUp className="h-4 w-4 text-green-500" />
                <span className="font-medium text-foreground">{calculateOverallPercentage()}%</span>
                <span>average</span>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {marks.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <BookOpen className="h-12 w-12 mx-auto mb-4 opacity-50" />
              <p>No marks available yet</p>
              <p className="text-sm">Your marks will appear here after approval and release.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Subject</TableHead>
                    <TableHead className="text-center">Sem</TableHead>
                    <TableHead className="text-center">Total</TableHead>
                    <TableHead className="text-center">Grade</TableHead>
                    <TableHead>Components</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {marks.map((mark) => (
                    <TableRow key={mark.id}>
                      <TableCell>
                        <div>
                          <div className="font-medium">{mark.course?.course_code}</div>
                          <div className="text-xs text-muted-foreground">{mark.course?.course_name}</div>
                        </div>
                      </TableCell>
                      <TableCell className="text-center">
                        <Badge variant="outline">{mark.semester}</Badge>
                      </TableCell>
                      <TableCell className="text-center font-semibold">
                        {mark.total_marks ?? '-'}
                        <span className="font-normal text-muted-foreground"> / {maxOf(readRow(mark as unknown as Record<string, unknown>).scheme)}</span>
                      </TableCell>
                      <TableCell className="text-center">
                        <span className={`font-semibold ${mark.grade === 'F' ? 'text-destructive' : ''}`}>{mark.grade || '-'}</span>
                      </TableCell>
                      <TableCell>
                        {/* Each course has its own components, so they're listed per row */}
                        <div className="flex flex-wrap gap-1.5">
                          {(({ scheme, scores }) => scheme.map(c => (
                            <Badge key={c.name} variant="outline" className="font-normal">
                              {c.name}: {scores[c.name] ?? '-'}/{c.max}
                            </Badge>
                          )))(readRow(mark as unknown as Record<string, unknown>))}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
      {marks.length > 0 && <MarkQuestions courses={marks.filter(m => m.grade).map(m => ({
        course_id: m.course_id, course_code: m.course?.course_code ?? '', course_name: m.course?.course_name ?? '' }))} />}
    </div>
  );
};
