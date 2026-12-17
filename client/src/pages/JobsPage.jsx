import React, { useEffect, useState } from 'react';
import { apiFetch, downloadFile } from '../api';
import { Icons } from '../components/Icons';

const emptyJob = {
  code: '',
  title: '',
  department_id: '',
  employment_type: 'full_time',
  location: '',
  vacancies: 1,
  salary_range: '',
  experience_required: '',
  qualification_required: '',
  description: '',
  requirements: '',
  deadline: '',
  status: 'open',
};

const APP_STATUS_BADGE = {
  pending: { ar: 'جديد / قيد المراجعة', en: 'Pending', cls: 'badge-amber' },
  shortlisted: { ar: 'قائمة مختصرة / مقابلة', en: 'Shortlisted', cls: 'badge-sky' },
  accepted: { ar: 'مقبول', en: 'Accepted', cls: 'badge-emerald' },
  rejected: { ar: 'غير مقبول', en: 'Rejected', cls: 'badge-rose' },
};

export default function JobsPage({ lang, user, notify, onOpenEmployeePage }) {
  const [tab, setTab] = useState('postings'); // postings | applicants | accepted | rejected | archive
  const [jobs, setJobs] = useState([]);
  const [applications, setApplications] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [jobFilter, setJobFilter] = useState('');
  const [search, setSearch] = useState('');

  const [jobModal, setJobModal] = useState(false);
  const [editingJobId, setEditingJobId] = useState(null);
  const [jobForm, setJobForm] = useState(emptyJob);
  const [savingJob, setSavingJob] = useState(false);

  const [selectedApp, setSelectedApp] = useState(null);
  const [reviewForm, setReviewForm] = useState({ status: 'pending', review_notes: '', interview_date: '', interview_time: '' });
  const [savingReview, setSavingReview] = useState(false);

  const isAr = lang === 'ar';
  const canManage = user.role === 'admin' || user.permissions?.includes('recruitment.manage');
  const canHire = user.role === 'admin' || user.permissions?.includes('employees.manage');
  const portalUrl = `${window.location.origin}/jobs`;

  const loadAll = async () => {
    try {
      const [jobsData, appsData, deptData] = await Promise.all([
        apiFetch('/api/jobs'),
        apiFetch('/api/jobs/applications'),
        apiFetch('/api/departments'),
      ]);
      setJobs(jobsData);
      setApplications(appsData);
      setDepartments(deptData);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const activeJobs = jobs.filter((j) => j.status !== 'archived');
  const archivedJobs = jobs.filter((j) => j.status === 'archived');

  const filterApps = (list) =>
    list.filter((a) => {
      if (jobFilter && String(a.job_id) !== String(jobFilter)) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${a.full_name} ${a.applicant_code} ${a.phone} ${a.national_id} ${a.qualification_name} ${a.job_title}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

  const pendingApps = filterApps(applications.filter((a) => a.status === 'pending' || a.status === 'shortlisted'));
  const acceptedApps = filterApps(applications.filter((a) => a.status === 'accepted'));
  const rejectedApps = filterApps(applications.filter((a) => a.status === 'rejected'));

  const openAddJob = () => {
    setEditingJobId(null);
    setJobForm({
      ...emptyJob,
      code: `JOB-${101 + jobs.length}`,
      department_id: departments[0]?.id || '',
    });
    setJobModal(true);
  };

  const openEditJob = (job) => {
    setEditingJobId(job.id);
    setJobForm({
      ...emptyJob,
      ...job,
      department_id: job.department_id || '',
    });
    setJobModal(true);
  };

  const handleSaveJob = async (e) => {
    e.preventDefault();
    setSavingJob(true);
    try {
      if (editingJobId) {
        await apiFetch(`/api/jobs/${editingJobId}`, { method: 'PUT', body: jobForm });
        notify(isAr ? 'تم تعديل إعلان الوظيفة' : 'Job updated');
      } else {
        await apiFetch('/api/jobs', { method: 'POST', body: jobForm });
        notify(isAr ? 'تم نشر إعلان الوظيفة بنجاح' : 'Job posting created');
      }
      setJobModal(false);
      loadAll();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSavingJob(false);
    }
  };

  const changeJobStatus = async (job, status) => {
    try {
      await apiFetch(`/api/jobs/${job.id}`, { method: 'PUT', body: { status } });
      notify(
        status === 'archived'
          ? (isAr ? 'تم نقل الوظيفة إلى أرشيف الوظائف' : 'Job archived')
          : status === 'open'
            ? (isAr ? 'تم فتح الإعلان على بوابة التقديمات' : 'Job opened')
            : (isAr ? 'تم إغلاق التقديم مؤقتاً' : 'Job closed')
      );
      loadAll();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const deleteJob = async (job) => {
    if (!window.confirm(isAr ? `حذف إعلان "${job.title}" وجميع طلباته نهائياً؟` : `Delete "${job.title}" permanently?`)) return;
    try {
      await apiFetch(`/api/jobs/${job.id}`, { method: 'DELETE' });
      notify(isAr ? 'تم حذف الإعلان' : 'Job deleted');
      loadAll();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const openAppModal = (appRow) => {
    setSelectedApp(appRow);
    const rawInterview = String(appRow.interview_date || '');
    const [dPart, tPart] = rawInterview.includes(' ') ? rawInterview.split(' ') : [rawInterview, ''];
    setReviewForm({
      status: appRow.status || 'pending',
      review_notes: appRow.review_notes || '',
      interview_date: dPart || '',
      interview_time: tPart || '',
    });
  };

  const updateAppStatus = async (id, status, notesOverride, interviewOverride) => {
    const combinedInterview =
      interviewOverride !== undefined
        ? interviewOverride
        : reviewForm.interview_date
          ? (reviewForm.interview_time ? `${reviewForm.interview_date} ${reviewForm.interview_time}` : reviewForm.interview_date)
          : '';

    if (status === 'shortlisted' && !String(combinedInterview).trim()) {
      notify(isAr ? 'يرجى تحديد تاريخ المقابلة أولاً ليتم إرساله تلقائياً في رسالة الواتساب' : 'Please set the interview date first', 'error');
      return;
    }

    setSavingReview(true);
    try {
      const res = await apiFetch(`/api/jobs/applications/${id}/status`, {
        method: 'PATCH',
        body: {
          status,
          review_notes: notesOverride !== undefined ? notesOverride : reviewForm.review_notes,
          interview_date: combinedInterview,
        },
      });
      if (status === 'shortlisted') {
        if (res.autoWhatsApp?.ok && res.autoWhatsApp?.status === 'sent') {
          notify(isAr ? 'تم ترشيح المتقدم وإرسال رسالة واتساب تلقائية بموعد المقابلة بنجاح!' : 'Shortlisted & WhatsApp interview message sent!');
        } else if (res.autoWhatsApp?.waUrl) {
          notify(
            isAr
              ? 'تم ترشيح المتقدم للمقابلة (واتساب التلقائي غير مربوط — تم فتح رابط الإرسال المباشر)'
              : 'Shortlisted (opened direct WhatsApp link)',
            'info'
          );
          window.open(res.autoWhatsApp.waUrl, '_blank', 'noopener,noreferrer');
        } else if (res.autoWhatsApp && !res.autoWhatsApp.ok) {
          notify(res.autoWhatsApp.error || (isAr ? 'تم الترشيح ولكن تعذر إرسال الواتساب تلقائياً' : 'Shortlisted, WhatsApp failed'), 'error');
        } else {
          notify(isAr ? 'تم ترشيح المتقدم للمقابلة' : 'Applicant shortlisted');
        }
      } else {
        notify(
          status === 'accepted'
            ? (isAr ? 'تم قبول المتقدم ونقله لقائمة المقبولين' : 'Applicant accepted')
            : status === 'rejected'
              ? (isAr ? 'تم نقل المتقدم لقائمة الغير مقبولين' : 'Applicant rejected')
              : (isAr ? 'تم تحديث حالة الطلب' : 'Status updated')
        );
      }
      setSelectedApp(null);
      loadAll();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSavingReview(false);
    }
  };

  const convertToEmployee = async (appRow) => {
    if (!window.confirm(isAr ? `هل تريد تعيين "${appRow.full_name}" كموظف رسمي في قاعدة بيانات الموظفين؟` : `Convert "${appRow.full_name}" to employee?`)) return;
    try {
      const res = await apiFetch(`/api/jobs/applications/${appRow.id}/convert-to-employee`, { method: 'POST', body: {} });
      notify(isAr ? `تم التعيين بنجاح بكود موظف ${res.emp_code} ورقم بصمة #${res.biometric_id}` : `Hired as ${res.emp_code}`);
      setSelectedApp(null);
      loadAll();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const deleteApplication = async (appRow) => {
    if (!window.confirm(isAr ? `حذف طلب المتقدم "${appRow.full_name}"؟` : `Delete application?`)) return;
    try {
      await apiFetch(`/api/jobs/applications/${appRow.id}`, { method: 'DELETE' });
      notify(isAr ? 'تم حذف الطلب' : 'Application deleted');
      setSelectedApp(null);
      loadAll();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const renderAppsTable = (list, mode) => (
    <div className="card">
      <div className="card-body" style={{ paddingBottom: 12 }}>
        <div className="grid-2">
          <div className="form-group">
            <input
              className="form-control"
              placeholder={isAr ? 'بحث بالاسم، كود الطلب، الهاتف، المؤهل أو الوظيفة...' : 'Search name, code, phone, qualification...'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="form-group">
            <select className="form-control" value={jobFilter} onChange={(e) => setJobFilter(e.target.value)}>
              <option value="">{isAr ? 'كل الوظائف المعلنة' : 'All Job Postings'}</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>{j.title} ({j.code})</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>{isAr ? 'الكود' : 'Code'}</th>
              <th>{isAr ? 'اسم المتقدم' : 'Applicant Name'}</th>
              <th>{isAr ? 'الوظيفة المتقدم لها' : 'Job'}</th>
              <th>{isAr ? 'المؤهل والخبرة' : 'Qualification & Exp'}</th>
              <th>{isAr ? 'التواصل' : 'Contact'}</th>
              <th>{isAr ? 'الحالة' : 'Status'}</th>
              <th>{isAr ? 'الإجراءات' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody>
            {list.map((a) => {
              const st = APP_STATUS_BADGE[a.status] || APP_STATUS_BADGE.pending;
              return (
                <tr key={a.id}>
                  <td><span className="badge badge-slate">{a.applicant_code}</span></td>
                  <td>
                    <button
                      type="button"
                      onClick={() => openAppModal(a)}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        cursor: 'pointer',
                        color: 'var(--primary)',
                        fontWeight: 700,
                        fontSize: 'inherit',
                        fontFamily: 'inherit',
                        textAlign: 'start',
                        textDecoration: 'underline',
                        textUnderlineOffset: 3,
                      }}
                    >
                      {a.full_name}
                    </button>
                    <div className="text-xs text-muted">{a.created_at?.slice(0, 16)}</div>
                  </td>
                  <td>
                    <div className="font-bold text-sm">{a.job_title}</div>
                    <div className="text-xs text-muted">{a.department_name_ar || '—'}</div>
                  </td>
                  <td>
                    <div className="text-sm">{a.qualification_name || '—'}</div>
                    <div className="text-xs text-muted">{a.years_of_experience || 0} {isAr ? 'سنوات خبرة' : 'yrs exp'}</div>
                  </td>
                  <td className="text-xs">
                    <div className="font-bold">{a.phone}</div>
                    {a.email && <div className="text-muted">{a.email}</div>}
                  </td>
                  <td>
                    <span className={`badge ${st.cls}`}>{isAr ? st.ar : st.en}</span>
                    {a.hired_employee_id && (
                      <div style={{ marginTop: 4 }}>
                        <span className="badge badge-indigo">{isAr ? 'تم التعيين كموظف' : 'Hired'}</span>
                      </div>
                    )}
                  </td>
                  <td>
                    <div className="flex gap-1" style={{ flexWrap: 'wrap' }}>
                      <button className="btn btn-outline btn-sm" onClick={() => openAppModal(a)} title={isAr ? 'عرض الملف' : 'View'}>
                        <Icons.FileText size={14} />
                      </button>
                      {canManage && mode === 'applicants' && (
                        <>
                          <button className="btn btn-outline btn-sm" onClick={() => openAppModal(a)} title={isAr ? 'ترشيح للمقابلة وإرسال واتساب' : 'Shortlist for Interview'}>
                            <Icons.Message size={14} />
                          </button>
                          <button className="btn btn-emerald btn-sm" onClick={() => updateAppStatus(a.id, 'accepted', a.review_notes, a.interview_date)} title={isAr ? 'قبول' : 'Accept'}>
                            <Icons.Check size={14} />
                          </button>
                          <button className="btn btn-rose btn-sm" onClick={() => updateAppStatus(a.id, 'rejected', a.review_notes, a.interview_date)} title={isAr ? 'رفض' : 'Reject'}>
                            <Icons.X size={14} />
                          </button>
                        </>
                      )}
                      {canHire && mode === 'accepted' && !a.hired_employee_id && (
                        <button className="btn btn-primary btn-sm" onClick={() => convertToEmployee(a)}>
                          <Icons.Users size={14} /> {isAr ? 'تعيين كموظف' : 'Hire'}
                        </button>
                      )}
                      {canManage && mode === 'rejected' && (
                        <button className="btn btn-outline btn-sm" onClick={() => updateAppStatus(a.id, 'pending', a.review_notes, a.interview_date)}>
                          <Icons.Refresh size={14} /> {isAr ? 'إعادة للمراجعة' : 'Reconsider'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {list.length === 0 && (
              <tr>
                <td colSpan={7} className="text-muted" style={{ textAlign: 'center', padding: 28 }}>
                  {isAr ? 'لا توجد طلبات في هذا القسم حالياً' : 'No applications in this section'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Public Portal Banner */}
      <div
        className="card card-body"
        style={{
          background: 'linear-gradient(135deg, #eef2ff 0%, #f0f9ff 100%)',
          border: '1px solid #c7d2fe',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 14,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div className="font-bold" style={{ color: 'var(--primary)' }}>
            {isAr ? 'بوابة التقديمات العامة للوظائف (متاحة لأي متقدم دون تسجيل دخول)' : 'Public Job Application Portal'}
          </div>
          <div className="text-xs text-muted" style={{ marginTop: 4, overflowWrap: 'anywhere' }}>
            {isAr ? 'رابط التقديم المباشر:' : 'Direct Portal URL:'} <strong dir="ltr">{portalUrl}</strong>
          </div>
        </div>
        <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
          <button
            className="btn btn-outline btn-sm"
            onClick={() => {
              navigator.clipboard?.writeText(portalUrl);
              notify(isAr ? 'تم نسخ رابط بوابة التقديمات' : 'Portal URL copied');
            }}
          >
            <Icons.Globe size={14} /> {isAr ? 'نسخ رابط البوابة' : 'Copy Link'}
          </button>
          <a className="btn btn-primary btn-sm" href="/jobs" target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}>
            <Icons.Globe size={14} /> {isAr ? 'فتح بوابة التقديمات' : 'Open Application Portal'}
          </a>
        </div>
      </div>

      {/* Tabs & Add Job */}
      <div className="flex justify-between items-center" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div className="tabs">
          <button className={`tab-btn ${tab === 'postings' ? 'active' : ''}`} onClick={() => setTab('postings')}>
            {isAr ? `إعلانات الوظائف (${activeJobs.length})` : `Job Postings (${activeJobs.length})`}
          </button>
          <button className={`tab-btn ${tab === 'applicants' ? 'active' : ''}`} onClick={() => setTab('applicants')}>
            {isAr ? `المتقدمين للوظائف (${applications.filter((a) => a.status === 'pending' || a.status === 'shortlisted').length})` : `Applicants`}
          </button>
          <button className={`tab-btn ${tab === 'accepted' ? 'active' : ''}`} onClick={() => setTab('accepted')}>
            {isAr ? `المقبولين (${applications.filter((a) => a.status === 'accepted').length})` : `Accepted`}
          </button>
          <button className={`tab-btn ${tab === 'rejected' ? 'active' : ''}`} onClick={() => setTab('rejected')}>
            {isAr ? `الغير مقبولين (${applications.filter((a) => a.status === 'rejected').length})` : `Rejected`}
          </button>
          <button className={`tab-btn ${tab === 'archive' ? 'active' : ''}`} onClick={() => setTab('archive')}>
            {isAr ? `أرشيف الوظائف (${archivedJobs.length})` : `Jobs Archive (${archivedJobs.length})`}
          </button>
        </div>

        {canManage && (
          <button className="btn btn-primary" onClick={openAddJob}>
            <Icons.Plus size={16} /> {isAr ? 'إضافة إعلان وظيفة جديد' : 'New Job Posting'}
          </button>
        )}
      </div>

      {/* TAB 1: ACTIVE / CLOSED JOB POSTINGS */}
      {tab === 'postings' && (
        <div className="grid-2">
          {activeJobs.map((j) => (
            <div className="card" key={j.id}>
              <div className="card-header">
                <div style={{ minWidth: 0 }}>
                  <div className="flex gap-2 items-center" style={{ flexWrap: 'wrap' }}>
                    <span className="badge badge-slate">{j.code}</span>
                    <span className={`badge ${j.status === 'open' ? 'badge-emerald' : 'badge-amber'}`}>
                      {j.status === 'open' ? (isAr ? 'مفتوحة للتقديم' : 'Open') : (isAr ? 'مغلقة مؤقتاً' : 'Closed')}
                    </span>
                  </div>
                  <div className="font-bold" style={{ fontSize: 16, marginTop: 6 }}>{j.title}</div>
                  <div className="text-xs text-muted" style={{ marginTop: 3 }}>
                    {j.department_name_ar || '—'} • {j.location || '—'} • {isAr ? `العدد المطلوب: ${j.vacancies}` : `Vacancies: ${j.vacancies}`}
                  </div>
                </div>
              </div>
              <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                  {j.salary_range && <span className="badge badge-indigo">{j.salary_range}</span>}
                  {j.experience_required && <span className="badge badge-sky">{isAr ? `خبرة: ${j.experience_required}` : j.experience_required}</span>}
                  {j.qualification_required && <span className="badge badge-slate">{j.qualification_required}</span>}
                </div>
                {j.description && <p className="text-sm text-muted" style={{ margin: 0 }}>{j.description}</p>}
                <div className="flex gap-2" style={{ flexWrap: 'wrap', paddingTop: 6, borderTop: '1px solid var(--border)' }}>
                  <span className="badge badge-amber">{isAr ? `قيد المراجعة: ${j.pending_count || 0}` : `Pending: ${j.pending_count || 0}`}</span>
                  <span className="badge badge-emerald">{isAr ? `مقبولون: ${j.accepted_count || 0}` : `Accepted: ${j.accepted_count || 0}`}</span>
                  <span className="badge badge-rose">{isAr ? `غير مقبولين: ${j.rejected_count || 0}` : `Rejected: ${j.rejected_count || 0}`}</span>
                </div>
                {canManage && (
                  <div className="flex gap-2 mt-2" style={{ flexWrap: 'wrap' }}>
                    <button className="btn btn-outline btn-sm" onClick={() => openEditJob(j)}>
                      <Icons.Edit size={14} /> {isAr ? 'تعديل' : 'Edit'}
                    </button>
                    {j.status === 'open' ? (
                      <button className="btn btn-outline btn-sm" onClick={() => changeJobStatus(j, 'closed')}>
                        {isAr ? 'إغلاق التقديم' : 'Close'}
                      </button>
                    ) : (
                      <button className="btn btn-emerald btn-sm" onClick={() => changeJobStatus(j, 'open')}>
                        {isAr ? 'فتح التقديم' : 'Reopen'}
                      </button>
                    )}
                    <button className="btn btn-outline btn-sm" onClick={() => changeJobStatus(j, 'archived')}>
                      {isAr ? 'نقل للأرشيف' : 'Archive'}
                    </button>
                    <button className="btn btn-outline btn-sm" style={{ color: 'var(--rose)' }} onClick={() => deleteJob(j)}>
                      <Icons.Trash size={14} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
          {activeJobs.length === 0 && (
            <div className="card card-body text-muted" style={{ gridColumn: '1 / -1', textAlign: 'center', padding: 36 }}>
              {isAr ? 'لا توجد إعلانات وظائف مفتوحة حالياً' : 'No job postings found'}
            </div>
          )}
        </div>
      )}

      {/* TABS 2, 3, 4 */}
      {tab === 'applicants' && renderAppsTable(pendingApps, 'applicants')}
      {tab === 'accepted' && renderAppsTable(acceptedApps, 'accepted')}
      {tab === 'rejected' && renderAppsTable(rejectedApps, 'rejected')}

      {/* TAB 5: ARCHIVED JOBS */}
      {tab === 'archive' && (
        <div className="card">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{isAr ? 'الكود' : 'Code'}</th>
                  <th>{isAr ? 'الوظيفة' : 'Title'}</th>
                  <th>{isAr ? 'القسم' : 'Department'}</th>
                  <th>{isAr ? 'إجمالي المتقدمين' : 'Total Applicants'}</th>
                  <th>{isAr ? 'المقبولين' : 'Accepted'}</th>
                  <th>{isAr ? 'الإجراءات' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody>
                {archivedJobs.map((j) => (
                  <tr key={j.id}>
                    <td><span className="badge badge-slate">{j.code}</span></td>
                    <td className="font-bold">{j.title}</td>
                    <td>{j.department_name_ar || '—'}</td>
                    <td><span className="badge badge-indigo">{j.total_applicants || 0}</span></td>
                    <td><span className="badge badge-emerald">{j.accepted_count || 0}</span></td>
                    <td>
                      {canManage && (
                        <div className="flex gap-2">
                          <button className="btn btn-outline btn-sm" onClick={() => changeJobStatus(j, 'open')}>
                            <Icons.Refresh size={14} /> {isAr ? 'إعادة فتح الإعلان' : 'Restore'}
                          </button>
                          <button className="btn btn-outline btn-sm" style={{ color: 'var(--rose)' }} onClick={() => deleteJob(j)}>
                            <Icons.Trash size={14} />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
                {archivedJobs.length === 0 && (
                  <tr>
                    <td colSpan={6} className="text-muted" style={{ textAlign: 'center', padding: 28 }}>
                      {isAr ? 'أرشيف الوظائف فارغ حالياً' : 'No archived jobs'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ADD / EDIT JOB MODAL */}
      {jobModal && (
        <div className="modal-backdrop" onClick={() => setJobModal(false)}>
          <div className="modal-box" style={{ maxWidth: 'min(760px, calc(100vw - 24px))' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">{editingJobId ? (isAr ? 'تعديل إعلان وظيفة' : 'Edit Job Posting') : (isAr ? 'إعلان وظيفة جديد' : 'New Job Posting')}</h3>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setJobModal(false)}><Icons.X size={16} /></button>
            </div>
            <form onSubmit={handleSaveJob} style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="grid-3">
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'كود الوظيفة' : 'Job Code'}</label>
                    <input className="form-control" required value={jobForm.code} onChange={(e) => setJobForm({ ...jobForm, code: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'المسمى الوظيفي المطلوب *' : 'Job Title *'}</label>
                    <input className="form-control" required value={jobForm.title} onChange={(e) => setJobForm({ ...jobForm, title: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'القسم' : 'Department'}</label>
                    <select className="form-control" value={jobForm.department_id} onChange={(e) => setJobForm({ ...jobForm, department_id: e.target.value })}>
                      <option value="">{isAr ? '— عام —' : '— General —'}</option>
                      {departments.map((d) => <option key={d.id} value={d.id}>{isAr ? d.name_ar : d.name_en}</option>)}
                    </select>
                  </div>
                </div>

                <div className="grid-4">
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'نوع التعاقد' : 'Employment Type'}</label>
                    <select className="form-control" value={jobForm.employment_type} onChange={(e) => setJobForm({ ...jobForm, employment_type: e.target.value })}>
                      <option value="full_time">{isAr ? 'دوام كامل' : 'Full-time'}</option>
                      <option value="part_time">{isAr ? 'دوام جزئي' : 'Part-time'}</option>
                      <option value="contract">{isAr ? 'عقد مؤقت' : 'Contract'}</option>
                      <option value="internship">{isAr ? 'تدريب' : 'Internship'}</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'العدد المطلوب' : 'Vacancies'}</label>
                    <input type="number" min="1" className="form-control" value={jobForm.vacancies} onChange={(e) => setJobForm({ ...jobForm, vacancies: Number(e.target.value) })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'نطاق الراتب' : 'Salary Range'}</label>
                    <input className="form-control" placeholder="12,000 - 18,000" value={jobForm.salary_range} onChange={(e) => setJobForm({ ...jobForm, salary_range: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'آخر موعد للتقديم' : 'Deadline'}</label>
                    <input type="date" className="form-control" value={jobForm.deadline} onChange={(e) => setJobForm({ ...jobForm, deadline: e.target.value })} />
                  </div>
                </div>

                <div className="grid-3">
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'مقر العمل' : 'Location'}</label>
                    <input className="form-control" value={jobForm.location} onChange={(e) => setJobForm({ ...jobForm, location: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'الخبرة المطلوبة' : 'Required Experience'}</label>
                    <input className="form-control" value={jobForm.experience_required} onChange={(e) => setJobForm({ ...jobForm, experience_required: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'المؤهل المطلوب' : 'Required Qualification'}</label>
                    <input className="form-control" value={jobForm.qualification_required} onChange={(e) => setJobForm({ ...jobForm, qualification_required: e.target.value })} />
                  </div>
                </div>

                <div className="grid-2">
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'وصف الوظيفة والمهام' : 'Job Description'}</label>
                    <textarea rows={3} className="form-control" value={jobForm.description} onChange={(e) => setJobForm({ ...jobForm, description: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">{isAr ? 'الشروط والمتطلبات' : 'Requirements'}</label>
                    <textarea rows={3} className="form-control" value={jobForm.requirements} onChange={(e) => setJobForm({ ...jobForm, requirements: e.target.value })} />
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setJobModal(false)}>{isAr ? 'إلغاء' : 'Cancel'}</button>
                <button type="submit" className="btn btn-primary" disabled={savingJob}>{savingJob ? '...' : (isAr ? 'حفظ الإعلان' : 'Save Job')}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* APPLICANT FULL PROFILE & DECISION MODAL */}
      {selectedApp && (
        <div className="modal-backdrop" onClick={() => setSelectedApp(null)}>
          <div className="modal-box" style={{ maxWidth: 'min(840px, calc(100vw - 24px))' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ minWidth: 0 }}>
                <h3 className="modal-title">{selectedApp.full_name}</h3>
                <div className="flex gap-2 mt-2" style={{ flexWrap: 'wrap' }}>
                  <span className="badge badge-slate">{selectedApp.applicant_code}</span>
                  <span className="badge badge-indigo">{selectedApp.job_title}</span>
                  <span className={`badge ${(APP_STATUS_BADGE[selectedApp.status] || APP_STATUS_BADGE.pending).cls}`}>
                    {isAr ? (APP_STATUS_BADGE[selectedApp.status] || APP_STATUS_BADGE.pending).ar : selectedApp.status}
                  </span>
                </div>
              </div>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setSelectedApp(null)}><Icons.X size={16} /></button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="grid-3" style={{ gap: 12, padding: 14, borderRadius: 12, background: 'var(--surface-subtle)', border: '1px solid var(--border)' }}>
                <div><div className="text-xs text-muted">{isAr ? 'الرقم القومي' : 'National ID'}</div><div className="font-bold">{selectedApp.national_id || '—'}</div></div>
                <div><div className="text-xs text-muted">{isAr ? 'تاريخ الميلاد / النوع' : 'Birth / Gender'}</div><div className="font-bold">{selectedApp.birth_date || '—'} • {selectedApp.gender === 'female' ? (isAr ? 'أنثى' : 'Female') : (isAr ? 'ذكر' : 'Male')}</div></div>
                <div><div className="text-xs text-muted">{isAr ? 'الهاتف / واتساب' : 'Phone / WhatsApp'}</div><div className="font-bold">{selectedApp.phone} {selectedApp.whatsapp_number ? `• ${selectedApp.whatsapp_number}` : ''}</div></div>
                <div><div className="text-xs text-muted">{isAr ? 'البريد الإلكتروني' : 'Email'}</div><div className="font-bold">{selectedApp.email || '—'}</div></div>
                <div><div className="text-xs text-muted">{isAr ? 'العنوان' : 'Address'}</div><div className="font-bold">{selectedApp.address || '—'}</div></div>
                <div><div className="text-xs text-muted">{isAr ? 'الراتب المتوقع' : 'Expected Salary'}</div><div className="font-bold">{selectedApp.expected_salary || '—'}</div></div>
                <div><div className="text-xs text-muted">{isAr ? 'المؤهل الدراسي' : 'Qualification'}</div><div className="font-bold">{selectedApp.qualification_name || '—'}</div></div>
                <div><div className="text-xs text-muted">{isAr ? 'جهة وسنة التخرج' : 'Institution / Year'}</div><div className="font-bold">{selectedApp.qualification_institution || '—'} {selectedApp.graduation_year ? `(${selectedApp.graduation_year})` : ''}</div></div>
                <div><div className="text-xs text-muted">{isAr ? 'سنوات الخبرة' : 'Experience Years'}</div><div className="font-bold">{selectedApp.years_of_experience || 0}</div></div>
              </div>

              <div className="grid-2" style={{ gap: 12 }}>
                <div style={{ padding: 12, borderRadius: 12, background: 'var(--surface-subtle)', border: '1px solid var(--border)' }}>
                  <div className="text-xs text-muted font-bold">{isAr ? 'ملخص الخبرات العملية' : 'Experience Summary'}</div>
                  <div className="text-sm" style={{ marginTop: 4 }}>{selectedApp.experience_summary || '—'}</div>
                </div>
                <div style={{ padding: 12, borderRadius: 12, background: 'var(--surface-subtle)', border: '1px solid var(--border)' }}>
                  <div className="text-xs text-muted font-bold">{isAr ? 'الدورات التدريبية ورسالة التقديم' : 'Courses & Cover Letter'}</div>
                  <div className="text-sm" style={{ marginTop: 4 }}>{selectedApp.training_courses || '—'}</div>
                  {selectedApp.cover_letter && <div className="text-xs text-muted" style={{ marginTop: 6 }}>{selectedApp.cover_letter}</div>}
                </div>
              </div>

              {selectedApp.has_cv ? (
                <div className="flex items-center justify-between" style={{ padding: 12, borderRadius: 12, background: 'var(--primary-soft)', border: '1px solid #c7d2fe' }}>
                  <span className="font-bold text-sm">{isAr ? `السيرة الذاتية المرفقة: ${selectedApp.cv_filename}` : `CV: ${selectedApp.cv_filename}`}</span>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => downloadFile(`/api/jobs/applications/${selectedApp.id}/cv`, selectedApp.cv_filename || 'cv.pdf').catch((e) => notify(e.message, 'error'))}
                  >
                    <Icons.Download size={14} /> {isAr ? 'تحميل السيرة الذاتية' : 'Download CV'}
                  </button>
                </div>
              ) : null}

              {canManage && (
                <div style={{ padding: 14, borderRadius: 12, border: '1px solid var(--border)' }}>
                  <div className="font-bold text-sm" style={{ marginBottom: 4 }}>{isAr ? 'تقييم وقرار الموارد البشرية' : 'HR Review & Decision'}</div>
                  <div className="text-xs text-muted" style={{ marginBottom: 10 }}>
                    {isAr
                      ? 'عند تحديد موعد المقابلة والضغط على «ترشيح للمقابلة» يتم إرسال رسالة واتساب تلقائية للمتقدم بالموعد.'
                      : 'Setting an interview appointment and clicking Shortlist automatically sends a WhatsApp message to the applicant.'}
                  </div>
                  <div className="grid-3" style={{ gap: 12 }}>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'تاريخ المقابلة' : 'Interview Date'}</label>
                      <input type="date" className="form-control" value={reviewForm.interview_date} onChange={(e) => setReviewForm({ ...reviewForm, interview_date: e.target.value })} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'وقت المقابلة (اختياري)' : 'Interview Time'}</label>
                      <input type="time" className="form-control" value={reviewForm.interview_time} onChange={(e) => setReviewForm({ ...reviewForm, interview_time: e.target.value })} />
                    </div>
                    <div className="form-group">
                      <label className="form-label">{isAr ? 'ملاحظات المراجعة / سبب القبول أو الرفض' : 'Review Notes'}</label>
                      <input className="form-control" value={reviewForm.review_notes} onChange={(e) => setReviewForm({ ...reviewForm, review_notes: e.target.value })} />
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="modal-footer" style={{ flexWrap: 'wrap' }}>
              {canManage && (
                <>
                  <button type="button" className="btn btn-outline" style={{ color: 'var(--rose)' }} disabled={savingReview} onClick={() => deleteApplication(selectedApp)}>
                    <Icons.Trash size={14} /> {isAr ? 'حذف' : 'Delete'}
                  </button>
                  <button type="button" className="btn btn-primary" disabled={savingReview} onClick={() => updateAppStatus(selectedApp.id, 'shortlisted')}>
                    <Icons.Message size={14} /> {isAr ? 'ترشيح للمقابلة' : 'Shortlist'}
                  </button>
                  <button type="button" className="btn btn-rose" disabled={savingReview} onClick={() => updateAppStatus(selectedApp.id, 'rejected')}>
                    <Icons.X size={14} /> {isAr ? 'غير مقبول (رفض)' : 'Reject'}
                  </button>
                  <button type="button" className="btn btn-emerald" disabled={savingReview} onClick={() => updateAppStatus(selectedApp.id, 'accepted')}>
                    <Icons.Check size={14} /> {isAr ? 'قبول المتقدم' : 'Accept'}
                  </button>
                </>
              )}
              {canHire && selectedApp.status === 'accepted' && !selectedApp.hired_employee_id && (
                <button type="button" className="btn btn-primary" onClick={() => convertToEmployee(selectedApp)}>
                  <Icons.Users size={14} /> {isAr ? 'تعيين كموظف بالنظام' : 'Convert to Employee'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
