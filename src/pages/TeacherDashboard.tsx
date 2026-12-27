import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { api } from '@/integrations/supabase/api';
import { useNavigate } from 'react-router-dom';
import { NoticesTab } from '@/components/teacher/NoticesTab';
import { MarkQuestions } from '@/components/shared/MarkQuestions';
import { MyTimetable } from '@/components/shared/MyTimetable';
import { ExamPlan } from '@/components/shared/ExamPlan';
import { AttendanceReport } from '@/components/shared/AttendanceReport';
import { MarksTab } from '@/components/teacher/MarksTab';
import { AttendanceTab } from '@/components/teacher/AttendanceTab';
import { AssignmentsTab } from '@/components/teacher/AssignmentsTab';
import { ResourcesTab } from '@/components/teacher/ResourcesTab';
import { EseResultsTab } from '@/components/teacher/EseResultsTab';
import { LeaveManagementTab } from '@/components/teacher/LeaveManagementTab';
import { TeacherApplyLeaveTab } from '@/components/teacher/TeacherApplyLeaveTab';
import { TeacherProfileTab } from '@/components/teacher/TeacherProfileTab';
import { KeyboardShortcutsHelp } from '@/components/KeyboardShortcutsHelp';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcut';
import { useRealtimeNotifications } from '@/hooks/useRealtimeNotifications';
import { AdminSidebar, type NavGroup } from '@/components/admin/layout/AdminSidebar';
import { AdminTopbar } from '@/components/admin/layout/AdminTopbar';
import { AdminShellSkeleton, useBackgroundTint } from '@/components/admin/AdminPanel';
import { customBackground } from '@/lib/adminBackground';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { PageTransition } from "@/components/layout/PageTransition";
import { AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import logger from '@/lib/logger';
import type { TeacherCourse } from '@/types/database';
import { Bell, BookOpen, Calendar, CalendarDays, ClipboardCheck, ClipboardList, Clock, FileText, FolderOpen, GraduationCap, Keyboard, User } from 'lucide-react';


interface Department {
  dept_id: string;
  dept_name: string;
}

const TAB_VALUES = ['notices', 'marks', 'attendance', 'assignments', 'resources', 'ese-results', 'leave-management', 'apply-leave', 'timetable', 'exams', 'attendance-report'] as const;
// Profile is opened from the sidebar, topbar and E, not by number.
type TabValue = typeof TAB_VALUES[number] | 'profile';

const KEYBOARD_SHORTCUTS = [
  {
    title: 'Navigation',
    shortcuts: [
      { keys: ['1'], description: 'Go to Notices' },
      { keys: ['2'], description: 'Go to Award Roll' },
      { keys: ['3'], description: 'Go to Attendance' },
      { keys: ['4'], description: 'Go to Assignments' },
      { keys: ['5'], description: 'Go to Resources' },
      { keys: ['6'], description: 'Go to ESE Results' },
      { keys: ['7'], description: 'Go to Leave Management' },
      { keys: ['8'], description: 'Go to Apply Leave' },
      { keys: ['9'], description: 'Go to Timetable' },
      { keys: ['0'], description: 'Go to Exams' },
      { keys: ['←'], description: 'Previous tab' },
      { keys: ['→'], description: 'Next tab' },
    ],
  },
  {
    title: 'Actions',
    shortcuts: [
      { keys: ['E'], description: 'Edit profile' },
      { keys: ['?'], description: 'Show keyboard shortcuts' },
      { keys: ['Esc'], description: 'Close dialogs' },
    ],
  },
];

const TEACHER_NAV: NavGroup[] = [
  { items: [
    { id: "notices", label: "Notices", icon: Bell },
    { id: "timetable", label: "Timetable", icon: Clock },
    { id: "exams", label: "Exams and duty", icon: CalendarDays },
  ] },
  {
    label: "Teaching",
    items: [
      { id: "marks", label: "Award Roll", icon: BookOpen },
      { id: "attendance", label: "Attendance", icon: ClipboardCheck },
      { id: "attendance-report", label: "Attendance report", icon: ClipboardList },
      { id: "assignments", label: "Assignments", icon: FileText },
      { id: "resources", label: "Resources", icon: FolderOpen },
      { id: "ese-results", label: "ESE results", icon: GraduationCap },
    ],
  },
  {
    label: "Leave",
    items: [
      { id: "leave-management", label: "Leave requests", icon: Calendar },
      { id: "apply-leave", label: "Apply for leave", icon: User },
    ],
  },
];

const TeacherDashboard = () => {
  const { user, profile, signOut, updateProfile } = useAuth();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<TabValue>('notices');
  useEffect(() => {
    const openLeave = () => setActiveTab("leave-management");
    const openUpdate = (event: Event) =>
      setActiveTab(({ marks: "marks", mark_query: "marks", duty: "exams", Notice: "notices" } as Record<string, TabValue>)[(event as CustomEvent<string>).detail] ?? "apply-leave");
    window.addEventListener("acadex:open-update", openUpdate);
    window.addEventListener("acadex:open-request", openLeave);
    return () => {
      window.removeEventListener("acadex:open-update", openUpdate);
      window.removeEventListener("acadex:open-request", openLeave);
    };
  }, []);
  const [reviewId, setReviewId] = useState<string>();
  useEffect(() => {
    const review = (event: Event) => {
      setActiveTab("assignments");
      setReviewId((event as CustomEvent<string>).detail);
    };
    window.addEventListener("acadex:review", review);
    return () => window.removeEventListener("acadex:review", review);
  }, []);
  const [teacherCourses, setTeacherCourses] = useState<TeacherCourse[]>([]);
  const [loading, setLoading] = useState(true);
  const [showShortcutsHelp, setShowShortcutsHelp] = useState(false);
  const [departments, setDepartments] = useState<Department[]>([]);

  // Toast leave applications and assignment submissions as they arrive
  useRealtimeNotifications({ userId: user?.id });

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const isMobile = useIsMobile();
  useBackgroundTint(customBackground((profile as Record<string, unknown> | null)?.theme_color));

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
    if (profile?.id) {
      const reload = () => {
        setReviewId(undefined);
        void loadTeacherData();
      };
      void loadTeacherData();
      window.addEventListener("acadex:teaching", reload);
      return () => window.removeEventListener("acadex:teaching", reload);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id]);

  const loadTeacherData = async () => {
    if (!profile?.id) return;
    
    try {
      // Load departments
      const { data: deptData } = await api
        .from('departments')
        .select('dept_id, dept_name')
        .order('dept_name');
      
      if (deptData) {
        setDepartments(deptData);
      }

      // First, find the teacher record by matching email
      const teacherEmail = profile.email || user?.email;
      const { data: teacherRecord } = teacherEmail
        ? await api
            .from('teachers')
            .select('teacher_id')
            .eq('teacher_email', teacherEmail)
            .maybeSingle()
        : { data: null };

      if (teacherRecord?.teacher_id) {
        // Get courses assigned to this teacher through teacher_courses
        const { data: teacherCoursesData, error } = await api
          .from('teacher_courses')
          .select(`
            course_id,
            courses:course_id (
              course_id,
              course_code,
              course_name,
              semester,
              program_type,
              dept_id
            )
          `)
          .eq('teacher_id', teacherRecord.teacher_id);

        if (error) throw error;

        const courses = teacherCoursesData?.map(tc => tc.courses).filter(Boolean) || [];
        setTeacherCourses(courses);
      } else {
        // Fallback: Try getting courses from dept_id if no teacher record
        if (profile.dept_id) {
          const { data: deptCourses } = await api
            .from('courses')
            .select('course_id, course_code, course_name, semester, dept_id, program_type')
            .eq('dept_id', profile.dept_id);
          
          setTeacherCourses(deptCourses || []);
        }
      }


    } catch (error) {
      logger.error('Error loading teacher data:', error);
    } finally {
      setLoading(false);
    }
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
      marks: "Award Roll",
      attendance: "Attendance",
      assignments: "Assignments",
      resources: "Resources",
      "ese-results": "ESE Results",
      "leave-management": "Leave Management",
      "apply-leave": "Apply Leave",
      timetable: "Timetable",
      exams: "Exams and duty",
      "attendance-report": "Attendance report",
    };
    return activeTab === "profile" ? "Profile" : titles[activeTab] || "Dashboard";
  };

  const getTabDescription = () => {
    const descs: { [key: string]: string } = {
      notices: "Create and manage announcements for students",
      marks: "Choose assessment components and enter internal marks",
      attendance: "Track and record student attendance",
      assignments: "Create and grade student assignments",
      resources: "Upload and manage learning materials",
      "ese-results": "Bulk upload PDF and manage university End Semester Examination results",
      "leave-management": "Review and approve student leave requests",
      "apply-leave": "Submit your own leave applications",
      timetable: "Your weekly classes",
      exams: "Date sheet and the rooms you watch",
      "attendance-report": "One course and one month at a time",
    };
    return activeTab === "profile" ? "Your account details and password" : descs[activeTab] || "";
  };

  const renderContent = () => {
    switch (activeTab) {
      case "notices":
        return <NoticesTab teacherId={profile?.id || ''} courses={teacherCourses} deptId={profile?.dept_id || undefined} />;
      case "marks":
        return <div className="space-y-4"><MarkQuestions /><MarksTab teacherId={profile?.id || ''} courses={teacherCourses} /></div>;
      case "timetable":
        return <MyTimetable />;
      case "exams":
        return <ExamPlan />;
      case "attendance-report":
        return <AttendanceReport courses={teacherCourses} />;
      case "attendance":
        return <AttendanceTab teacherId={profile?.id || ''} courses={teacherCourses} />;
      case "assignments":
        return <AssignmentsTab teacherId={profile?.id || ''} courses={teacherCourses}
          reviewId={reviewId} onReview={setReviewId} />;
      case "resources":
        return <ResourcesTab teacherId={profile?.id || ''} courses={teacherCourses} />;
      case "ese-results":
        return <EseResultsTab teacherId={profile?.id || ''} />;
      case "leave-management":
        return <LeaveManagementTab teacherId={profile?.id || ''} />;
      case "apply-leave":
        return <TeacherApplyLeaveTab teacherId={profile?.id || ''} />;
      case "profile":
        return profile && <TeacherProfileTab profile={profile} departments={departments} onUpdate={updateProfile} />;
      default:
        return null;
    }
  };

  const sidebarProps = {
    groups: TEACHER_NAV,
    subtitle: "Teacher",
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
            <AnimatePresence mode="wait">
              <PageTransition key={["attendance","marks","assignments","resources","notices"].includes(activeTab)
                ? activeTab + teacherCourses.map(course => course.course_id).sort().join() : activeTab}>
                <div className="overflow-hidden rounded-lg border bg-card has-[>.space-y-4]:rounded-none has-[>.space-y-4]:border-0 has-[>.space-y-4]:bg-transparent has-[>section.bg-card]:border-0">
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

export default TeacherDashboard;
