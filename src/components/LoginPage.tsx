import { useEffect, useState, type FormEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
  User,
  UserPlus,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import type { AuthBootstrapStatus, AuthSession } from '../types/portal.ts';
import { BrandMark } from './BrandMark.tsx';
import { ForestGlassCanvas } from './ForestGlassCanvas.tsx';

interface LoginPageProps {
  bootstrap: AuthBootstrapStatus;
  onAuthenticated: (session: AuthSession) => void;
}

type AuthViewMode = 'signin' | 'setup-admin' | 'signup' | 'forgot';

const BACKDROP_URL = '/assets/aistudio/vortex-bp-hero_423c927b.jpg';
const REMEMBER_USERNAME_KEY = 'metrio_remembered_username';

export function LoginPage({ bootstrap, onAuthenticated }: LoginPageProps) {
  const prefersReducedMotion = useReducedMotion();
  const [mode, setMode] = useState<AuthViewMode>(
    bootstrap.needsFirstRunAdmin ? 'setup-admin' : 'signin'
  );
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // First-run admin setup fields
  const [adminUsername, setAdminUsername] = useState('');
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Staff signup (pending Admin approval) fields
  const [signupUsername, setSignupUsername] = useState('');
  const [signupName, setSignupName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupConfirmPassword, setSignupConfirmPassword] = useState('');
  const [signupMessage, setSignupMessage] = useState<string | null>(null);

  // Forgot password state
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotMessage, setForgotMessage] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [backdropError, setBackdropError] = useState(false);

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(REMEMBER_USERNAME_KEY);
      if (saved) {
        setIdentifier(saved);
        setRememberMe(true);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const persistRememberedUsername = (value: string) => {
    try {
      if (rememberMe && value.trim()) {
        window.sessionStorage.setItem(REMEMBER_USERNAME_KEY, value.trim());
      } else {
        window.sessionStorage.removeItem(REMEMBER_USERNAME_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  };

  const handlePasswordSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const cleaned = identifier.trim();
      persistRememberedUsername(cleaned);
      const session = await api.loginWithPassword({
        email: cleaned,
        password,
        spreadsheetId: bootstrap.spreadsheetId,
      });
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSetupAdmin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError('Administrator password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const session = await api.setupFirstRunAdmin({
        username: adminUsername.trim(),
        name: adminName.trim(),
        email: adminEmail.trim() || undefined,
        password,
      });
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initialize administrator account.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignUp = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSignupMessage(null);
    if (signupPassword.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (signupPassword !== signupConfirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.registerUser({
        username: signupUsername.trim(),
        name: signupName.trim(),
        email: signupEmail.trim(),
        password: signupPassword,
      });
      setSignupMessage(res.message);
      setSignupPassword('');
      setSignupConfirmPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit access request.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setForgotMessage(null);
    setLoading(true);
    try {
      const res = await api.forgotPassword(forgotEmail.trim());
      setForgotMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit password reset request.');
    } finally {
      setLoading(false);
    }
  };

  const companyName = bootstrap.companyName || 'METRIO GROUP';
  const appTitle = bootstrap.appTitle || 'IT EQUIPMENT MASTER LIST';

  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-[#082F12] flex items-center justify-center p-4 sm:p-6">
      {/* Base Campus Image + Deep Forest Scrim + Animated Three.js 3D Layer */}
      {!backdropError && (
        <img
          src={BACKDROP_URL}
          alt="Metrio Group corporate campus"
          referrerPolicy="no-referrer"
          onError={() => setBackdropError(true)}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      <ForestGlassCanvas backgroundImageUrl={BACKDROP_URL} />
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(8, 47, 18, 0.36) 0%, rgba(5, 24, 10, 0.78) 72%, rgba(4, 18, 8, 0.90) 100%)',
        }}
      />

      {/* Centered Simple Dark Forest Glass Login Card (no backdrop-filter over WebGL) */}
      <motion.main
        initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.95, y: 18 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 w-full max-w-[460px]"
      >
        <div
          className="relative overflow-hidden rounded-2xl border border-white/18 px-6 pt-4 pb-7 sm:px-9 sm:pt-5 sm:pb-8 text-white shadow-[0_32px_72px_-16px_rgba(2,14,6,0.85),inset_0_1px_0_rgba(255,255,255,0.16)]"
          style={{
            background:
              'linear-gradient(155deg, rgba(16, 48, 25, 0.86) 0%, rgba(10, 34, 17, 0.92) 55%, rgba(6, 22, 10, 0.95) 100%)',
          }}
        >
          {/* Subtle corner diagonal glass facets */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 h-8 w-8 border-r border-b border-white/15 bg-white/[0.06]"
            style={{ clipPath: 'polygon(0 0, 100% 0, 0 100%)' }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 right-0 h-8 w-8 border-t border-l border-white/15 bg-white/[0.06]"
            style={{ clipPath: 'polygon(100% 0, 100% 100%, 0 100%)' }}
          />

          {/* Top centered pill indicator handle */}
          <div
            aria-hidden="true"
            className="mx-auto mb-5 h-1 w-9 rounded-full bg-white/25"
          />

          {/* Prominent Round Gold-Framed Company Emblem */}
          <div className="mb-6 flex flex-col items-center text-center">
            <BrandMark
              logoDataUrl={bootstrap.logoDataUrl}
              companyName={companyName}
              size="hero"
              variant="light"
            />
            <p className="mt-3.5 font-display text-base sm:text-lg font-bold tracking-[0.12em] text-[#DFC48C]">
              {appTitle}
            </p>
          </div>

          <AnimatePresence mode="wait">
            {mode === 'signin' && (
              <motion.div
                key="signin"
                initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: -8 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              >
              <div className="mb-6">
                <h1 className="font-display text-3xl font-bold tracking-tight text-white">
                  Welcome <span className="text-[#DFC48C]">back</span>
                </h1>
                <p className="mt-1.5 text-sm text-white/70">
                  Enter your credentials to access your secure account.
                </p>
              </div>

              {error && (
                <div
                  role="alert"
                  className="mb-4 rounded-xl bg-red-950/60 border border-red-400/40 px-3.5 py-2.5 text-xs text-red-100"
                >
                  {error}
                </div>
              )}

              <form onSubmit={handlePasswordSignIn} className="space-y-4">
                <div>
                  <label
                    htmlFor="login-identifier"
                    className="block text-xs font-semibold text-white/90 mb-1.5"
                  >
                    Username
                  </label>
                  <div className="relative">
                    <User className="h-4 w-4 text-white/45 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-identifier"
                      type="text"
                      required
                      autoComplete="username"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="e.g. it.admin or corporate email"
                      className="w-full h-12 pl-10 pr-3.5 rounded-xl border border-white/16 bg-white/[0.06] text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#DFC48C] focus:bg-white/[0.09] transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-semibold text-white/90 mb-1.5"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="h-4 w-4 text-white/45 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full h-12 pl-10 pr-11 rounded-xl border border-white/16 bg-white/[0.06] text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#DFC48C] focus:bg-white/[0.09] transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-white/50 hover:text-white transition-colors"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Remember me + Forgot password */}
                <div className="flex items-center justify-between pt-0.5 text-xs">
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none text-white/80 hover:text-white">
                    <span className="relative inline-flex items-center justify-center">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="peer sr-only"
                      />
                      <span className="h-4 w-4 rounded-[4px] border border-white/40 bg-white flex items-center justify-center transition-colors peer-checked:bg-[#DFC48C] peer-checked:border-[#DFC48C] peer-focus-visible:ring-2 peer-focus-visible:ring-[#DFC48C]/60">
                        {rememberMe && <Check className="h-3 w-3 text-[#082F12] stroke-[3]" />}
                      </span>
                    </span>
                    <span>Remember me</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setForgotMessage(null);
                      setMode('forgot');
                    }}
                    className="font-semibold text-[#DFC48C] hover:text-white transition-colors"
                  >
                    Forgot password?
                  </button>
                </div>

                {/* Primary Sign In CTA */}
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-12 mt-1 rounded-xl text-white text-sm font-semibold inline-flex items-center justify-center gap-2 border border-white/15 shadow-[0_10px_28px_rgba(12,67,25,0.5)] transition-all hover:brightness-110 active:scale-[0.99] disabled:opacity-60"
                  style={{
                    background:
                      'linear-gradient(135deg, #1E7B37 0%, #146329 55%, #0C4319 100%)',
                  }}
                >
                  <span>{loading ? 'Signing in...' : 'Sign in'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>

              {/* Footer links */}
              <div className="mt-6 text-center text-xs text-white/60 space-y-2">
                {bootstrap.needsFirstRunAdmin && (
                  <div>
                    First-time portal setup?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setMode('setup-admin');
                      }}
                      className="font-semibold text-[#DFC48C] hover:text-white transition-colors"
                    >
                      Initialize Admin
                    </button>
                  </div>
                )}
                <div>
                  New staff member?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setSignupMessage(null);
                      setMode('signup');
                    }}
                    className="font-semibold text-[#DFC48C] hover:text-white transition-colors"
                  >
                    Sign up for access
                  </button>
                </div>
              </div>
              </motion.div>
            )}

            {mode === 'setup-admin' && (
              <motion.div
                key="setup-admin"
                initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: -8 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              >
              <div className="mb-5">
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  Admin <span className="text-[#DFC48C]">setup</span>
                </h1>
                <p className="mt-1.5 text-sm text-white/70">
                  Create your primary IT Administrator account for first-time portal access.
                </p>
              </div>

              {error && (
                <div
                  role="alert"
                  className="mb-4 rounded-xl bg-red-950/60 border border-red-400/40 px-3.5 py-2.5 text-xs text-red-100"
                >
                  {error}
                </div>
              )}

              <form onSubmit={handleSetupAdmin} className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-white/90 mb-1.5">
                      Admin Username <span className="text-[#DFC48C]">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={adminUsername}
                      onChange={(e) => setAdminUsername(e.target.value)}
                      placeholder="e.g. it.admin"
                      className="w-full h-11 px-3.5 rounded-xl border border-white/16 bg-white/[0.06] text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#DFC48C] focus:bg-white/[0.09]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-white/90 mb-1.5">
                      Full Name <span className="text-[#DFC48C]">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={adminName}
                      onChange={(e) => setAdminName(e.target.value)}
                      placeholder="e.g. IT Manager"
                      className="w-full h-11 px-3.5 rounded-xl border border-white/16 bg-white/[0.06] text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#DFC48C] focus:bg-white/[0.09]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-white/90 mb-1.5">
                    Corporate Email <span className="font-normal text-white/50">(Optional)</span>
                  </label>
                  <input
                    type="email"
                    value={adminEmail}
                    onChange={(e) => setAdminEmail(e.target.value)}
                    placeholder="admin@metrio.com.my"
                    className="w-full h-11 px-3.5 rounded-xl border border-white/16 bg-white/[0.06] text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#DFC48C] focus:bg-white/[0.09]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-white/90 mb-1.5">
                      Password <span className="text-[#DFC48C]">*</span>
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Min 8 characters"
                        className="w-full h-11 pl-3.5 pr-9 rounded-xl border border-white/16 bg-white/[0.06] text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#DFC48C] focus:bg-white/[0.09]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-white/50 hover:text-white"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-white/90 mb-1.5">
                      Confirm Password <span className="text-[#DFC48C]">*</span>
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full h-11 px-3.5 rounded-xl border border-white/16 bg-white/[0.06] text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#DFC48C] focus:bg-white/[0.09]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-12 mt-1 rounded-xl text-white text-sm font-semibold inline-flex items-center justify-center gap-2 border border-white/15 shadow-[0_10px_28px_rgba(12,67,25,0.5)] transition-all hover:brightness-110 disabled:opacity-60"
                  style={{
                    background:
                      'linear-gradient(135deg, #1E7B37 0%, #146329 55%, #0C4319 100%)',
                  }}
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>{loading ? 'Creating admin...' : 'Create Admin & Sign In'}</span>
                </button>
              </form>

              <div className="mt-5 text-center text-xs text-white/60">
                Already have credentials?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('signin');
                  }}
                  className="font-semibold text-[#DFC48C] hover:text-white transition-colors"
                >
                  Back to Sign in
                </button>
              </div>
              </motion.div>
            )}

            {mode === 'signup' && (
              <motion.div
                key="signup"
                initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: -8 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              >
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setSignupMessage(null);
                  setMode('signin');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-white/70 hover:text-[#DFC48C] mb-4 transition-colors"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Sign in
              </button>

              <div className="mb-5">
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  Request <span className="text-[#DFC48C]">access</span>
                </h1>
                <p className="mt-1.5 text-sm text-white/70">
                  Register your staff account. An Administrator must approve your request before you
                  can sign in.
                </p>
              </div>

              {error && (
                <div
                  role="alert"
                  className="mb-4 rounded-xl bg-red-950/60 border border-red-400/40 px-3.5 py-2.5 text-xs text-red-100"
                >
                  {error}
                </div>
              )}

              {signupMessage ? (
                <div className="space-y-4">
                  <div className="rounded-xl bg-[#0C4319]/65 border border-[#DFC48C]/40 px-4 py-3.5 text-xs sm:text-sm text-white flex items-start gap-2.5">
                    <CheckCircle2 className="h-5 w-5 text-[#DFC48C] shrink-0 mt-0.5" />
                    <span>{signupMessage}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSignupMessage(null);
                      setMode('signin');
                    }}
                    className="w-full h-11 rounded-xl text-white text-sm font-semibold border border-white/15 bg-white/10 hover:bg-white/15 transition-colors"
                  >
                    Return to Sign in
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSignUp} className="space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-white/90 mb-1.5">
                        Username <span className="text-[#DFC48C]">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={signupUsername}
                        onChange={(e) => setSignupUsername(e.target.value)}
                        placeholder="e.g. farah.nadia"
                        className="w-full h-11 px-3.5 rounded-xl border border-white/16 bg-white/[0.06] text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#DFC48C] focus:bg-white/[0.09]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-white/90 mb-1.5">
                        Full Name <span className="text-[#DFC48C]">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={signupName}
                        onChange={(e) => setSignupName(e.target.value)}
                        placeholder="e.g. Farah Nadia"
                        className="w-full h-11 px-3.5 rounded-xl border border-white/16 bg-white/[0.06] text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#DFC48C] focus:bg-white/[0.09]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-white/90 mb-1.5">
                      Corporate Email <span className="text-[#DFC48C]">*</span>
                    </label>
                    <input
                      type="email"
                      required
                      value={signupEmail}
                      onChange={(e) => setSignupEmail(e.target.value)}
                      placeholder="farah@metrio.com.my"
                      className="w-full h-11 px-3.5 rounded-xl border border-white/16 bg-white/[0.06] text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#DFC48C] focus:bg-white/[0.09]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-white/90 mb-1.5">
                        Password <span className="text-[#DFC48C]">*</span>
                      </label>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={8}
                          value={signupPassword}
                          onChange={(e) => setSignupPassword(e.target.value)}
                          placeholder="Min 8 characters"
                          className="w-full h-11 pl-3.5 pr-9 rounded-xl border border-white/16 bg-white/[0.06] text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#DFC48C] focus:bg-white/[0.09]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-white/50 hover:text-white"
                        >
                          {showPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-white/90 mb-1.5">
                        Confirm Password <span className="text-[#DFC48C]">*</span>
                      </label>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={signupConfirmPassword}
                        onChange={(e) => setSignupConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="w-full h-11 px-3.5 rounded-xl border border-white/16 bg-white/[0.06] text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#DFC48C] focus:bg-white/[0.09]"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full h-12 mt-1 rounded-xl text-white text-sm font-semibold inline-flex items-center justify-center gap-2 border border-white/15 shadow-[0_10px_28px_rgba(12,67,25,0.5)] transition-all hover:brightness-110 disabled:opacity-60"
                    style={{
                      background:
                        'linear-gradient(135deg, #1E7B37 0%, #146329 55%, #0C4319 100%)',
                    }}
                  >
                    <UserPlus className="h-4 w-4" />
                    <span>{loading ? 'Submitting request...' : 'Request Portal Access'}</span>
                  </button>
                </form>
              )}

              {bootstrap.needsFirstRunAdmin && (
                <div className="mt-5 text-center text-xs text-white/60">
                  Setting up the portal for the first time?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setMode('setup-admin');
                    }}
                    className="font-semibold text-[#DFC48C] hover:text-white transition-colors"
                  >
                    Initialize Admin
                  </button>
                </div>
              )}
              </motion.div>
            )}

            {mode === 'forgot' && (
              <motion.div
                key="forgot"
                initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: -8 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              >
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setForgotMessage(null);
                  setMode('signin');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-white/70 hover:text-[#DFC48C] mb-5 transition-colors"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Sign in
              </button>

              <div className="mb-5">
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  Forgot <span className="text-[#DFC48C]">password</span>
                </h1>
                <p className="mt-1.5 text-sm text-white/70">
                  Submit your corporate email to log a reset request with your IT Administrator.
                </p>
              </div>

              {error && (
                <div
                  role="alert"
                  className="mb-4 rounded-xl bg-red-950/60 border border-red-400/40 px-3.5 py-2.5 text-xs text-red-100"
                >
                  {error}
                </div>
              )}

              {forgotMessage && (
                <div className="mb-4 rounded-xl bg-[#0C4319]/65 border border-[#DFC48C]/40 px-3.5 py-3 text-xs text-white flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-[#DFC48C] shrink-0 mt-0.5" />
                  <span>{forgotMessage}</span>
                </div>
              )}

              <form onSubmit={handleForgotPassword} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-white/90 mb-1.5">
                    Corporate Email
                  </label>
                  <div className="relative">
                    <Mail className="h-4 w-4 text-white/45 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="email"
                      required
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      placeholder="admin@metrio.com.my"
                      className="w-full h-12 pl-10 pr-3.5 rounded-xl border border-white/16 bg-white/[0.06] text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#DFC48C] focus:bg-white/[0.09]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-12 rounded-xl text-white text-sm font-semibold inline-flex items-center justify-center gap-2 border border-white/15 shadow-[0_10px_28px_rgba(12,67,25,0.5)] transition-all hover:brightness-110 disabled:opacity-60"
                  style={{
                    background:
                      'linear-gradient(135deg, #1E7B37 0%, #146329 55%, #0C4319 100%)',
                  }}
                >
                  <span>{loading ? 'Submitting...' : 'Request Password Reset'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.main>
    </div>
  );
}
