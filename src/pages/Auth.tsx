import { PASSWORD_MINIMUM } from '@/lib/passwordPolicy';
import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { Link, useNavigate } from "react-router-dom";
import { LegalLinks } from "@/components/LegalLinks";
import { motion, AnimatePresence } from 'framer-motion';
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { ArrowLeft, Building2, Eye, EyeOff, Hash, Lock, Mail, ShieldCheck, User, Users, type LucideIcon } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { api } from '@/integrations/django/client';
import { useToast } from '@/hooks/use-toast';
import { PasswordStrengthChecker } from '@/components/PasswordStrengthChecker';
import logger from '@/lib/logger';
import { cn } from '@/lib/utils';
import { SignInWaves } from '@/components/mobile/SignInWaves';
import { isNativeApp } from '@/lib/native';

interface Department {
  dept_id: string;
  dept_name: string;
}

type AuthTab = 'Sign In' | 'Sign Up';
// No "Administrator": super admins are created only by an existing admin, and the database rejects it from sign-up.
type UserType = 'student' | 'teacher' | 'department_admin';
const USER_TYPES: [UserType, string][] = [['student', 'Student'], ['teacher', 'Teacher'], ['department_admin', 'Department admin']];

// Fetched while the form is being filled in, so the login page itself stays small.
let spread: typeof import('@/lib/spread').spread | undefined;
const loadSpread = () => import('@/lib/spread').then((m) => { spread = m.spread; });

