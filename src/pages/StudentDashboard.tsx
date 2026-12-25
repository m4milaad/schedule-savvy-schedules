import { useState, useEffect, useRef, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Award,
  Bell,
  BookOpen,
  Building,
  Calendar,
  CalendarDays,
  FileText,
  FolderOpen,
  GraduationCap,
  Keyboard,
  Library,
  MapPin,
  TrendingUp,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { useToast } from '@/hooks/use-toast';
import { ExtendedCourse } from '@/types/database';
import { ProfileCompletionBanner } from '@/components/ProfileCompletionBanner';
import { StudentProfileTab } from '@/components/student/StudentProfileTab';
import { useSearchShortcut } from '@/hooks/useSearchShortcut';
import { useRealtimeNotifications } from '@/hooks/useRealtimeNotifications';
import { StudentMarksTab } from '@/components/student/StudentMarksTab';
import { StudentEseResultTab } from '@/components/student/StudentEseResultTab';
import { StudentAssignmentsTab } from '@/components/student/StudentAssignmentsTab';
import { StudentNoticesTab } from '@/components/student/StudentNoticesTab';
import { StudentCoursesTab } from '@/components/student/StudentCoursesTab';
import { StudentPerformanceTab } from '@/components/student/StudentPerformanceTab';
import { StudentResourcesTab } from '@/components/student/StudentResourcesTab';
import { StudentLibraryTab } from '@/components/student/StudentLibraryTab';
import { StudentLeaveTab } from '@/components/student/StudentLeaveTab';
import { KeyboardShortcutsHelp } from '@/components/KeyboardShortcutsHelp';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcut';
import { AdminSidebar, type NavGroup } from '@/components/admin/layout/AdminSidebar';
import { AdminTopbar } from '@/components/admin/layout/AdminTopbar';
import { AdminShellSkeleton, useAdminTheme } from '@/components/admin/AdminPanel';
import { customBackground } from '@/lib/adminBackground';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { PageTransition } from "@/components/layout/PageTransition";
import { AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import { useNavigate } from 'react-router-dom';
import logger from '@/lib/logger';


const TAB_VALUES = ['notices', 'courses', 'exams', 'marks', 'ese-result', 'performance', 'resources', 'assignments', 'library', 'leave'] as const;
// Profile is opened from the sidebar, topbar and E, not by number.
type TabValue = typeof TAB_VALUES[number] | 'profile';

const KEYBOARD_SHORTCUTS = [
  {
    title: 'Navigation',
    shortcuts: [
      { keys: ['1'], description: 'Go to Notices' },
      { keys: ['2'], description: 'Go to Courses' },
      { keys: ['3'], description: 'Go to Exams' },
      { keys: ['4'], description: 'Go to Marks' },
      { keys: ['5'], description: 'Go to ESE Results' },
      { keys: ['6'], description: 'Go to Performance' },
      { keys: ['7'], description: 'Go to Resources' },
      { keys: ['8'], description: 'Go to Assignments' },
      { keys: ['9'], description: 'Go to Library' },
      { keys: ['0'], description: 'Go to Leave' },
      { keys: ['←'], description: 'Previous tab' },
      { keys: ['→'], description: 'Next tab' },
    ],
  },
  {
    title: 'Actions',
    shortcuts: [
      { keys: ['/'], description: 'Focus search' },
      { keys: ['E'], description: 'Edit profile' },
      { keys: ['?'], description: 'Show keyboard shortcuts' },
      { keys: ['Esc'], description: 'Close dialogs' },
    ],
  },
];

interface Course extends ExtendedCourse {
  dept_name?: string;
}

interface Department {
  dept_id: string;
  dept_name: string;
}

interface StudentEnrollment {
  id: string;
  student_id: string;
  course_id: string;
  enrollment_date: string;
  is_active: boolean;
  course: Course;
}

interface ExamSchedule {
  exam_date: string;
  course_code: string;
  course_name: string;
  course_id: string;
  venue_name: string;
  session_name: string;
  seat_label?: string | null;
  row_number?: number;
  column_number?: number;
}

const STUDENT_NAV: NavGroup[] = [
  {
    items: [
      { id: "notices", label: "Notices", icon: Bell },
      { id: "courses", label: "My courses", icon: BookOpen },
      { id: "exams", label: "Exams", icon: Calendar },
    ],
  },
  {
    label: "Results",
    items: [
      { id: "marks", label: "Marks", icon: GraduationCap },
      { id: "ese-result", label: "ESE result", icon: Award },
      { id: "performance", label: "Performance", icon: TrendingUp },
    ],
  },
  {
    label: "Study",
    items: [
      { id: "resources", label: "Resources", icon: FolderOpen },
      { id: "assignments", label: "Assignments", icon: FileText },
      { id: "library", label: "Library", icon: Library },
      { id: "leave", label: "Leave", icon: CalendarDays },
    ],
  },
];

const StudentDashboard = () => {
  const { user, profile, signOut, updateProfile } = useAuth();
  const navigate = useNavigate();
  const [_enrollments, setEnrollments] = useState<StudentEnrollment[]>([]);
  const [_availableCourses, setAvailableCourses] = useState<Course[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [examSchedule, setExamSchedule] = useState<ExamSchedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCompletionBanner, setShowCompletionBanner] = useState(true);
  const [studentData, setStudentData] = useState<Pick<Tables<'students'>, 'student_enrollment_no' | 'abc_id' | 'student_address' | 'contact_no'> | null>(null);
  const [activeTab, setActiveTab] = useState<TabValue>('notices');
  useEffect(() => {
    const destinations: Record<string, TabValue> = {
      enrollment: "courses", marks: "marks", attendance: "courses", seat: "exams", result: "ese-result",
      library: "library", leave: "leave", Assignment: "assignments", Resource: "resources", Notice: "notices",
    };
    const open = (event: Event) => {
      const tab = destinations[(event as CustomEvent<string>).detail];
      if (tab && TAB_VALUES.includes(tab as typeof TAB_VALUES[number])) setActiveTab(tab);
    };
    window.addEventListener("acadex:open-update", open);
    return () => window.removeEventListener("acadex:open-update", open);
  }, []);
  const [showShortcutsHelp, setShowShortcutsHelp] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const { toast } = useToast();
  const isMobile = useIsMobile();
  useAdminTheme(customBackground((profile as Record<string, unknown> | null)?.theme_color));
  
  // Ref for search input
  const searchInputRef = useRef<HTMLInputElement>(null);
  
  // Enable "/" keyboard shortcut to focus search
  useSearchShortcut(searchInputRef);

  // Toast new notifications (exams, seats, leave, assignments, attendance)
  useRealtimeNotifications({ userId: user?.id });
  const [requestedGrade, setRequestedGrade] = useState<{id:string}>();
  useEffect(() => {
    const review=(event:Event)=>{
      setActiveTab("assignments");
      setRequestedGrade({id:(event as CustomEvent<string>).detail});
    };
    window.addEventListener("acadex:feedback",review);
    return ()=>window.removeEventListener("acadex:feedback",review);
  },[]);

  // Keyboard shortcuts
  const navigateToTab = useCallback((index: number) => {
    if (index >= 0 && index < TAB_VALUES.length) {
      setActiveTab(TAB_VALUES[index] as TabValue);
    }
  }, []);

  const navigatePrevTab = useCallback(() => {
    const currentIndex = TAB_VALUES.indexOf(activeTab as typeof TAB_VALUES[number]);
    const newIndex = currentIndex > 0 ? currentIndex - 1 : TAB_VALUES.length - 1;
    setActiveTab(TAB_VALUES[newIndex] as TabValue);
  }, [activeTab]);

  const navigateNextTab = useCallback(() => {
    const currentIndex = TAB_VALUES.indexOf(activeTab as typeof TAB_VALUES[number]);
    const newIndex = currentIndex < TAB_VALUES.length - 1 ? currentIndex + 1 : 0;
    setActiveTab(TAB_VALUES[newIndex] as TabValue);
  }, [activeTab]);

  useKeyboardShortcuts([
    { shortcut: { key: '1' }, callback: () => navigateToTab(0) },
    { shortcut: { key: '2' }, callback: () => navigateToTab(1) },
    { shortcut: { key: '3' }, callback: () => navigateToTab(2) },
    { shortcut: { key: '4' }, callback: () => navigateToTab(3) },
    { shortcut: { key: '5' }, callback: () => navigateToTab(4) },
    { shortcut: { key: '6' }, callback: () => navigateToTab(5) },
    { shortcut: { key: '7' }, callback: () => navigateToTab(6) },
    { shortcut: { key: '8' }, callback: () => navigateToTab(7) },
    { shortcut: { key: '9' }, callback: () => navigateToTab(8) },
    { shortcut: { key: '0' }, callback: () => navigateToTab(9) },
    { shortcut: { key: 'ArrowLeft' }, callback: navigatePrevTab },
    { shortcut: { key: 'ArrowRight' }, callback: navigateNextTab },
    { shortcut: { key: 'e' }, callback: () => setActiveTab('profile') },
    { shortcut: { key: '?' }, callback: () => setShowShortcutsHelp(prev => !prev) },
    { shortcut: { key: 'Escape' }, callback: () => {
      setShowShortcutsHelp(false);
    }},
  ]);

  useEffect(() => {
    if (profile) {
      const refreshCourses = () => void Promise.all([loadEnrollments(), loadAvailableCourses(), loadExamSchedule()]);
      loadStudentData();
      window.addEventListener("acadex:enrollment", refreshCourses);
      return () => window.removeEventListener("acadex:enrollment", refreshCourses);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile]);

  const getMissingFields = () => {
    if (!profile) return [];
    
    const missing = [];
    if (!studentData?.student_address) missing.push('Address');
    if (!studentData?.contact_no) missing.push('Contact Number');
    if (!studentData?.abc_id) missing.push('ABC ID');
    if (!studentData?.student_enrollment_no || studentData?.student_enrollment_no?.startsWith('PENDING-')) missing.push('Enrollment Number');
    if (!profile.dept_id) missing.push('Department');
    if (!profile.semester) missing.push('Semester');
    
    return missing;
  };

  const isProfileComplete = () => {
    return getMissingFields().length === 0;
  };

  const loadStudentData = async () => {
    if (!profile) return;
    
    setLoading(true);
    try {
      const { data: student, error: studentError } = await supabase
        .from('students')
        .select('student_enrollment_no, abc_id, student_address, contact_no')
        .eq('student_id', profile.id)
        .maybeSingle();

      if (studentError) {
        logger.error('Error loading student record:', studentError);
      } else {
        setStudentData(student);
      }

      await Promise.all([
        loadDepartments(),
        loadEnrollments(),
        loadAvailableCourses(),
        loadExamSchedule()
      ]);
    } catch (error) {
      logger.error('Error loading student data:', error);
      toast({
        title: "Error",
        description: "Failed to load student data",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const loadDepartments = async () => {
    const { data, error } = await supabase
      .from('departments')
      .select('dept_id, dept_name')
      .order('dept_name');

    if (error) {
      logger.error('Error loading departments:', error);
      return;
    }

    setDepartments(data || []);
  };

  const loadEnrollments = async () => {
    if (!profile) return;

    const { data, error } = await supabase
      .from('student_enrollments')
      .select(`
        *,
        courses!inner (
          course_id,
          course_code,
          course_name,
          course_credits,
          semester,
          program_type,
          gap_days,
          course_type,
          dept_id,
          created_at,
          updated_at,
          departments (
            dept_name
          )
        )
      `)
      .eq('student_id', profile.id)
      .eq('is_active', true);

    if (error) {
      logger.error('Error loading enrollments:', error);
      return;
    }

    const transformedEnrollments = (data || []).map((enrollment) => ({
      ...enrollment,
      course: {
        ...enrollment.courses,
        dept_name: enrollment.courses?.departments?.dept_name
      }
    }));

    setEnrollments(transformedEnrollments as StudentEnrollment[]);
  };

  const loadAvailableCourses = async () => {
    const { data, error } = await supabase
      .from('courses')
      .select(`
        course_id,
        course_code,
        course_name,
        course_credits,
        semester,
        program_type,
        gap_days,
        course_type,
        dept_id,
        created_at,
        updated_at,
        departments (
          dept_name
        )
      `)
      .order('course_name');

    if (error) {
      logger.error('Error loading courses:', error);
      return;
    }

    const transformedCourses = (data || []).map((course) => ({
      ...course,
      dept_name: course.departments?.dept_name
    }));

    setAvailableCourses(transformedCourses as Course[]);
  };

  const loadExamSchedule = async () => {
    if (!profile) return;

    const { data: studentCourses, error: enrollmentError } = await supabase
      .from('student_enrollments')
      .select('course_id')
      .eq('student_id', profile.id)
      .eq('is_active', true);

    if (enrollmentError) {
      logger.error('Error loading student courses:', enrollmentError);
      return;
    }

    if (!studentCourses || studentCourses.length === 0) {
      setExamSchedule([]);
      return;
    }

    const courseIds = studentCourses.map(sc => sc.course_id).filter((id): id is string => !!id);

    const { data, error } = await supabase
      .from('datesheets')
      .select(`
        exam_date,
        course_id,
        courses (
          course_id,
          course_code,
          course_name
        ),
        venues (
          venue_name
        ),
        sessions (
          session_name
        )
      `)
      .in('course_id', courseIds)
      .order('exam_date');

    if (error) {
      logger.error('Error loading exam schedule:', error);
      return;
    }

    const { data: seatData } = await supabase
      .from('seat_assignments')
      .select('exam_date, course_id, seat_label, row_number, column_number')
      .eq('student_id', profile.id);

    const seatMap = new Map<string, { seat_label: string | null; row_number: number; column_number: number }>();
    (seatData || []).forEach((seat) => {
      const key = `${seat.exam_date}-${seat.course_id}`;
      seatMap.set(key, {
        seat_label: seat.seat_label,
        row_number: seat.row_number,
        column_number: seat.column_number
      });
    });

    const transformedSchedule = (data || []).map((item) => {
      const courses = item.courses;
      const courseId = item.course_id || courses?.course_id;
      const seatKey = `${item.exam_date}-${courseId}`;
      const seatInfo = seatMap.get(seatKey);
      
      return {
        exam_date: item.exam_date,
        course_id: courseId,
        course_code: courses?.course_code || '',
        course_name: courses?.course_name || '',
        venue_name: item.venues?.venue_name || 'TBD',
        session_name: item.sessions?.session_name || 'Current Session',
        seat_label: seatInfo?.seat_label,
        row_number: seatInfo?.row_number,
        column_number: seatInfo?.column_number
      };
    });

    setExamSchedule(transformedSchedule);
  };



  const handleSignOut = async () => {
    await signOut();
    navigate('/');
  };

  if (loading) {
    return <AdminShellSkeleton />;
  }

  const getTabTitle = () => {
    const titles: { [key: string]: string } = {
      notices: "Notices",
      courses: "My Courses",
      exams: "Exam Schedule",
      marks: "My Marks",
      "ese-result": "ESE Results",
      performance: "Performance",
      resources: "Resources",
      assignments: "Assignments",
      library: "Library",
      leave: "Leave Applications",
    };
    return activeTab === "profile" ? "Profile" : titles[activeTab] || "Dashboard";
  };

  const getTabDescription = () => {
    const descs: { [key: string]: string } = {
      notices: "Stay updated with important announcements",
      courses: "View and manage your course enrollments",
      exams: "Check your exam schedule and seating",
      marks: "View your marks and grades",
      "ese-result": "View your End Semester Examination marks, CIA, ESE, and grand totals",
      performance: "Track your academic performance",
      resources: "Access learning materials and resources",
      assignments: "View and submit your assignments",
      library: "Browse and manage library books",
      leave: "Apply for and track leave requests",
    };
    return activeTab === "profile" ? "Your account details and password" : descs[activeTab] || "";
  };

  const renderContent = () => {
    switch (activeTab) {
      case "notices":
        return <StudentNoticesTab studentId={profile?.id || ''} studentDeptId={profile?.dept_id || undefined} studentSemester={profile?.semester} />;
      case "courses":
        return (
          <StudentCoursesTab 
            studentId={profile?.id || ''} 
            profileDeptId={profile?.dept_id || undefined}
            profileSemester={profile?.semester || undefined}
          />
        );
      case "exams":
        return (
          <Card className="linear-surface overflow-hidden">
            <CardHeader className="linear-toolbar flex flex-col gap-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="linear-kicker">Exams</div>
                  <CardTitle className="text-base font-semibold flex items-center gap-2">
                    <Calendar className="w-4 h-4" />
                    Exam Schedule & Seating
                  </CardTitle>
                </div>
                <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                  <span>
                    Total exams:{' '}
                    <span className="font-medium text-foreground">
                      {examSchedule.length}
                    </span>
                  </span>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {examSchedule.length === 0 ? (
                <div className="py-10 text-center text-muted-foreground">
                  <Calendar className="h-12 w-12 mx-auto mb-4 opacity-50" />
                  <p className="text-sm font-medium">No upcoming exams</p>
                  <p className="mt-1 text-xs">
                    Your exam schedule will appear here once it&apos;s published.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="linear-table">
                    <thead>
                      <tr>
                        <th className="linear-th">Course</th>
                        <th className="linear-th hidden md:table-cell">Date</th>
                        <th className="linear-th hidden lg:table-cell">Venue & Session</th>
                        <th className="linear-th text-right">Seat</th>
                      </tr>
                    </thead>
                    <tbody>
                      {examSchedule.map((exam, index) => (
                        <tr key={`${exam.exam_date}-${exam.course_id}-${index}`} className="linear-tr align-top">
                          <td className="linear-td">
                            <div className="flex flex-col gap-1">
                              <div className="flex items-center gap-2">
                                <Badge variant="outline">{exam.course_code}</Badge>
                              </div>
                              <p className="text-sm font-medium">{exam.course_name}</p>
                            </div>
                          </td>
                          <td className="linear-td hidden md:table-cell text-sm text-muted-foreground">
                            {new Date(exam.exam_date).toLocaleDateString('en-US', {
                              weekday: 'short',
                              year: 'numeric',
                              month: 'short',
                              day: 'numeric',
                            })}
                          </td>
                          <td className="linear-td hidden lg:table-cell text-sm">
                            <div className="flex flex-col gap-1 text-muted-foreground">
                              <div className="flex items-center gap-1">
                                <Building className="h-3 w-3" />
                                <span>{exam.venue_name}</span>
                              </div>
                              <div className="flex items-center gap-1">
                                <GraduationCap className="h-3 w-3" />
                                <span>{exam.session_name}</span>
                              </div>
                            </div>
                          </td>
                          <td className="linear-td text-right">
                            {exam.seat_label ? (
                              <div className="inline-flex flex-col items-end gap-1">
                                <Badge variant="outline" className="text-xs">
                                  <MapPin className="h-3 w-3 mr-1" />
                                  Seat {exam.seat_label}
                                </Badge>
                                <span className="text-[11px] text-muted-foreground">
                                  Row {exam.row_number}, Col {exam.column_number}
                                </span>
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground flex items-center justify-end gap-1">
                                <MapPin className="h-3 w-3" />
                                Not assigned
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        );
      case "marks":
        return <StudentMarksTab studentId={profile?.id || ''} />;
      case "ese-result":
        return <StudentEseResultTab studentId={profile?.id || ''} />;
      case "performance":
        return <StudentPerformanceTab studentId={profile?.id || ''} />;
      case "resources":
        return <StudentResourcesTab studentId={profile?.id || ''} />;
      case "assignments":
        return <StudentAssignmentsTab studentId={profile?.id || ''} requestedGrade={requestedGrade} />;
      case "library":
        return <StudentLibraryTab studentId={profile?.id || ''} />;
      case "leave":
        return <StudentLeaveTab studentId={profile?.id || ''} profileId={profile?.id || ''} />;
      case "profile":
        return profile && <StudentProfileTab profile={profile} departments={departments} onUpdate={updateProfile} />;
      default:
        return null;
    }
  };

  const sidebarProps = {
    groups: STUDENT_NAV,
    subtitle: "Student",
    userRole: null,
    onNavigate: navigate,
    onLogout: handleSignOut,
    userLabel: profile?.full_name || profile?.email || undefined,
  };

  return (
    <div className="flex min-h-screen overflow-hidden bg-background">
      {/* Mobile Sidebar Sheet */}
      {isMobile && (
        <Sheet open={isMobileMenuOpen} onOpenChange={setIsMobileMenuOpen}>
          <SheetContent side="left" className="p-0 w-72 [&>button]:hidden" aria-describedby={undefined}>
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <AdminSidebar
              {...sidebarProps}
              activeTab={activeTab}
              setActiveTab={(tab) => {
                setActiveTab(tab as TabValue);
                setIsMobileMenuOpen(false);
              }}
              isCollapsed={false}
              toggleSidebar={() => setIsMobileMenuOpen(false)}
              onEditProfile={() => {
                setActiveTab('profile');
                setIsMobileMenuOpen(false);
              }}
              isInsideSheet
            />
          </SheetContent>
        </Sheet>
      )}

      {/* Desktop Sidebar */}
      {!isMobile && (
        <AdminSidebar
          {...sidebarProps}
          activeTab={activeTab}
          setActiveTab={(tab) => setActiveTab(tab as TabValue)}
          isCollapsed={isSidebarCollapsed}
          toggleSidebar={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
          onEditProfile={() => setActiveTab('profile')}
        />
      )}

      {/* Main Content */}
      <div
        className={cn(
          "flex min-w-0 flex-1 flex-col transition-[margin] duration-200 ease-out",
          !isMobile && (isSidebarCollapsed ? "ml-16" : "ml-60")
        )}
      >
        <AdminTopbar
          title={getTabTitle()}
          description={getTabDescription()}
          userLabel={profile?.full_name || profile?.email || undefined}
          userId={user?.id}
          isMobile={isMobile}
          onOpenSidebar={() => setIsMobileMenuOpen(true)}
          onLogout={handleSignOut}
          onOpenProfile={() => setActiveTab('profile')}
          actions={!isMobile && (
            <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" onClick={() => setShowShortcutsHelp(true)} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)">
              <Keyboard className="h-4 w-4" />
            </Button>
          )}
        />

        <main className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1440px] px-4 py-4 md:px-8 md:pb-8 md:pt-0">
            {/* Profile Completion Banner */}
            {!isProfileComplete() && showCompletionBanner && (
              <div className="mb-6">
                <ProfileCompletionBanner
                  missingFields={getMissingFields()}
                  onComplete={() => setActiveTab('profile')}
                  onDismiss={() => setShowCompletionBanner(false)}
                />
              </div>
            )}

            <AnimatePresence mode="wait">
              <PageTransition key={activeTab}>
                <div className="overflow-hidden rounded-lg border bg-card">
                  {renderContent()}
                </div>
              </PageTransition>
            </AnimatePresence>
          </div>
        </main>
      </div>


      {/* Keyboard Shortcuts Help */}
      <KeyboardShortcutsHelp
        isOpen={showShortcutsHelp}
        onClose={() => setShowShortcutsHelp(false)}
        shortcuts={KEYBOARD_SHORTCUTS}
      />
    </div>
  );
};

export default StudentDashboard;
