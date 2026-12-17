import React, { useEffect, useState } from 'react';
import { Icons } from '../components/Icons';
import { extractFromNationalId, formatInterviewDateTime } from '../utils/arabicHelpers';

const emptyApp = {
  full_name: '',
  national_id: '',
  birth_date: '',
  gender: 'male',
  phone: '',
  whatsapp_number: '',
  email: '',
  address: '',
  qualification_name: '',
  qualification_institution: '',
  graduation_year: '',
  years_of_experience: '',
  experience_summary: '',
  training_courses: '',
  expected_salary: '',
  cover_letter: '',
};

const TRACK_LABELS = {
  pending: { ar: 'قيد المراجعة من الموارد البشرية', en: 'Pending Review', cls: 'badge-amber' },
  shortlisted: { ar: 'مرشح للمقابلة الشخصية', en: 'Shortlisted for Interview', cls: 'badge-sky' },
  accepted: { ar: 'تم القبول المبدئي', en: 'Accepted', cls: 'badge-emerald' },
  rejected: { ar: 'غير مقبول في هذه المرحلة', en: 'Not Selected', cls: 'badge-rose' },
};

export default function PublicJobsPortalPage({ lang, onToggleLang }) {
  const [company, setCompany] = useState({ name_ar: 'HR Pro Suite', name_en: 'HR Pro Suite' });
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedJob, setSelectedJob] = useState(null);
  const [form, setForm] = useState(emptyApp);
  const [cvFile, setCvFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState(null);
  const [error, setError] = useState('');

  const [trackOpen, setTrackOpen] = useState(false);
  const [trackCode, setTrackCode] = useState('');
  const [trackPhone, setTrackPhone] = useState('');
  const [trackResult, setTrackResult] = useState(null);
  const [trackError, setTrackError] = useState('');

  const isAr = lang === 'ar';

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch('/api/public/jobs');
        const data = await res.json();
        if (data.company) setCompany(data.company);
        setJobs(data.jobs || []);
      } catch {
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const filteredJobs = jobs.filter((j) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return `${j.title} ${j.department_name_ar} ${j.department_name_en} ${j.location} ${j.description}`.toLowerCase().includes(q);
  });

  const handleOpenApply = (job) => {
    setSelectedJob(job);
    setForm(emptyApp);
    setCvFile(null);
    setError('');
    setSubmitResult(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedJob) return;
    if (!cvFile) {
      setError(isAr ? 'يرجى إرفاق السيرة الذاتية (CV) لإتمام التقديم' : 'Please attach your CV before submitting');
      return;
    }
    if (cvFile.size > 2 * 1024 * 1024) {
      setError(isAr ? 'حجم ملف السيرة الذاتية يجب ألا يتجاوز 2 ميجابايت' : 'CV file size must not exceed 2MB');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => {
        if (v !== undefined && v !== null) fd.append(k, String(v));
      });
      fd.append('cv', cvFile);

      const res = await fetch(`/api/public/jobs/${selectedJob.id}/apply`, {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر إرسال الطلب');
      setSubmitResult(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleTrack = async (e) => {
    e.preventDefault();
    setTrackError('');
    setTrackResult(null);
    try {
      const res = await fetch(`/api/public/jobs/track?code=${encodeURIComponent(trackCode)}&phone=${encodeURIComponent(trackPhone)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'لم يتم العثور على الطلب');
      setTrackResult(data);
    } catch (err) {
      setTrackError(err.message);
    }
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)' }}>
      {/* Header */}
      <header
        style={{
          background: 'linear-gradient(135deg, #0b1120 0%, #1e1b4b 55%, #312e81 100%)',
          color: '#fff',
          padding: '22px 24px',
        }}
      >
        <div style={{ maxWidth: 1120, margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <div className="flex items-center gap-3">
            <div className="brand-logo">HR</div>
            <div>
              <div className="brand-title" style={{ fontSize: 19 }}>
                {isAr ? `بوابة التقديم على الوظائف — ${company.name_ar || 'الشركة'}` : `Careers Portal — ${company.name_en || 'Company'}`}
              </div>
              <div className="brand-sub" style={{ color: '#cbd5e1' }}>
                {isAr ? 'استعرض الوظائف المتاحة وقدّم طلب التوظيف مباشرة' : 'Browse open positions and submit your application online'}
              </div>
            </div>
          </div>

          <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setTrackOpen(true)} style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', borderColor: 'rgba(255,255,255,0.25)' }}>
              <Icons.Search size={14} /> {isAr ? 'متابعة حالة طلب' : 'Track Application'}
            </button>
            <button type="button" className="btn btn-outline btn-sm" onClick={onToggleLang} style={{ background: 'rgba(255,255,255,0.1)', color: '#fff', borderColor: 'rgba(255,255,255,0.2)' }}>
              <Icons.Globe size={14} /> {isAr ? 'English' : 'العربية'}
            </button>
          </div>
        </div>
      </header>

      <main style={{ maxWidth: 1120, margin: '0 auto', padding: '24px 16px', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div className="card card-body">
          <div className="flex justify-between items-center" style={{ gap: 12, flexWrap: 'wrap' }}>
            <div className="font-bold">{isAr ? `الوظائف المتاحة حالياً (${filteredJobs.length})` : `Open Positions (${filteredJobs.length})`}</div>
            <input
              className="form-control"
              style={{ maxWidth: 360 }}
              placeholder={isAr ? 'ابحث عن مسمى وظيفي أو قسم أو مدينة...' : 'Search job title, department, or location...'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {loading ? (
          <div className="card card-body" style={{ textAlign: 'center', padding: 36 }}>{isAr ? 'جاري تحميل الوظائف...' : 'Loading positions...'}</div>
        ) : filteredJobs.length === 0 ? (
          <div className="card card-body text-muted" style={{ textAlign: 'center', padding: 48 }}>
            {isAr ? 'لا توجد وظائف مفتوحة للتقديم حالياً' : 'No open jobs available right now'}
          </div>
        ) : (
          <div className="grid-2">
            {filteredJobs.map((j) => (
              <div className="card" key={j.id} style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div className="card-header">
                  <div style={{ minWidth: 0 }}>
                    <div className="flex gap-2 items-center" style={{ flexWrap: 'wrap' }}>
                      <span className="badge badge-indigo">{j.code}</span>
                      <span className="badge badge-emerald">{isAr ? 'متاحة للتقديم' : 'Open'}</span>
                      {j.department_name_ar && <span className="badge badge-slate">{isAr ? j.department_name_ar : j.department_name_en}</span>}
                    </div>
                    <h3 className="card-title" style={{ marginTop: 8, fontSize: 17 }}>{j.title}</h3>
                  </div>
                </div>
                <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: 1 }}>
                  <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                    {j.location && <span className="badge badge-slate">{j.location}</span>}
                    {j.salary_range && <span className="badge badge-indigo">{j.salary_range}</span>}
                    {j.experience_required && <span className="badge badge-sky">{isAr ? `خبرة: ${j.experience_required}` : j.experience_required}</span>}
                    <span className="badge badge-amber">{isAr ? `العدد المطلوب: ${j.vacancies}` : `Vacancies: ${j.vacancies}`}</span>
                  </div>
                  {j.qualification_required && (
                    <div className="text-xs text-muted">
                      <strong>{isAr ? 'المؤهل المطلوب:' : 'Qualification:'}</strong> {j.qualification_required}
                    </div>
                  )}
                  {j.description && <p className="text-sm" style={{ margin: 0, color: '#334155', lineHeight: 1.65 }}>{j.description}</p>}
                  {j.requirements && (
                    <div className="text-xs text-muted" style={{ background: 'var(--surface-subtle)', padding: 10, borderRadius: 8 }}>
                      <strong>{isAr ? 'المتطلبات:' : 'Requirements:'}</strong> {j.requirements}
                    </div>
                  )}
                  <div className="flex justify-between items-center" style={{ marginTop: 'auto', paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                    <span className="text-xs text-muted">
                      {j.deadline ? `${isAr ? 'آخر موعد:' : 'Deadline:'} ${j.deadline}` : (isAr ? 'مفتوح حتى الاكتفاء' : 'Open until filled')}
                    </span>
                    <button className="btn btn-primary btn-sm" onClick={() => handleOpenApply(j)}>
                      <Icons.Send size={14} /> {isAr ? 'تقديم على الوظيفة' : 'Apply Now'}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* APPLY MODAL */}
      {selectedJob && (
        <div className="modal-backdrop" onClick={() => setSelectedJob(null)}>
          <div className="modal-box" style={{ maxWidth: 'min(820px, calc(100vw - 24px))' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 className="modal-title">{isAr ? `التقديم على وظيفة: ${selectedJob.title}` : `Apply: ${selectedJob.title}`}</h3>
                <div className="text-xs text-muted">{selectedJob.code} • {selectedJob.department_name_ar || ''}</div>
              </div>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setSelectedJob(null)}><Icons.X size={16} /></button>
            </div>

            {submitResult ? (
              <div className="modal-body" style={{ textAlign: 'center', padding: 36 }}>
                <div className="badge badge-emerald" style={{ fontSize: 15, padding: '8px 18px', marginBottom: 14 }}>
                  <Icons.Check size={18} /> {isAr ? 'تم استلام طلب التوظيف بنجاح' : 'Application Submitted'}
                </div>
                <h3 style={{ margin: '8px 0' }}>{submitResult.message}</h3>
                <p className="text-sm text-muted">
                  {isAr
                    ? `احتفظ بكود الطلب (${submitResult.applicant_code}) لمتابعة حالة قبولك أو موعد المقابلة في أي وقت.`
                    : `Save your application code (${submitResult.applicant_code}) to track status anytime.`}
                </p>
                <button className="btn btn-primary mt-3" onClick={() => setSelectedJob(null)}>
                  {isAr ? 'العودة لقائمة الوظائف' : 'Back to Jobs'}
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  {error && <div className="badge badge-rose" style={{ width: '100%', padding: '10px 14px', borderRadius: 10 }}>{error}</div>}

                  <div className="grid-3">
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'الاسم الكامل *' : 'Full Name *'}</label>
                      <input className="form-control" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'رقم الهاتف *' : 'Phone *'}</label>
                      <input className="form-control" required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'رقم الواتساب' : 'WhatsApp'}</label>
                      <input className="form-control" value={form.whatsapp_number} onChange={(e) => setForm({ ...form, whatsapp_number: e.target.value })} />
                    </div>
                  </div>

                  <div className="grid-4">
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'الرقم القومي' : 'National ID'}</label>
                      <input
                        className="form-control"
                        value={form.national_id}
                        onChange={(e) => {
                          const nid = e.target.value;
                          const parsed = extractFromNationalId(nid);
                          setForm((prev) => ({
                            ...prev,
                            national_id: nid,
                            birth_date: parsed ? parsed.birth_date : prev.birth_date,
                            gender: parsed ? parsed.gender : prev.gender,
                          }));
                        }}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'تاريخ الميلاد' : 'Birth Date'}</label>
                      <input type="date" className="form-control" value={form.birth_date} onChange={(e) => setForm({ ...form, birth_date: e.target.value })} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'النوع' : 'Gender'}</label>
                      <select className="form-control" value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
                        <option value="male">{isAr ? 'ذكر' : 'Male'}</option>
                        <option value="female">{isAr ? 'أنثى' : 'Female'}</option>
                      </select>
                    </div>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'البريد الإلكتروني' : 'Email'}</label>
                      <input type="email" className="form-control" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                    </div>
                  </div>

                  <div className="grid-2">
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'العنوان' : 'Address'}</label>
                      <input className="form-control" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'الراتب المتوقع' : 'Expected Salary'}</label>
                      <input className="form-control" value={form.expected_salary} onChange={(e) => setForm({ ...form, expected_salary: e.target.value })} />
                    </div>
                  </div>

                  <div className="grid-4">
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'المؤهل الدراسي' : 'Qualification'}</label>
                      <input className="form-control" value={form.qualification_name} onChange={(e) => setForm({ ...form, qualification_name: e.target.value })} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'جهة التخرج' : 'Institution'}</label>
                      <input className="form-control" value={form.qualification_institution} onChange={(e) => setForm({ ...form, qualification_institution: e.target.value })} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'سنة التخرج' : 'Graduation Year'}</label>
                      <input className="form-control" value={form.graduation_year} onChange={(e) => setForm({ ...form, graduation_year: e.target.value })} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'سنوات الخبرة' : 'Experience (Years)'}</label>
                      <input type="number" min="0" step="0.5" className="form-control" value={form.years_of_experience} onChange={(e) => setForm({ ...form, years_of_experience: e.target.value })} />
                    </div>
                  </div>

                  <div className="grid-2">
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'ملخص الخبرات السابقة' : 'Experience Summary'}</label>
                      <textarea rows={2} className="form-control" value={form.experience_summary} onChange={(e) => setForm({ ...form, experience_summary: e.target.value })} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'الدورات التدريبية' : 'Training Courses'}</label>
                      <textarea rows={2} className="form-control" value={form.training_courses} onChange={(e) => setForm({ ...form, training_courses: e.target.value })} />
                    </div>
                  </div>

                  <div className="grid-2">
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'نبذة / رسالة للموارد البشرية' : 'Cover Letter / Notes'}</label>
                      <textarea rows={2} className="form-control" value={form.cover_letter} onChange={(e) => setForm({ ...form, cover_letter: e.target.value })} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'إرفاق السيرة الذاتية CV * (إجباري - بحد أقصى 2MB)' : 'Attach CV * (Required, max 2MB)'}</label>
                      <input type="file" required accept=".pdf,.doc,.docx,.jpg,.jpeg,.png" className="form-control" onChange={(e) => setCvFile(e.target.files?.[0] || null)} />
                    </div>
                  </div>
                </div>

                <div className="modal-footer">
                  <button type="button" className="btn btn-outline" onClick={() => setSelectedJob(null)}>{isAr ? 'إلغاء' : 'Cancel'}</button>
                  <button type="submit" className="btn btn-primary" disabled={submitting}>
                    <Icons.Send size={15} /> {submitting ? (isAr ? 'جاري الإرسال...' : 'Submitting...') : (isAr ? 'إرسال طلب التوظيف' : 'Submit Application')}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* TRACK APPLICATION MODAL */}
      {trackOpen && (
        <div className="modal-backdrop" onClick={() => setTrackOpen(false)}>
          <div className="modal-box" style={{ maxWidth: 'min(520px, calc(100vw - 24px))' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">{isAr ? 'متابعة حالة طلب التوظيف' : 'Track Your Application'}</h3>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setTrackOpen(false)}><Icons.X size={16} /></button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <form onSubmit={handleTrack} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="form-group">
                  <label className="form-label">{isAr ? 'كود الطلب (مثال: APP-1001)' : 'Application Code'}</label>
                  <input className="form-control" required placeholder="APP-1001" value={trackCode} onChange={(e) => setTrackCode(e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label">{isAr ? 'رقم الهاتف المسجل بالطلب' : 'Registered Phone'}</label>
                  <input className="form-control" required value={trackPhone} onChange={(e) => setTrackPhone(e.target.value)} />
                </div>
                <button type="submit" className="btn btn-primary">{isAr ? 'استعلام عن الحالة' : 'Check Status'}</button>
              </form>

              {trackError && <div className="badge badge-rose" style={{ padding: '10px 14px', borderRadius: 10 }}>{trackError}</div>}
              {trackResult && (
                <div style={{ padding: 14, borderRadius: 12, background: 'var(--surface-subtle)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div className="font-bold">{trackResult.full_name} — {trackResult.job_title}</div>
                  <div>
                    <span className={`badge ${(TRACK_LABELS[trackResult.status] || TRACK_LABELS.pending).cls}`}>
                      {isAr ? (TRACK_LABELS[trackResult.status] || TRACK_LABELS.pending).ar : (TRACK_LABELS[trackResult.status] || TRACK_LABELS.pending).en}
                    </span>
                  </div>
                  {trackResult.interview_date && (
                    <div className="text-sm">{isAr ? 'موعد المقابلة:' : 'Interview Date:'} <strong>{formatInterviewDateTime(trackResult.interview_date, isAr)}</strong></div>
                  )}
                  {trackResult.review_notes && (
                    <div className="text-xs text-muted">{isAr ? 'ملاحظات الموارد البشرية:' : 'HR Notes:'} {trackResult.review_notes}</div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
