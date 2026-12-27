import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { ThemeProvider } from "@/components/ThemeProvider";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import Auth from "./pages/Auth";
import StudentDashboard from "./pages/StudentDashboard";
import AdminDashboard from "./pages/AdminDashboard";
import TeacherDashboard from "./pages/TeacherDashboard";
import HodDashboard from "./pages/HodDashboard";
import MobileSchedule from "./pages/MobileSchedule";
import NotFound from "./pages/NotFound";
import ManageAdmins from "./pages/ManageAdmins";
import EmailVerified from "./pages/EmailVerified";
import ResetPassword from "./pages/ResetPassword";
import DepartmentAdminProfile from "./pages/DepartmentAdminProfile";
import UpdatePassword from "./pages/UpdatePassword";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { AdminProtectedRoute } from "./components/AdminProtectedRoute";
import { AuditLogsPage } from "@/pages/AuditLogsPage";
import { OfflineIndicator } from "@/components/OfflineIndicator";
import { SplashScreen } from "@/components/mobile/SplashScreen";
import ChatbotAssistant from "@/pages/ChatbotAssistant";
import { useEffect, useState } from "react";
import { CookieConsentBanner, CONSENT_STORAGE_KEY } from "@/components/CookieConsentBanner";
import { LegalFooter } from "@/components/LegalLinks";
import PrivacyPolicy from "./pages/PrivacyPolicy";
import TermsAndConditions from "./pages/TermsAndConditions";

// Check if running in Android WebView
const isNativeApp = /Android.*wv/.test(navigator.userAgent);

const OPENED = "acadex-opened";
/** Once each time the app starts, or once in a browser tab that begins at the sign-in page. */
function shouldOpen() {
  try { return !sessionStorage.getItem(OPENED) && (isNativeApp || /^\/(auth)?$/.test(window.location.pathname)); }
  catch { return false; }
}

/** Vite `base` is `/` or `./` for root deploys; only set basename for real path prefixes (e.g. GitHub Pages). */
function routerBasename(): string | undefined {
  const base = import.meta.env.BASE_URL;
  if (!base || base === "/" || base === "./") return undefined;
  return base.endsWith("/") ? base.slice(0, -1) : base;
}

const App = () => {
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: {
      queries: {
        // Global defaults for all queries
        staleTime: 5 * 60 * 1000, // 5 minutes - data considered fresh
        gcTime: 30 * 60 * 1000, // 30 minutes - cache retention
        refetchOnWindowFocus: false, // Reduce noisy refetches
        retry: (failureCount, error: any) => {
          // Don't retry on auth errors (401, 403)
          if (error?.status === 401 || error?.status === 403) return false;
          // Retry up to 2 times for other errors
          return failureCount < 2;
        },
        retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30000),
      },
      mutations: {
        retry: false, // Don't retry mutations by default
      },
    },
  }));
  const [showSplash, setShowSplash] = useState(shouldOpen);
  useEffect(() => document.documentElement.classList.remove("boot-black"), []);
  // Analytics only with consent ("Accept all"); "Essential only" keeps them off.
  const [analyticsAllowed, setAnalyticsAllowed] = useState(() => {
    try { return localStorage.getItem(CONSENT_STORAGE_KEY) === "accepted"; } catch { return false; }
  });

  const opened = () => {
    setShowSplash(false);
    try { sessionStorage.setItem(OPENED, "1"); } catch { /* It simply plays again next time. */ }
  };

  return (
    <ErrorBoundary>
      {showSplash && <SplashScreen onComplete={opened} />}
      <ThemeProvider defaultTheme="system" storageKey="acadex-theme">
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <Toaster />
            <Sonner />
            <BrowserRouter basename={routerBasename()}>
            <Routes>
              <Route path="/" element={<Auth />} />
              <Route path="/auth" element={<Navigate to="/" replace />} />
              <Route
                path="/student-dashboard"
                element={
                  <ProtectedRoute allowedRoles={['student']}>
                    <StudentDashboard />
                  </ProtectedRoute>
                }
              />
              <Route path="/privacy-policy" element={<PrivacyPolicy />} />
              <Route path="/terms-and-conditions" element={<TermsAndConditions />} />
              <Route path="/email-verified" element={<EmailVerified />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route
                path="/schedule-generator"
                element={
                  <AdminProtectedRoute>
                    <Navigate to="/admin-dashboard?tab=generator" replace />
                  </AdminProtectedRoute>
                }
              />
              <Route
                path="/admin-dashboard"
                element={
                  <AdminProtectedRoute>
                    <AdminDashboard />
                  </AdminProtectedRoute>
                }
              />
              <Route
                path="/manage-admins"
                element={
                  <AdminProtectedRoute>
                    <ManageAdmins />
                  </AdminProtectedRoute>
                }
              />
              <Route
                path="/department-admin-profile"
                element={
                  <AdminProtectedRoute>
                    <DepartmentAdminProfile />
                  </AdminProtectedRoute>
                }
              />
              <Route path="/admin-logs" element={
                <AdminProtectedRoute>
                  <AuditLogsPage />
                </AdminProtectedRoute>
              }
              />
              <Route 
                path="/update-password" 
                element={
                  <ProtectedRoute allowedRoles={['student', 'admin', 'department_admin']}>
                    <UpdatePassword />
                  </ProtectedRoute>
                } 
              />
              <Route path="/hod-dashboard" element={
                <ProtectedRoute allowedRoles={['hod']}><HodDashboard /></ProtectedRoute>
              } />
              <Route 
                path="/teacher-dashboard" 
                element={
                  <ProtectedRoute allowedRoles={['teacher']}>
                    <TeacherDashboard />
                  </ProtectedRoute>
                } 
              />
              <Route path="/mobile-schedule" element={
                <ProtectedRoute allowedRoles={['student', 'teacher', 'admin', 'department_admin']}>
                  <MobileSchedule />
                </ProtectedRoute>
              } />
              <Route
                path="/assistant"
                element={
                  <ProtectedRoute allowedRoles={['student', 'teacher', 'admin', 'department_admin']}>
                    <ChatbotAssistant />
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<NotFound />} />
              </Routes>
              <LegalFooter />
              <OfflineIndicator />
              <CookieConsentBanner onChoice={(c) => setAnalyticsAllowed(c === "accepted")} />
            </BrowserRouter>
          </TooltipProvider>
        </QueryClientProvider>
        {!isNativeApp && analyticsAllowed && (
          <>
            <Analytics />
            <SpeedInsights />
          </>
        )}
      </ThemeProvider>
    </ErrorBoundary>
  );
};

export default App;
