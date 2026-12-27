import React, { useState, useEffect, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Count, useSlidingThumb } from '@/components/ui/motion';
import { Status } from '@/components/ui/status';
import { DatePicker } from '@/components/ui/date-picker';
import { api } from '@/integrations/supabase/api';
import { useToast } from '@/hooks/use-toast';
import { Download, Upload, FileSpreadsheet, AlertCircle } from 'lucide-react';
import { format } from 'date-fns';
import { createWorkbook, downloadWorkbook, readExcelFile } from '@/utils/excelUtils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import logger from '@/lib/logger';
import { portal } from '@/lib/portal';
import { getErrorMessage } from '@/lib/utils';
import type { TeacherCourse } from '@/types/database';
import type { TablesInsert } from '@/integrations/supabase/types';


interface AttendanceTabProps {
  teacherId: string;
  courses: TeacherCourse[];
}

interface StudentAttendance {
  student_id: string;
  student_name: string;
  enrollment_no: string;
  status: 'present' | 'absent' | 'late' | 'on_leave' | null; // null = not marked yet
  existing_id?: string;
  approved: boolean; // leave approved for this day
}

interface BulkUploadResult {
  success: number;
  failed: number;
  errors: string[];
}

type Entry = Omit<TablesInsert<'attendance'>, 'teacher_id'>;

async function saveRegister(teacherId: string, values: Entry[]) {
  if (!values.length) return;
  const { error } = await api.from('attendance')
    .upsert(values.map((v) => ({ ...v, teacher_id: teacherId })), { onConflict: 'student_id,course_id,attendance_date' });
  if (error) throw error;
}

const STATUSES = [
  { value: 'present', label: 'Present', text: 'text-emerald-700 dark:text-emerald-400', thumb: 'bg-emerald-500/15' },
  { value: 'absent', label: 'Absent', text: 'text-red-700 dark:text-red-400', thumb: 'bg-red-500/15' },
  { value: 'late', label: 'Late', text: 'text-amber-700 dark:text-amber-400', thumb: 'bg-amber-500/15' },
  { value: 'on_leave', label: 'Leave', text: 'text-blue-700 dark:text-blue-400', thumb: 'bg-blue-500/15' },
] as const;

/** One tap per student. `delay` lets "Mark all" run down the class instead of jumping. */
const StatusChoice = ({ student, delay, onChange }: {
  student: StudentAttendance;
  delay: number;
  onChange: (status: StudentAttendance['status']) => void;
}) => {
  const box = useRef<HTMLDivElement>(null);
  useSlidingThumb(box, student.status, delay);
  const after = { transitionDelay: `${delay}s` };
  return (
    <div ref={box} role="radiogroup" aria-label={`Attendance for ${student.student_name}`} className="relative inline-flex rounded-md border bg-background p-0.5">
      <span
        data-thumb
        aria-hidden="true"
        style={after}
        className={`invisible absolute left-0 top-0 rounded opacity-0 transition-colors duration-300 ${STATUSES.find(s => s.value === student.status)?.thumb ?? ''}`}
      />
      {STATUSES.map(({ value, label, text }) => {
        const on = student.status === value;
        return (
          <label key={value} data-on={on ? '' : undefined} className="relative cursor-pointer">
            <input
              type="radio"
              className="peer sr-only"
              name={`status-${student.student_id}`}
              checked={on}
              onChange={() => onChange(value)}
            />
            <span style={after} className={`block rounded px-2.5 py-1.5 text-sm transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ring sm:px-3 sm:py-1 ${on ? text : 'text-muted-foreground hover:text-foreground'}`}>
              {label}
            </span>
          </label>
        );
      })}
    </div>
  );
};

