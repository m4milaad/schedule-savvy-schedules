import { HoldActivation } from '@/components/HoldActivation';
import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Status } from '@/components/ui/status';
import { Panel } from '@/components/shared/ListTable';
import { DatePicker } from '@/components/ui/date-picker';
import { api } from '@/integrations/django/client';
import { askConfirm } from '@/components/ui/confirm';
import { useToast } from '@/hooks/use-toast';
import { Plus, Trash2, Edit, Eye } from 'lucide-react';
import { format } from 'date-fns';
import { TabLoader } from '@/components/ui/loading-screen';
import logger from '@/lib/logger';
import { getErrorMessage } from '@/lib/utils';
import type { TeacherCourse } from '@/types/database';
import type { Tables } from '@/integrations/django/types';


interface NoticesTabProps {
  teacherId: string;
  courses: TeacherCourse[];
  deptId?: string;
  /** Written by an HOD or administrator, who may also write to teachers. */
  office?: boolean;
  /** Given to a super admin, who may write to one department or to all. */
  departments?: { dept_id: string; dept_name: string }[];
}

const AUDIENCES: Record<string, string> = {
  everyone: 'Students and teachers',
  all_students: 'All students',
  specific_class: 'Some semesters',
  subject_students: 'Students of a course',
  teachers: 'All teachers',
};
const ALL = 'all';

type Notice = Tables<'notices'>;

