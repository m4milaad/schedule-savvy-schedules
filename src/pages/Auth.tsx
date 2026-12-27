import { PASSWORD_MINIMUM } from '@/lib/passwordPolicy';
import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { Link, useNavigate } from "react-router-dom";
import { LegalLinks } from "@/components/LegalLinks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { useAuth } from '@/hooks/useAuth';
import { api } from '@/integrations/django/client';
import { useToast } from '@/hooks/use-toast';
import { PasswordStrengthChecker } from '@/components/PasswordStrengthChecker';
import logger from '@/lib/logger';
import { cn } from '@/lib/utils';
import { SignInWaves } from '@/components/mobile/SignInWaves';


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
  const [otp, setOtp] = useState('');
  const [askCode, setAskCode] = useState(false);
  const [wait, setWait] = useState(0);
  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait(wait - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);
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

  const handleSubmit = async (e: React.FormEvent) => {
    if (loading || (!isSignUp && wait > 0)) return;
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
  const swap = () => setActiveTab(isSignUp ? 'Sign In' : 'Sign Up');
  // Another email or password means another account, which may not use a code.
  const changeEmail = (value: string) => { setEmail(value); setAskCode(false); };
  const changePassword = (value: string) => { setPassword(value); setAskCode(false); };
  const checkEmail = () => !email.trim() ? 'Type your email first.' : !/^\S+@\S+\.\S+$/.test(email.trim()) && 'This does not look like an email yet.';

  const signInQuestions: Question[] = [
    {
      title: 'Who are you?',
      check: checkEmail,
      body: <input id="signin-email" type="email" autoComplete="username" aria-label="Email" value={email} onChange={(e) => changeEmail(e.target.value)} placeholder="Your email" className={fieldInput} />,
    },
    {
      title: 'Prove it.',
      check: () => !password && 'Type your password first.',
      body: (
        <>
          <PasswordField id="signin-password" value={password} onChange={changePassword} show={showPassword} setShow={setShowPassword} placeholder="Your password" autoComplete="current-password" />
          <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm font-semibold">
            <button type="button" onClick={() => { setResetEmail(email); setShowForgotPassword(true); }} className={textLink}>Forgot password?</button>
            <a href="/security" className={textLink}>Lost your authenticator?</a>
          </div>
        </>
      ),
    },
    ...(askCode ? [{
      title: 'Your code?',
      check: () => !/^\d{6}$/.test(otp) && 'Type the six numbers from your authenticator app.',
      body: <input id="signin-code" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} aria-label="Six-digit code" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} placeholder="Six numbers from your app" className={fieldInput} />,
    }] : []),
  ];

  const signUpQuestions: Question[] = [
    {
      title: 'Your name?',
      check: () => !fullName.trim() && 'Type your name first.',
      body: <input id="signup-name" type="text" autoComplete="name" aria-label="Full name" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Full name" className={fieldInput} />,
    },
    {
      title: 'Where do we write?',
      check: checkEmail,
      body: <input id="signup-email" type="email" autoComplete="email" aria-label="Email" value={email} onChange={(e) => changeEmail(e.target.value)} placeholder="Your email" className={fieldInput} />,
    },
    {
      title: 'You are a…',
      body: (
        <div role="radiogroup" aria-label="Account type" className="grid gap-2.5">
          {USER_TYPES.map(([value, label]) => (
            <label key={value} className="flex cursor-pointer items-center gap-3.5 rounded-xl border-2 border-current px-4 py-3.5 text-xl font-semibold transition-colors has-[:checked]:border-[#0a0a0b] has-[:checked]:bg-[#0a0a0b] has-[:checked]:text-white has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-white">
              <input type="radio" name="user-type" value={value} checked={userType === value} onChange={() => setUserType(value)} className="peer sr-only" />
              <span aria-hidden className="size-4 rounded border-2 border-current peer-checked:border-[#22c55e] peer-checked:bg-[#22c55e]" />
              {label}
            </label>
          ))}
        </div>
      ),
    },
    {
      title: 'Your place?',
      check: () => userType === 'student' ? !enrollmentNo.trim() && 'Type your enrollment number first.' : !deptId && 'Choose your department first.',
      body: userType === 'student' ? (
        <input id="enrollment-no" type="text" autoComplete="off" aria-label="Enrollment number" value={enrollmentNo} onChange={(e) => setEnrollmentNo(e.target.value)} placeholder="Enrollment number" className={fieldInput} />
      ) : (
        <Select value={deptId} onValueChange={setDeptId} disabled={loadingDepartments}>
          <SelectTrigger id="department" aria-label="Department" className={cn(fieldInput, 'h-auto rounded-none border-x-0 border-t-0 bg-transparent shadow-none backdrop-blur-none focus:ring-0 focus:ring-offset-0 data-[placeholder]:text-[#0a0a0b]/70 dark:bg-transparent')}>
            <SelectValue placeholder={loadingDepartments ? 'Loading…' : 'Department'} />
          </SelectTrigger>
          <SelectContent>
            {departments.length === 0
              ? <SelectItem value="none" disabled>No departments available</SelectItem>
              : departments.map((dept) => <SelectItem key={dept.dept_id} value={dept.dept_id}>{dept.dept_name}</SelectItem>)}
          </SelectContent>
        </Select>
      ),
    },
    {
      title: 'Lock it.',
      check: () => password.length < PASSWORD_MINIMUM || ![/[A-Z]/, /[a-z]/, /[0-9]/, /[^A-Za-z0-9]/].every((rule) => rule.test(password))
        ? 'The password needs everything on the list.'
        : password !== confirmPassword && 'The two passwords are not the same.',
      body: (
        <>
          <PasswordField id="signup-password" value={password} onChange={changePassword} show={showPassword} setShow={setShowPassword} placeholder="New password" autoComplete="new-password" />
          <PasswordField id="confirm-password" value={confirmPassword} onChange={setConfirmPassword} show={showConfirmPassword} setShow={setShowConfirmPassword} placeholder="Type it again" autoComplete="new-password" className="mt-4" />
          <div className="auth-strength mt-5"><PasswordStrengthChecker password={password} /></div>
          <p className="mt-4 text-xs">
            By creating an account you agree to the{' '}
            <Link to="/terms-and-conditions" className="underline underline-offset-4">Terms</Link>
            {' '}and{' '}
            <Link to="/privacy-policy" className="underline underline-offset-4">Privacy policy</Link>.
          </p>
        </>
      ),
    },
  ];

  // A saved session redirects above; until that is known, show a blank page rather than flash the login form.
  // While logging in the form stays, because its button is about to spread.
  if (sessionLoading || (user && profile && !pressed.current)) return <div className="auth-slider" data-opening-wait />;

  return (
    <div className={cn('auth-slider', isSignUp && 'is-signup')}>
      {/* Phones only: the opening waves come to rest here, and bend when the form changes. */}
      <header data-wave-header className="auth-waves lg:hidden">
        <SignInWaves shape={isSignUp ? 'signup' : 'signin'} />
        <div className="relative flex items-center justify-between px-6 pt-6 sm:px-12">
          <img data-wave-logo src={`${import.meta.env.BASE_URL}brand/acadex-logo-on-dark.svg`} alt="Acadex" className="h-6" />
          <button type="button" onClick={swap} className="auth-late rounded-full border border-white/35 bg-[#0a0a0b]/60 px-3.5 py-2 text-[13px] font-semibold text-white transition-colors hover:bg-[#0a0a0b]">
            {isSignUp ? 'Log in' : 'Create an account'}
          </button>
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
          className="absolute left-1/2 top-1/2 size-[min(15vw,190px)] -translate-x-1/2 -translate-y-1/2 object-contain"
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
                onClick={swap}
                className="rounded-full border border-white/35 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-white hover:text-black"
              >
                {isSignUp ? 'Log in' : 'Create an account'}
              </button>
            </div>
            <Credits className="text-white/60" />
          </div>
        </div>
      </aside>

      <div className="auth-pane auth-pane-signin">
        <AuthSteps questions={signInQuestions} who={email} last={wait > 0 ? `Try again in ${wait}s` : 'Login'} disabled={wait > 0} loading={loading} inert={isSignUp} onDone={submit} />
      </div>

      <div className="auth-pane auth-pane-signup">
        <AuthSteps questions={signUpQuestions} last="Create" loading={loading} inert={!isSignUp} onDone={submit} />
      </div>

      {/* Forgot Password */}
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
    </div>
  );
};

