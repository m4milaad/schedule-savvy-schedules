import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Award,
  Bell,
  BookOpen,
  Calendar,
  CalendarDays,
  Clock,
  FileText,
  FolderOpen,
  GraduationCap,
  Keyboard,
  Library,
  TrendingUp,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { api } from '@/integrations/supabase/api';
import type { Tables } from '@/integrations/supabase/types';
import { useToast } from '@/hooks/use-toast';
import { ExtendedCourse } from '@/types/database';
import { ProfileCompletionBanner, type ProfileDetail } from '@/components/ProfileCompletionBanner';
import { StudentProfileTab } from '@/components/student/StudentProfileTab';
import { useSearchShortcut } from '@/hooks/useSearchShortcut';
import { useRealtimeNotifications } from '@/hooks/useRealtimeNotifications';
import { ExamPlan } from '@/components/shared/ExamPlan';
import { MyTimetable } from '@/components/shared/MyTimetable';
import { MissedDays } from '@/components/student/MissedDays';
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
import { AdminShellSkeleton, useBackgroundTint } from '@/components/admin/AdminPanel';
import { customBackground } from '@/lib/adminBackground';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { PageTransition } from "@/components/layout/PageTransition";
import { AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import { useNavigate } from 'react-router-dom';
import logger from '@/lib/logger';


const TAB_VALUES = ['notices', 'courses', 'exams', 'marks', 'ese-result', 'performance', 'resources', 'assignments', 'library', 'leave', 'timetable'] as const;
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

const STUDENT_NAV: NavGroup[] = [
  {
    items: [
      { id: "notices", label: "Notices", icon: Bell },
      { id: "courses", label: "My courses", icon: BookOpen },
      { id: "timetable", label: "Timetable", icon: Clock },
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
  const [loading, setLoading] = useState(true);
  const [showCompletionBanner, setShowCompletionBanner] = useState(true);
  const [studentData, setStudentData] = useState<Pick<Tables<'students'>, 'student_enrollment_no' | 'abc_id' | 'student_address' | 'contact_no'> | null>(null);
  const [activeTab, setActiveTab] = useState<TabValue>('notices');
  useEffect(() => {
    const destinations: Record<string, TabValue> = {
      enrollment: "courses", marks: "marks", attendance: "courses", seat: "exams", result: "ese-result",
      library: "library", leave: "leave", mark_query: "marks", Assignment: "assignments", Resource: "resources", Notice: "notices",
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
  useBackgroundTint(customBackground((profile as Record<string, unknown> | null)?.theme_color));
  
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
      const refreshCourses = () => void Promise.all([loadEnrollments(), loadAvailableCourses()]);
      loadStudentData();
      window.addEventListener("acadex:enrollment", refreshCourses);
      return () => window.removeEventListener("acadex:enrollment", refreshCourses);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile]);

  const missingDetails = () => {
    // Nothing is missing until the record has loaded.
    if (!profile || !studentData) return [];

    const missing: ProfileDetail[] = [];
    if (!studentData.student_enrollment_no || studentData.student_enrollment_no.startsWith('PENDING-')) missing.push('student_enrollment_no');
    if (!profile.dept_id) missing.push('dept_id');
    if (!profile.semester) missing.push('semester');
    if (!studentData.contact_no) missing.push('contact_no');
    if (!studentData.student_address) missing.push('address');
    if (!studentData.abc_id) missing.push('abc_id');
    return missing;
  };

  const openProfileField = (id: ProfileDetail) => {
    setActiveTab('profile');
    // The profile page opens after a short animation, so wait for its field.
    const until = Date.now() + 3000;
    const find = () => {
      const field = document.getElementById(id);
      if (field) {
        field.scrollIntoView({ block: 'center' });
        field.focus({ preventScroll: true });
      } else if (Date.now() < until) setTimeout(find, 50);
    };
    find();
  };

  const loadStudentData = async () => {
    if (!profile) return;
    
    try {
      const { data: student, error: studentError } = await api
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
        loadAvailableCourses()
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
    const { data, error } = await api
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

    const { data, error } = await api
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
    const { data, error } = await api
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
      timetable: "Timetable",
      exams: "Exams",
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
      timetable: "Your weekly classes",
      exams: "Dates, times, seats and your hall ticket",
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
        return <ExamPlan onAddPhoto={() => setActiveTab("profile")} />;
      case "timetable":
        return <MyTimetable />;
      case "marks":
        return <StudentMarksTab studentId={profile?.id || ''} />;
      case "ese-result":
        return <StudentEseResultTab studentId={profile?.id || ''} />;
      case "performance":
        return profile && <div className="space-y-4"><StudentPerformanceTab studentId={profile.id} /><MissedDays studentId={profile.id} /></div>;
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
            {missingDetails().length > 0 && showCompletionBanner && (
              <div className="mb-6">
                <ProfileCompletionBanner
                  missing={missingDetails()}
                  onPick={openProfileField}
                  onDismiss={() => setShowCompletionBanner(false)}
                />
              </div>
            )}

            <AnimatePresence mode="wait">
              <PageTransition key={activeTab}>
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

export default StudentDashboard;
