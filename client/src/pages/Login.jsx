import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { errMsg } from '../api';

export default function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const onChange = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(form.email, form.password);
      nav('/');
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <section className="auth-story">
        <Link className="auth-brand" to="/"><span className="auth-brand-mark">B</span> BugTrack</Link>
        <div className="auth-story-copy">
          <span className="eyebrow">ENGINEERING OPERATIONS</span>
          <h1>Ship better software.<br /><em>Fix with confidence.</em></h1>
          <p>One command center for incident triage, delivery health, and the teams behind every fix.</p>
          <div className="auth-highlights">
            <span><i /> Real-time issue visibility</span>
            <span><i /> SLA-aware prioritization</span>
            <span><i /> Built for engineering teams</span>
          </div>
        </div>
        <span className="auth-story-footer">BUGTRACK <i /> ENGINEERING CONTROL PLANE</span>
      </section>

      <main className="auth-content">
        <section className="auth-card">
          <div className="auth-card-brand"><span className="auth-brand-mark">B</span> BugTrack</div>
          <span className="eyebrow">WELCOME BACK</span>
          <h2>Sign in to your workspace</h2>
          <p className="auth-description">Enter your credentials to continue to your issue dashboard.</p>
          {error && <p className="notice notice-error" role="alert">{error}</p>}
          <form onSubmit={submit}>
            <label>Email address
              <input name="email" type="email" autoComplete="email" placeholder="you@company.com"
                value={form.email} onChange={onChange} required />
            </label>
            <label>Password
              <input name="password" type="password" autoComplete="current-password" placeholder="Enter your password"
                value={form.password} onChange={onChange} required />
            </label>
            <button className="button-primary auth-submit" disabled={loading}>
              {loading ? 'Signing in...' : 'Sign in'} <span>→</span>
            </button>
          </form>
          <p className="auth-switch">New to BugTrack? <Link to="/register">Create an account</Link></p>
        </section>
      </main>
    </div>
  );
}