/* ─── Shared pieces ─── */
const fieldInput =
  'w-full border-0 border-b-[3px] border-[#0a0a0b] bg-transparent px-0 pb-2.5 pt-2 text-[clamp(21px,2vw,30px)] leading-tight text-[#0a0a0b] placeholder:text-[#0a0a0b]/70 outline-none transition-colors focus:border-white';
const textLink = 'underline-offset-4 hover:underline';
const creditLink = 'underline-offset-4 hover:underline';

/** Copyright and developer credits. */
const Credits = ({ className }: { className?: string }) => (
  <div className={cn('flex flex-wrap justify-between gap-x-6 gap-y-1 text-xs', className)}>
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

interface Question {
  title: string;
  body: React.ReactNode;
  /** What is still wrong with the answer, in words for the person typing. */
  check?: () => string | false;
}

interface AuthStepsProps {
  questions: Question[];
  /** The email typed so far. Pressing it goes back to the first question. */
  who?: string;
  /** What the round button says on the last question. */
  last: string;
  disabled?: boolean;
  loading: boolean;
  /** The hidden form must not take focus or clicks while the other one is shown. */
  inert: boolean;
  onDone: (e: React.FormEvent) => void;
}

/** One question at a time. Every field stays on the page, so password managers can fill them all. */
const AuthSteps: React.FC<AuthStepsProps> = ({ questions, who, last, disabled, loading, inert, onDone }) => {
  const [step, setStep] = useState(0);
  const [back, setBack] = useState(false);
  const [problem, setProblem] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const isLast = step === questions.length - 1;

  const focusField = () => box.current?.querySelector<HTMLElement>('.auth-step:not([hidden]) :is(input:not([type=radio]), input:checked, [role=combobox])')?.focus();
  const go = (to: number) => { setProblem(''); setBack(to < step); setStep(to); };

  // The first question is not focused on arrival: that would open the keyboard on phones.
  const shown = useRef(0);
  useEffect(() => {
    if (shown.current !== step) focusField();
    shown.current = step;
  }, [step]);

  // The server asked for one more thing.
  const count = useRef(questions.length);
  useEffect(() => {
    if (questions.length > count.current) { setBack(false); setStep(questions.length - 1); }
    count.current = questions.length;
  }, [questions.length]);

  const next = (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    const wrong = questions[step]?.check?.();
    if (wrong) {
      setProblem(wrong);
      focusField();
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        box.current?.animate([0, -9, 8, -5, 3, 0].map((x) => ({ transform: `translateX(${x}px)` })), 320);
      }
    } else if (isLast) onDone(e);
    else go(step + 1);
  };

  return (
    <div className="flex w-full bg-[#22c55e] lg:h-full lg:min-h-screen lg:bg-black lg:p-4" {...(inert ? { inert: '' } : {})} aria-hidden={inert}>
      <form onSubmit={next} onInput={() => setProblem('')} noValidate className="auth-form flex w-full flex-col bg-[#22c55e] px-6 pb-6 text-[#0a0a0b] sm:px-12 lg:rounded-[28px] lg:px-[clamp(28px,3.6vw,56px)] lg:pb-8 lg:pt-9">
        <div className="min-h-8">
          {who && step > 0 && (
            <button type="button" aria-label={`Change email, ${who}`} onClick={() => go(0)} className="max-w-full truncate border-b-2 border-current pb-0.5 text-[15px] font-semibold">{who}</button>
          )}
        </div>
        <div className="flex min-h-0 flex-1 flex-col lg:overflow-y-auto">
          <div ref={box} className="w-full py-5 lg:my-auto">
            {questions.map((question, i) => (
              <div key={question.title} hidden={i !== step} data-back={back || undefined} className="auth-step">
                <h1 className="mb-[clamp(24px,4.6vh,48px)] text-[clamp(44px,13vw,64px)] font-semibold leading-[.98] tracking-[-.055em] lg:text-[clamp(46px,5.9vw,96px)]">{question.title}</h1>
                {question.body}
              </div>
            ))}
            <p role="alert" className="mt-3.5 min-h-6 font-semibold">{problem}</p>
          </div>
        </div>

        <div className="flex items-end justify-between gap-4">
          <div>
            <div className="mb-2.5 flex min-h-10 items-center gap-4">
              <div role="img" aria-label={`Step ${step + 1} of ${questions.length}`} className="flex gap-[7px]">
                {questions.map((question, i) => <span key={question.title} className={cn('size-4 rounded border-2 border-current transition-colors duration-300', i <= step && 'bg-current')} />)}
              </div>
              {step > 0 && <button type="button" onClick={() => go(step - 1)} className="py-2 font-semibold underline-offset-4 hover:underline">Back</button>}
            </div>
            <LegalLinks className="text-sm text-current [&_a:hover]:text-current" />
          </div>
          <button
            type="submit"
            disabled={loading || (isLast && disabled)}
            aria-busy={loading || undefined}
            className="flex size-[100px] shrink-0 items-center justify-center rounded-full bg-[#0a0a0b] px-3 text-center text-base font-semibold leading-tight text-white transition-transform hover:scale-105 active:scale-95 disabled:opacity-70 aria-busy:animate-pulse aria-busy:opacity-100 lg:size-28"
          >
            {loading ? '…' : isLast ? last : 'Next'}
          </button>
        </div>
        {/* Phones only: the brand panel that normally carries these is hidden below lg. */}
        <Credits className="auth-credits mt-5 lg:hidden" />
      </form>
    </div>
  );
};

const PasswordField = ({ id, value, onChange, show, setShow, placeholder, autoComplete, className }: {
  id: string; value: string; onChange: (v: string) => void; show: boolean; setShow: (v: boolean) => void; placeholder: string; autoComplete: string; className?: string;
}) => (
  <div className={cn('relative', className)}>
    <input
      id={id}
      type={show ? 'text' : 'password'}
      autoComplete={autoComplete}
      aria-label={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className={cn(fieldInput, 'pr-16')}
    />
    <button type="button" aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-0 top-1/2 -translate-y-1/2 py-2 text-[15px] font-semibold" onClick={() => setShow(!show)}>
      {show ? 'Hide' : 'Show'}
    </button>
  </div>
);

export default Auth;
