import React, { useState } from 'react';
import { employeeApiFetch, setEmployeeToken } from '../api';
import { Icons } from '../components/Icons';

export default function EmployeeLoginPage({ onEmployeeLogin, lang, onToggleLang }) {
  const [nationalId, setNationalId] = useState('');
  const [step, setStep] = useState('national_id'); // 'national_id' | 'setup_password' | 'enter_password'
  const [empInfo, setEmpInfo] = useState(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const isAr = lang === 'ar';

  const checkNationalId = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const info = await employeeApiFetch('/api/employee-portal/check-national-id', {
        method: 'POST',
        body: { national_id: nationalId.trim() },
      });
      setEmpInfo(info);
      setPassword('');
      setConfirmPassword('');
      setStep(info.needsPasswordSetup ? 'setup_password' : 'enter_password');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const submitSetup = async (e) => {
    e.preventDefault();
    setError('');
    if (password.length < 6) {
      return setError(isAr ? 'يجب أن لا تقل كلمة المرور عن 6 أحرف' : 'Password must be at least 6 characters');
    }
    if (password !== confirmPassword) {
      return setError(isAr ? 'كلمة المرور وتأكيدها غير متطابقين' : 'Passwords do not match');
    }
    setLoading(true);
    try {
      const data = await employeeApiFetch('/api/employee-portal/setup-password', {
        method: 'POST',
        body: { national_id: nationalId.trim(), password, confirm_password: confirmPassword },
      });
      setEmployeeToken(data.token);
      onEmployeeLogin(data.employee);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const submitLogin = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await employeeApiFetch('/api/employee-portal/login', {
        method: 'POST',
        body: { national_id: nationalId.trim(), password },
      });
      setEmployeeToken(data.token);
      onEmployeeLogin(data.employee);
    } catch (err) {
      if (err.data?.needsPasswordSetup) {
        setStep('setup_password');
      }
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'radial-gradient(circle at top right, #0d9488 0%, #0f766e 32%, #064e3b 72%, #022c22 100%)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '24px 20px',
      }}
    >
      {/* Top Minimal Bar */}
      <div
        style={{
          maxWidth: 960,
          width: '100%',
          margin: '0 auto',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div className="flex items-center gap-3" style={{ color: '#fff' }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 14,
              background: 'rgba(255,255,255,0.18)',
              backdropFilter: 'blur(10px)',
              border: '1px solid rgba(255,255,255,0.28)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icons.Users size={22} />
          </div>
          <div>
            <div style={{ fontSize: 18, fontWeight: 800 }}>
              {isAr ? 'بوابة الموظفين للخدمة الذاتية' : 'Employee Self-Service Portal'}
            </div>
            <div style={{ fontSize: 12, color: '#99f6e4' }}>
              {isAr ? 'تقديم الإجازات والأذونات ومتابعة الطلبات' : 'Leaves, Permissions & Request Tracking'}
            </div>
          </div>
        </div>

        <button
          type="button"
          className="btn btn-sm"
          onClick={onToggleLang}
          style={{
            background: 'rgba(255,255,255,0.14)',
            color: '#fff',
            border: '1px solid rgba(255,255,255,0.25)',
          }}
        >
          <Icons.Globe size={15} /> {isAr ? 'English' : 'العربية'}
        </button>
      </div>

      {/* Centered Elevated Card */}
      <div style={{ maxWidth: 490, width: '100%', margin: '28px auto' }}>
        <div
          style={{
            background: 'rgba(255,255,255,0.97)',
            borderRadius: 24,
            padding: '32px 28px',
            boxShadow: '0 24px 60px rgba(2, 44, 34, 0.45)',
            border: '1px solid rgba(255,255,255,0.6)',
          }}
        >
          {/* Stepper Indicator */}
          <div className="flex items-center gap-2" style={{ marginBottom: 22 }}>
            <div
              style={{
                flex: 1,
                padding: '8px 12px',
                borderRadius: 10,
                fontSize: 12.5,
                fontWeight: 700,
                textAlign: 'center',
                background: step === 'national_id' ? '#0d9488' : '#ccfbf1',
                color: step === 'national_id' ? '#fff' : '#0f766e',
              }}
            >
              1. {isAr ? 'الرقم القومي' : 'National ID'}
            </div>
            <div
              style={{
                flex: 1,
                padding: '8px 12px',
                borderRadius: 10,
                fontSize: 12.5,
                fontWeight: 700,
                textAlign: 'center',
                background: step !== 'national_id' ? '#0d9488' : '#f1f5f9',
                color: step !== 'national_id' ? '#fff' : '#64748b',
              }}
            >
              2. {step === 'setup_password' ? (isAr ? 'تعيين كلمة المرور' : 'Set Password') : (isAr ? 'كلمة المرور' : 'Password')}
            </div>
          </div>

          <div style={{ textAlign: 'center', marginBottom: 20 }}>
            <h1 style={{ margin: 0, fontSize: 23, fontWeight: 800, color: '#0f172a' }}>
              {step === 'national_id'
                ? (isAr ? 'أهلاً بك في بوابة الموظف' : 'Welcome to Employee Portal')
                : step === 'setup_password'
                ? (isAr ? 'تفعيل الحساب لأول مرة' : 'First-Time Account Setup')
                : (isAr ? 'تسجيل دخول الموظف' : 'Employee Sign In')}
            </h1>
            <p className="text-sm text-muted" style={{ margin: '6px 0 0' }}>
              {step === 'national_id'
                ? (isAr ? 'أدخل رقمك القومي للوصول إلى الإجازات والأذونات' : 'Enter your National ID to submit leaves & permissions')
                : step === 'setup_password'
                ? (isAr ? 'أنشئ كلمة مرور خاصة بك وأكدها لإتمام الدخول' : 'Create and confirm your personal password')
                : (isAr ? 'أدخل كلمة المرور الخاصة بك للمتابعة' : 'Enter your personal password to continue')}
            </p>
          </div>

          {/* Service Highlights */}
          {step === 'national_id' && (
            <div className="flex gap-2" style={{ justifyContent: 'center', flexWrap: 'wrap', marginBottom: 18 }}>
              <span className="badge badge-emerald">{isAr ? 'إجازة عارضة' : 'Casual'}</span>
              <span className="badge badge-sky">{isAr ? 'إجازة اعتيادي' : 'Annual'}</span>
              <span className="badge badge-amber">{isAr ? 'إجازة مرضي' : 'Sick'}</span>
              <span className="badge badge-indigo">{isAr ? 'الأذونات' : 'Permissions'}</span>
            </div>
          )}

          {error && (
            <div
              className="badge badge-rose"
              style={{ width: '100%', padding: '10px 14px', borderRadius: 12, marginBottom: 16, justifyContent: 'flex-start', whiteSpace: 'normal' }}
            >
              {error}
            </div>
          )}

          {empInfo && step !== 'national_id' && (
            <div
              style={{
                padding: '12px 16px',
                borderRadius: 14,
                background: 'linear-gradient(135deg, #f0fdfa 0%, #ecfdf5 100%)',
                border: '1px solid #99f6e4',
                marginBottom: 16,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <div>
                <div style={{ fontWeight: 800, fontSize: 15, color: '#0f766e' }}>{empInfo.full_name}</div>
                <div className="text-xs text-muted" style={{ marginTop: 2 }}>
                  {empInfo.emp_code} • {empInfo.department_name_ar || empInfo.job_title}
                </div>
              </div>
              <span className="badge badge-emerald">{isAr ? 'موظف نشط' : 'Verified'}</span>
            </div>
          )}

          {step === 'national_id' && (
            <form onSubmit={checkNationalId} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="form-group">
                <label className="form-label">{isAr ? 'الرقم القومي (14 رقم)' : 'National ID'}</label>
                <input
                  className="form-control"
                  style={{ padding: '12px 14px', fontSize: 15, letterSpacing: '0.04em' }}
                  placeholder={isAr ? 'أدخل الرقم القومي هنا...' : 'Enter your National ID...'}
                  value={nationalId}
                  onChange={(e) => setNationalId(e.target.value)}
                  required
                  autoFocus
                />
              </div>

              <button
                type="submit"
                className="btn"
                disabled={loading}
                style={{
                  background: 'linear-gradient(135deg, #0d9488 0%, #059669 100%)',
                  color: '#fff',
                  padding: '12px 18px',
                  fontSize: 15,
                  borderRadius: 12,
                }}
              >
                {loading ? '...' : (isAr ? 'متابعة بالرقم القومي' : 'Continue')}
              </button>
            </form>
          )}

          {step === 'setup_password' && (
            <form onSubmit={submitSetup} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="form-group">
                <label className="form-label">{isAr ? 'كلمة المرور الجديدة (6 أحرف على الأقل)' : 'New Password (min 6 chars)'}</label>
                <input
                  type="password"
                  className="form-control"
                  style={{ padding: '11px 14px' }}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoFocus
                />
              </div>
              <div className="form-group">
                <label className="form-label">{isAr ? 'تأكيد كلمة المرور' : 'Confirm Password'}</label>
                <input
                  type="password"
                  className="form-control"
                  style={{ padding: '11px 14px' }}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                />
              </div>
              <div className="flex gap-2 mt-2">
                <button type="button" className="btn btn-outline" onClick={() => { setStep('national_id'); setError(''); }}>
                  {isAr ? 'رجوع' : 'Back'}
                </button>
                <button
                  type="submit"
                  className="btn btn-emerald"
                  disabled={loading}
                  style={{ flex: 1, padding: '11px 16px' }}
                >
                  {loading ? '...' : (isAr ? 'حفظ كلمة المرور والدخول' : 'Save & Sign In')}
                </button>
              </div>
            </form>
          )}

          {step === 'enter_password' && (
            <form onSubmit={submitLogin} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="form-group">
                <label className="form-label">{isAr ? 'كلمة المرور' : 'Password'}</label>
                <input
                  type="password"
                  className="form-control"
                  style={{ padding: '11px 14px' }}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoFocus
                />
              </div>
              <div className="flex gap-2">
                <button type="button" className="btn btn-outline" onClick={() => { setStep('national_id'); setError(''); }}>
                  {isAr ? 'تغيير الرقم القومي' : 'Change ID'}
                </button>
                <button
                  type="submit"
                  className="btn"
                  disabled={loading}
                  style={{
                    flex: 1,
                    background: 'linear-gradient(135deg, #0d9488 0%, #059669 100%)',
                    color: '#fff',
                    padding: '11px 16px',
                  }}
                >
                  {loading ? '...' : (isAr ? 'دخول لحسابي' : 'Sign In')}
                </button>
              </div>
              <div className="text-xs text-muted" style={{ textAlign: 'center', marginTop: 4 }}>
                {isAr
                  ? 'هل نسيت كلمة المرور؟ تواصل مع الموارد البشرية لإعادة تعيينها وستتمكن من إنشاء كلمة مرور جديدة فوراً.'
                  : 'Forgot password? Ask HR to reset it so you can create a new password.'}
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Footer */}
      <div style={{ textAlign: 'center', fontSize: 12, color: '#99f6e4' }}>
        {isAr ? 'بوابة الموظفين الآمنة — جميع الطلبات تُرسل مباشرة لإدارة الموارد البشرية' : 'Secure Employee Self-Service Portal'}
      </div>
    </div>
  );
}
