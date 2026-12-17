import React, { useState } from 'react';
import { apiFetch, setToken } from '../api';
import { Icons } from '../components/Icons';

export default function LoginPage({ onLogin, lang, onToggleLang }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const isAr = lang === 'ar';

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: { username, password },
      });
      setToken(data.token);
      onLogin(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const modules = isAr
    ? [
        {
          icon: Icons.Wallet,
          color: '#38bdf8',
          bg: 'rgba(56, 189, 248, 0.16)',
          title: 'كشوف الرواتب والكادر',
          desc: 'احتساب آلي للمؤمن عليهم (27 عمود) وغير المؤمن عليهم والخصومات.',
        },
        {
          icon: Icons.CreditCard,
          color: '#34d399',
          bg: 'rgba(52, 211, 153, 0.16)',
          title: 'شيت البنك ومستحقات الدفع',
          desc: 'تصدير ملفات التحويل البنكي القياسية وحساب مستحقات الجهات.',
        },
        {
          icon: Icons.Fingerprint,
          color: '#a78bfa',
          bg: 'rgba(167, 139, 250, 0.16)',
          title: 'البصمة والحضور الذكي',
          desc: 'ربط مباشر لأجهزة البصمة LAN/WAN مع استيراد وتصدير Excel.',
        },
        {
          icon: Icons.Bell,
          color: '#fbbf24',
          bg: 'rgba(251, 191, 36, 0.16)',
          title: 'التنبيهات والتواصل الفوري',
          desc: 'إشعارات الطلبات الفورية وإرسال قسائم الرواتب عبر واتساب وإيميل.',
        },
      ]
    : [
        {
          icon: Icons.Wallet,
          color: '#38bdf8',
          bg: 'rgba(56, 189, 248, 0.16)',
          title: 'Smart Payroll & Cadre',
          desc: 'Automated insured (27-column) & uninsured payroll sheets.',
        },
        {
          icon: Icons.CreditCard,
          color: '#34d399',
          bg: 'rgba(52, 211, 153, 0.16)',
          title: 'Bank Sheet & Payment Dues',
          desc: 'Standard bank transfer export & statutory authority dues.',
        },
        {
          icon: Icons.Fingerprint,
          color: '#a78bfa',
          bg: 'rgba(167, 139, 250, 0.16)',
          title: 'Biometrics & Attendance',
          desc: 'Direct LAN/WAN device sync with instant Excel fallback.',
        },
        {
          icon: Icons.Bell,
          color: '#fbbf24',
          bg: 'rgba(251, 191, 36, 0.16)',
          title: 'Live Alerts & Messaging',
          desc: 'Real-time notifications plus WhatsApp & Email payslips.',
        },
      ];

  return (
    <div className="login-shell">
      <div className="login-grid-bg" />
      <div className="login-hero-glow login-hero-glow-1" />
      <div className="login-hero-glow login-hero-glow-2" />
      <div className="login-hero-glow login-hero-glow-3" />

      {/* Top Floating Architectural Header */}
      <header className="login-topbar">
        <div className="flex items-center gap-3">
          <div
            className="brand-logo"
            style={{
              width: 46,
              height: 46,
              fontSize: 18,
              background: 'linear-gradient(135deg, #4f46e5 0%, #06b6d4 100%)',
              boxShadow: '0 8px 24px rgba(6, 182, 212, 0.28)',
            }}
          >
            HR
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontWeight: 800, fontSize: 19, color: '#fff', letterSpacing: '0.01em' }}>
                HR Pro Suite
              </span>
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 800,
                  padding: '2px 8px',
                  borderRadius: 999,
                  background: 'linear-gradient(135deg, rgba(99,102,241,0.3) 0%, rgba(14,165,233,0.3) 100%)',
                  color: '#bae6fd',
                  border: '1px solid rgba(125, 211, 252, 0.35)',
                  letterSpacing: '0.06em',
                }}
              >
                EMC
              </span>
            </div>
            <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>
              {isAr ? 'منظومة إدارة الموارد البشرية والرواتب' : 'Enterprise HR & Payroll Suite'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
          <a href="/employee" className="login-glass-pill">
            <Icons.Users size={14} style={{ color: '#38bdf8' }} />
            <span>{isAr ? 'بوابة الموظفين' : 'Employee Portal'}</span>
          </a>
          <a href="/jobs" className="login-glass-pill">
            <Icons.Briefcase size={14} style={{ color: '#34d399' }} />
            <span>{isAr ? 'بوابة التوظيف' : 'Jobs Portal'}</span>
          </a>
          <button type="button" className="login-glass-pill" onClick={onToggleLang}>
            <Icons.Globe size={14} style={{ color: '#a5b4fc' }} />
            <span>{isAr ? 'English' : 'العربية'}</span>
          </button>
        </div>
      </header>

      {/* Center Architectural Stage */}
      <main className="login-stage">
        {/* Showcase & Bento Modules */}
        <section className="login-showcase">
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '6px 14px',
              borderRadius: 999,
              background: 'rgba(99, 102, 241, 0.14)',
              border: '1px solid rgba(129, 140, 248, 0.3)',
              color: '#c7d2fe',
              fontSize: 12.5,
              fontWeight: 700,
              marginBottom: 18,
            }}
          >
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: 999,
                background: '#34d399',
                boxShadow: '0 0 10px #34d399',
              }}
            />
            <span>{isAr ? 'الإصدار المؤسسي المتكامل • EMC 2026' : 'Enterprise Management Core • EMC 2026'}</span>
          </div>

          <h1
            style={{
              fontSize: 38,
              lineHeight: 1.32,
              margin: '0 0 16px',
              fontWeight: 800,
              letterSpacing: '-0.015em',
            }}
          >
            {isAr ? (
              <>
                منصة ذكية لإدارة{' '}
                <span
                  style={{
                    background: 'linear-gradient(135deg, #818cf8 0%, #38bdf8 55%, #34d399 100%)',
                    WebkitBackgroundClip: 'text',
                    WebkitTextFillColor: 'transparent',
                  }}
                >
                  الموارد البشرية والرواتب
                </span>{' '}
                بدقة متناهية
              </>
            ) : (
              <>
                Intelligent{' '}
                <span
                  style={{
                    background: 'linear-gradient(135deg, #818cf8 0%, #38bdf8 55%, #34d399 100%)',
                    WebkitBackgroundClip: 'text',
                    WebkitTextFillColor: 'transparent',
                  }}
                >
                  HR & Payroll
                </span>{' '}
                Operations
              </>
            )}
          </h1>

          <p style={{ color: '#cbd5e1', fontSize: 15.5, lineHeight: 1.75, margin: 0, maxWidth: 580 }}>
            {isAr
              ? 'تحكم كامل في دورة شؤون العاملين: من الحضور والبصمة والإجازات وحتى احتساب المرتبات، شيت البنك الموحد، ومستحقات الجهات الحكومية في واجهة واحدة فائقة الأناقة.'
              : 'End-to-end workforce control: biometrics, leaves, insured & uninsured payroll, standard bank sheets, and compliance reporting in one refined workspace.'}
          </p>

          <div className="login-bento-grid">
            {modules.map((m, idx) => {
              const IconComp = m.icon;
              return (
                <div key={idx} className="login-bento-card">
                  <div className="login-bento-icon" style={{ background: m.bg, color: m.color }}>
                    <IconComp size={19} />
                  </div>
                  <div style={{ fontSize: 14.5, fontWeight: 800, color: '#fff', marginBottom: 5 }}>
                    {m.title}
                  </div>
                  <div style={{ fontSize: 12.5, color: '#94a3b8', lineHeight: 1.55 }}>
                    {m.desc}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Floating Sign-In Card */}
        <section className="login-card-wrap">
          <div className="login-card">
            <div className="login-card-accent" />

            <div style={{ marginBottom: 24 }}>
              <div className="flex items-center justify-between" style={{ marginBottom: 14 }}>
                <div
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 14,
                    background: 'linear-gradient(135deg, #4f46e5 0%, #0ea5e9 100%)',
                    color: '#fff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 10px 22px rgba(79, 70, 229, 0.28)',
                  }}
                >
                  <Icons.Shield size={22} />
                </div>
                <span className="badge badge-indigo" style={{ fontSize: 11.5 }}>
                  {isAr ? 'دخول مؤمّن' : 'Secured Access'}
                </span>
              </div>

              <h2 style={{ margin: 0, fontSize: 23, fontWeight: 800, color: '#0f172a' }}>
                {isAr ? 'تسجيل دخول الإدارة / HR' : 'Admin / HR Sign In'}
              </h2>
              <p className="text-muted text-sm" style={{ margin: '6px 0 0' }}>
                {isAr ? 'أدخل بيانات حسابك للوصول إلى لوحة التحكم' : 'Enter your credentials to access the dashboard'}
              </p>
            </div>

            {error && (
              <div
                className="badge badge-rose"
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  borderRadius: 11,
                  marginBottom: 16,
                  justifyContent: 'flex-start',
                }}
              >
                <Icons.AlertCircle size={15} />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="form-group">
                <label className="form-label">{isAr ? 'اسم المستخدم' : 'Username'}</label>
                <div className="login-input-wrap">
                  <span className="login-input-icon">
                    <Icons.User size={16} />
                  </span>
                  <input
                    className="login-input"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={isAr ? 'أدخل اسم المستخدم' : 'Enter username'}
                    required
                    autoFocus
                  />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">{isAr ? 'كلمة المرور' : 'Password'}</label>
                <div className="login-input-wrap">
                  <span className="login-input-icon">
                    <Icons.Lock size={16} />
                  </span>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    className="login-input"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                  />
                  <button
                    type="button"
                    className="login-eye-btn"
                    onClick={() => setShowPassword((s) => !s)}
                    title={showPassword ? (isAr ? 'إخفاء' : 'Hide') : (isAr ? 'إظهار' : 'Show')}
                  >
                    {showPassword ? <Icons.EyeOff size={16} /> : <Icons.Eye size={16} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                disabled={loading}
                style={{
                  padding: '12.5px 18px',
                  marginTop: 4,
                  fontSize: 15,
                  borderRadius: 12,
                  background: 'linear-gradient(135deg, #4f46e5 0%, #0ea5e9 125%)',
                  boxShadow: '0 10px 24px rgba(79, 70, 229, 0.32)',
                }}
              >
                {loading
                  ? (isAr ? 'جاري التحقق...' : 'Signing in...')
                  : (isAr ? 'دخول للوحة التحكم' : 'Sign In to Dashboard')}
              </button>
            </form>

            <div
              style={{
                marginTop: 22,
                paddingTop: 15,
                borderTop: '1px solid #e2e8f0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: 11.5,
                color: '#64748b',
                fontWeight: 600,
              }}
            >
              <span className="flex items-center gap-2">
                <Icons.Check size={14} style={{ color: '#059669' }} />
                {isAr ? 'جلسة مشفّرة بالكامل (JWT)' : 'End-to-End JWT Session'}
              </span>
              <span style={{ color: '#4f46e5', fontWeight: 800 }}>EMC Security</span>
            </div>
          </div>
        </section>
      </main>

      {/* Bottom Footer */}
      <footer className="login-footer-bar">
        <span>© 2026 HR Pro Suite — EMC</span>
        <span style={{ opacity: 0.85 }}>
          {isAr ? 'إدارة الموارد البشرية • البصمة • الرواتب • شيت البنك' : 'HR • Biometrics • Payroll • Bank Sheet'}
        </span>
      </footer>
    </div>
  );
}