const Auth = () => {
  const [activeTab, setActiveTab] = useState<AuthTab>('Sign In');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [userType, setUserType] = useState<UserType>('student');
  const [deptId, setDeptId] = useState('');
  const [enrollmentNo, setEnrollmentNo] = useState('');
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<{ field: string; words: string } | null>(null);
  const [otp, setOtp] = useState('');
  const [askCode, setAskCode] = useState(false);
  const [wait, setWait] = useState(0);
  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait(wait - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);
  // The server asked for one more thing.
  useEffect(() => { if (askCode) document.getElementById('code')?.focus(); }, [askCode]);
  const [loadingDepartments, setLoadingDepartments] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [resetEmail, setResetEmail] = useState('');

  const { signIn, signUp, user, profile, loading: sessionLoading } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  const isSignUp = activeTab === 'Sign Up';

  // The Login button's place, kept from the click until the login has worked.
  const pressed = useRef<DOMRect | null>(null);
  // React runs this just before it takes the login page away, so the page can still be copied.
  useLayoutEffect(() => () => { if (pressed.current) spread?.(pressed.current); }, []);

  useEffect(() => {
    void loadDepartments();
    void loadSpread().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (user && profile) {
      switch (profile.user_type) {
        case 'admin':
        case 'department_admin':
          navigate('/admin-dashboard', { replace: true });
          break;
        case 'hod':
          navigate('/hod-dashboard', { replace: true });
          break;
        case 'teacher':
          navigate('/teacher-dashboard', { replace: true });
          break;
        default:
          navigate('/student-dashboard', { replace: true });
      }
    }
  }, [user, profile, navigate]);

  const loadDepartments = async () => {
    setLoadingDepartments(true);
    try {
      const { data, error } = await api
        .from('departments')
        .select('dept_id, dept_name')
        .order('dept_name');

      if (error) {
        logger.error('Error loading departments:', error);
        toast({ title: "Warning", description: "Could not load departments.", variant: "destructive" });
        setDepartments([]);
      } else {
        setDepartments(data || []);
      }
    } catch (error) {
      logger.error('Exception loading departments:', error);
      setDepartments([]);
    } finally {
      setLoadingDepartments(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetEmail.trim()) {
      toast({ title: "Error", description: "Please enter your email address", variant: "destructive" });
      return;
    }
    setLoading(true);
    try {
      const { error } = await api.auth.resetPasswordForEmail(resetEmail);
      if (error) throw error;
      toast({ title: "Success", description: "Password reset link sent! Please check your email." });
      setShowForgotPassword(false);
      setResetEmail('');
    } catch (error: unknown) {
      toast({ title: "Error", description: (error as Error).message || "Failed to send reset link", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  /** The first thing that is still wrong, with the field it is in. */
  const check = (): [field: string, words: string] | undefined => {
    if (isSignUp && !fullName.trim()) return ['signup-name', 'Type your name.'];
    if (!email.trim()) return ['email', 'Type your email.'];
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return ['email', 'This does not look like an email yet.'];
    if (isSignUp && userType === 'student' && !enrollmentNo.trim()) return ['enrollment-no', 'Type your enrollment number.'];
    if (isSignUp && userType !== 'student' && !deptId) return ['department', 'Choose your department.'];
    if (!password) return ['password', 'Type your password.'];
    if (askCode && !isSignUp && !/^\d{6}$/.test(otp)) return ['code', 'Type the six numbers from your authenticator app.'];
    if (isSignUp && (password.length < PASSWORD_MINIMUM || ![/[A-Z]/, /[a-z]/, /[0-9]/, /[^A-Za-z0-9]/].every((rule) => rule.test(password)))) return ['password', 'The password needs everything on the list.'];
    if (isSignUp && password !== confirmPassword) return ['confirm-password', 'The two passwords are not the same.'];
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || (!isSignUp && wait > 0)) return;
    const wrong = check();
    if (wrong) {
      if (isNativeApp) setProblem({ field: wrong[0], words: wrong[1] });
      else toast({ title: "Error", description: wrong[1], variant: "destructive" });
      document.getElementById(wrong[0])?.focus();
      return;
    }
    setLoading(true);
    const button = e.currentTarget.querySelector('button[type=submit]');
    pressed.current = isSignUp ? null : button?.getBoundingClientRect() ?? null;

    try {
      if (isSignUp) {
        const userData = {
          full_name: fullName.trim(),
          user_type: userType,
          ...((userType === 'department_admin' || userType === 'teacher') && { dept_id: deptId }),
          ...(userType === 'student' && { student_enrollment_no: enrollmentNo.trim() }),
        };
        const { error } = await signUp(email, password, userData);
        if (error) return;
        setActiveTab('Sign In');

        if (userType === 'department_admin' || userType === 'teacher') {
          toast({
            title: "Account Created - Pending Approval",
            description: `Your ${userType === 'teacher' ? 'teacher' : 'department admin'} account requires approval from an administrator.`,
            duration: 10000,
          });
        }
      } else {
        const result = await signIn(email, password, askCode ? otp : undefined);
        const error = result?.error as {code?: string; status?: number; retryAfter?: number} | undefined;
        if (error) pressed.current = null;
        if (error?.code === 'mfa') setAskCode(true);
        if (error?.status === 429 && error.retryAfter) setWait(error.retryAfter);
      }
    } catch (error) {
      logger.error('Auth error:', error);
    } finally {
      setLoading(false);
    }
  };

  const submit = (e: React.FormEvent) => { void handleSubmit(e); };

  // Another email or password means another account, which may not use a code.
  const changeEmail = (value: string) => { setEmail(value); setAskCode(false); };
  const changePassword = (value: string) => { setPassword(value); setAskCode(false); };
  const codeInput = { type: 'text', inputMode: 'numeric', autoComplete: 'one-time-code', maxLength: 6, value: otp, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setOtp(e.target.value.replace(/\D/g, '')) } as const;
  const swap = () => { setProblem(null); setActiveTab(isSignUp ? 'Sign In' : 'Sign Up'); };
  /** Shared by every field: its id, and the red edge when it is the one that is wrong. */
  const field = (id: string) => ({ id, className: control, 'aria-invalid': problem?.field === id || undefined, 'aria-describedby': problem?.field === id ? 'auth-problem' : undefined });

  const appForm = (
    // Keyed, so the other form comes in fresh and a browser never mixes up their saved answers.
    <form key={activeTab} onSubmit={submit} onInput={() => setProblem(null)} noValidate className={"animate-in fade-in space-y-1 duration-500 motion-reduce:animate-none"}>
      <div className="space-y-1">
        {isSignUp && (
          <Field id="signup-name" label="Full name" icon={User}>
            <Input {...field('signup-name')} type="text" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Full name" />
          </Field>
        )}
        <Field id="email" label="Email" icon={Mail}>
          <Input {...field('email')} type="email" autoComplete={isSignUp ? 'email' : 'username'} value={email} onChange={(e) => changeEmail(e.target.value)} placeholder="Email" />
        </Field>
        {isSignUp && (
          <>
            <Field id="account-type" label="Account type" icon={Users}>
              <Select value={userType} onValueChange={(value) => { setProblem(null); setUserType(value as UserType); }}>
                <SelectTrigger id="account-type" className={control}><SelectValue /></SelectTrigger>
                <SelectContent>{USER_TYPES.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            {userType === 'student' ? (
              <Field id="enrollment-no" label="Enrollment number" icon={Hash}>
                <Input {...field('enrollment-no')} type="text" autoComplete="off" value={enrollmentNo} onChange={(e) => setEnrollmentNo(e.target.value)} placeholder="Enrollment number" />
              </Field>
            ) : (
              <Field id="department" label="Department" icon={Building2}>
                <Select value={deptId} onValueChange={(value) => { setProblem(null); setDeptId(value); }} disabled={loadingDepartments}>
                  <SelectTrigger {...field('department')}><SelectValue placeholder={loadingDepartments ? 'Loading…' : 'Department'} /></SelectTrigger>
                  <SelectContent>
                    {departments.length === 0
                      ? <SelectItem value="none" disabled>No departments available</SelectItem>
                      : departments.map((dept) => <SelectItem key={dept.dept_id} value={dept.dept_id}>{dept.dept_name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
            )}
          </>
        )}
        <Field id="password" label="Password" icon={Lock}>
          <PasswordInput {...field('password')} value={password} onChange={changePassword} show={showPassword} setShow={setShowPassword} placeholder="Password" autoComplete={isSignUp ? 'new-password' : 'current-password'} />
        </Field>
        {askCode && !isSignUp && (
          <Field id="code" label="Authenticator code" icon={ShieldCheck}>
            <Input {...field('code')} {...codeInput} placeholder="Six numbers from your app" />
          </Field>
        )}
        {isSignUp && (
          <Field id="confirm-password" label="Confirm password" icon={Lock}>
            <PasswordInput {...field('confirm-password')} value={confirmPassword} onChange={setConfirmPassword} show={showConfirmPassword} setShow={setShowConfirmPassword} placeholder="Confirm password" autoComplete="new-password" />
          </Field>
        )}
      </div>
      {isSignUp && password && <PasswordStrengthChecker password={password} />}
      {!isSignUp && (
        <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 pt-3 text-sm">
          <button type="button" onClick={() => { setResetEmail(email); setShowForgotPassword(true); }} className={quietLink}>Forgot password?</button>
          <a href="/security" className={quietLink}>Lost your authenticator?</a>
        </div>
      )}
      <p id="auth-problem" role="alert" className="min-h-5 pt-2 text-sm text-destructive">{problem?.words}</p>
      <Button type="submit" disabled={loading || (!isSignUp && wait > 0)} aria-busy={loading || undefined} className="!mt-3 h-12 w-full rounded-lg text-base">
        {loading ? 'One moment…' : isSignUp ? 'Create account' : wait > 0 ? `Try again in ${wait}s` : 'Log in'}
      </Button>
      {isSignUp && (
        <p className="!mt-3 text-xs text-muted-foreground">
          By creating an account you agree to the{' '}
          <Link to="/terms-and-conditions" className="underline underline-offset-4">Terms</Link>
          {' '}and{' '}
          <Link to="/privacy-policy" className="underline underline-offset-4">Privacy policy</Link>.
        </p>
      )}
      <p className="pt-4 text-center text-sm text-muted-foreground">
        {isSignUp ? 'Already have an account?' : 'New to Acadex?'}{' '}
        <button type="button" onClick={swap} className="rounded-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {isSignUp ? 'Log in' : 'Create an account'}
        </button>
      </p>
    </form>
  );

  const forgotPassword = (
    <Dialog open={showForgotPassword} onOpenChange={(o) => { setShowForgotPassword(o); if (!o) setResetEmail(''); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reset password</DialogTitle>
          <DialogDescription>We'll email you a link to reset your password.</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => { void handleForgotPassword(e); }} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="reset-email" className="text-sm font-medium">Email address</Label>
            <Input
              id="reset-email"
              type="email"
              value={resetEmail}
              onChange={(e) => setResetEmail(e.target.value)}
              placeholder="your.email@university.edu"
              required
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => { setShowForgotPassword(false); setResetEmail(''); }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? 'Sending…' : 'Send reset link'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );

  // A saved session redirects above; until that is known, show a blank page rather than flash the login form.
  // While logging in the form stays, because its button is about to spread.
  if (sessionLoading || (user && profile && !pressed.current)) return <div className={isNativeApp ? 'auth-app' : 'auth-slider'} data-opening-wait />;

  if (isNativeApp) return (
    <div className="auth-app">
      {/* The opening waves come to rest here, and bend when the form changes. */}
      <header data-wave-header className={cn('auth-waves text-white', isSignUp && 'is-signup')}>
        <SignInWaves shape={isSignUp ? 'signup' : 'signin'} />
        <div className="relative flex h-full flex-col justify-between px-6 pb-10 pt-6">
          {isSignUp
            ? <button type="button" onClick={swap} className="-ml-2 flex items-center gap-2 self-start rounded-md p-2 text-sm font-medium"><ArrowLeft className="size-4" />Back</button>
            : <img data-wave-logo src={`${import.meta.env.BASE_URL}brand/acadex-logo-on-dark.svg`} alt="Acadex" className="h-6 self-start" />}
          <div key={activeTab} className="auth-late">
            <h1 className="text-3xl font-semibold tracking-tight">{isSignUp ? 'Create an account' : 'Welcome back'}</h1>
            {!isSignUp && <p className="mt-1 text-sm text-white/70">Your classes, exams and marks</p>}
          </div>
        </div>
      </header>
      <main className="auth-late flex flex-1 flex-col justify-between gap-8 px-6 pb-6 pt-2">
        {appForm}
        <div className="space-y-1.5"><LegalLinks /><Credits className="text-xs text-muted-foreground [&_a:hover]:text-foreground" /></div>
      </main>
      {forgotPassword}
    </div>
  );

  return (
    <div className={cn('auth-slider', isSignUp && 'is-signup')}>
      {/* Phones only: the opening waves come to rest here, and bend when the form changes. */}
      <header data-wave-header className="auth-waves lg:hidden">
        <SignInWaves shape={isSignUp ? 'signup' : 'signin'} />
        <div className="relative flex h-full flex-col justify-between px-8 pb-12 pt-8 sm:px-12">
          <div className="flex items-center justify-between">
            <img data-wave-logo src={`${import.meta.env.BASE_URL}brand/acadex-logo-on-dark.svg`} alt="Acadex" className="h-6" />
            <button type="button" onClick={() => setActiveTab(isSignUp ? 'Sign In' : 'Sign Up')} className="auth-late rounded-full bg-black/40 px-3 py-2 text-xs text-white transition-colors hover:bg-black/60">
              {isSignUp ? 'I have an account' : 'Create an account'}
            </button>
          </div>
          <h1 key={activeTab} className="auth-title text-4xl font-light tracking-tight">{isSignUp ? 'Sign up' : 'Login'}</h1>
        </div>
      </header>

      {/* Brand panel: sweeps across to reveal the other form */}
      <aside className="auth-brand bg-black">
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <div className="absolute left-1/2 top-0 h-full w-px bg-white/10" />
          <div className="absolute left-0 top-1/2 h-px w-full bg-white/10" />
          <div
            className="absolute inset-0"
            style={{ background: 'linear-gradient(to top right, transparent calc(50% - 0.5px), rgb(255 255 255 / 0.08) 50%, transparent calc(50% + 0.5px))' }}
          />
        </div>
        <img
          src={`${import.meta.env.BASE_URL}brand/acadex-icon-on-dark.svg`}
          alt=""
          className="absolute left-1/2 top-1/2 size-32 -translate-x-1/2 -translate-y-1/2 object-contain"
        />
        <div className="relative flex h-full flex-col justify-between p-10">
          <img src={`${import.meta.env.BASE_URL}brand/acadex-text-on-dark.svg`} alt="Acadex" className="h-6 self-start" />
          <div className="flex flex-col gap-8">
            {/* The only switch on desktop; re-keyed so the new prompt fades in as the panel lands. */}
            <div key={activeTab} className="flex items-center justify-between gap-6 animate-in fade-in duration-700">
              <p className="text-sm text-white/60">
                {isSignUp ? 'Already have an account?' : 'New to Acadex?'}
              </p>
              <button
                type="button"
                onClick={() => setActiveTab(isSignUp ? 'Sign In' : 'Sign Up')}
                className="rounded-full border border-white/30 px-6 py-3 text-[11px] font-semibold uppercase tracking-wider text-white transition-colors hover:bg-white hover:text-black"
              >
                {isSignUp ? 'Login' : 'Create an account'}
              </button>
            </div>
            <Credits />
          </div>
        </div>
      </aside>

      <div className="auth-pane auth-pane-signin">
        <AuthCard
          title="Login"
          onSubmit={submit}
          submitLabel={wait > 0 ? `Wait ${wait}s` : "Login"}
          disabled={wait > 0}
          loading={loading}
          inert={isSignUp}
        >
          <SignInForm
            code={askCode ? codeInput : undefined}
            email={email}
            setEmail={changeEmail}
            password={password}
            setPassword={changePassword}
            showPassword={showPassword}
            setShowPassword={setShowPassword}
            onForgotPassword={() => setShowForgotPassword(true)}
          />
        </AuthCard>
      </div>

      <div className="auth-pane auth-pane-signup">
        <AuthCard
          title="Sign up"
          onSubmit={submit}
          submitLabel="Create"
          loading={loading}
          inert={!isSignUp}
        >
          <SignUpForm
            fullName={fullName}
            setFullName={setFullName}
            email={email}
            setEmail={setEmail}
            password={password}
            setPassword={setPassword}
            confirmPassword={confirmPassword}
            setConfirmPassword={setConfirmPassword}
            showPassword={showPassword}
            setShowPassword={setShowPassword}
            showConfirmPassword={showConfirmPassword}
            setShowConfirmPassword={setShowConfirmPassword}
            userType={userType}
            setUserType={setUserType}
            deptId={deptId}
            setDeptId={setDeptId}
            enrollmentNo={enrollmentNo}
            setEnrollmentNo={setEnrollmentNo}
            departments={departments}
            loadingDepartments={loadingDepartments}
          />
        </AuthCard>
      </div>

      {forgotPassword}
    </div>
  );
};

/* ─── Shared pieces ─── */
const fieldInput =
  'w-full border-0 border-b border-white/20 bg-transparent px-0 py-2 text-base text-white placeholder:text-white/25 outline-none transition-colors focus:border-white';
const fieldLabel = 'block text-[11px] font-medium text-white/60';

const creditLink = 'underline-offset-4 transition-colors hover:text-white hover:underline';

/** Copyright and developer credits. */
const Credits = ({ className }: { className?: string }) => (
  <div className={cn('flex flex-wrap justify-between gap-x-6 gap-y-1 text-[11px] text-white/40', className)}>
    <p>
      © Acadex {new Date().getFullYear()}. All rights reserved.
    </p>
    <p>
      Developed by{' '}
      <a href="https://m4milaad.github.io" target="_blank" rel="noopener noreferrer" className={creditLink}>Milad</a>
      {' '}and{' '}
      <a href="https://nimrawani.vercel.app/" target="_blank" rel="noopener noreferrer" className={creditLink}>Nimra</a>
    </p>
  </div>
);

interface AuthCardProps {
  title: string;
  onSubmit: (e: React.FormEvent) => void;
  submitLabel: string;
  loading: boolean;
  disabled?: boolean;
  /** The hidden form must not take focus or clicks while the other one is shown. */
  inert: boolean;
  children: React.ReactNode;
}

const AuthCard: React.FC<AuthCardProps> = ({ title, onSubmit, submitLabel, loading, disabled, inert, children }) => (
  <div className="flex h-full bg-[#141414] lg:min-h-screen lg:bg-black lg:p-4" {...(inert ? { inert: '' } : {})} aria-hidden={inert}>
    <form onSubmit={onSubmit} className="auth-rise relative flex w-full flex-col bg-[#141414] px-8 sm:px-12 lg:rounded-[28px] lg:pt-8">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-36">
        <div className="mx-auto w-full max-w-lg py-8 lg:my-auto lg:py-10">
          <h1 className="mb-10 hidden text-6xl font-light tracking-tight lg:block">{title}</h1>
          {children}
          {/* Phones only: the brand panel that normally carries these is hidden below lg. */}
          <Credits className="auth-credits mt-12 lg:hidden" />
        </div>
      </div>

      <LegalLinks className="absolute bottom-9 left-8 text-white/40 sm:left-12 [&_a:hover]:text-white" />
      <button
        type="submit"
        disabled={loading || disabled}
        aria-busy={loading || undefined}
        className="absolute bottom-6 right-6 flex size-20 items-center justify-center rounded-full bg-white text-[11px] font-semibold uppercase tracking-wider text-black transition-transform hover:scale-105 active:scale-95 disabled:opacity-60 aria-busy:animate-pulse aria-busy:opacity-100 sm:bottom-8 sm:right-8 sm:size-24"
      >
        {loading ? '…' : submitLabel}
      </button>
    </form>
  </div>
);

/* ─── Sign In Form ─── */
interface SignInFormProps {
  /** Only after the server has asked for an authenticator code. */
  code?: React.ComponentProps<'input'>;
  email: string;
  setEmail: (v: string) => void;
  password: string;
  setPassword: (v: string) => void;
  showPassword: boolean;
  setShowPassword: (v: boolean) => void;
  onForgotPassword: () => void;
}

const SignInForm: React.FC<SignInFormProps> = ({
  code, email, setEmail, password, setPassword,
  showPassword, setShowPassword, onForgotPassword,
}) => (
  <div className="grid gap-8 sm:grid-cols-2">
    <div>
      <label htmlFor="signin-email" className={fieldLabel}>Email</label>
      <input
        id="signin-email"
        type="email"
        autoComplete="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        required
        placeholder="you@university.edu"
        className={fieldInput}
      />
    </div>
    <div>
      <label htmlFor="signin-password" className={fieldLabel}>Password</label>
      <PasswordField id="signin-password" value={password} onChange={setPassword} show={showPassword} setShow={setShowPassword} autoComplete="current-password" />
      <button type="button" onClick={onForgotPassword} className="mt-3 text-[11px] text-white/50 transition-colors hover:text-white">
        Forgot?
      </button>
      <a href="/security" className="ml-4 text-xs text-white/80 hover:underline">Lost your authenticator?</a>
    </div>
    {code && (
      <div>
        <label htmlFor="code" className={fieldLabel}>Authenticator code</label>
        <input {...code} id="code" required placeholder="Six numbers from your app" className={fieldInput} />
      </div>
    )}
  </div>
);

const PasswordField = ({ id, value, onChange, show, setShow, placeholder = '••••••••', autoComplete }: {
  id: string; value: string; onChange: (v: string) => void; show: boolean; setShow: (v: boolean) => void; placeholder?: string; autoComplete?: string;
}) => (
  <div className="relative">
    <input
      id={id}
      type={show ? 'text' : 'password'}
      autoComplete={autoComplete}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      required
      placeholder={placeholder}
      className={cn(fieldInput, 'pr-8')}
    />
    <button
      type="button"
      aria-label={show ? 'Hide password' : 'Show password'}
      className="absolute right-0 top-1/2 -translate-y-1/2 text-white/50 transition-colors hover:text-white"
      onClick={() => setShow(!show)}
    >
      {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
    </button>
  </div>
);

/* ─── Sign Up Form ─── */
interface SignUpFormProps {
  fullName: string;
  setFullName: (v: string) => void;
  email: string;
  setEmail: (v: string) => void;
  password: string;
  setPassword: (v: string) => void;
  confirmPassword: string;
  setConfirmPassword: (v: string) => void;
  showPassword: boolean;
  setShowPassword: (v: boolean) => void;
  showConfirmPassword: boolean;
  setShowConfirmPassword: (v: boolean) => void;
  userType: UserType;
  setUserType: (v: UserType) => void;
  deptId: string;
  setDeptId: (v: string) => void;
  enrollmentNo: string;
  setEnrollmentNo: (v: string) => void;
  departments: Department[];
  loadingDepartments: boolean;
}

const darkSelect = 'h-auto rounded-none border-0 border-b border-white/20 bg-transparent dark:bg-transparent backdrop-blur-none px-0 py-2 text-base text-white shadow-none focus:ring-0 focus:ring-offset-0 data-[placeholder]:text-white/25';

const SignUpForm: React.FC<SignUpFormProps> = ({
  fullName, setFullName, email, setEmail,
  password, setPassword, confirmPassword, setConfirmPassword,
  showPassword, setShowPassword, showConfirmPassword, setShowConfirmPassword,
  userType, setUserType, deptId, setDeptId,
  enrollmentNo, setEnrollmentNo, departments, loadingDepartments,
}) => (
  <div className="grid gap-x-8 gap-y-7 sm:grid-cols-2">
    <div>
      <label htmlFor="signup-name" className={fieldLabel}>Full name</label>
      <input id="signup-name" type="text" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} required placeholder="Your name" className={fieldInput} />
    </div>
    <div>
      <label htmlFor="signup-email" className={fieldLabel}>Email</label>
      <input id="signup-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@university.edu" className={fieldInput} />
    </div>

    <div>
      <label htmlFor="user-type" className={fieldLabel}>Account type</label>
      <Select value={userType} onValueChange={(value: UserType) => setUserType(value)}>
        <SelectTrigger id="user-type" className={darkSelect}>
          <SelectValue placeholder="Select account type" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="student">Student</SelectItem>
          <SelectItem value="teacher">Teacher</SelectItem>
          <SelectItem value="department_admin">Department Admin</SelectItem>
          {/* No "Administrator": super admins are created only by an existing admin.
              The DB also rejects user_type='admin' from signup (security_hardening migration). */}
        </SelectContent>
      </Select>
    </div>

    <AnimatePresence mode="wait" initial={false}>
      {userType === 'student' ? (
        <motion.div key="enrollment" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
          <label htmlFor="enrollment-no" className={fieldLabel}>Enrollment number</label>
          <input id="enrollment-no" type="text" value={enrollmentNo} onChange={(e) => setEnrollmentNo(e.target.value)} required placeholder="e.g. 21BCS001" className={fieldInput} />
        </motion.div>
      ) : (
        <motion.div key="department" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
          <label htmlFor="department" className={fieldLabel}>Department</label>
          <Select value={deptId} onValueChange={setDeptId} disabled={loadingDepartments}>
            <SelectTrigger id="department" className={darkSelect}>
              <SelectValue placeholder={loadingDepartments ? 'Loading…' : 'Select department'} />
            </SelectTrigger>
            <SelectContent>
              {departments.length === 0 ? (
                <SelectItem value="none" disabled>{loadingDepartments ? 'Loading…' : 'No departments available'}</SelectItem>
              ) : (
                departments.map((dept) => (
                  <SelectItem key={dept.dept_id} value={dept.dept_id}>{dept.dept_name}</SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        </motion.div>
      )}
    </AnimatePresence>

    <div>
      <label htmlFor="signup-password" className={fieldLabel}>Password</label>
      <PasswordField id="signup-password" value={password} onChange={setPassword} show={showPassword} setShow={setShowPassword} placeholder="Create a password" autoComplete="new-password" />
    </div>
    <div>
      <label htmlFor="confirm-password" className={fieldLabel}>Confirm password</label>
      <PasswordField id="confirm-password" value={confirmPassword} onChange={setConfirmPassword} show={showConfirmPassword} setShow={setShowConfirmPassword} placeholder="Type it again" autoComplete="new-password" />
      {confirmPassword && (
        <p aria-live="polite" className={cn('mt-2 text-xs', confirmPassword === password ? 'text-emerald-500' : 'text-red-400')}>
          {confirmPassword === password ? '✓ Passwords match' : "Passwords don't match yet"}
        </p>
      )}
    </div>
    <div className="-mt-3 sm:col-span-2">
      <PasswordStrengthChecker password={password} />
    </div>

    <p className="text-[11px] leading-relaxed text-white/40 sm:col-span-2">
      By creating an account you agree to the{' '}
      <Link to="/terms-and-conditions" className="underline underline-offset-4 hover:text-white">Terms</Link>
      {' '}and{' '}
      <Link to="/privacy-policy" className="underline underline-offset-4 hover:text-white">Privacy policy</Link>.
    </p>
  </div>
);

/* Android app only: each field is a plain row on the sheet. */
const control = 'h-14 rounded-none border-0 bg-transparent px-0 text-base shadow-none focus:ring-0 focus:ring-offset-0 focus-visible:ring-0 focus-visible:ring-offset-0 md:text-base';
const quietLink = 'rounded-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

const Field = ({ id, label, icon: Icon, children }: { id: string; label: string; icon: LucideIcon; children: React.ReactNode }) => (
  <div className="flex items-center gap-4 border-b transition-colors focus-within:border-foreground has-[[aria-invalid]]:border-destructive">
    <Label htmlFor={id}><Icon aria-hidden className="size-5 text-muted-foreground" strokeWidth={1.75} /><span className="sr-only">{label}</span></Label>
    <div className="min-w-0 flex-1">{children}</div>
  </div>
);

const PasswordInput = ({ onChange, show, setShow, className, ...input }: Omit<React.ComponentProps<typeof Input>, 'onChange' | 'ref'> & {
  onChange: (value: string) => void; show: boolean; setShow: (show: boolean) => void;
}) => (
  <div className="relative">
    <Input {...input} type={show ? 'text' : 'password'} onChange={(e) => onChange(e.target.value)} className={cn(className, 'pr-11')} />
    <button type="button" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
    </button>
  </div>
);

export default Auth;
