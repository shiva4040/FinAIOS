import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { authApi } from '../api/auth';
import { Input } from '../components/common/Input';
import { Button } from '../components/common/Button';
import { GoogleSignInButton } from '../components/common/GoogleSignInButton';
import { Lock, Mail, ArrowRight, KeyRound, X, CheckCircle2 } from 'lucide-react';

export const LoginPage = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [errors, setErrors] = useState({});
  const [isLoading, setIsLoading] = useState(false);
  const [isGuestLoading, setIsGuestLoading] = useState(false);

  // 3-step Forgot Password OTP Modal state
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetStep, setResetStep] = useState('email'); // 'email' | 'otp' | 'password'
  const [resetEmail, setResetEmail] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [resetConfirmVal, setResetConfirmVal] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState('');

  const { login, signup } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const validate = () => {
    const errs = {};
    if (!email.trim()) errs.email = 'Email address is required';
    else if (!/\S+@\S+\.\S+/.test(email.trim())) errs.email = 'Invalid email format';
    if (!password) errs.password = 'Password is required';
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    if (!validate()) return;

    setIsLoading(true);
    try {
      await login(email.trim(), password, rememberMe);
      showToast({
        title: 'Welcome Back',
        message: 'Successfully authenticated to FinAIOS Command Center',
        type: 'success',
      });
      navigate('/dashboard');
    } catch (err) {
      showToast({
        title: 'Authentication Error',
        message: err.message || 'Invalid credentials provided',
        type: 'error',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotPassword = () => {
    setResetEmail(email.trim());
    setResetOtp('');
    setResetPasswordVal('');
    setResetConfirmVal('');
    setResetError('');
    setResetStep('email');
    setResetModalOpen(true);
  };

  const handleSendResetOtp = async (e) => {
    e.preventDefault();
    const trimmed = resetEmail.trim();
    if (!trimmed || !/\S+@\S+\.\S+/.test(trimmed)) {
      setResetError('Please enter a valid registered email address.');
      return;
    }
    setResetLoading(true);
    setResetError('');
    try {
      await authApi.forgotPassword(trimmed);
      showToast({
        title: 'OTP Dispatched',
        message: 'If an account matches that email, a 6-digit OTP has been sent.',
        type: 'info',
      });
      setResetStep('otp');
    } catch (err) {
      setResetError(err.message || 'Unable to send OTP right now.');
    } finally {
      setResetLoading(false);
    }
  };

  const handleVerifyResetOtp = async (e) => {
    e.preventDefault();
    const cleanedOtp = resetOtp.trim();
    if (!cleanedOtp) {
      setResetError('Please enter the 6-digit OTP sent to your email.');
      return;
    }
    setResetLoading(true);
    setResetError('');
    try {
      await authApi.verifyResetOtp(resetEmail.trim(), cleanedOtp);
      setResetStep('password');
    } catch (err) {
      setResetError(err.message || 'Invalid or expired OTP.');
    } finally {
      setResetLoading(false);
    }
  };

  const handleCompletePasswordReset = async (e) => {
    e.preventDefault();
    if (resetPasswordVal.length < 8) {
      setResetError('New password must be at least 8 characters.');
      return;
    }
    if (resetPasswordVal !== resetConfirmVal) {
      setResetError('Passwords do not match.');
      return;
    }
    setResetLoading(true);
    setResetError('');
    try {
      await authApi.resetPassword(resetOtp.trim(), resetPasswordVal);
      setEmail(resetEmail.trim());
      setPassword('');
      setResetModalOpen(false);
      showToast({
        title: 'Password Updated',
        message: 'Your password has been reset. You can now sign in.',
        type: 'success',
      });
    } catch (err) {
      setResetError(err.message || 'Failed to update password.');
    } finally {
      setResetLoading(false);
    }
  };

  const handleGuestAccess = async () => {
    setIsGuestLoading(true);
    try {
      const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      await signup({
        name: 'Guest Workspace',
        email: `guest-${suffix}@finaios.in`,
        password: `FinAIOS#${suffix}9A`,
      });
      showToast({
        title: 'Guest Demo Active',
        message: 'Guest mode includes Ledger & Invoices. Sign up or log in to unlock FinAIOS AI Chatbot.',
        type: 'info',
      });
      navigate('/dashboard');
    } catch (err) {
      showToast({
        title: 'Guest Launch Failed',
        message: err?.message || 'Unable to start guest session.',
        type: 'error',
      });
    } finally {
      setIsGuestLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] relative flex items-center justify-center p-4 sm:p-6 bg-fin-bg-light dark:bg-fin-bg-dark overflow-x-hidden">
      <div className="ambient-glow" aria-hidden="true">
        <div className="ambient-circle-1" />
        <div className="ambient-circle-2" />
      </div>

      <div className="w-full max-w-md relative z-10 animate-fade-in my-auto py-6">
        <div className="text-center mb-6 sm:mb-8">
          <img
            src="/favicon.svg"
            alt="FinAIOS"
            className="w-14 h-14 mx-auto rounded-2xl shadow-xl shadow-indigo-600/25 mb-4"
          />
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-100 font-sans">
            Fin<span className="text-indigo-400">AIOS</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1.5">
            Autonomous Financial Intelligence &amp; Treasury Operating System
          </p>
        </div>

        <div className="glass-panel rounded-2xl border border-white/10 shadow-2xl p-5 sm:p-8 backdrop-blur-xl">
          <div className="mb-6">
            <h2 className="text-lg font-semibold text-slate-100">Sign in to FinAIOS</h2>
            <p className="text-xs text-slate-400 mt-0.5">Enter your account credentials</p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <Input
              label="Email Address"
              type="email"
              placeholder="name@company.com"
              icon={Mail}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              error={errors.email}
              autoComplete="email"
            />

            <Input
              label="Password"
              type="password"
              placeholder="••••••••••••"
              icon={Lock}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={errors.password}
              autoComplete="current-password"
            />

            <div className="flex items-center justify-between text-xs pt-1">
              <label className="flex items-center gap-2 cursor-pointer select-none text-slate-300">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded border-slate-700 bg-slate-800 text-indigo-600 focus:ring-indigo-500/30"
                />
                <span>Remember session</span>
              </label>

              <button
                type="button"
                onClick={handleForgotPassword}
                className="text-indigo-400 hover:text-indigo-300 transition-colors"
              >
                Forgot password?
              </button>
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="w-full mt-2"
              isLoading={isLoading}
              icon={ArrowRight}
            >
              Sign In to Command Center
            </Button>

            <div className="relative py-1">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-white/10" />
              </div>
              <div className="relative flex justify-center text-[10px] uppercase tracking-wider">
                <span className="px-2 bg-slate-900/90 text-slate-400">or</span>
              </div>
            </div>

            <GoogleSignInButton rememberMe={rememberMe} label="Continue with Google Account" />

            <Button
              type="button"
              variant="secondary"
              size="md"
              className="w-full"
              isLoading={isGuestLoading}
              onClick={handleGuestAccess}
            >
              Continue as Guest (Ledger Demo — No AI)
            </Button>
          </form>

          <div className="mt-6 pt-5 border-t border-white/10 text-center space-y-2">
            <p className="text-xs text-slate-400">
              Don&apos;t have a FinAIOS workspace yet?{' '}
              <Link
                to="/signup"
                className="text-indigo-400 hover:text-indigo-300 font-semibold transition-colors"
              >
                Create Account
              </Link>
            </p>
            <p className="text-[11px] text-slate-500">
              <Link to="/" className="hover:text-slate-300 transition-colors">
                ← Project Overview &amp; Software Download
              </Link>
            </p>
          </div>
        </div>
      </div>

      {/* Forgot Password 3-Step OTP Modal */}
      {resetModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-white/10 p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
                  {resetStep === 'password' ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <KeyRound className="w-4 h-4" />
                  )}
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">Reset Password</h2>
                  <p className="text-[11px] text-slate-400">
                    {resetStep === 'email' && 'Step 1 of 3 · Request Email OTP'}
                    {resetStep === 'otp' && 'Step 2 of 3 · Verify 6-Digit OTP'}
                    {resetStep === 'password' && 'Step 3 of 3 · Set New Password'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setResetModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5"
                aria-label="Close password reset modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {resetStep === 'email' && (
              <form onSubmit={handleSendResetOtp} className="space-y-4">
                <Input
                  label="Registered Email"
                  type="email"
                  icon={Mail}
                  placeholder="name@company.com"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  required
                />
                {resetError && <p className="text-xs text-rose-400">{resetError}</p>}
                <Button type="submit" variant="primary" className="w-full" isLoading={resetLoading}>
                  Send 6-Digit OTP
                </Button>
              </form>
            )}

            {resetStep === 'otp' && (
              <form onSubmit={handleVerifyResetOtp} className="space-y-4">
                <p className="text-xs text-slate-400">
                  Enter the 6-digit OTP sent to{' '}
                  <span className="text-slate-200 font-medium">{resetEmail}</span>.
                </p>
                <Input
                  label="6-Digit OTP"
                  type="text"
                  icon={KeyRound}
                  placeholder="123456"
                  value={resetOtp}
                  onChange={(e) => setResetOtp(e.target.value)}
                  required
                />
                {resetError && <p className="text-xs text-rose-400">{resetError}</p>}
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setResetStep('email');
                      setResetError('');
                    }}
                  >
                    Back
                  </Button>
                  <Button type="submit" variant="primary" className="flex-1" isLoading={resetLoading}>
                    Verify OTP
                  </Button>
                </div>
              </form>
            )}

            {resetStep === 'password' && (
              <form onSubmit={handleCompletePasswordReset} className="space-y-4">
                <Input
                  label="New Password"
                  type="password"
                  icon={Lock}
                  placeholder="Minimum 8 characters"
                  value={resetPasswordVal}
                  onChange={(e) => setResetPasswordVal(e.target.value)}
                  required
                />
                <Input
                  label="Confirm New Password"
                  type="password"
                  icon={Lock}
                  placeholder="Re-enter new password"
                  value={resetConfirmVal}
                  onChange={(e) => setResetConfirmVal(e.target.value)}
                  required
                />
                {resetError && <p className="text-xs text-rose-400">{resetError}</p>}
                <Button type="submit" variant="primary" className="w-full" isLoading={resetLoading}>
                  Update Password
                </Button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