export const NoticesTab: React.FC<NoticesTabProps> = ({ teacherId, courses, deptId, office = false, departments }) => {
  const [notices, setNotices] = useState<Notice[]>([]);
  const [received, setReceived] = useState<Notice[]>([]);
  const [targetDept, setTargetDept] = useState(ALL);
  const audiences = Object.keys(AUDIENCES).filter(a => office ? a !== 'subject_students' : a !== 'everyone' && a !== 'teachers');
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingNotice, setEditingNotice] = useState<Notice | null>(null);
  const { toast } = useToast();

  // Form state
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [priority, setPriority] = useState('normal');
  const [targetAudience, setTargetAudience] = useState('all_students');
  const [targetCourseId, setTargetCourseId] = useState('');
  const [targetSemesters, setTargetSemesters] = useState<number[]>([]);
  const [expiryDate, setExpiryDate] = useState<Date | undefined>(undefined);

  useEffect(() => {
    loadNotices();
  }, [teacherId]);

  const loadNotices = async () => {
    try {
      const { data, error } = await api
        .from('notices')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      setNotices(data.filter(n => n.teacher_id === teacherId));
      setReceived(office ? [] : data.filter(n => n.teacher_id !== teacherId));
    } catch (error: unknown) {
      logger.error(error);
      logger.error('Error loading notices:', error);
      toast({
        title: 'Error',
        description: 'Failed to load notices',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  const resetForm = () => {
    setTitle('');
    setContent('');
    setPriority('normal');
    setTargetAudience('all_students');
    setTargetDept(ALL);
    setTargetCourseId('');
    setTargetSemesters([]);
    setExpiryDate(undefined);
    setEditingNotice(null);
    setShowForm(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!title.trim() || !content.trim()) {
      toast({
        title: 'Error',
        description: 'Title and content are required',
        variant: 'destructive',
      });
      return;
    }

    try {
      const semestersToSave = targetAudience === 'specific_class' && targetSemesters.length > 0
        ? targetSemesters
        : [null];

      for (const sem of semestersToSave) {
        const noticeData = {
          teacher_id: teacherId,
          title: title.trim(),
          content: content.trim(),
          priority,
          target_audience: targetAudience,
          target_course_id: targetAudience === 'subject_students' ? targetCourseId : null,
          target_dept_id: targetAudience === 'subject_students' ? null : departments ? (targetDept === ALL ? null : targetDept) : deptId,
          target_semester: sem,
          expiry_date: expiryDate ? format(expiryDate, 'yyyy-MM-dd') : null,
        };

        if (editingNotice && semestersToSave.length === 1) {
          const { error } = await api
            .from('notices')
            .update(noticeData)
            .eq('id', editingNotice.id);
          if (error) throw error;
        } else {
          const { error } = await api
            .from('notices')
            .insert(noticeData);
          if (error) throw error;
        }
      }

      toast({
        title: 'Success',
        description: editingNotice ? 'Notice updated successfully' : `Notice${semestersToSave.length > 1 ? 's' : ''} created successfully`,
      });
      resetForm();
      loadNotices();
    } catch (error: unknown) {
      logger.error(error);
      toast({
        title: 'Error',
        description: getErrorMessage(error) || 'Failed to save notice',
        variant: 'destructive',
      });
    }
  };

  const handleEdit = (notice: Notice) => {
    setEditingNotice(notice);
    setTitle(notice.title);
    setContent(notice.content);
    setPriority(notice.priority);
    setTargetAudience(notice.target_audience);
    setTargetDept(notice.target_dept_id || ALL);
    setTargetCourseId(notice.target_course_id || '');
    setTargetSemesters(notice.target_semester ? [notice.target_semester] : []);
    setExpiryDate(notice.expiry_date ? new Date(notice.expiry_date) : undefined);
    setShowForm(true);
  };

  const handleDelete = async (noticeId: string) => {
    if (!await askConfirm({ title: 'Delete this notice?', description: 'Nobody will see it any more. This cannot be undone.', action: 'Delete notice' })) return;

    try {
      const { error } = await api
        .from('notices')
        .delete()
        .eq('id', noticeId);

      if (error) throw error;
      toast({ title: 'Success', description: 'Notice deleted successfully' });
      loadNotices();
    } catch (error: unknown) {
      logger.error(error);
      toast({
        title: 'Error',
        description: getErrorMessage(error) || 'Failed to delete notice',
        variant: 'destructive',
      });
    }
  };

  const toggleActive = async (notice: Notice) => {
    try {
      const { error } = await api
        .from('notices')
        .update({ is_active: !notice.is_active })
        .eq('id', notice.id);

      if (error) throw error;
      loadNotices();
    } catch (error: unknown) {
      logger.error(error);
      toast({
        title: 'Error',
        description: 'Failed to update notice status',
        variant: 'destructive',
      });
    }
  };

  const getPriorityTone = (priority: string) => {
    switch (priority) {
      case 'urgent': return 'bad';
      case 'important': return 'wait';
      default: return 'none';
    }
  };

  if (loading) {
    return <TabLoader message="Loading notices..." />;
  }

  return (
    <div className="space-y-4">
      {showForm && (
        <Card className="linear-surface overflow-hidden">
          <CardHeader className="linear-toolbar flex flex-col gap-3">
            <div>
              <div className="linear-kicker">Form</div>
              <CardTitle className="text-base font-semibold">{editingNotice ? 'Edit Notice' : 'Create New Notice'}</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="title">Notice Title *</Label>
                  <Input
                    id="title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Enter notice title"
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="priority">Priority</Label>
                  <Select value={priority} onValueChange={setPriority}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="normal">Normal</SelectItem>
                      <SelectItem value="important">Important</SelectItem>
                      <SelectItem value="urgent">Urgent</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="audience">Target Audience</Label>
                  <Select value={targetAudience} onValueChange={setTargetAudience}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {audiences.map(a => <SelectItem key={a} value={a}>{AUDIENCES[a]}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                {departments && (
                  <div className="space-y-2">
                    <Label htmlFor="notice-dept">Department</Label>
                    <Select value={targetDept} onValueChange={setTargetDept}>
                      <SelectTrigger id="notice-dept"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={ALL}>All departments</SelectItem>
                        {departments.map(d => <SelectItem key={d.dept_id} value={d.dept_id}>{d.dept_name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {targetAudience === 'specific_class' && (
                  <div className="space-y-2">
                    <Label>Semesters</Label>
                    <div className="flex flex-wrap gap-2 p-3 border border-border/50 rounded-md bg-white/60 dark:bg-black/40 min-h-[42px]">
                      {[1, 2, 3, 4, 5, 6, 7, 8].map((sem) => {
                        const selected = targetSemesters.includes(sem);
                        return (
                          <button
                            key={sem}
                            type="button"
                            onClick={() =>
                              setTargetSemesters(prev =>
                                selected ? prev.filter(s => s !== sem) : [...prev, sem]
                              )
                            }
                            className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors ${
                              selected
                                ? 'bg-primary text-primary-foreground border-primary'
                                : 'border-border/50 text-muted-foreground hover:border-primary/50 hover:text-foreground'
                            }`}
                          >
                            Sem {sem}
                          </button>
                        );
                      })}
                    </div>
                    {targetSemesters.length === 0 && (
                      <p className="text-xs text-muted-foreground">Select one or more semesters — all students in those semesters will see this notice.</p>
                    )}
                    {targetSemesters.length > 0 && (
                      <p className="text-xs text-muted-foreground">Selected: Semester {targetSemesters.sort((a,b)=>a-b).join(', ')}</p>
                    )}
                  </div>
                )}
                {targetAudience === 'subject_students' && (
                  <div className="space-y-2">
                    <Label htmlFor="course">Select Course</Label>
                    <Select value={targetCourseId} onValueChange={setTargetCourseId}>
                      <SelectTrigger className="bg-background">
                        <SelectValue placeholder="Select course" />
                      </SelectTrigger>
                      <SelectContent className="z-[100] bg-background border shadow-lg">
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
                  </div>
                )}
                <div className="space-y-2">
                  <Label htmlFor="expiry">Expiry Date</Label>
                  <DatePicker
                    date={expiryDate}
                    onDateChange={setExpiryDate}
                    placeholder="Select expiry date (optional)"
                    disablePastDates
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="content">Notice Content *</Label>
                <Textarea
                  id="content"
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Enter notice content"
                  rows={5}
                  required
                />
              </div>

              <div className="flex gap-2">
                <Button type="submit">
                  {editingNotice ? 'Update Notice' : 'Publish Notice'}
                </Button>
                <Button type="button" variant="outline" onClick={resetForm}>
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {received.length > 0 && (
        <Panel title="For you" note="From your department and the administration">
          <ul className="divide-y">
            {received.map(n => (
              <li key={n.id} className="px-5 py-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-medium">{n.title}</h3>
                  <span className="text-xs text-muted-foreground">{n.created_at && format(new Date(n.created_at), 'd MMM yyyy')}</span>
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted-foreground">{n.content}</p>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {/* Published Notices */}
      <Card className="linear-surface overflow-hidden">
        <CardHeader className="linear-toolbar flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="linear-kicker">Communication</div>
              <CardTitle className="text-base font-semibold">
                Published Notices
              </CardTitle>
            </div>
            <div className="linear-pill">
              <span className="font-medium text-foreground">{notices.length}</span>
              <span>total</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setShowForm(!showForm)} size="sm">
              <Plus className="w-4 h-4 mr-2" />
              {showForm ? 'Cancel' : 'Create Notice'}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {notices.length === 0 ? (
            <div className="py-14 text-center">
              <div className="text-sm font-medium">No notices created yet</div>
              <div className="mt-1 text-sm text-muted-foreground">
                {office ? 'Write to your students, your teachers, or both.' : 'Create your first notice to communicate with students.'}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="linear-table">
                <thead>
                  <tr>
                    <th className="linear-th">Notice</th>
                    <th className="linear-th hidden md:table-cell">Priority</th>
                    <th className="linear-th hidden lg:table-cell">Target</th>
                    <th className="linear-th hidden lg:table-cell">Views</th>

                    <th className="linear-th text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {notices.map((notice) => (
                    <tr key={notice.id} className={`linear-tr ${!notice.is_active ? 'opacity-60' : ''}`}>
                      <td className="linear-td">
                        <div className="font-medium">{notice.title}</div>
                        <div className="text-sm text-muted-foreground line-clamp-1 mt-1">
                          {notice.content}
                        </div>
                      </td>
                      <td className="linear-td hidden md:table-cell">
                        <Status tone={getPriorityTone(notice.priority)} className="capitalize">
                          {notice.priority}
                        </Status>
                      </td>
                      <td className="linear-td hidden lg:table-cell text-sm text-muted-foreground">
                        {AUDIENCES[notice.target_audience] ?? notice.target_audience}
                      </td>
                      <td className="linear-td hidden lg:table-cell text-sm text-muted-foreground">
                        <div className="flex items-center gap-1">
                          <Eye className="h-3 w-3" /> {notice.views_count}
                        </div>
                      </td>
                      <td className="linear-td">
                        <div className="flex justify-end gap-2">
                          <HoldActivation active={!!notice.is_active} toggle={()=>toggleActive(notice)}/>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleEdit(notice)}
                          >
                            <Edit className="w-4 h-4" />
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="text-red-600 hover:text-red-700"
                            onClick={() => handleDelete(notice.id)}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
