import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  Mail,
  Lock,
  Building2,
  Phone,
  ArrowRight,
  Loader2,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Copy,
  Check,
  ExternalLink,
} from 'lucide-react';
import { BrandMark } from './BrandMark';
import {
  FIREBASE_PROJECT_ID,
  signInWithGooglePopup,
  signInWithEmail,
  registerWithEmail,
  sendPasswordReset,
  resendVerificationEmail,
  logout,
} from '../lib/firebase';
import { isValidMobileNumber } from '../lib/utils';

interface AuthGateProps {
  mode: 'login' | 'verify-email' | 'complete-profile' | 'deactivated';
  user: User | null;
  onGoogleSuccess?: () => void;
  onCompleteProfile?: (data: { clientName: string; mobileNumber: string }) => Promise<void>;
  deactivatedClientName?: string;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  mode,
  user,
  onGoogleSuccess,
  onCompleteProfile,
  deactivatedClientName,
}) => {
  const [authTab, setAuthTab] = useState<'signin' | 'register' | 'reset'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [hospitalName, setHospitalName] = useState(user?.displayName || '');
  const [mobileNumber, setMobileNumber] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unauthorizedDomainError, setUnauthorizedDomainError] = useState(false);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setError(null);
    setUnauthorizedDomainError(false);
    setNotice(null);
    setLoading(true);
    try {
      await signInWithGooglePopup();
      onGoogleSuccess?.();
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      if (code === 'auth/unauthorized-domain' || msg.includes('auth/unauthorized-domain')) {
        setUnauthorizedDomainError(true);
        setError(
          `The domain "${window.location.hostname}" is not yet added to Firebase Authorized Domains.`
        );
      } else if (code === 'auth/popup-closed-by-user' || msg.includes('popup-closed-by-user')) {
        setError('Sign-in popup was closed. Please try again.');
      } else if (code === 'auth/popup-blocked' || msg.includes('popup-blocked')) {
        setError('Sign-in popup was blocked by your browser. Please allow popups for this site and try again.');
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!email.trim()) {
      setError('Please enter your registered email address.');
      return;
    }

    setLoading(true);
    try {
      if (authTab === 'reset') {
        await sendPasswordReset(email);
        setNotice(
          'Password reset link sent. Please check your inbox (and spam folder) to set a new password.'
        );
      } else if (authTab === 'register') {
        if (password.length < 6) {
          setError('Password must be at least 6 characters.');
          setLoading(false);
          return;
        }
        await registerWithEmail(email, password);
        setNotice(
          'Account created. Please check your email and click the verification link to activate access.'
        );
      } else {
        if (!password) {
          setError('Please enter your password.');
          setLoading(false);
          return;
        }
        await signInWithEmail(email, password);
      }
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setError(
          'Email/Password sign-in is not yet enabled in Firebase Console. Please use "Sign in with Google" below, or ask your administrator to enable Email/Password in Firebase Authentication.'
        );
      } else if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
        setError('Invalid email or password. Please verify your credentials or reset your password.');
      } else if (code === 'auth/email-already-in-use') {
        setError('An account with this email already exists. Please sign in instead.');
      } else {
        setError(err instanceof Error ? err.message : 'Authentication failed.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (hospitalName.trim().length < 2) {
      setError('Please enter your hospital or diagnostic centre name (at least 2 characters).');
      return;
    }
    if (!isValidMobileNumber(mobileNumber)) {
      setError('Please enter a valid 10 to 15 digit registered mobile number.');
      return;
    }
    if (!onCompleteProfile) return;
    setLoading(true);
    try {
      await onCompleteProfile({
        clientName: hospitalName.trim(),
        mobileNumber: mobileNumber.trim(),
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not save client profile.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F5F5] flex flex-col justify-between">
      <header className="bg-white border-b border-neutral-200 px-4 sm:px-8 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-4">
          <BrandMark />
          <span className="text-xs sm:text-sm font-medium text-neutral-600 whitespace-nowrap">
            Shreeji Imaging &amp; Diagnostics Centre Pvt. Ltd.
          </span>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        {mode === 'deactivated' && (
          <div className="max-w-md w-full bg-white border border-neutral-200 rounded-xl p-6 sm:p-8 space-y-5">
            <div className="flex items-center gap-3 text-[#E31E24]">
              <AlertCircle className="w-6 h-6 shrink-0" />
              <h1 className="text-xl font-bold text-[#222222]">Account Deactivated</h1>
            </div>
            <p className="text-sm text-neutral-700 leading-relaxed">
              The client account for{' '}
              <strong className="text-[#222222]">{deactivatedClientName || user?.email}</strong> is
              currently deactivated by the Shreeji Administrator. Please contact Shreeji dispatch
              support to reactivate your ordering access.
            </p>
            <button
              type="button"
              onClick={() => logout()}
              className="w-full py-3 px-4 rounded-lg border border-neutral-300 text-sm font-semibold text-[#222222] hover:bg-neutral-50 transition-colors min-h-[44px]"
            >
              Sign Out
            </button>
          </div>
        )}

        {mode === 'verify-email' && user && (
          <div className="max-w-md w-full bg-white border border-neutral-200 rounded-xl p-6 sm:p-8 space-y-5">
            <div className="flex items-center gap-3 text-[#E31E24]">
              <Mail className="w-6 h-6 shrink-0" />
              <h1 className="text-xl font-bold text-[#222222]">Verify Your Email</h1>
            </div>
            <p className="text-sm text-neutral-700 leading-relaxed">
              We sent a verification link to <strong className="text-[#222222]">{user.email}</strong>.
              Verify your email to secure your hospital account before placing radiopharmaceutical
              orders.
            </p>
            {notice && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{notice}</span>
              </div>
            )}
            {error && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-[#B91C1C]">
                {error}
              </div>
            )}
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-lg bg-[#E31E24] text-white text-sm font-semibold hover:bg-[#C4161C] transition-colors min-h-[44px]"
              >
                <RefreshCw className="w-4 h-4" />
                I Have Verified — Refresh Status
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={async () => {
                  setLoading(true);
                  setError(null);
                  try {
                    await resendVerificationEmail(user);
                    setNotice('Verification email resent.');
                  } catch (e: unknown) {
                    setError(e instanceof Error ? e.message : 'Could not resend email.');
                  } finally {
                    setLoading(false);
                  }
                }}
                className="w-full py-2.5 px-4 rounded-lg border border-neutral-300 text-sm font-semibold text-[#222222] hover:bg-neutral-50 transition-colors min-h-[44px]"
              >
                Resend Verification Email
              </button>
              <button
                type="button"
                onClick={() => logout()}
                className="w-full py-2 text-xs font-medium text-neutral-600 hover:text-[#222222]"
              >
                Sign out and switch account
              </button>
            </div>
          </div>
        )}

        {mode === 'complete-profile' && user && (
          <div className="max-w-lg w-full bg-white border border-neutral-200 rounded-xl p-6 sm:p-8 space-y-6">
            <div>
              <h1 className="text-2xl font-bold text-[#222222]">
                Complete Hospital Registration
              </h1>
              <p className="text-sm text-neutral-600 mt-1">
                Associate your login ({user.email}) with your hospital or diagnostic centre details.
              </p>
            </div>

            {error && (
              <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-[#B91C1C] flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleProfileSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-semibold text-[#222222] mb-1.5">
                  Hospital / Diagnostic Centre Name *
                </label>
                <div className="relative">
                  <Building2 className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={hospitalName}
                    onChange={(e) => setHospitalName(e.target.value)}
                    placeholder="e.g., Apollo Diagnostics Centre"
                    className="w-full pl-10 pr-4 py-3 border border-neutral-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#E31E24] focus:border-[#E31E24] min-h-[44px]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#222222] mb-1.5">
                  Registered Mobile Number *
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    required
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(e.target.value)}
                    placeholder="e.g., 9876543210"
                    className="w-full pl-10 pr-4 py-3 border border-neutral-300 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#E31E24] focus:border-[#E31E24] min-h-[44px]"
                  />
                </div>
                <p className="text-xs text-neutral-500 mt-1">
                  This mobile number will be auto-filled on all your orders. Identity changes later
                  require Shreeji Administrator approval.
                </p>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-5 bg-[#E31E24] text-white font-semibold rounded-lg hover:bg-[#C4161C] transition-colors min-h-[48px] disabled:opacity-60"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Save &amp; Enter Order Portal</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <div className="pt-2 border-t border-neutral-100 text-center">
              <button
                type="button"
                onClick={() => logout()}
                className="text-xs font-medium text-neutral-500 hover:text-[#222222]"
              >
                Sign out and use another account
              </button>
            </div>
          </div>
        )}

        {mode === 'login' && (
          <div className="max-w-4xl w-full grid grid-cols-1 lg:grid-cols-12 bg-white border border-neutral-200 rounded-xl overflow-hidden">
            {/* Left Brand & Capabilities Column */}
            <div className="lg:col-span-5 bg-[#E31E24] text-white p-7 sm:p-9 flex flex-col justify-between space-y-8">
              <div className="space-y-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-red-100">
                  Radiopharmaceutical Supply Portal
                </p>
                <h1 className="text-2xl sm:text-3xl font-bold leading-tight text-balance">
                  Daily hospital ordering in under one minute.
                </h1>
                <p className="text-sm text-red-50 leading-relaxed">
                  Submit multi-lot isotope schedules, track production confirmation, and manage
                  order revisions for Shreeji Imaging and Diagnostics Centre Pvt. Ltd.
                </p>
              </div>
              <div className="space-y-3 border-t border-white/20 pt-5 text-xs text-red-50">
                <div className="flex items-center justify-between">
                  <span>Default Order Schedule</span>
                  <span className="font-mono font-semibold">Next Day</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Max Lots Per Order</span>
                  <span className="font-mono font-semibold">Up to 6 Lots</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Calibration Time Format</span>
                  <span className="font-mono font-semibold">24-Hour (HH:MM)</span>
                </div>
              </div>
            </div>

            {/* Right Sign-In Column */}
            <div className="lg:col-span-7 p-6 sm:p-9 space-y-6">
              <div>
                <h2 className="text-xl font-bold text-[#222222]">
                  {authTab === 'signin' && 'Client & Administrator Sign In'}
                  {authTab === 'register' && 'Register New Client Login'}
                  {authTab === 'reset' && 'Reset Account Password'}
                </h2>
                <p className="text-sm text-neutral-600 mt-1">
                  Sign in with Google or your registered hospital credentials.
                </p>
              </div>

              {/* Official Sign in with Google Button */}
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-3 px-4 py-3 bg-white border border-neutral-300 rounded-lg text-sm font-semibold text-[#222222] hover:bg-neutral-50 transition-colors min-h-[48px] disabled:opacity-60"
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 48 48"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
                <span>Sign in with Google</span>
              </button>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-neutral-200" />
                <span className="shrink mx-3 text-xs font-medium text-neutral-400">
                  or with Email &amp; Password
                </span>
                <div className="flex-grow border-t border-neutral-200" />
              </div>

              {/* Segmented Tabs */}
              <div className="grid grid-cols-3 gap-1 p-1 bg-[#F5F5F5] rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('signin');
                    setError(null);
                    setNotice(null);
                  }}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    authTab === 'signin'
                      ? 'bg-white text-[#222222] shadow-sm'
                      : 'text-neutral-600 hover:text-[#222222]'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('register');
                    setError(null);
                    setNotice(null);
                  }}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    authTab === 'register'
                      ? 'bg-white text-[#222222] shadow-sm'
                      : 'text-neutral-600 hover:text-[#222222]'
                  }`}
                >
                  Register
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('reset');
                    setError(null);
                    setNotice(null);
                  }}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    authTab === 'reset'
                      ? 'bg-white text-[#222222] shadow-sm'
                      : 'text-neutral-600 hover:text-[#222222]'
                  }`}
                >
                  Reset Password
                </button>
              </div>

              {error && (
                <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-[#B91C1C] space-y-2 leading-relaxed">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                  {unauthorizedDomainError && (
                    <div className="pl-6 space-y-2 text-neutral-700">
                      <p>
                        To enable Google Sign-In on this URL, add this hostname under{' '}
                        <strong>Firebase Console → Authentication → Settings → Authorized domains</strong>:
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="px-2 py-1 rounded bg-white border border-red-200 font-mono text-[11px] text-[#222222]">
                          {window.location.hostname}
                        </code>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard.writeText(window.location.hostname);
                            setCopiedDomain(true);
                            setTimeout(() => setCopiedDomain(false), 2000);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-neutral-300 text-[11px] font-semibold text-[#222222] hover:bg-neutral-50"
                        >
                          {copiedDomain ? (
                            <Check className="w-3 h-3 text-emerald-700" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedDomain ? 'Copied' : 'Copy Hostname'}</span>
                        </button>
                        <a
                          href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#E31E24] text-white text-[11px] font-semibold hover:bg-[#C4161C]"
                        >
                          <span>Open Firebase Auth Settings</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {notice && (
                <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2 leading-relaxed">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{notice}</span>
                </div>
              )}

              <form onSubmit={handleEmailAuth} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-[#222222] mb-1.5">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="hospital@centre.org"
                      className="w-full pl-10 pr-4 py-2.5 border border-neutral-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#E31E24] focus:border-[#E31E24] min-h-[44px]"
                    />
                  </div>
                </div>

                {authTab !== 'reset' && (
                  <div>
                    <label className="block text-xs font-semibold text-[#222222] mb-1.5">
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter password"
                        className="w-full pl-10 pr-4 py-2.5 border border-neutral-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#E31E24] focus:border-[#E31E24] min-h-[44px]"
                      />
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 bg-[#E31E24] text-white text-sm font-semibold rounded-lg hover:bg-[#C4161C] transition-colors min-h-[48px] disabled:opacity-60"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {authTab === 'signin' && 'Sign In to Portal'}
                    {authTab === 'register' && 'Create Hospital Account'}
                    {authTab === 'reset' && 'Send Password Reset Link'}
                  </span>
                </button>
              </form>
            </div>
          </div>
        )}
      </main>

      <footer className="py-4 px-6 text-center text-xs text-neutral-500">
        Shreeji Imaging and Diagnostics Centre Pvt. Ltd. · Radiopharmaceutical Supply Chain Portal
      </footer>
    </div>
  );
};
