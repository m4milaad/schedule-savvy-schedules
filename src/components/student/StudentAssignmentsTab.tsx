import { UploadMotion } from '@/components/UploadMotion';
import { uploadCourseFile } from '@/integrations/django/client';
import { FilePreview } from '@/components/FilePreview';
import React,{ useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { FileText, Upload, Clock } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { TabLoader } from '@/components/ui/loading-screen';
import logger from '@/lib/logger';
import type { Tables } from '@/integrations/supabase/types';
import { getErrorMessage } from '@/lib/utils';


interface StudentAssignmentsTabProps {
  studentId: string;
  requestedGrade?:{id:string};
}

interface Assignment extends Tables<'assignments'> {
  course?: {
    course_code: string;
    course_name: string;
  } | null;
  submission?: Pick<
    Tables<'assignment_submissions'>,
    'id' | 'file_url' | 'status' | 'marks_obtained' | 'feedback' | 'submission_date'
  >;
}

export const StudentAssignmentsTab: React.FC<StudentAssignmentsTabProps> = ({ studentId,requestedGrade }) => {
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [selectedAssignment, setSelectedAssignment] = useState<Assignment | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [submitDialogOpen, setSubmitDialogOpen] = useState(false);
  const [progress,setProgress]=useState(0);
  const { toast } = useToast();

  useEffect(() => {
    loadAssignments();
    const sync=()=>void loadAssignments();
    window.addEventListener("acadex:Assignment", sync);

    const refresh=()=>void loadAssignments();
    window.addEventListener("acadex:graded", refresh);
    return ()=>{window.removeEventListener("acadex:graded",refresh);window.removeEventListener("acadex:Assignment", sync);};
  }, [studentId]);
  useEffect(()=>{
    if(!requestedGrade)return;
    const target=document.getElementById("work-"+requestedGrade.id);
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:"center"});
  },[requestedGrade,assignments]);

  const loadAssignments = async () => {
    try {
      // First get enrollments
      const { data: enrollments, error: enrollError } = await supabase
        .from('student_enrollments')
        .select('course_id')
        .eq('student_id', studentId)
        .eq('is_active', true);

      if (enrollError) throw enrollError;

      if (!enrollments || enrollments.length === 0) {
        setAssignments([]);
        setLoading(false);
        return;
      }

      const courseIds = enrollments.map(e => e.course_id).filter((id): id is string => !!id);
      // Get active assignments for enrolled courses
      const { data: assignmentsData, error } = await supabase
        .from('assignments')
        .select(`
          *,
          course:courses!assignments_course_id_fkey (course_code, course_name)
        `)
        .in('course_id', courseIds)
        .eq('is_active', true)
        .order('due_date', { ascending: true });

      if (error) throw error;

      const assignmentIds = (assignmentsData || []).map(a => a.id);

      // Only fetch submissions if there are assignments
      const submissions = assignmentIds.length > 0
        ? (await supabase
            .from('assignment_submissions')
            .select('*')
            .eq('student_id', studentId)
            .in('assignment_id', assignmentIds)
          ).data
        : [];

      // Merge submissions with assignments
      const assignmentsWithSubmissions = (assignmentsData || []).map(assignment => {
        const submission = (submissions || []).find(s => s.assignment_id === assignment.id);
        return {
          ...assignment,
          submission: submission ? {
            id: submission.id,
            file_url: submission.file_url,
            status: submission.status,
            marks_obtained: submission.marks_obtained,
            feedback: submission.feedback,
            submission_date: submission.submission_date,
          } : undefined,
        };
      });

      setAssignments(assignmentsWithSubmissions);
    } catch (error: unknown) {
      logger.error('Error loading assignments:', error);
      toast({
        title: 'Error',
        description: 'Failed to load assignments',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  const isOverdue = (dueDate: string) => dueDate < (import.meta.env.VITE_ACADEX_BACKEND === "v1"
    ? new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(new Date())
    : format(new Date(), "yyyy-MM-dd"));
  const closed = (dueDate: string) => import.meta.env.VITE_ACADEX_BACKEND === "v1" && isOverdue(dueDate);

  const handleSubmit = async () => {
    if (!selectedAssignment || !selectedFile) {
      toast({
        title: 'Error',
        description: 'Please select a file to upload',
        variant: 'destructive',
      });
      return;
    }

    if (closed(selectedAssignment.due_date)) {
      toast({ title: "Submission closed", description: "The deadline has passed in campus time (IST)." });
      setSubmitDialogOpen(false);
      return;
    }
    setUploading(true);

    try {
      if (import.meta.env.VITE_ACADEX_BACKEND === "v1") {
        await uploadCourseFile(selectedFile, setProgress, {
          id: selectedAssignment.id,
          submissionId: selectedAssignment.submission?.id,
        });
      } else {
        const fileExt = selectedFile.name.split('.').pop();
        const fileName = `${studentId}/${selectedAssignment.id}/${Date.now()}.${fileExt}`;

        const { error: uploadError } = await supabase.storage
          .from('assignments')
          .upload(fileName, selectedFile);

        if (uploadError) throw uploadError;

        // Get public URL
        const { data: urlData } = supabase.storage
          .from('assignments')
          .getPublicUrl(fileName);

        const uploaded = urlData.publicUrl;
        // Create or update submission
        if (selectedAssignment.submission) {
          // Update existing submission
          const { error } = await supabase
            .from('assignment_submissions')
            .update({
              file_url: uploaded,
              submission_date: new Date().toISOString(),
              status: 'submitted',
            })
            .eq('id', selectedAssignment.submission.id);

          if (error) throw error;
        } else {
          // Create new submission
          const { error } = await supabase
            .from('assignment_submissions')
            .insert({
              assignment_id: selectedAssignment.id,
              student_id: studentId || '',
              file_url: uploaded,
              status: 'submitted',
            });

          if (error) throw error;
        }

      }

      toast({
        title: 'Success',
        description: 'Assignment submitted successfully',
      });

      setSubmitDialogOpen(false);
      setSelectedFile(null);
      setSelectedAssignment(null);
      loadAssignments();
    } catch (error: unknown) {
      logger.error('Error submitting assignment:', error);
      toast({
        title: 'Error',
        description: getErrorMessage(error) || 'Failed to submit assignment',
        variant: 'destructive',
      });
    } finally {
      setUploading(false);
    }
  };

  const getStatusBadge = (assignment: Assignment) => {
    if (assignment.submission) {
      if (assignment.submission.status === 'graded') {
        return <Badge className="bg-green-500">Graded</Badge>;
      }
      return <Badge className="bg-blue-500">Submitted</Badge>;
    }
    if (isOverdue(assignment.due_date)) {
      return <Badge variant="destructive">Overdue</Badge>;
    }
    return <Badge variant="outline">Pending</Badge>;
  };

  if (loading) {
    return <TabLoader message="Loading assignments..." />;
  }

  const pendingCount = assignments.filter(a => !a.submission && !isOverdue(a.due_date)).length;
  const submittedCount = assignments.filter(a => a.submission).length;
  const overdueCount = assignments.filter(a => !a.submission && isOverdue(a.due_date)).length;

  return (
    <div className="space-y-6">
      <Card className="linear-surface overflow-hidden">
        <CardHeader className="linear-toolbar flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="linear-kicker">Tasks</div>
              <CardTitle className="text-base font-semibold">
                Assignments
              </CardTitle>
            </div>
            <div className="flex gap-2">
              <div className="linear-pill">
                <span className="font-medium text-foreground">{pendingCount}</span>
                <span>pending</span>
              </div>
              <div className="linear-pill">
                <span className="font-medium text-foreground">{submittedCount}</span>
                <span>submitted</span>
              </div>
              {overdueCount > 0 && (
                <div className="linear-pill border-red-500/50 bg-red-500/10">
                  <span className="font-medium text-red-600">{overdueCount}</span>
                  <span>overdue</span>
                </div>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {assignments.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <FileText className="h-12 w-12 mx-auto mb-4 opacity-50" />
              <p>No assignments available</p>
              <p className="text-sm">Assignments from your enrolled courses will appear here</p>
            </div>
          ) : (
            <div className="space-y-4">
              {assignments.map((assignment) => (
                <div
                  key={assignment.id} id={"work-"+assignment.id} tabIndex={-1}
                  className={`p-4 border rounded-lg ${isOverdue(assignment.due_date) && !assignment.submission ? 'border-red-200 bg-red-50 dark:bg-red-950/20' : ''}`}
                >
                  <div className="flex flex-wrap gap-3 items-start justify-between">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-2">
                        <h3 className="font-semibold">{assignment.title}</h3>
                        <Badge variant="outline">{assignment.course?.course_code}</Badge>
                        {getStatusBadge(assignment)}
                      </div>
                      {assignment.description && (
                        <p className="text-sm text-muted-foreground line-clamp-2 mb-2">
                          {assignment.description}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          Due: {format(parseISO(assignment.due_date), 'MMM dd, yyyy')}
                        </span>
                        <span>Max Marks: {assignment.max_marks}</span>
                        {assignment.submission?.submission_date && (
                          <time dateTime={assignment.submission.submission_date}>
                            Submitted {new Date(assignment.submission.submission_date).toLocaleString("en-IN", {
                              timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short",
                            })} IST
                          </time>
                        )}
                        {assignment.submission?.marks_obtained != null && (
                          <span className="font-medium text-green-600">
                            Score: {assignment.submission?.marks_obtained}/{assignment.max_marks}
                          </span>
                        )}
                      </div>
                      {assignment.submission?.feedback && (
                        <div className="mt-2 p-2 bg-muted rounded text-sm">
                          <strong>Feedback:</strong> {assignment.submission.feedback}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {assignment.file_url && <FilePreview url={assignment.file_url} label="View assignment"/>}
                      {assignment.submission?.file_url && <FilePreview url={assignment.submission.file_url} label="Preview submission"/>}
                      {closed(assignment.due_date) && !assignment.submission && (
                        <span className="text-sm text-muted-foreground">Submissions closed (IST)</span>
                      )}
                      {!closed(assignment.due_date) && assignment.submission?.marks_obtained == null && (
                        <Dialog open={submitDialogOpen && selectedAssignment?.id === assignment.id} onOpenChange={(open) => {
                          if(uploading)return;
                          setSubmitDialogOpen(open);
                          if (!open) {
                            setSelectedFile(null);
                            setSelectedAssignment(null);
                          }
                        }}>
                          <DialogTrigger asChild>
                            <Button
                              size="sm"
                              variant={assignment.submission ? 'outline' : 'default'}
                              onClick={() => setSelectedAssignment(assignment)}
                            >
                              <Upload className="h-4 w-4 mr-2" />
                              {assignment.submission ? 'Resubmit' : 'Submit'}
                            </Button>
                          </DialogTrigger>
                          <DialogContent>
                            <DialogHeader>
                              <DialogTitle>Submit Assignment: {assignment.title}</DialogTitle>
                            </DialogHeader>
                            <div className="space-y-4">
                              <div className="space-y-2">
                                <Label>Upload File</Label>
                                <UploadMotion file={selectedFile} change={setSelectedFile} busy={uploading} progress={progress} accept={import.meta.env.VITE_ACADEX_BACKEND === "v1" ? ".pdf,.docx,.pptx" : ".pdf,.doc,.docx,.ppt,.pptx"}/>
                              </div>
                              <Button 
                                className="w-full" 
                                onClick={handleSubmit}
                                disabled={!selectedFile || uploading}
                              >
                                {uploading ? 'Uploading...' : 'Submit Assignment'}
                              </Button>
                            </div>
                          </DialogContent>
                        </Dialog>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
