import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { errMsg } from '../api';

export default function Register() {
  const { register } = useAuth();
  const nav = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'reporter' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const onChange = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await register(form);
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
          <h1>Great teams ship.<br /><em>Better together.</em></h1>
          <p>Give every incident an owner, every fix a clear path, and your whole team a shared view.</p>
          <div className="auth-highlights">
            <span><i /> Shared issue ownership</span>
            <span><i /> Clear delivery signals</span>
            <span><i /> One focused workspace</span>
          </div>
        </div>
        <span className="auth-story-footer">BUGTRACK <i /> ENGINEERING CONTROL PLANE</span>
      </section>

      <main className="auth-content">
        <section className="auth-card">
          <div className="auth-card-brand"><span className="auth-brand-mark">B</span> BugTrack</div>
          <span className="eyebrow">GET STARTED</span>
          <h2>Create your account</h2>
          <p className="auth-description">Set up your profile to join the engineering workspace.</p>
          {error && <p className="notice notice-error" role="alert">{error}</p>}
          <form onSubmit={submit}>
            <label>Full name
              <input name="name" autoComplete="name" placeholder="Your name" value={form.name} onChange={onChange} required />
            </label>
            <label>Email address
              <input name="email" type="email" autoComplete="email" placeholder="you@company.com"
                value={form.email} onChange={onChange} required />
            </label>
            <label>Password
              <input name="password" type="password" autoComplete="new-password" placeholder="At least 6 characters"
                value={form.password} onChange={onChange} minLength={6} required />
            </label>
            <label>Workspace role
              <select name="role" value={form.role} onChange={onChange}>
                <option value="reporter">Reporter — reports issues</option>
                <option value="developer">Developer — resolves issues</option>
              </select>
            </label>
            <button className="button-primary auth-submit" disabled={loading}>
              {loading ? 'Creating account...' : 'Create account'} <span>→</span>
            </button>
          </form>
          <p className="auth-switch">Already have an account? <Link to="/login">Sign in</Link></p>
        </section>
      </main>
    </div>
  );
}