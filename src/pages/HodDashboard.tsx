import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence } from "framer-motion";
import { Calendar, ClipboardCheck, Keyboard, LayoutDashboard, Megaphone } from "lucide-react";
import { AdminShellSkeleton, useBackgroundTint } from "@/components/admin/AdminPanel";
import { AdminProfileTab } from "@/components/admin/AdminProfileTab";
import { AdminSidebar, type NavGroup } from "@/components/admin/layout/AdminSidebar";
import { AdminTopbar } from "@/components/admin/layout/AdminTopbar";
import { DepartmentOverview } from "@/components/hod/DepartmentOverview";
import { NoticesTab } from "@/components/teacher/NoticesTab";
import { MarksReviewTab } from "@/components/hod/MarksReviewTab";
import { KeyboardShortcutsHelp } from "@/components/KeyboardShortcutsHelp";
import { PageTransition } from "@/components/layout/PageTransition";
import { LeaveManagementTab } from "@/components/teacher/LeaveManagementTab";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { useAuth } from "@/hooks/useAuth";
import { useKeyboardShortcuts } from "@/hooks/useKeyboardShortcut";
import { useRealtimeNotifications } from "@/hooks/useRealtimeNotifications";
import { customBackground } from "@/lib/adminBackground";
import { cn } from "@/lib/utils";

const TABS = {
  overview: ["Overview", "Attendance and results in your department"],
  notices: ["Notices", "Messages to your students and teachers"],
  marks: ["Marks review", "Check submitted marks before students see them"],
  leave: ["Leave requests", "Approve or reject leave for teachers in your department"],
  profile: ["Profile", "Your account details and password"],
} as const;
type Tab = keyof typeof TABS;

const HOD_NAV: NavGroup[] = [
  { items: [{ id: "overview", label: "Overview", icon: LayoutDashboard }] },
  { label: "Teaching", items: [
    { id: "marks", label: "Marks review", icon: ClipboardCheck },
    { id: "notices", label: "Notices", icon: Megaphone },
  ] },
  { label: "Leave", items: [{ id: "leave", label: "Leave requests", icon: Calendar }] },
];

const SHORTCUTS = [
  { title: "Navigation", shortcuts: [
    { keys: ["1"], description: "Go to Overview" },
    { keys: ["2"], description: "Go to Marks review" },
    { keys: ["3"], description: "Go to Notices" },
    { keys: ["4"], description: "Go to Leave requests" },
  ] },
  { title: "Actions", shortcuts: [
    { keys: ["E"], description: "Edit profile" },
    { keys: ["?"], description: "Show keyboard shortcuts" },
    { keys: ["Esc"], description: "Close dialogs" },
  ] },
];

export default function HodDashboard() {
  const { user, profile, signOut } = useAuth();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const [tab, setTab] = useState<Tab>("overview");
  const [version, setVersion] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [help, setHelp] = useState(false);
  const saved = (profile as Record<string, unknown> | null)?.theme_color;
  const [background, setBackground] = useState<unknown>();
  useBackgroundTint(customBackground(background === undefined ? saved : background));
  useRealtimeNotifications({ userId: user?.id });

  useEffect(() => {
    const show = (next: Tab) => () => {
      setTab(next);
      setVersion(v => v + 1);
    };
    const marks = show("marks"), leave = show("leave");
    window.addEventListener("acadex:open-update", marks);
    window.addEventListener("acadex:open-request", leave);
    return () => {
      window.removeEventListener("acadex:open-update", marks);
      window.removeEventListener("acadex:open-request", leave);
    };
  }, []);

  useKeyboardShortcuts([
    { shortcut: { key: "1" }, callback: () => setTab("overview") },
    { shortcut: { key: "2" }, callback: () => setTab("marks") },
    { shortcut: { key: "3" }, callback: () => setTab("notices") },
    { shortcut: { key: "4" }, callback: () => setTab("leave") },
    { shortcut: { key: "e" }, callback: () => setTab("profile") },
    { shortcut: { key: "?" }, callback: () => setHelp(open => !open) },
    { shortcut: { key: "Escape" }, callback: () => setHelp(false) },
  ]);

  if (!profile) return <AdminShellSkeleton />;

  const logout = async () => {
    await signOut();
    navigate("/");
  };
  const userLabel = profile.full_name || profile.email || undefined;
  const openTab = (next: string) => {
    setTab(next as Tab);
    setMenuOpen(false);
  };
  const sidebar = {
    groups: HOD_NAV,
    subtitle: "Head of Department",
    userRole: null,
    activeTab: tab,
    setActiveTab: openTab,
    onEditProfile: () => openTab("profile"),
    onNavigate: navigate,
    onLogout: logout,
    userLabel,
  };

  return (
    <div className="flex min-h-screen overflow-hidden bg-background">
      {isMobile ? (
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetContent side="left" className="w-72 p-0 [&>button]:hidden" aria-describedby={undefined}>
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <AdminSidebar {...sidebar} isCollapsed={false} toggleSidebar={() => setMenuOpen(false)} isInsideSheet />
          </SheetContent>
        </Sheet>
      ) : <AdminSidebar {...sidebar} isCollapsed={collapsed} toggleSidebar={() => setCollapsed(!collapsed)} />}

      <div className={cn("flex min-w-0 flex-1 flex-col transition-[margin] duration-200 ease-out",
        !isMobile && (collapsed ? "ml-16" : "ml-60"))}>
        <AdminTopbar
          title={TABS[tab][0]}
          description={TABS[tab][1]}
          userLabel={userLabel}
          userId={user?.id}
          isMobile={isMobile}
          onOpenSidebar={() => setMenuOpen(true)}
          onRefresh={tab === "profile" ? undefined : () => setVersion(v => v + 1)}
          onLogout={logout}
          onOpenProfile={() => setTab("profile")}
          actions={!isMobile && (
            <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" onClick={() => setHelp(true)} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)">
              <Keyboard className="h-4 w-4" />
            </Button>
          )}
        />
        <main className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1440px] px-4 py-4 md:px-8 md:pb-8 md:pt-0">
            <AnimatePresence mode="wait">
              <PageTransition key={tab + version}>
                {tab === "profile" ? <AdminProfileTab onBackgroundChange={setBackground} />
                  : tab === "overview" ? <DepartmentOverview onOpenMarks={() => setTab("marks")} />
                  : tab === "notices" ? <NoticesTab teacherId={profile.id} courses={[]} deptId={profile.dept_id ?? undefined} office /> : (
                  <div className="overflow-hidden rounded-lg border bg-card">
                    {tab === "marks" ? <MarksReviewTab /> : <LeaveManagementTab teacherId={profile.id} applicants={["teacher"]} />}
                  </div>
                )}
              </PageTransition>
            </AnimatePresence>
          </div>
        </main>
      </div>
      <KeyboardShortcutsHelp isOpen={help} onClose={() => setHelp(false)} shortcuts={SHORTCUTS} />
    </div>
  );
}
