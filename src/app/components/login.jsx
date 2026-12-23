import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { Btn, Field } from './ui.jsx';

export function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (err) setError(err.message);
    setLoading(false);
  };

  return (
    <div className="min-h-screen bg-ground flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-line rounded-2xl shadow-paper overflow-hidden">
        <div className="statement p-6 text-center">
          <img
            src="/banyan-logo.png"
            alt="Banyan Partners"
            className="h-12 w-auto mx-auto mb-3 object-contain"
          />
          <h1 className="font-serif text-[26px] font-semibold text-white leading-tight">Banyan Partners</h1>
          <p className="text-[13px] text-[#C9D6CF] mt-1">Treasury & AR Collections Portal</p>
        </div>
        <form onSubmit={handleLogin} className="p-6 space-y-4">
          <Field label="Work Email">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@banyan.asia"
              autoComplete="email"
            />
          </Field>
          <Field label="Password">
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              autoComplete="current-password"
            />
          </Field>
          {error && <div className="bg-coralt text-coral text-[13px] px-3 py-2 rounded-lg font-medium">{error}</div>}
          <Btn kind="primary" type="submit" icon="LogIn" className="w-full" disabled={loading}>
            {loading ? 'Signing in…' : 'Sign in to Workspace'}
          </Btn>
        </form>
      </div>
      <p className="text-[12px] text-ink2 mt-4">Banyan Partners Co., Ltd. · Bangkok, Thailand</p>
    </div>
  );
}
