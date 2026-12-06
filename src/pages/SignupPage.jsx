import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Input } from '../components/common/Input';
import { Button } from '../components/common/Button';
import { GoogleSignInButton } from '../components/common/GoogleSignInButton';
import { Lock, Mail, User, ShieldCheck } from 'lucide-react';

export const SignupPage = () => {
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
    terms: false,
  });

  const [errors, setErrors] = useState({});
  const [isLoading, setIsLoading] = useState(false);

  const { signup } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const getPasswordStrength = (pass) => {
    if (!pass) return { score: 0, label: 'Empty', color: 'bg-slate-700' };
    let score = 0;
    if (pass.length >= 8) score++;
    if (/[A-Z]/.test(pass)) score++;
    if (/[a-z]/.test(pass)) score++;
    if (/[\d\W_]/.test(pass)) score++;

    if (score <= 1) return { score: 25, label: 'Weak', color: 'bg-rose-500' };
    if (score === 2) return { score: 50, label: 'Fair', color: 'bg-amber-500' };
    if (score === 3) return { score: 75, label: 'Good', color: 'bg-sky-500' };
    return { score: 100, label: 'Strong', color: 'bg-emerald-500' };
  };

  const strength = getPasswordStrength(formData.password);

  const validate = () => {
    const errs = {};
    if (!formData.name.trim()) errs.name = 'Full name is required';
    if (!formData.email.trim()) errs.email = 'Email address is required';
    else if (!/\S+@\S+\.\S+/.test(formData.email.trim())) errs.email = 'Invalid email format';

    const p = formData.password;
    if (!p) {
      errs.password = 'Password is required';
    } else if (p.length < 8) {
      errs.password = 'Password must be at least 8 characters';
    } else if (!/[A-Z]/.test(p) || !/[a-z]/.test(p) || !/[\d\W_]/.test(p)) {
      errs.password = 'Include uppercase, lowercase, and a number or symbol';
    }

    if (formData.password !== formData.confirmPassword) {
      errs.confirmPassword = 'Passwords do not match';
    }
    if (!formData.terms) errs.terms = 'You must accept the terms of service';
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSignup = async (e) => {
    e.preventDefault();
    if (!validate()) return;

    setIsLoading(true);
    try {
      await signup({
        name: formData.name.trim(),
        email: formData.email.trim(),
        password: formData.password,
      });
      showToast({
        title: 'Account Created',
        message: 'Welcome to FinAIOS! Your workspace is ready.',
        type: 'success',
      });
      navigate('/dashboard');
    } catch (err) {
      showToast({
        title: 'Signup Failed',
        message: err.message || 'Unable to create account',
        type: 'error',
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] relative flex items-center justify-center p-4 sm:p-6 bg-fin-bg-light dark:bg-fin-bg-dark overflow-x-hidden">
      <div className="ambient-glow" aria-hidden="true">
        <div className="ambient-circle-1" />
        <div className="ambient-circle-2" />
      </div>

      <div className="w-full max-w-md relative z-10 animate-fade-in my-auto py-6">
        <div className="text-center mb-6">
          <img
            src="/favicon.svg"
            alt="FinAIOS"
            className="w-12 h-12 mx-auto rounded-2xl shadow-xl shadow-indigo-600/25 mb-3"
          />
          <h1 className="text-2xl font-bold tracking-tight text-slate-100 font-sans">
            Start with Fin<span className="text-indigo-400">AIOS</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Create your account to launch a fresh financial workspace
          </p>
        </div>

        <div className="glass-panel rounded-2xl border border-white/10 shadow-2xl p-5 sm:p-8 backdrop-blur-xl">
          <form onSubmit={handleSignup} className="space-y-3.5">
            <Input
              label="Full Name"
              placeholder="Your full name"
              icon={User}
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              error={errors.name}
              required
            />

            <Input
              label="Work Email"
              type="email"
              placeholder="name@company.com"
              icon={Mail}
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              error={errors.email}
              required
            />

            <Input
              label="Password"
              type="password"
              placeholder="Min 8 chars, upper, lower, number/symbol"
              icon={Lock}
              value={formData.password}
              onChange={(e) => setFormData({ ...formData, password: e.target.value })}
              error={errors.password}
              required
            />

            {formData.password && (
              <div className="space-y-1 pt-0.5">
                <div className="flex justify-between items-center text-[10px] text-slate-400">
                  <span>Password strength:</span>
                  <span className="font-semibold text-slate-200">{strength.label}</span>
                </div>
                <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${strength.color}`}
                    style={{ width: `${strength.score}%` }}
                  />
                </div>
              </div>
            )}

            <Input
              label="Confirm Password"
              type="password"
              placeholder="••••••••••••"
              icon={Lock}
              value={formData.confirmPassword}
              onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
              error={errors.confirmPassword}
              required
            />

            <div className="pt-1">
              <label className="flex items-start gap-2.5 text-xs text-slate-400 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={formData.terms}
                  onChange={(e) => setFormData({ ...formData, terms: e.target.checked })}
                  className="mt-0.5 rounded border-slate-700 bg-slate-800 text-indigo-600 focus:ring-indigo-500/30"
                />
                <span>
                  I accept the <span className="text-indigo-400">Terms of Service</span> and{' '}
                  <span className="text-indigo-400">Privacy Policy</span>.
                </span>
              </label>
              {errors.terms && <p className="text-[11px] text-rose-400 mt-1">{errors.terms}</p>}
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="w-full mt-2"
              isLoading={isLoading}
              icon={ShieldCheck}
            >
              Initialize Workspace
            </Button>

            <div className="relative py-1">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-white/10" />
              </div>
              <div className="relative flex justify-center text-[10px] uppercase tracking-wider">
                <span className="px-2 bg-slate-900/90 text-slate-400">or</span>
              </div>
            </div>

            <GoogleSignInButton rememberMe label="Sign up with Google Account" />
          </form>

          <div className="mt-5 pt-4 border-t border-white/10 text-center space-y-2">
            <p className="text-xs text-slate-400">
              Already have an account?{' '}
              <Link
                to="/login"
                className="text-indigo-400 hover:text-indigo-300 font-semibold transition-colors"
              >
                Sign In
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
    </div>
  );
};