export const AttendanceTab: React.FC<AttendanceTabProps> = ({ teacherId, courses }) => {
  const [selectedCourse, setSelectedCourse] = useState('');
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [attendance, setAttendance] = useState<StudentAttendance[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [wave, setWave] = useState(false);
  const [showUploadDialog, setShowUploadDialog] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadResult, setUploadResult] = useState<BulkUploadResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  useEffect(() => {
    if (selectedCourse && selectedDate) {
      loadAttendance();
    }
  }, [selectedCourse, selectedDate]);

  const loadAttendance = async () => {
    if (!selectedCourse || !selectedDate) return;
    setLoading(true);

    try {
      const dateString = format(selectedDate, 'yyyy-MM-dd');
      
      // Get enrolled students
      const { data: enrollments, error: enrollError } = await api
        .from('student_enrollments')
        .select(`
          student_id,
          students:student_id (
            student_id,
            student_name,
            student_enrollment_no
          )
        `)
        .eq('course_id', selectedCourse)
        .eq('is_active', true);

      if (enrollError) throw enrollError;

      // Get existing attendance for this date
      const { data: existingAttendance, error: attError } = await api
        .from('attendance')
        .select('*')
        .eq('course_id', selectedCourse)
        .eq('attendance_date', dateString);

      if (attError) throw attError;

      // Approved leave is filled in for students who are not marked yet. The teacher still saves it.
      const { students: away } = await portal<{ students: string[] }>(`on-leave/?course=${selectedCourse}&date=${dateString}`);
      const onLeave = new Set(away);

      const attendanceMap = new Map(existingAttendance?.map(a => [a.student_id, a]) || []);

      const studentAttendance: StudentAttendance[] = enrollments?.map(e => {
        const student = e.students as { student_name: string; student_enrollment_no: string } | null;
        const existing = attendanceMap.get(e.student_id ?? '');
        
        return {
          student_id: e.student_id || '',
          student_name: student?.student_name || 'Unknown',
          enrollment_no: student?.student_enrollment_no || 'N/A',
          status: (existing?.status as StudentAttendance['status']) ?? (onLeave.has(e.student_id ?? '') ? 'on_leave' : null),
          approved: onLeave.has(e.student_id ?? ''),
          existing_id: existing?.id,
        };
      }) || [];

      setAttendance(studentAttendance);
    } catch (error: unknown) {
      logger.error('Error loading attendance:', error);
      toast({
        title: 'Error',
        description: 'Failed to load attendance',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleStatusChange = (index: number, status: StudentAttendance['status']) => {
    const newAttendance = [...attendance];
    const entry = newAttendance[index];
    if (entry) {
      entry.status = status;
    }
    setAttendance(newAttendance);
  };

  const saveAttendance = async () => {
    if (!selectedCourse || !selectedDate) return;
    if (attendanceStats.unmarked > 0) {
      toast({
        title: 'Attendance incomplete',
        description: `Mark all ${attendanceStats.unmarked} remaining student(s) before saving`,
        variant: 'destructive',
      });
      return;
    }
    setSaving(true);

    try {
      const dateString = format(selectedDate, 'yyyy-MM-dd');
      
      await saveRegister(teacherId, attendance.map(att => ({
        student_id: att.student_id,
        course_id: selectedCourse,
        attendance_date: dateString,
        status: att.status ?? undefined,
      })));

      toast({ title: 'Success', description: 'Attendance saved successfully' });
      loadAttendance();
    } catch (error: unknown) {
      toast({
        title: 'Error',
        description: getErrorMessage(error) || 'Failed to save attendance',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  const markAllAs = (status: StudentAttendance['status']) => {
    setWave(true);
    setAttendance(attendance.map(a => ({ ...a, status: a.approved && status !== null ? 'on_leave' : status })));
  };

  const downloadTemplate = async () => {
    if (!selectedCourse) {
      toast({
        title: 'Select Course',
        description: 'Please select a course first to download the template',
        variant: 'destructive',
      });
      return;
    }

    try {
      // Get enrolled students for this course
      const { data: enrollments, error } = await api
        .from('student_enrollments')
        .select(`
          student_id,
          students:student_id (
            student_id,
            student_name,
            student_enrollment_no
          )
        `)
        .eq('course_id', selectedCourse)
        .eq('is_active', true);

      if (error) throw error;

      const courseName = courses.find(c => c.course_id === selectedCourse)?.course_code || 'Course';

      // Create workbook
      const workbook = await createWorkbook();
      const worksheet = workbook.addWorksheet('Attendance');

      // Add header row with styling
      worksheet.columns = [
        { header: 'Student ID', key: 'student_id', width: 40 },
        { header: 'Enrollment No', key: 'enrollment_no', width: 20 },
        { header: 'Student Name', key: 'student_name', width: 30 },
        { header: 'Status', key: 'status', width: 15 },
        { header: 'Remarks', key: 'remarks', width: 30 },
      ];

      // Style header row
      const headerRow = worksheet.getRow(1);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF4F46E5' },
      };
      headerRow.alignment = { vertical: 'middle', horizontal: 'center' };

      // Add data rows
      enrollments?.forEach(e => {
        const student = e.students as { student_name: string; student_enrollment_no: string } | null;
        worksheet.addRow({
          student_id: e.student_id || '',
          enrollment_no: student?.student_enrollment_no || 'N/A',
          student_name: student?.student_name || 'Unknown',
          status: '', // teacher must fill it in; blank rows are rejected on upload
          remarks: '',
        });
      });

      // Add data validation for status column
      const statusColumn = worksheet.getColumn('status');
      statusColumn.eachCell((cell, rowNumber) => {
        if (rowNumber > 1) {
          cell.dataValidation = {
            type: 'list',
            allowBlank: false,
            formulae: ['"present,absent,late,on_leave"'],
            showErrorMessage: true,
            errorTitle: 'Invalid Status',
            error: 'Please select: present, absent, late, or on_leave',
          };
        }
      });

      // Add instructions worksheet
      const instructionsSheet = workbook.addWorksheet('Instructions');
      instructionsSheet.columns = [{ header: 'Instructions', key: 'text', width: 80 }];
      
      const instructions = [
        'ATTENDANCE UPLOAD TEMPLATE INSTRUCTIONS',
        '',
        '1. Do NOT modify the Student ID column - it is used to identify students.',
        '2. Fill in the Status column with one of: present, absent, late, on_leave',
        '3. You can add optional remarks in the Remarks column.',
        '4. Save the file and upload it back to the system.',
        '',
        'Valid Status Values:',
        '  - present: Student attended the class',
        '  - absent: Student did not attend',
        '  - late: Student arrived late',
        '  - on_leave: Student is on approved leave',
        '',
        `Course: ${courseName}`,
        `Generated: ${format(new Date(), 'yyyy-MM-dd HH:mm:ss')}`,
      ];

      instructions.forEach((text, index) => {
        const row = instructionsSheet.addRow({ text });
        if (index === 0) {
          row.font = { bold: true, size: 14 };
        }
      });

      // Download the file
      await downloadWorkbook(workbook, `Attendance_Template_${courseName}_${format(new Date(), 'yyyy-MM-dd')}.xlsx`);

      toast({
        title: 'Template Downloaded',
        description: 'Fill in the attendance and upload it back',
      });
    } catch (error: unknown) {
      logger.error('Error downloading template:', error);
      toast({
        title: 'Error',
        description: 'Failed to download template',
        variant: 'destructive',
      });
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!selectedCourse || !selectedDate) {
      toast({
        title: 'Missing Selection',
        description: 'Please select a course and date first',
        variant: 'destructive',
      });
      return;
    }

    setUploading(true);
    setUploadResult(null);

    try {
      const data = await readExcelFile(file);
      
      if (data.length === 0) {
        throw new Error('No data found in the file');
      }

      const result: BulkUploadResult = {
        success: 0,
        failed: 0,
        errors: [],
      };

      const validStatuses = ['present', 'absent', 'late', 'on_leave'];

      // Only students enrolled in this course; any other ID would record (and notify) attendance for the wrong class.
      // Read fresh: the on-screen list can still be the previous course's while it reloads.
      const { data: enrollments, error: enrollError } = await api
        .from('student_enrollments')
        .select('student_id')
        .eq('course_id', selectedCourse)
        .eq('is_active', true);
      if (enrollError) throw enrollError;
      const enrolledIds = new Set((enrollments ?? []).map(e => e.student_id));

      const changes: Entry[] = [];
      for (const row of data) {
        const studentId = row['Student ID']?.toString().trim();
        const status = row['Status']?.toString().trim().toLowerCase();
        const remarks = row['Remarks']?.toString().trim() || null;

        if (!studentId) {
          result.failed++;
          result.errors.push('Row missing Student ID');
          continue;
        }

        if (!enrolledIds.has(studentId)) {
          result.failed++;
          result.errors.push(`${row['Student Name'] ?? studentId}: not enrolled in this course`);
          continue;
        }

        if (!status || !validStatuses.includes(status)) {
          result.failed++;
          result.errors.push(`${row['Student Name'] ?? studentId}: status is blank or invalid ("${status ?? ''}")`);
          continue;
        }

        changes.push({ student_id: studentId, course_id: selectedCourse,
          attendance_date: format(selectedDate, 'yyyy-MM-dd'), status, remarks });
      }
      if (changes.length) {
        await saveRegister(teacherId, changes);
        result.success = changes.length;
      }

      setUploadResult(result);

      if (result.success > 0) {
        toast({
          title: 'Upload Complete',
          description: `${result.success} records saved, ${result.failed} failed`,
        });
        loadAttendance();
      }
    } catch (error: unknown) {
      logger.error('Error uploading file:', error);
      toast({
        title: 'Upload Failed',
        description: getErrorMessage(error) || 'Failed to process the file',
        variant: 'destructive',
      });
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const attendanceStats = {
    present: attendance.filter(a => a.status === 'present').length,
    absent: attendance.filter(a => a.status === 'absent').length,
    late: attendance.filter(a => a.status === 'late').length,
    on_leave: attendance.filter(a => a.status === 'on_leave').length,
    unmarked: attendance.filter(a => a.status === null).length,
  };

  const saveButton = (
    <Button size="sm" onClick={saveAttendance} disabled={saving || attendanceStats.unmarked > 0}>
      {saving ? 'Saving…' : attendanceStats.unmarked > 0 ? `${attendanceStats.unmarked} left to mark` : 'Save attendance'}
    </Button>
  );

  return (
    <div className="space-y-6">
      {/* Bulk Upload Dialog */}
      <Dialog open={showUploadDialog} onOpenChange={setShowUploadDialog}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileSpreadsheet className="h-5 w-5" />
              Bulk Attendance Upload
            </DialogTitle>
            <DialogDescription>
              Upload an Excel file with attendance data for {format(selectedDate, 'MMMM dd, yyyy')}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <Alert>
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                <strong>Steps:</strong>
                <ol className="list-decimal ml-4 mt-2 space-y-1">
                  <li>Download the template using "Download Template" button</li>
                  <li>Fill in the Status column (present/absent/late/on_leave)</li>
                  <li>Save the file and upload it here</li>
                </ol>
              </AlertDescription>
            </Alert>

            <div className="space-y-2">
              <Label>Select Excel File</Label>
              <Input
                ref={fileInputRef}
                type="file"
                accept=".xlsx"
                onChange={handleFileUpload}
                disabled={uploading}
              />
            </div>

            {uploading && (
              <div className="flex items-center justify-center py-4">
                <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary mr-2"></div>
                <span>Processing...</span>
              </div>
            )}

            {uploadResult && (
              <div className="space-y-2">
                <div className="flex gap-4">
                  <Status tone="good">
                    {uploadResult.success} Successful
                  </Status>
                  {uploadResult.failed > 0 && (
                    <Status tone="bad">
                      {uploadResult.failed} Failed
                    </Status>
                  )}
                </div>
                {uploadResult.errors.length > 0 && (
                  <div className="max-h-32 overflow-y-auto text-sm text-destructive bg-destructive/10 p-2 rounded">
                    {uploadResult.errors.slice(0, 5).map((err, i) => (
                      <div key={i}>{err}</div>
                    ))}
                    {uploadResult.errors.length > 5 && (
                      <div>...and {uploadResult.errors.length - 5} more errors</div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setShowUploadDialog(false)}>
                Close
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Attendance Management */}
      <Card className="linear-surface overflow-hidden">
        <CardHeader className="linear-toolbar flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base font-semibold">
                Attendance Management
              </CardTitle>
            </div>
            <div className="linear-pill">
              <span className="font-medium text-foreground">{attendance.length}</span>
              <span>students</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 items-center justify-between">
            {/* Context Toolbar */}
            <div className="flex flex-wrap items-center gap-2">
              <Select value={selectedCourse} onValueChange={setSelectedCourse}>
                <SelectTrigger className="h-9 w-[240px] text-sm">
                  <SelectValue placeholder="Select Course" />
                </SelectTrigger>
                <SelectContent>
                  {courses.length === 0 ? (
                    <SelectItem value="no-courses" disabled>
                      No courses assigned
                    </SelectItem>
                  ) : (
                    courses.map((course) => (
                      <SelectItem key={course.course_id} value={course.course_id}>
                        {course.course_code} - {course.course_name}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
              
              <DatePicker
                date={selectedDate}
                onDateChange={(date) => date && setSelectedDate(date)}
                placeholder="Select date"
                className="h-9 w-[190px] text-sm"
              />

              {selectedCourse && selectedDate && (
                <>
                  <Button onClick={() => markAllAs('present')} variant="outline" size="sm">
                    Mark All Present
                  </Button>
                  <Button onClick={() => markAllAs('absent')} variant="outline" size="sm">
                    Mark All Absent
                  </Button>
                </>
              )}
            </div>
            
            {/* Secondary Actions */}
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={downloadTemplate} disabled={!selectedCourse} size="sm">
                <Download className="h-4 w-4 mr-2" />
                Template
              </Button>
              <Button variant="outline" onClick={() => setShowUploadDialog(true)} disabled={!selectedCourse || !selectedDate} size="sm">
                <Upload className="h-4 w-4 mr-2" />
                Upload
              </Button>
            </div>
          </div>
          
          {/* Inline Stats */}
          {selectedCourse && attendance.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-green-600"><Count value={attendanceStats.present} /></span>
                <span className="text-muted-foreground">Present</span>
              </div>
              <span className="text-muted-foreground/40">·</span>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-red-600"><Count value={attendanceStats.absent} /></span>
                <span className="text-muted-foreground">Absent</span>
              </div>
              <span className="text-muted-foreground/40">·</span>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-amber-600"><Count value={attendanceStats.late} /></span>
                <span className="text-muted-foreground">Late</span>
              </div>
              <span className="text-muted-foreground/40">·</span>
              <div className="flex items-center gap-2">
                <span className="font-semibold"><Count value={attendanceStats.on_leave} /></span>
                <span className="text-muted-foreground">On Leave</span>
              </div>
              {attendanceStats.unmarked > 0 && (
                <>
                  <span className="text-muted-foreground/40">·</span>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{attendanceStats.unmarked}</span>
                    <span className="text-muted-foreground">Unmarked</span>
                  </div>
                </>
              )}
              <div className="ml-auto">{saveButton}</div>
            </div>
          )}
        </CardHeader>
        <CardContent className="p-0">
          {!selectedCourse || !selectedDate ? (
            <div className="py-14 text-center">
              <div className="text-sm font-medium">Select a course and date to start marking attendance</div>
              <div className="mt-1 text-sm text-muted-foreground">
                Choose your course and the date to view and manage student attendance.
              </div>
            </div>
          ) : loading ? (
            <div className="py-14 text-center">
              <div className="text-sm font-medium">Loading students...</div>
            </div>
          ) : attendance.length === 0 ? (
            <div className="py-14 text-center">
              <div className="text-sm font-medium">No enrolled students found</div>
              <div className="mt-1 text-sm text-muted-foreground">
                Students will appear here when they enroll in this course.
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="linear-table">
                <thead>
                  <tr>
                    <th className="linear-th">Student</th>
                    <th className="linear-th hidden md:table-cell">Roll No</th>
                    <th className="linear-th">Attendance</th>
                  </tr>
                </thead>
                <tbody>
                  {attendance.map((student, index) => (
                    <tr key={student.student_id} className="linear-tr">
                      <td className="linear-td">
                        <div className="font-medium">{student.student_name}</div>
                        <div className="text-sm text-muted-foreground line-clamp-1 mt-1">
                          {student.enrollment_no}
                        </div>
                        {student.approved && <Status tone="info" className="mt-1">Approved leave</Status>}
                      </td>
                      <td className="linear-td hidden md:table-cell text-sm text-muted-foreground">
                        {student.enrollment_no}
                      </td>
                      <td className="linear-td">
                        <StatusChoice
                          student={student}
                          delay={wave ? Math.min(index * 0.025, 0.4) : 0}
                          onChange={(status) => { setWave(false); handleStatusChange(index, status); }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="flex justify-end border-t p-4">{saveButton}</div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};