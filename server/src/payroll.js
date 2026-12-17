import { db, getSetting, getEmployeeInsuranceProfile, calculateInsuredSalaryBreakdown, round2, round4 } from './db.js';

const MONTH_DAYS_MAP = {
  1: 31,
  2: 28,
  3: 31,
  4: 30,
  5: 31,
  6: 30,
  7: 31,
  8: 31,
  9: 30,
  10: 31,
  11: 30,
  12: 31,
};

export function getDaysForMonth(month) {
  const m = Number(String(month || '').split('-')[1]);
  return MONTH_DAYS_MAP[m] || 30;
}

export function computeHiringSettlementDays(hireDate, month, workingDays = getDaysForMonth(month)) {
  const hd = String(hireDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(hd) || !month || hd.slice(0, 7) !== month) {
    return 0;
  }
  const hireDay = Number(hd.slice(8, 10));
  if (!Number.isFinite(hireDay) || hireDay <= 1) return 0;
  return Math.min(Math.max(0, Number(workingDays || getDaysForMonth(month))), hireDay - 1);
}

export function calculateMonthlyPayroll(month, generatedBy = null, overrides = {}) {
  const company = getSetting('company', {
    working_days_per_month: 30,
    use_calendar_month_days: true,
    weekend_days: [5],
    absence_deduction_multiplier: 1,
    late_deduction_per_hour_multiplier: 1,
    free_permission_hours_monthly: 4,
    overtime_multiplier: 1.5,
  });

  const autoDays = getDaysForMonth(month);
  const useCalendarDays = company.use_calendar_month_days !== false;
  const workingDays = Number(
    overrides.working_days || (useCalendarDays ? autoDays : (company.working_days_per_month || autoDays))
  );
  const absenceMult = Number(company.absence_deduction_multiplier ?? 1);
  const lateMult = Number(company.late_deduction_per_hour_multiplier ?? 1);
  const freePermHours = Number(company.free_permission_hours_monthly ?? 4);
  const overtimeMult = Number(company.overtime_multiplier ?? 1.5);

  const employees = db.prepare("SELECT * FROM employees WHERE status = 'active' ORDER BY id ASC").all();

  const existingRun = db.prepare('SELECT * FROM payroll_runs WHERE month = ?').get(month);
  let runId;
  if (existingRun) {
    if (existingRun.status === 'paid') {
      throw new Error(`Payroll for ${month} is already marked as paid and locked.`);
    }
    runId = existingRun.id;
    db.prepare('DELETE FROM payroll_items WHERE run_id = ?').run(runId);
  } else {
    const res = db
      .prepare('INSERT INTO payroll_runs (month, working_days, status, generated_by) VALUES (?, ?, ?, ?)')
      .run(month, workingDays, 'draft', generatedBy);
    runId = Number(res.lastInsertRowid);
  }

  let totalGross = 0;
  let totalDeductions = 0;
  let totalNet = 0;
  let totalBank = 0;
  let totalCash = 0;
  let totalCheque = 0;

  const insertItem = db.prepare(`
    INSERT INTO payroll_items (
      run_id, employee_id, month, base_salary, allowances, overtime_amount,
      present_days, absent_days, paid_leave_days, unpaid_leave_days,
      permission_hours_paid, permission_hours_unpaid, late_minutes_total,
      absence_deduction, unpaid_leave_deduction, insurance_deduction,
      has_settlement, settlement_days, settlement_deduction, settlement_reason,
      permission_deduction, late_deduction, loan_deduction, penalty_deduction, other_deductions, bonuses,
      gross_salary, net_salary, has_visa, payment_method, bank_name, iban_or_account, visa_card_last4, status, notes, insurance_breakdown
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const loanInstStmt = db.prepare(`
    SELECT li.* FROM loan_installments li
    JOIN employee_loans l ON l.id = li.loan_id
    WHERE li.employee_id = ? AND li.month = ? AND li.status = 'pending' AND l.status = 'active'
  `);
  const penaltyStmt = db.prepare(`
    SELECT * FROM employee_penalties
    WHERE employee_id = ? AND month = ? AND status = 'approved'
  `);

  const attStmt = db.prepare('SELECT * FROM attendance_logs WHERE employee_id = ? AND date LIKE ?');
  const permStmt = db.prepare(`
    SELECT * FROM leave_permissions
    WHERE employee_id = ?
      AND status = 'approved'
      AND (date LIKE ? OR (end_date != '' AND date <= ? AND end_date >= ?))
  `);
  const missionStmt = db.prepare(`
    SELECT DISTINCT date FROM work_missions
    WHERE employee_id = ? AND status = 'approved' AND date LIKE ?
  `);

  const [yNum, mNum] = month.split('-').map(Number);
  const monthStart = `${month}-01`;
  const monthEnd = `${month}-${String(new Date(yNum, mNum, 0).getDate()).padStart(2, '0')}`;

  function overlapDaysInMonth(startStr, endStr) {
    const effStart = startStr > monthStart ? startStr : monthStart;
    const effEnd = (endStr || startStr) < monthEnd ? (endStr || startStr) : monthEnd;
    if (effEnd < effStart) return 0;
    return Math.floor((new Date(effEnd) - new Date(effStart)) / 86400000) + 1;
  }

  const items = [];
  let settlementsCount = 0;
  for (const emp of employees) {
    const validHireDate = /^\d{4}-\d{2}-\d{2}$/.test(String(emp.hire_date || '').trim())
      ? String(emp.hire_date).trim()
      : '';
    const settlementDays = computeHiringSettlementDays(validHireDate, month, workingDays);
    const hasSettlement = settlementDays > 0 ? 1 : 0;
    const settlementReason = hasSettlement
      ? `تسوية تعيين (${validHireDate}) — خصم ${settlementDays} يوم قبل تاريخ مباشرة العمل`
      : '';

    const attRows = attStmt.all(emp.id, `${month}-%`);
    const permRows = permStmt.all(emp.id, `${month}-%`, monthEnd, monthStart);
    const missionDays = missionStmt
      .all(emp.id, `${month}-%`)
      .filter((m) => !validHireDate || m.date >= validHireDate).length;

    let presentDays = 0;
    let absentDays = 0;
    let lateMinutesTotal = 0;
    let overtimeMinutesTotal = 0;

    for (const a of attRows) {
      if (validHireDate && a.date < validHireDate) continue;
      if (a.status === 'absent') {
        absentDays++;
      } else if (a.status === 'half_day') {
        presentDays += 0.5;
        absentDays += 0.5;
      } else if (a.status === 'present' || a.status === 'late') {
        presentDays++;
      }
      lateMinutesTotal += Number(a.late_minutes || 0);
      overtimeMinutesTotal += Number(a.overtime_minutes || 0);
    }

    let paidLeaveDays = 0;
    let unpaidLeaveDays = 0;
    let permHoursPaid = 0;
    let permHoursUnpaid = 0;

    for (const p of permRows) {
      const spanDays = overlapDaysInMonth(p.date, p.end_date || p.date);
      if (
        p.type === 'paid_leave' ||
        p.type === 'sick_leave' ||
        p.type === 'casual_leave' ||
        p.type === 'annual_leave' ||
        p.type === 'maternity_leave' ||
        p.type === 'work_mission'
      ) {
        paidLeaveDays += Math.max(1, spanDays);
      } else if (p.type === 'unpaid_leave' || p.type === 'childcare_leave') {
        unpaidLeaveDays += Math.max(1, spanDays);
      } else {
        // Hour-based permission (late_arrival_permission, early_leave_permission, personal_hours_permission)
        const hrs = Number(p.hours || 0);
        if (p.is_paid) {
          permHoursPaid += hrs;
        } else {
          permHoursUnpaid += hrs;
        }
      }
    }

    // Any paid permission hours exceeding the monthly free quota become deductible hours
    const excessPaidPermHours = Math.max(0, permHoursPaid - freePermHours);
    const totalDeductiblePermHours = permHoursUnpaid + excessPaidPermHours;

    // Approved paid leaves, unpaid leaves & work missions offset recorded absences so days are not double-deducted
    const unexplainedAbsentDays = Math.max(0, absentDays - paidLeaveDays - unpaidLeaveDays - missionDays);

    let baseSalary = Number(emp.base_salary || 0);
    let allowances =
      Number(emp.housing_allowance || 0) +
      Number(emp.transport_allowance || 0) +
      Number(emp.other_allowances || 0);

    let absenceDeduction = 0;
    let unpaidLeaveDeduction = 0;
    let insuranceDeduction = 0;
    let settlementDeduction = 0;
    let permissionDeduction = 0;
    let lateDeduction = 0;
    let overtimeAmount = 0;
    let bonuses = 0;
    let otherDeductions = 0;
    let loanDeduction = 0;
    let penaltyDeduction = 0;
    let grossSalary = 0;
    let totalEmpDeductions = 0;
    let netSalary = 0;
    let insuranceBreakdownJson = '';

    const pendingLoanInsts = loanInstStmt.all(emp.id, month);
    const approvedPenalties = penaltyStmt.all(emp.id, month);
    loanDeduction = round2(pendingLoanInsts.reduce((s, x) => s + Number(x.amount || 0), 0));
    penaltyDeduction = round2(approvedPenalties.reduce((s, x) => s + Number(x.amount || 0), 0));

    if (emp.is_insured) {
      const profile = getEmployeeInsuranceProfile(emp.id) || {};
      const breakdown = calculateInsuredSalaryBreakdown(emp, profile, workingDays, unexplainedAbsentDays);

      baseSalary = breakdown.basic_salary;
      allowances = round2(breakdown.orig_total - breakdown.basic_salary);
      overtimeAmount = 0;
      bonuses = 0;

      const dailyRate = workingDays > 0 ? breakdown.orig_total / workingDays : 0;
      unpaidLeaveDeduction = round2(unpaidLeaveDays * dailyRate);
      settlementDeduction = hasSettlement ? round2(settlementDays * dailyRate) : 0;
      absenceDeduction = breakdown.absence_deduction;
      insuranceDeduction = breakdown.emp_insurance_ded; // 11%
      permissionDeduction = 0;
      lateDeduction = 0;
      otherDeductions = round2(breakdown.syndicate_ded + breakdown.fellowship_ded + breakdown.stamp_duty);

      grossSalary = breakdown.gross_salary;
      totalEmpDeductions = round2(
        breakdown.total_deductions + unpaidLeaveDeduction + settlementDeduction + loanDeduction + penaltyDeduction
      );
      netSalary = round4(Math.max(0, grossSalary - totalEmpDeductions));
      breakdown.has_settlement = hasSettlement;
      breakdown.settlement_days = settlementDays;
      breakdown.settlement_deduction = settlementDeduction;
      breakdown.settlement_reason = settlementReason;
      breakdown.loan_deduction = loanDeduction;
      breakdown.penalty_deduction = penaltyDeduction;
      breakdown.total_deductions = totalEmpDeductions;
      breakdown.net_payable = netSalary;
      insuranceBreakdownJson = JSON.stringify(breakdown);
    } else {
      // Uninsured employees: Follow the simplified model (اجمالى | غياب | ق الغياب | تسوية تعيين | الصافى)
      const empOverride = overrides.employeeAdjustments?.[emp.id] || {};
      bonuses = round2(Number(empOverride.bonuses || 0));
      otherDeductions = round2(Number(empOverride.other_deductions || 0));
      overtimeAmount = 0;

      grossSalary = round2(baseSalary + allowances + bonuses);
      const dailyRate = workingDays > 0 ? grossSalary / workingDays : 0;

      absenceDeduction = round2(unexplainedAbsentDays * dailyRate);
      unpaidLeaveDeduction = round2(unpaidLeaveDays * dailyRate);
      settlementDeduction = hasSettlement ? round2(settlementDays * dailyRate) : 0;
      insuranceDeduction = 0;
      permissionDeduction = 0;
      lateDeduction = 0;

      totalEmpDeductions = round2(
        absenceDeduction + unpaidLeaveDeduction + settlementDeduction + loanDeduction + penaltyDeduction + otherDeductions
      );
      netSalary = round2(Math.max(0, grossSalary - totalEmpDeductions));
    }

    if (hasSettlement) settlementsCount++;

    const paymentMethod = ['bank_transfer', 'cash', 'cheque'].includes(emp.payment_method)
      ? emp.payment_method
      : (emp.has_visa ? 'bank_transfer' : 'cash');
    const hasVisa = paymentMethod === 'bank_transfer' ? 1 : 0;

    const itemRes = insertItem.run(
      runId,
      emp.id,
      month,
      baseSalary,
      allowances,
      overtimeAmount,
      Math.round(presentDays),
      Math.round(unexplainedAbsentDays),
      paidLeaveDays,
      unpaidLeaveDays,
      round2(permHoursPaid),
      round2(permHoursUnpaid),
      lateMinutesTotal,
      absenceDeduction,
      unpaidLeaveDeduction,
      insuranceDeduction,
      hasSettlement,
      settlementDays,
      settlementDeduction,
      settlementReason,
      permissionDeduction,
      lateDeduction,
      loanDeduction,
      penaltyDeduction,
      otherDeductions,
      bonuses,
      grossSalary,
      netSalary,
      hasVisa,
      paymentMethod,
      emp.bank_name || '',
      emp.iban_or_account || '',
      emp.visa_card_last4 || '',
      'pending',
      settlementReason,
      insuranceBreakdownJson
    );
    const payrollItemId = Number(itemRes.lastInsertRowid);
    for (const li of pendingLoanInsts) {
      db.prepare('UPDATE loan_installments SET payroll_item_id = ? WHERE id = ?').run(payrollItemId, li.id);
    }
    for (const pn of approvedPenalties) {
      db.prepare('UPDATE employee_penalties SET payroll_item_id = ? WHERE id = ?').run(payrollItemId, pn.id);
    }

    totalGross += grossSalary;
    totalDeductions += totalEmpDeductions;
    totalNet += netSalary;
    if (paymentMethod === 'bank_transfer') totalBank += netSalary;
    else if (paymentMethod === 'cheque') totalCheque += netSalary;
    else totalCash += netSalary;

    items.push({
      employee_id: emp.id,
      emp_code: emp.emp_code,
      full_name: emp.full_name,
      payment_method: paymentMethod,
      net_salary: netSalary,
    });
  }

  db.prepare(`
    UPDATE payroll_runs SET
      working_days = ?,
      total_gross = ?,
      total_deductions = ?,
      total_net = ?,
      total_bank_transfer = ?,
      total_cash = ?,
      total_cheque = ?,
      status = 'draft',
      generated_by = ?
    WHERE id = ?
  `).run(
    workingDays,
    round2(totalGross),
    round2(totalDeductions),
    round2(totalNet),
    round2(totalBank),
    round2(totalCash),
    round2(totalCheque),
    generatedBy,
    runId
  );

  return {
    run: db.prepare('SELECT * FROM payroll_runs WHERE id = ?').get(runId),
    itemsCount: items.length,
    settlementsCount,
  };
}
