import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import {
  Wallet,
  Plus,
  Minus,
  IndianRupee,
  Calendar,
  UserPlus,
  Trash2,
  Pencil,
  CheckCircle2,
  X,
  Clock,
  History,
  Printer,
  Share2,
  Shield,
  Sliders,
  ChevronDown,
  ChevronUp,
  Download
} from 'lucide-react';
import PayrollRulesTab from './PayrollRulesTab';

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';

const DESIGNATIONS = [
  'Housekeeping',
  'Chef / Kitchen',
  'Waiter',
  'Watchman / Security',
  'Receptionist',
  'Manager',
  'Maintenance',
  'Other'
];

const SHIFTS = ['General', 'Morning', 'Evening', 'Night'];
const ID_TYPES = ['Aadhaar', 'PAN', 'Voter ID', 'Driving License', 'Passport', 'Other'];
const ADDON_CATEGORIES = ['Bonus', 'Overtime', 'Incentive', 'Allowance', 'Other'];
const DEDUCTION_CATEGORIES = ['Advance', 'Absent / Leave', 'Late', 'Damage', 'Other'];

const ATT_OPTIONS = [
  { code: 'P', label: 'Present', short: 'P', cls: 'bg-emerald-600 text-white border-emerald-600', idleCls: 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100' },
  { code: 'HD', label: 'Half Day', short: 'HD', cls: 'bg-amber-500 text-white border-amber-500', idleCls: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100' },
  { code: 'L', label: 'Leave / Absent', short: 'L', cls: 'bg-rose-600 text-white border-rose-600', idleCls: 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100' },
  { code: 'WO', label: 'Week Off (Paid)', short: 'WO', cls: 'bg-sky-600 text-white border-sky-600', idleCls: 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100' }
];

const SHIFT_TIMING_PRESETS = {
  General: { start: '09:00', end: '18:00' },
  Morning: { start: '07:00', end: '16:00' },
  Evening: { start: '14:00', end: '23:00' },
  Night: { start: '22:00', end: '07:00' }
};

function currentMonthValue() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function todayDateValue() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function nowTimeHm() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export default function StaffPayrollPanel({ hostels = [] }) {
  const [subTab, setSubTab] = useState('salary'); // 'salary' | 'attendance' | 'rules'
  const [selectedHostel, setSelectedHostel] = useState('all');
  const [month, setMonth] = useState(currentMonthValue);
  const [attDate, setAttDate] = useState(todayDateValue);
  const [rows, setRows] = useState([]);
  const [attRows, setAttRows] = useState([]);
  const [rules, setRules] = useState([]);
  const [expandedBreakdown, setExpandedBreakdown] = useState({});
  const [showEmpOverrides, setShowEmpOverrides] = useState(false);
  const [summary, setSummary] = useState({
    totalBase: 0,
    totalOvertime: 0,
    totalAddons: 0,
    totalDeductions: 0,
    totalNet: 0,
    totalPaid: 0,
    totalPending: 0
  });
  const [loading, setLoading] = useState(true);

  // Add/Edit Employee Modal
  const [empModal, setEmpModal] = useState(null);
  const [empSaving, setEmpSaving] = useState(false);

  // Addon / Deduction Modal
  const [adjModal, setAdjModal] = useState(null);
  const [adjForm, setAdjForm] = useState({ title: '', category: 'Bonus', amount: '', notes: '' });
  const [adjSaving, setAdjSaving] = useState(false);

  // Pay Salary Modal
  const [payModal, setPayModal] = useState(null);
  const [payForm, setPayForm] = useState({ amount: '', paymentMethod: 'Cash', notes: '', includeInExpense: true });
  const [paySaving, setPaySaving] = useState(false);

  // Printable Salary Slip Modal
  const [slipModal, setSlipModal] = useState(null);

  // Full Employee History & Attendance Calendar Modal
  const [historyModal, setHistoryModal] = useState(null); // { employee, month, monthlyHistory, monthAttendance }
  const [historyLoading, setHistoryLoading] = useState(false);

  const fetchPayroll = useCallback(async () => {
    try {
      setLoading(true);
      const hostelParam = selectedHostel !== 'all' ? `&hostel=${selectedHostel}` : '';
      const res = await axios.get(`${API}/api/staff-payroll/monthly?month=${month}${hostelParam}`);
      setRows(res.data?.data || []);
      setSummary(res.data?.summary || {});
      if (Array.isArray(res.data?.rules)) setRules(res.data.rules);
    } catch (err) {
      console.error('Payroll fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, [month, selectedHostel]);

  const fetchRulesOnly = useCallback(async () => {
    try {
      setLoading(true);
      const hostelQ = selectedHostel !== 'all' ? `?hostel=${selectedHostel}` : '';
      const res = await axios.get(`${API}/api/staff-payroll/rules${hostelQ}`);
      setRules(res.data?.data || []);
    } catch (err) {
      console.error('Rules fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, [selectedHostel]);

  const fetchDailyAttendance = useCallback(async () => {
    try {
      setLoading(true);
      const hostelParam = selectedHostel !== 'all' ? `&hostel=${selectedHostel}` : '';
      const hostelQ = selectedHostel !== 'all' ? `?hostel=${selectedHostel}` : '';
      const [attRes, rulesRes] = await Promise.all([
        axios.get(`${API}/api/staff-payroll/attendance?date=${attDate}${hostelParam}`),
        axios.get(`${API}/api/staff-payroll/rules${hostelQ}`)
      ]);
      setAttRows(attRes.data?.data || []);
      if (Array.isArray(rulesRes.data?.data)) setRules(rulesRes.data.data);
    } catch (err) {
      console.error('Attendance fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, [attDate, selectedHostel]);

  useEffect(() => {
    if (subTab === 'salary') fetchPayroll();
    else if (subTab === 'attendance') fetchDailyAttendance();
    else fetchRulesOnly();
  }, [subTab, fetchPayroll, fetchDailyAttendance, fetchRulesOnly]);

  const openHistoryModal = async (emp, targetMonth = month) => {
    setHistoryLoading(true);
    setHistoryModal({ employee: emp, month: targetMonth, monthlyHistory: [], monthAttendance: [] });
    try {
      const res = await axios.get(`${API}/api/staff-payroll/employees/${emp._id}/history?month=${targetMonth}`);
      setHistoryModal({
        employee: res.data.employee || emp,
        month: res.data.month || targetMonth,
        monthlyHistory: res.data.monthlyHistory || [],
        monthAttendance: res.data.monthAttendance || []
      });
    } catch (err) {
      console.error('History fetch error:', err);
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleMarkAttendance = async (employeeId, dateStr, status, refreshHistory = false, extras = {}) => {
    try {
      await axios.post(`${API}/api/staff-payroll/attendance`, {
        employeeId,
        date: dateStr,
        status,
        ...extras
      });
      if (subTab === 'attendance') fetchDailyAttendance();
      else fetchPayroll();
      if (refreshHistory && historyModal) {
        openHistoryModal(historyModal.employee, dateStr.slice(0, 7));
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to mark attendance');
    }
  };

  const handleBulkMarkPresent = async () => {
    try {
      const payload = {
        date: attDate,
        status: 'P',
        overwriteExisting: false
      };
      if (selectedHostel !== 'all') payload.hostel = selectedHostel;
      const res = await axios.post(`${API}/api/staff-payroll/attendance/bulk`, payload);
      alert(`Marked ${res.data?.updatedCount || 0} unmarked employee(s) Present for ${attDate}.`);
      fetchDailyAttendance();
    } catch (err) {
      alert(err.response?.data?.message || 'Bulk mark failed');
    }
  };

  const handleExportCsv = () => {
    if (!rows.length) return;
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = [
      'Employee',
      'Phone',
      'Designation',
      'Property',
      'Rule Applied',
      'Monthly Base',
      'Eligible Days',
      'Present',
      'Half Day',
      'Leave',
      'Week Off',
      'OT Hours',
      'Late Days',
      'Earned Base',
      'OT Pay',
      'Auto Additions',
      'Manual Add-ons',
      'Att & Late Cut',
      'Auto Deductions',
      'Manual Deductions',
      'Net Payable',
      'Paid Amount',
      'Balance Due',
      'Status',
      'Count In Hotel Expense'
    ];
    const csvRows = [headers.map(esc).join(',')];
    rows.forEach((p) => {
      const emp = p.employee || {};
      const att = p.attendanceSummary || {};
      const autoAdd = (p.autoAdditions || []).reduce((s, x) => s + (Number(x.amount) || 0), 0);
      const manAdd = (p.addons || []).reduce((s, x) => s + (Number(x.amount) || 0), 0);
      const autoDed = (p.autoDeductions || []).reduce((s, x) => s + (Number(x.amount) || 0), 0);
      const manDed = (p.deductions || []).reduce((s, x) => s + (Number(x.amount) || 0), 0);
      const attLateCut = (p.attendanceDeduction || 0) + (p.latePenalty || 0);
      const bal = Math.max(0, (p.netSalary || 0) - (p.paidAmount || 0));
      csvRows.push([
        emp.name || '',
        emp.phone || '',
        emp.designation || '',
        emp.hostel?.name || '',
        p.ruleApplied?.ruleName || 'Default Rule',
        p.baseSalary || 0,
        `${p.eligibleDays ?? p.daysInMonth}/${p.daysInMonth || 30}`,
        att.present || 0,
        att.halfDay || 0,
        att.leave || 0,
        att.weekOff || 0,
        att.totalOvertimeHours || 0,
        att.lateCount || 0,
        p.proRataBase ?? p.baseSalary ?? 0,
        p.overtimePay || 0,
        autoAdd,
        manAdd,
        attLateCut,
        autoDed,
        manDed,
        p.netSalary || 0,
        p.paidAmount || 0,
        bal,
        p.status || 'Unpaid',
        emp.includeInExpense !== false ? 'Yes' : 'No (Personal)'
      ].map(esc).join(','));
    });
    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `payroll-${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const openCreateEmp = () => {
    setShowEmpOverrides(false);
    setEmpModal({
      mode: 'create',
      data: {
        hostel: hostels[0]?._id || '',
        name: '',
        phone: '',
        designation: 'Housekeeping',
        shift: 'General',
        shiftStartTime: '09:00',
        shiftEndTime: '18:00',
        lateExempt: false,
        idProofType: 'Aadhaar',
        idProofNumber: '',
        emergencyContact: '',
        baseSalary: '',
        payrollRule: '',
        shiftHoursOverride: '',
        customDailyRate: '',
        overtimeHourlyOverride: '',
        includeInExpense: true,
        joiningDate: todayDateValue(),
        notes: ''
      }
    });
  };

  const openEditEmp = (emp) => {
    setShowEmpOverrides(Boolean(emp.shiftHoursOverride || emp.customDailyRate || emp.overtimeHourlyOverride));
    const jd = emp.joiningDate ? String(emp.joiningDate).slice(0, 10) : todayDateValue();
    setEmpModal({
      mode: 'edit',
      id: emp._id,
      data: {
        hostel: emp.hostel?._id || emp.hostel || hostels[0]?._id || '',
        name: emp.name || '',
        phone: emp.phone || '',
        designation: emp.designation || 'Housekeeping',
        shift: emp.shift || 'General',
        shiftStartTime: emp.shiftStartTime || SHIFT_TIMING_PRESETS[emp.shift || 'General']?.start || '09:00',
        shiftEndTime: emp.shiftEndTime || SHIFT_TIMING_PRESETS[emp.shift || 'General']?.end || '18:00',
        lateExempt: Boolean(emp.lateExempt),
        idProofType: emp.idProofType || 'Aadhaar',
        idProofNumber: emp.idProofNumber || '',
        emergencyContact: emp.emergencyContact || '',
        baseSalary: String(emp.baseSalary ?? 0),
        payrollRule: emp.payrollRule?._id || emp.payrollRule || '',
        shiftHoursOverride: emp.shiftHoursOverride ? String(emp.shiftHoursOverride) : '',
        customDailyRate: emp.customDailyRate ? String(emp.customDailyRate) : '',
        overtimeHourlyOverride: emp.overtimeHourlyOverride ? String(emp.overtimeHourlyOverride) : '',
        includeInExpense: emp.includeInExpense !== false,
        joiningDate: jd,
        notes: emp.notes || ''
      }
    });
  };

  const handleSaveEmployee = async (e) => {
    e.preventDefault();
    if (!empModal) return;
    setEmpSaving(true);
    try {
      const payload = {
        ...empModal.data,
        baseSalary: Math.max(0, Number(empModal.data.baseSalary) || 0),
        payrollRule: empModal.data.payrollRule || null,
        lateExempt: Boolean(empModal.data.lateExempt),
        shiftStartTime: empModal.data.shiftStartTime || '',
        shiftEndTime: empModal.data.shiftEndTime || '',
        includeInExpense: empModal.data.includeInExpense !== false,
        shiftHoursOverride: empModal.data.shiftHoursOverride ? Number(empModal.data.shiftHoursOverride) : null,
        customDailyRate: empModal.data.customDailyRate ? Number(empModal.data.customDailyRate) : null,
        overtimeHourlyOverride: empModal.data.overtimeHourlyOverride ? Number(empModal.data.overtimeHourlyOverride) : null
      };
      if (empModal.mode === 'create') {
        await axios.post(`${API}/api/staff-payroll/employees`, payload);
      } else {
        await axios.put(`${API}/api/staff-payroll/employees/${empModal.id}`, payload);
      }
      setEmpModal(null);
      if (subTab === 'salary') fetchPayroll();
      else fetchDailyAttendance();
    } catch (err) {
      alert(err.response?.data?.message || 'Error saving employee');
    } finally {
      setEmpSaving(false);
    }
  };

  const handleDeleteEmployee = async (emp) => {
    if (!window.confirm(`Remove ${emp.name} from staff payroll?`)) return;
    try {
      await axios.delete(`${API}/api/staff-payroll/employees/${emp._id}`);
      fetchPayroll();
    } catch (err) {
      alert(err.response?.data?.message || 'Error deleting employee');
    }
  };

  const openAdjModal = (row, type) => {
    setAdjModal({ row, type });
    setAdjForm({
      title: '',
      category: type === 'addon' ? 'Bonus' : 'Advance',
      amount: '',
      notes: ''
    });
  };

  const handleSaveAdj = async (e) => {
    e.preventDefault();
    if (!adjModal) return;
    setAdjSaving(true);
    try {
      await axios.post(`${API}/api/staff-payroll/${adjModal.row.employee._id}/adjustments`, {
        month,
        type: adjModal.type,
        title: adjForm.title || adjForm.category,
        category: adjForm.category,
        amount: Number(adjForm.amount) || 0,
        notes: adjForm.notes
      });
      setAdjModal(null);
      fetchPayroll();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to save adjustment');
    } finally {
      setAdjSaving(false);
    }
  };

  const handleRemoveAdj = async (empId, type, itemId) => {
    try {
      await axios.delete(`${API}/api/staff-payroll/${empId}/adjustments/${type}/${itemId}?month=${month}`);
      fetchPayroll();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to remove item');
    }
  };

  const openPayModal = (row) => {
    setPayModal({ row });
    setPayForm({
      amount: String(row.balance > 0 ? row.balance : row.netSalary || ''),
      paymentMethod: 'Cash',
      notes: '',
      includeInExpense: row.employee?.includeInExpense !== false
    });
  };

  const handlePaySalary = async (e) => {
    e.preventDefault();
    if (!payModal) return;
    setPaySaving(true);
    try {
      await axios.post(`${API}/api/staff-payroll/${payModal.row.employee._id}/pay`, {
        month,
        amount: Number(payForm.amount) || 0,
        paymentMethod: payForm.paymentMethod,
        notes: payForm.notes,
        includeInExpense: payForm.includeInExpense
      });
      setPayModal(null);
      fetchPayroll();
    } catch (err) {
      alert(err.response?.data?.message || 'Salary payment failed');
    } finally {
      setPaySaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200/80 shadow-2xs">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200/60">
            <Wallet size={20} />
          </div>
          <div>
            <h2 className="text-sm sm:text-base font-black text-slate-900">Attendance, Pro-Rata Salary & History</h2>
            <p className="text-xs text-slate-500">Fresh 1st-of-month cycle, joining-date pro-rata, Half-Day/Leave deductions & Expense sync.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200/70">
            <button
              type="button"
              onClick={() => setSubTab('salary')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                subTab === 'salary' ? 'bg-slate-900 text-white' : 'text-slate-600'
              }`}
            >
              Monthly Salary
            </button>
            <button
              type="button"
              onClick={() => setSubTab('attendance')}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                subTab === 'attendance' ? 'bg-slate-900 text-white' : 'text-slate-600'
              }`}
            >
              <Clock size={12} /> Daily Attendance
            </button>
            <button
              type="button"
              onClick={() => setSubTab('rules')}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                subTab === 'rules' ? 'bg-indigo-600 text-white' : 'text-slate-600'
              }`}
            >
              <Sliders size={12} /> Salary Rules
            </button>
          </div>

          {hostels.length > 1 && (
            <select
              value={selectedHostel}
              onChange={(e) => setSelectedHostel(e.target.value)}
              className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none cursor-pointer"
            >
              <option value="all">All Properties ({hostels.length})</option>
              {hostels.map((h) => (
                <option key={h._id} value={h._id}>{h.name}</option>
              ))}
            </select>
          )}

          {subTab === 'salary' ? (
            <>
              <div className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl">
                <Calendar size={14} className="text-slate-500" />
                <input
                  type="month"
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                  className="bg-transparent text-xs font-bold text-slate-800 outline-none"
                />
              </div>
              {rows.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportCsv}
                  title="Export monthly payroll to CSV"
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  <Download size={13} /> CSV
                </button>
              )}
            </>
          ) : subTab === 'attendance' ? (
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl">
              <Calendar size={14} className="text-slate-500" />
              <input
                type="date"
                value={attDate}
                onChange={(e) => setAttDate(e.target.value)}
                className="bg-transparent text-xs font-bold text-slate-800 outline-none"
              />
            </div>
          ) : null}

          <button
            type="button"
            onClick={openCreateEmp}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold uppercase tracking-wider cursor-pointer"
          >
            <UserPlus size={14} /> Add Employee
          </button>
        </div>
      </div>

      {subTab === 'rules' ? (
        <PayrollRulesTab rules={rules} hostels={hostels} selectedHostel={selectedHostel} onRefresh={fetchRulesOnly} />
      ) : subTab === 'attendance' ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-black text-slate-900">Daily Attendance, Overtime &amp; Late Log — {attDate}</h3>
              {attRows.length > 0 && (
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Staff: <strong>{attRows.length}</strong> • Marked:{' '}
                  <strong>{attRows.filter((x) => x.status !== 'UNMARKED').length}</strong> • Unmarked:{' '}
                  <strong className="text-amber-700">{attRows.filter((x) => x.status === 'UNMARKED').length}</strong>
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-600">
              <button
                type="button"
                onClick={handleBulkMarkPresent}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700 cursor-pointer"
              >
                <CheckCircle2 size={12} /> Mark Unmarked Present
              </button>
              <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700">P = Full Day</span>
              <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800">HD = Half Day</span>
              <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700">L = Leave</span>
              <span className="px-2 py-0.5 rounded bg-sky-50 text-sky-700">WO = Paid Week Off</span>
            </div>
          </div>
          {loading ? (
            <div className="flex justify-center py-10"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-slate-900" /></div>
          ) : attRows.length === 0 ? (
            <p className="text-center text-xs text-slate-500 py-8">No active employees found.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {attRows.map((item) => {
                const emp = item.employee;
                const curSt = item.status === 'UNMARKED' ? 'P' : item.status;
                const curOt = Number(item.overtimeHours) || 0;
                const curLate = Number(item.lateMinutes) || (item.isLate ? 20 : 0);
                return (
                  <div key={emp._id} className="py-3.5 space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">{emp.name}</span>
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">{emp.designation}</span>
                          {emp.payrollRule?.name && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700">{emp.payrollRule.name}</span>
                          )}
                          {emp.includeInExpense === false && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">Non-Expense</span>
                          )}
                          {emp.lateExempt && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">Late Maaf</span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500">
                          Shift: <strong>{item.effectiveShift?.shiftStartTime || emp.shiftStartTime || '09:00'}–{item.effectiveShift?.shiftEndTime || emp.shiftEndTime || '18:00'}</strong> • Base ₹{(emp.baseSalary || 0).toLocaleString('en-IN')}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {ATT_OPTIONS.map((opt) => {
                          const active = item.status === opt.code;
                          return (
                            <button
                              key={opt.code}
                              type="button"
                              onClick={() =>
                                handleMarkAttendance(emp._id, attDate, opt.code, false, {
                                  inTime: opt.code === 'L' ? '' : (item.inTime || ''),
                                  outTime: opt.code === 'L' ? '' : (item.outTime || ''),
                                  overtimeHours: curOt,
                                  isLate: item.isLate,
                                  lateMinutes: curLate,
                                  lateWaived: ['P', 'HD'].includes(opt.code) ? Boolean(item.lateWaived) : false,
                                  isUninformedLeave: opt.code === 'L' ? item.isUninformedLeave : false
                                })
                              }
                              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${active ? opt.cls : opt.idleCls}`}
                            >
                              {opt.short} • {opt.label.split(' ')[0]}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => openHistoryModal(emp, attDate.slice(0, 7))}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                        >
                          <History size={13} /> Calendar
                        </button>
                      </div>
                    </div>

                    {/* Auto In/Out Punch + Overtime Hours + Late & Waiver ("Maaf Karein") */}
                    <div className="flex flex-wrap items-center gap-2.5 pl-0 sm:pl-1 text-[11px]">
                      {item.status !== 'L' && (
                        <div className="flex flex-wrap items-center gap-1.5 bg-sky-50/70 border border-sky-200/80 px-2.5 py-1 rounded-xl">
                          <span className="font-bold text-sky-900">In:</span>
                          <input
                            type="time"
                            value={item.inTime || ''}
                            onChange={(e) =>
                              handleMarkAttendance(emp._id, attDate, curSt, false, {
                                inTime: e.target.value,
                                outTime: item.outTime || '',
                                autoCalcFromTimes: true,
                                lateWaived: Boolean(item.lateWaived),
                                lateWaivedReason: item.lateWaivedReason || ''
                              })
                            }
                            className="px-1.5 py-0.5 bg-white border border-sky-200 rounded-lg font-bold text-slate-800"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              handleMarkAttendance(emp._id, attDate, curSt, false, {
                                inTime: nowTimeHm(),
                                outTime: item.outTime || '',
                                autoCalcFromTimes: true,
                                lateWaived: Boolean(item.lateWaived),
                                lateWaivedReason: item.lateWaivedReason || ''
                              })
                            }
                            className="px-1.5 py-0.5 rounded bg-sky-600 text-white font-bold cursor-pointer hover:bg-sky-700"
                            title="Punch In at current time"
                          >
                            Now
                          </button>
                          <span className="font-bold text-sky-900 ml-1">Out:</span>
                          <input
                            type="time"
                            value={item.outTime || ''}
                            onChange={(e) =>
                              handleMarkAttendance(emp._id, attDate, curSt, false, {
                                inTime: item.inTime || '',
                                outTime: e.target.value,
                                autoCalcFromTimes: true,
                                lateWaived: Boolean(item.lateWaived),
                                lateWaivedReason: item.lateWaivedReason || ''
                              })
                            }
                            className="px-1.5 py-0.5 bg-white border border-sky-200 rounded-lg font-bold text-slate-800"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              handleMarkAttendance(emp._id, attDate, curSt, false, {
                                inTime: item.inTime || '',
                                outTime: nowTimeHm(),
                                autoCalcFromTimes: true,
                                lateWaived: Boolean(item.lateWaived),
                                lateWaivedReason: item.lateWaivedReason || ''
                              })
                            }
                            className="px-1.5 py-0.5 rounded bg-sky-600 text-white font-bold cursor-pointer hover:bg-sky-700"
                            title="Punch Out at current time"
                          >
                            Now
                          </button>
                        </div>
                      )}

                      {item.status !== 'L' && (
                        <div className="flex flex-wrap items-center gap-1.5 bg-emerald-50/70 border border-emerald-200/70 px-2.5 py-1 rounded-xl">
                          <span className="font-bold text-emerald-800">OT Hrs:</span>
                          {[0, 1, 2, 4].map((h) => (
                            <button
                              key={h}
                              type="button"
                              onClick={() =>
                                handleMarkAttendance(emp._id, attDate, curSt, false, {
                                  inTime: item.inTime || '',
                                  outTime: item.outTime || '',
                                  overtimeHours: h,
                                  isLate: item.isLate,
                                  lateMinutes: curLate,
                                  lateWaived: Boolean(item.lateWaived)
                                })
                              }
                              className={`px-2 py-0.5 rounded-lg font-bold cursor-pointer ${
                                curOt === h ? 'bg-emerald-600 text-white' : 'bg-white text-emerald-800 border border-emerald-200'
                              }`}
                            >
                              {h === 0 ? 'None' : `+${h}h`}
                            </button>
                          ))}
                          <input
                            key={`${emp._id}-${attDate}-${curOt}`}
                            type="number"
                            min="0"
                            max="24"
                            step="0.5"
                            defaultValue={curOt || ''}
                            placeholder="hrs"
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') e.target.blur();
                            }}
                            onBlur={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              if (val !== curOt) {
                                handleMarkAttendance(emp._id, attDate, curSt, false, {
                                  inTime: item.inTime || '',
                                  outTime: item.outTime || '',
                                  overtimeHours: val,
                                  isLate: item.isLate,
                                  lateMinutes: curLate,
                                  lateWaived: Boolean(item.lateWaived)
                                });
                              }
                            }}
                            className="w-12 px-1.5 py-0.5 bg-white border border-emerald-200 rounded-lg font-bold text-slate-800 text-center"
                          />
                        </div>
                      )}

                      {['P', 'HD', 'UNMARKED'].includes(item.status) && (
                        <div className="flex flex-wrap items-center gap-1.5 bg-amber-50/70 border border-amber-200/70 px-2.5 py-1 rounded-xl">
                          <span className="font-bold text-amber-900">Late:</span>
                          {[
                            { lbl: 'On Time', mins: 0 },
                            { lbl: '+20m', mins: 20 },
                            { lbl: '+45m', mins: 45 },
                            { lbl: '+90m', mins: 90 }
                          ].map((lt) => {
                            const active = lt.mins === 0 ? !item.isLate && curLate === 0 : curLate === lt.mins;
                            return (
                              <button
                                key={lt.mins}
                                type="button"
                                onClick={() =>
                                  handleMarkAttendance(emp._id, attDate, curSt, false, {
                                    inTime: item.inTime || '',
                                    outTime: item.outTime || '',
                                    overtimeHours: curOt,
                                    isLate: lt.mins > 0,
                                    lateMinutes: lt.mins,
                                    lateWaived: lt.mins > 0 ? Boolean(item.lateWaived) : false
                                  })
                                }
                                className={`px-2 py-0.5 rounded-lg font-bold cursor-pointer ${
                                  active ? 'bg-amber-600 text-white' : 'bg-white text-amber-900 border border-amber-200'
                                }`}
                              >
                                {lt.lbl}
                              </button>
                            );
                          })}
                          <input
                            key={`late-${emp._id}-${attDate}-${curLate}`}
                            type="number"
                            min="0"
                            max="360"
                            step="5"
                            defaultValue={curLate || ''}
                            placeholder="mins"
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') e.target.blur();
                            }}
                            onBlur={(e) => {
                              const mins = Math.max(0, Number(e.target.value) || 0);
                              if (mins !== curLate) {
                                handleMarkAttendance(emp._id, attDate, curSt, false, {
                                  inTime: item.inTime || '',
                                  outTime: item.outTime || '',
                                  overtimeHours: curOt,
                                  isLate: mins > 0,
                                  lateMinutes: mins,
                                  lateWaived: mins > 0 ? Boolean(item.lateWaived) : false
                                });
                              }
                            }}
                            className="w-12 px-1.5 py-0.5 bg-white border border-amber-200 rounded-lg font-bold text-slate-800 text-center"
                          />
                          {(curLate > 0 || item.isLate) && !emp.lateExempt && (
                            <button
                              type="button"
                              onClick={() =>
                                handleMarkAttendance(emp._id, attDate, curSt, false, {
                                  inTime: item.inTime || '',
                                  outTime: item.outTime || '',
                                  overtimeHours: curOt,
                                  isLate: true,
                                  lateMinutes: curLate,
                                  lateWaived: !item.lateWaived
                                })
                              }
                              className={`px-2 py-0.5 rounded-lg font-bold border cursor-pointer ${
                                item.lateWaived
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-white text-emerald-700 border-emerald-300 hover:bg-emerald-50'
                              }`}
                              title="Maaf karne par is din ka late fine nahi lagega"
                            >
                              {item.lateWaived ? 'Late Maaf ✓ (Undo)' : 'Maaf Karein'}
                            </button>
                          )}
                        </div>
                      )}

                      {item.status === 'L' && (
                        <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-bold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(item.isUninformedLeave)}
                            onChange={(e) =>
                              handleMarkAttendance(emp._id, attDate, 'L', false, {
                                isUninformedLeave: e.target.checked
                              })
                            }
                            className="accent-rose-600"
                          />
                          Uninformed Absent (Double 2x Cut)
                        </label>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Summary KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80">
              <p className="text-[10px] font-bold uppercase text-slate-400">Base Salary</p>
              <p className="text-base font-black text-slate-900 mt-0.5">₹{(summary.totalBase || 0).toLocaleString('en-IN')}</p>
            </div>
            <div className="bg-sky-50/80 p-3.5 rounded-2xl border border-sky-200/70">
              <p className="text-[10px] font-bold uppercase text-sky-700">+ Overtime Pay</p>
              <p className="text-base font-black text-sky-800 mt-0.5">+₹{(summary.totalOvertime || 0).toLocaleString('en-IN')}</p>
            </div>
            <div className="bg-emerald-50/70 p-3.5 rounded-2xl border border-emerald-200/70">
              <p className="text-[10px] font-bold uppercase text-emerald-700">+ Add-ons / Rules</p>
              <p className="text-base font-black text-emerald-800 mt-0.5">+₹{(summary.totalAddons || 0).toLocaleString('en-IN')}</p>
            </div>
            <div className="bg-rose-50/70 p-3.5 rounded-2xl border border-rose-200/70">
              <p className="text-[10px] font-bold uppercase text-rose-700">- All Deductions</p>
              <p className="text-base font-black text-rose-800 mt-0.5">-₹{(summary.totalDeductions || 0).toLocaleString('en-IN')}</p>
            </div>
            <div className="bg-slate-900 text-white p-3.5 rounded-2xl">
              <p className="text-[10px] font-bold uppercase text-slate-300">Net Payable</p>
              <p className="text-base font-black mt-0.5">₹{(summary.totalNet || 0).toLocaleString('en-IN')}</p>
            </div>
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80">
              <p className="text-[10px] font-bold uppercase text-slate-400">Paid</p>
              <p className="text-base font-black text-emerald-700 mt-0.5">₹{(summary.totalPaid || 0).toLocaleString('en-IN')}</p>
            </div>
            <div className="bg-amber-50/80 p-3.5 rounded-2xl border border-amber-200/80">
              <p className="text-[10px] font-bold uppercase text-amber-800">Pending Balance</p>
              <p className="text-base font-black text-amber-900 mt-0.5">₹{(summary.totalPending || 0).toLocaleString('en-IN')}</p>
            </div>
          </div>

          {/* Payroll List */}
          {loading ? (
            <div className="flex justify-center py-12">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-slate-900" />
            </div>
          ) : rows.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center">
              <p className="text-sm font-bold text-slate-800">No active staff employees yet</p>
              <p className="text-xs text-slate-500 mt-1">Click &quot;Add Employee&quot; to add Housekeeping, Chef, Watchman, or Manager.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {rows.map((row) => {
                const emp = row.employee || {};
                const attSum = row.attendanceSummary || {};
                const statusColor =
                  row.status === 'Paid'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : row.status === 'Partial'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-slate-100 text-slate-700 border-slate-200';
                return (
                  <div key={row._id || emp._id} className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs space-y-3">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="h-10 w-10 rounded-xl bg-slate-900 text-white flex items-center justify-center font-black text-sm">
                          {(emp.name || 'S').charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-black text-slate-900">{emp.name}</span>
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200/60">
                              {emp.designation}
                            </span>
                            {emp.shift && emp.shift !== 'General' && (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200/60">
                                {emp.shift} Shift
                              </span>
                            )}
                            {emp.idProofNumber && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                                <Shield size={10} /> KYC
                              </span>
                            )}
                            {emp.includeInExpense === false && (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                Non-Expense (Personal)
                              </span>
                            )}
                            {emp.lateExempt && (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                Late Maaf
                              </span>
                            )}
                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${statusColor}`}>
                              {row.status}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                            <span>{emp.hostel?.name || 'Property'} {emp.phone ? `• ${emp.phone}` : ''}</span>
                            <span>• Joined: {emp.joiningDate ? String(emp.joiningDate).slice(0, 10) : '—'}</span>
                            <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-bold">
                              {row.ruleApplied?.ruleName || 'Standard Rule'} • ₹{Math.round(row.ruleApplied?.dailyRate || 0)}/day
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                              Payable Days: {row.eligibleDays ?? row.daysInMonth}/{row.daysInMonth || 30}
                            </span>
                            {(attSum.halfDay > 0 || attSum.leave > 0 || attSum.present > 0 || attSum.lateCount > 0 || attSum.totalOvertimeHours > 0) && (
                              <span className="text-[11px] font-semibold text-slate-600">
                                ({attSum.present || 0}P • {attSum.halfDay || 0}HD • {attSum.leave || 0}L{attSum.lateCount > 0 ? ` • ${attSum.lateCount} Late` : ''}{attSum.waivedLateCount > 0 ? ` • ${attSum.waivedLateCount} Maaf` : ''}{attSum.totalOvertimeHours > 0 ? ` • ${attSum.totalOvertimeHours}h OT` : ''})
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Numbers + Action Buttons */}
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="text-xs bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200/70">
                          Earned Base: <strong className="text-slate-900">₹{(row.proRataBase ?? row.baseSalary ?? 0).toLocaleString('en-IN')}</strong>
                        </div>
                        {Number(row.overtimePay) > 0 && (
                          <div className="text-xs bg-sky-50 text-sky-800 px-2.5 py-1.5 rounded-xl border border-sky-200/70 font-bold">
                            Overtime +₹{Number(row.overtimePay).toLocaleString('en-IN')}
                          </div>
                        )}
                        {Number(row.attendanceDeduction) > 0 && (
                          <div className="text-xs bg-rose-50 text-rose-700 px-2.5 py-1.5 rounded-xl border border-rose-200/70 font-bold">
                            Leave/HD -₹{Number(row.attendanceDeduction).toLocaleString('en-IN')}
                          </div>
                        )}
                        {Number(row.latePenalty) > 0 && (
                          <div className="text-xs bg-amber-50 text-amber-800 px-2.5 py-1.5 rounded-xl border border-amber-200/70 font-bold">
                            Late -₹{Number(row.latePenalty).toLocaleString('en-IN')}
                          </div>
                        )}
                        <div className="text-xs bg-slate-900 text-white px-3 py-1.5 rounded-xl">
                          Net: <strong>₹{(row.netSalary || 0).toLocaleString('en-IN')}</strong>
                          {row.balance > 0 ? <span className="ml-1.5 text-amber-300">(Due ₹{row.balance.toLocaleString('en-IN')})</span> : null}
                        </div>
                        <button
                          type="button"
                          onClick={() => openHistoryModal(emp, month)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 cursor-pointer"
                        >
                          <History size={13} /> History
                        </button>
                        <button
                          type="button"
                          onClick={() => openAdjModal(row, 'addon')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 cursor-pointer"
                        >
                          <Plus size={13} /> Add-on
                        </button>
                        <button
                          type="button"
                          onClick={() => openAdjModal(row, 'deduction')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 cursor-pointer"
                        >
                          <Minus size={13} /> Deduct
                        </button>
                        <button
                          type="button"
                          onClick={() => openPayModal(row)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 cursor-pointer"
                        >
                          <IndianRupee size={13} /> Pay
                        </button>
                        <button
                          type="button"
                          onClick={() => setSlipModal(row)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-800 hover:bg-slate-200 cursor-pointer"
                          title="Salary Slip Print / WhatsApp"
                        >
                          <Printer size={13} /> Slip
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditEmp(emp)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                          title="Edit Base Salary / Joining Date"
                        >
                          <Pencil size={14} />
                        </button>
                        {!emp.linkedUser && (
                          <button
                            type="button"
                            onClick={() => handleDeleteEmployee(emp)}
                            className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                            title="Remove Employee"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Auto-Rules + Add-ons & Deductions Chips + Expandable Calculation Formula */}
                    {((row.autoAdditions || []).length > 0 || (row.autoDeductions || []).length > 0 || (row.addons || []).length > 0 || (row.deductions || []).length > 0 || (row.calculationNotes || []).length > 0) && (
                      <div className="pt-2 border-t border-slate-100 space-y-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(row.autoAdditions || []).map((a, idx) => (
                            <span
                              key={`aa-${idx}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200/70"
                            >
                              +₹{a.amount} {a.title} ({a.category})
                            </span>
                          ))}
                          {(row.autoDeductions || []).map((d, idx) => (
                            <span
                              key={`ad-${idx}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold bg-amber-50 text-amber-900 border border-amber-200/70"
                            >
                              -₹{d.amount} {d.title} ({d.category})
                            </span>
                          ))}
                          {(row.addons || []).map((a) => (
                            <span
                              key={a._id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/70"
                            >
                              +₹{a.amount} {a.title} ({a.category})
                              <button type="button" onClick={() => handleRemoveAdj(emp._id, 'addon', a._id)} className="hover:text-rose-600 cursor-pointer">
                                <X size={11} />
                              </button>
                            </span>
                          ))}
                          {(row.deductions || []).map((d) => (
                            <span
                              key={d._id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-rose-50 text-rose-800 border border-rose-200/70"
                            >
                              -₹{d.amount} {d.title} ({d.category})
                              <button type="button" onClick={() => handleRemoveAdj(emp._id, 'deduction', d._id)} className="hover:text-slate-900 cursor-pointer">
                                <X size={11} />
                              </button>
                            </span>
                          ))}
                          {(row.calculationNotes || []).length > 0 && (
                            <button
                              type="button"
                              onClick={() => setExpandedBreakdown((p) => ({ ...p, [emp._id]: !p[emp._id] }))}
                              className="ml-auto inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 hover:text-slate-900 cursor-pointer"
                            >
                              {expandedBreakdown[emp._id] ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                              See Calculation
                            </button>
                          )}
                        </div>
                        {expandedBreakdown[emp._id] && (
                          <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-200/70 text-[11px] text-slate-600 space-y-0.5">
                            {(row.calculationNotes || []).map((ln, idx) => (
                              <div key={idx}>• {ln}</div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Full Employee History & Attendance Calendar Modal */}
      {historyModal &&
        createPortal(
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-4" onClick={() => setHistoryModal(null)}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col border border-slate-200 overflow-hidden" onClick={(e) => e.stopPropagation()}>
              <div className="px-5 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                <div>
                  <h3 className="text-base font-black text-slate-900">{historyModal.employee?.name} — Full History & Attendance</h3>
                  <p className="text-xs text-slate-500">
                    {historyModal.employee?.designation} • Joined: {historyModal.employee?.joiningDate ? String(historyModal.employee.joiningDate).slice(0, 10) : '—'} • Base ₹{(historyModal.employee?.baseSalary || 0).toLocaleString('en-IN')}
                  </p>
                </div>
                <button type="button" onClick={() => setHistoryModal(null)} className="text-slate-400 hover:text-slate-700 p-1">✕</button>
              </div>
              <div className="p-5 overflow-y-auto space-y-5">
                {historyLoading ? (
                  <div className="flex justify-center py-10"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-slate-900" /></div>
                ) : (
                  <>
                    {/* Attendance Calendar for Selected Month */}
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <h4 className="text-xs font-black uppercase text-slate-700">Daily Attendance Calendar ({historyModal.month}) — Click Day to Cycle</h4>
                        <input
                          type="month"
                          value={historyModal.month}
                          onChange={(e) => openHistoryModal(historyModal.employee, e.target.value)}
                          className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold"
                        />
                      </div>
                      <div className="grid grid-cols-7 gap-1.5">
                        {(() => {
                          const [yy, mm] = historyModal.month.split('-').map(Number);
                          const totalDays = new Date(yy, mm, 0).getDate();
                          const attMap = new Map((historyModal.monthAttendance || []).map((a) => [a.date, a]));
                          const cells = [];
                          for (let d = 1; d <= totalDays; d++) {
                            const dateStr = `${historyModal.month}-${String(d).padStart(2, '0')}`;
                            const entry = attMap.get(dateStr);
                            const st = entry?.status || '';
                            const otH = Number(entry?.overtimeHours || 0);
                            const isLate = Boolean(entry?.isLate);
                            const lateWaived = Boolean(entry?.lateWaived);
                            const nextMap = { '': 'P', P: 'HD', HD: 'L', L: 'WO', WO: 'P' };
                            const nextSt = nextMap[st] || 'P';
                            const bg =
                              st === 'P' ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                : st === 'HD' ? 'bg-amber-50 border-amber-300 text-amber-800'
                                  : st === 'L' ? 'bg-rose-50 border-rose-300 text-rose-800'
                                    : st === 'WO' ? 'bg-sky-50 border-sky-300 text-sky-800'
                                      : 'bg-slate-50 border-slate-200 text-slate-500';
                            cells.push(
                              <button
                                key={dateStr}
                                type="button"
                                onClick={() =>
                                  handleMarkAttendance(historyModal.employee._id, dateStr, nextSt, true, {
                                    inTime: nextSt === 'L' ? '' : (entry?.inTime || ''),
                                    outTime: nextSt === 'L' ? '' : (entry?.outTime || ''),
                                    overtimeHours: nextSt === 'L' ? 0 : otH,
                                    isLate: ['P', 'HD'].includes(nextSt) ? isLate : false,
                                    lateMinutes: ['P', 'HD'].includes(nextSt) ? (entry?.lateMinutes || 0) : 0,
                                    lateWaived: ['P', 'HD'].includes(nextSt) ? lateWaived : false
                                  })
                                }
                                className={`p-1.5 rounded-xl border text-center cursor-pointer hover:ring-2 hover:ring-slate-900/20 ${bg}`}
                              >
                                <div className="text-[11px] font-bold">{d}</div>
                                <div className="text-[10px] font-black">{st || '—'}</div>
                                {(otH > 0 || isLate) && (
                                  <div className="flex items-center justify-center gap-0.5 mt-0.5 text-[9px] font-extrabold leading-none">
                                    {otH > 0 && <span className="text-indigo-700">+{otH}h</span>}
                                    {isLate && (lateWaived ? <span className="text-emerald-700">Maaf</span> : <span className="text-orange-700">Late</span>)}
                                  </div>
                                )}
                              </button>
                            );
                          }
                          return cells;
                        })()}
                      </div>
                    </div>

                    {/* Month-by-Month Payroll History */}
                    <div>
                      <h4 className="text-xs font-black uppercase text-slate-700 mb-2">Month-wise Salary & Payout Record</h4>
                      <div className="overflow-x-auto border border-slate-200 rounded-xl">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50 text-slate-500 font-bold uppercase">
                            <tr>
                              <th className="px-3 py-2 text-left">Month</th>
                              <th className="px-3 py-2 text-left">Days</th>
                              <th className="px-3 py-2 text-left">OT Pay</th>
                              <th className="px-3 py-2 text-left">Att/Late Cut</th>
                              <th className="px-3 py-2 text-left">Additions</th>
                              <th className="px-3 py-2 text-left">Deductions</th>
                              <th className="px-3 py-2 text-left">Net Salary</th>
                              <th className="px-3 py-2 text-left">Paid</th>
                              <th className="px-3 py-2 text-left">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {(historyModal.monthlyHistory || []).map((mh) => {
                              const addSum = [...(mh.autoAdditions || []), ...(mh.addons || [])].reduce((s, x) => s + (Number(x.amount) || 0), 0);
                              const dedSum = [...(mh.autoDeductions || []), ...(mh.deductions || [])].reduce((s, x) => s + (Number(x.amount) || 0), 0);
                              const attLateCut = (mh.attendanceDeduction || 0) + (mh.latePenalty || 0);
                              return (
                                <tr key={mh._id}>
                                  <td className="px-3 py-2 font-bold text-slate-900">{mh.month}</td>
                                  <td className="px-3 py-2">{mh.eligibleDays ?? mh.daysInMonth}/{mh.daysInMonth || 30}</td>
                                  <td className="px-3 py-2 text-indigo-700 font-bold">+₹{(mh.overtimePay || 0).toLocaleString('en-IN')}</td>
                                  <td className="px-3 py-2 text-rose-700">-₹{attLateCut.toLocaleString('en-IN')}</td>
                                  <td className="px-3 py-2 text-emerald-700">+₹{addSum.toLocaleString('en-IN')}</td>
                                  <td className="px-3 py-2 text-rose-700">-₹{dedSum.toLocaleString('en-IN')}</td>
                                  <td className="px-3 py-2 font-black text-slate-900">₹{(mh.netSalary || 0).toLocaleString('en-IN')}</td>
                                  <td className="px-3 py-2 text-emerald-700 font-bold">₹{(mh.paidAmount || 0).toLocaleString('en-IN')}</td>
                                  <td className="px-3 py-2 font-bold">{mh.status}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Create / Edit Employee Modal (includes Joining Date!) */}
      {empModal &&
        createPortal(
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-4" onClick={() => setEmpModal(null)}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[92vh] flex flex-col border border-slate-200 overflow-hidden" onClick={(e) => e.stopPropagation()}>
              <div className="px-5 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                <h3 className="text-sm font-black text-slate-900">
                  {empModal.mode === 'create' ? 'Add Hotel Employee' : 'Edit Employee & Salary Rule'}
                </h3>
                <button type="button" onClick={() => setEmpModal(null)} className="text-slate-400 hover:text-slate-700 p-1">✕</button>
              </div>
              <form onSubmit={handleSaveEmployee} className="p-5 space-y-3.5 overflow-y-auto">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={empModal.data.name}
                    onChange={(e) => setEmpModal({ ...empModal, data: { ...empModal.data, name: e.target.value } })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-slate-900"
                    placeholder="e.g. Ramesh Kumar"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Designation</label>
                    <select
                      value={empModal.data.designation}
                      onChange={(e) => setEmpModal({ ...empModal, data: { ...empModal.data, designation: e.target.value } })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none"
                    >
                      {DESIGNATIONS.map((d) => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Monthly Base Salary (₹)</label>
                    <input
                      type="number"
                      min="0"
                      required
                      value={empModal.data.baseSalary}
                      onChange={(e) => setEmpModal({ ...empModal, data: { ...empModal.data, baseSalary: e.target.value } })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-slate-900"
                      placeholder="12000"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Joining Date</label>
                    <input
                      type="date"
                      value={empModal.data.joiningDate}
                      onChange={(e) => setEmpModal({ ...empModal, data: { ...empModal.data, joiningDate: e.target.value } })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Phone</label>
                    <input
                      type="tel"
                      value={empModal.data.phone}
                      onChange={(e) => setEmpModal({ ...empModal, data: { ...empModal.data, phone: e.target.value } })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none"
                      placeholder="9876543210"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Shift</label>
                    <select
                      value={empModal.data.shift || 'General'}
                      onChange={(e) => {
                        const sh = e.target.value;
                        const preset = SHIFT_TIMING_PRESETS[sh] || SHIFT_TIMING_PRESETS.General;
                        setEmpModal({
                          ...empModal,
                          data: { ...empModal.data, shift: sh, shiftStartTime: preset.start, shiftEndTime: preset.end }
                        });
                      }}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none"
                    >
                      {SHIFTS.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Property</label>
                    <select
                      value={empModal.data.hostel}
                      onChange={(e) => setEmpModal({ ...empModal, data: { ...empModal.data, hostel: e.target.value } })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none"
                    >
                      {hostels.map((h) => (
                        <option key={h._id} value={h._id}>{h.name}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Shift Start Time</label>
                    <input
                      type="time"
                      value={empModal.data.shiftStartTime || '09:00'}
                      onChange={(e) => setEmpModal({ ...empModal, data: { ...empModal.data, shiftStartTime: e.target.value } })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Shift End Time</label>
                    <input
                      type="time"
                      value={empModal.data.shiftEndTime || '18:00'}
                      onChange={(e) => setEmpModal({ ...empModal, data: { ...empModal.data, shiftEndTime: e.target.value } })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">KYC ID Type</label>
                    <select
                      value={empModal.data.idProofType || 'Aadhaar'}
                      onChange={(e) => setEmpModal({ ...empModal, data: { ...empModal.data, idProofType: e.target.value } })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none"
                    >
                      {ID_TYPES.map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">ID Number</label>
                    <input
                      type="text"
                      value={empModal.data.idProofNumber || ''}
                      onChange={(e) => setEmpModal({ ...empModal, data: { ...empModal.data, idProofNumber: e.target.value } })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none"
                      placeholder="12-digit Aadhaar / ID"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Salary Rule Policy</label>
                  <select
                    value={empModal.data.payrollRule || ''}
                    onChange={(e) => setEmpModal({ ...empModal, data: { ...empModal.data, payrollRule: e.target.value } })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none"
                  >
                    <option value="">Use Property Default Rule</option>
                    {rules
                      .filter((r) => !empModal.data.hostel || String(r.hostel?._id || r.hostel) === String(empModal.data.hostel))
                      .map((r) => (
                        <option key={r._id} value={r._id}>
                          {r.name} ({r.standardShiftHours}h •{' '}
                          {r.overtimeEnabled === false
                            ? 'No OT'
                            : r.overtimeCalculationMode === 'fixed_hourly_rate'
                              ? `₹${r.overtimeFixedHourlyRate || 0}/hr OT`
                              : `${r.overtimeMultiplier || 1.5}x OT`}
                          )
                        </option>
                      ))}
                  </select>
                </div>
                {(() => {
                  const baseVal = Math.max(0, Number(empModal.data.baseSalary) || 0);
                  const matchedRule =
                    rules.find((r) => String(r._id) === String(empModal.data.payrollRule)) ||
                    rules.find((r) => r.isDefault && (!empModal.data.hostel || String(r.hostel?._id || r.hostel) === String(empModal.data.hostel))) ||
                    {};
                  const shiftH = Number(empModal.data.shiftHoursOverride) || Number(matchedRule.standardShiftHours) || 9;
                  const [mY, mM] = month.split('-').map(Number);
                  const daysInSelected = mY && mM ? new Date(mY, mM, 0).getDate() : 30;
                  const divisor =
                    matchedRule.salaryBasis === 'fixed_30' ? 30
                      : matchedRule.salaryBasis === 'fixed_26' ? 26
                        : matchedRule.salaryBasis === 'working_days' ? Math.max(1, daysInSelected - (Number(matchedRule.paidWeekOffsPerMonth) || 4))
                          : daysInSelected;
                  const daily = Number(empModal.data.customDailyRate) > 0 ? Number(empModal.data.customDailyRate) : (baseVal / divisor);
                  const hourly = daily / Math.max(1, shiftH);
                  let otHrRate = hourly * (matchedRule.overtimeMultiplier || 1.5);
                  if (Number(empModal.data.overtimeHourlyOverride) > 0) {
                    otHrRate = Number(empModal.data.overtimeHourlyOverride);
                  } else if (matchedRule.overtimeCalculationMode === 'fixed_hourly_rate' && Number(matchedRule.overtimeFixedHourlyRate) > 0) {
                    otHrRate = Number(matchedRule.overtimeFixedHourlyRate);
                  } else if (matchedRule.overtimeCalculationMode === 'fixed_per_extra_shift' && Number(matchedRule.overtimeFixedShiftRate) > 0) {
                    otHrRate = Number(matchedRule.overtimeFixedShiftRate) / Math.max(1, shiftH);
                  }
                  if (!baseVal && !empModal.data.customDailyRate) return null;
                  return (
                    <div className="px-3 py-2 rounded-xl bg-indigo-50/70 border border-indigo-200/70 text-[11px] font-semibold text-indigo-900 flex flex-wrap items-center justify-between gap-2">
                      <span>Auto Rate: <strong>₹{Math.round(daily)}/day</strong> • <strong>₹{Math.round(hourly)}/hr</strong> ({shiftH}h)</span>
                      <span>OT: {matchedRule.overtimeEnabled === false ? 'Off' : `₹${Math.round(otHrRate)}/hr`}</span>
                    </div>
                  );
                })()}
                <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={empModal.data.includeInExpense !== false}
                    onChange={(e) => setEmpModal({ ...empModal, data: { ...empModal.data, includeInExpense: e.target.checked } })}
                    className="w-4 h-4 mt-0.5 accent-emerald-600 rounded"
                  />
                  <div>
                    <div className="text-xs font-bold text-slate-900">Count Salary in Hotel Expenses &amp; Cashflow</div>
                    <div className="text-[11px] text-slate-500">
                      ON: Salary pay karne par Hotel Expense me entry add hogi. OFF: Personal / non-hotel staff ke liye — hotel profit/expense par koi asar nahi padega.
                    </div>
                  </div>
                </label>
                <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(empModal.data.lateExempt)}
                    onChange={(e) => setEmpModal({ ...empModal, data: { ...empModal.data, lateExempt: e.target.checked } })}
                    className="w-4 h-4 mt-0.5 accent-indigo-600 rounded"
                  />
                  <div>
                    <div className="text-xs font-bold text-slate-900">Late Fine Hamesha Maaf (Exempt from Late Cut)</div>
                    <div className="text-[11px] text-slate-500">
                      Manager, Driver ya special staff jinki late aane par kabhi salary nahi katni chahiye.
                    </div>
                  </div>
                </label>
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5">
                  <button
                    type="button"
                    onClick={() => setShowEmpOverrides((v) => !v)}
                    className="w-full flex items-center justify-between text-[11px] font-bold text-slate-700 cursor-pointer"
                  >
                    <span>Custom Rate Override (Optional — Leave blank for auto)</span>
                    {showEmpOverrides ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </button>
                  {showEmpOverrides && (
                    <div className="grid grid-cols-3 gap-2 pt-2.5">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Shift Hrs</label>
                        <input
                          type="number"
                          min="1"
                          max="24"
                          step="0.5"
                          value={empModal.data.shiftHoursOverride || ''}
                          onChange={(e) => setEmpModal({ ...empModal, data: { ...empModal.data, shiftHoursOverride: e.target.value } })}
                          className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-xl text-xs outline-none"
                          placeholder="Rule auto"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Daily ₹</label>
                        <input
                          type="number"
                          min="0"
                          value={empModal.data.customDailyRate || ''}
                          onChange={(e) => setEmpModal({ ...empModal, data: { ...empModal.data, customDailyRate: e.target.value } })}
                          className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-xl text-xs outline-none"
                          placeholder="Rule auto"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">OT ₹/hr</label>
                        <input
                          type="number"
                          min="0"
                          value={empModal.data.overtimeHourlyOverride || ''}
                          onChange={(e) => setEmpModal({ ...empModal, data: { ...empModal.data, overtimeHourlyOverride: e.target.value } })}
                          className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-xl text-xs outline-none"
                          placeholder="Rule auto"
                        />
                      </div>
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Emergency Contact</label>
                  <input
                    type="tel"
                    value={empModal.data.emergencyContact || ''}
                    onChange={(e) => setEmpModal({ ...empModal, data: { ...empModal.data, emergencyContact: e.target.value } })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none"
                    placeholder="Family / emergency phone"
                  />
                </div>
                <div className="pt-2 flex justify-end gap-2">
                  <button type="button" onClick={() => setEmpModal(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700">
                    Cancel
                  </button>
                  <button type="submit" disabled={empSaving} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">
                    {empSaving ? 'Saving...' : 'Save Employee'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Add-on / Deduction Modal */}
      {adjModal &&
        createPortal(
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-4" onClick={() => setAdjModal(null)}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200 overflow-hidden" onClick={(e) => e.stopPropagation()}>
              <div className="px-5 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                <h3 className="text-sm font-black text-slate-900">
                  {adjModal.type === 'addon' ? '+ Add Bonus / Overtime / Allowance' : '- Deduct Advance / Absent / Damage'} ({adjModal.row.employee.name})
                </h3>
                <button type="button" onClick={() => setAdjModal(null)} className="text-slate-400 hover:text-slate-700 p-1">✕</button>
              </div>
              <form onSubmit={handleSaveAdj} className="p-5 space-y-3.5">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Category</label>
                    <select
                      value={adjForm.category}
                      onChange={(e) => setAdjForm({ ...adjForm, category: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none"
                    >
                      {(adjModal.type === 'addon' ? ADDON_CATEGORIES : DEDUCTION_CATEGORIES).map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Amount (₹)</label>
                    <input
                      type="number"
                      min="1"
                      required
                      value={adjForm.amount}
                      onChange={(e) => setAdjForm({ ...adjForm, amount: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-slate-900"
                      placeholder="500"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Reason / Title</label>
                  <input
                    type="text"
                    required
                    value={adjForm.title}
                    onChange={(e) => setAdjForm({ ...adjForm, title: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none"
                    placeholder={adjModal.type === 'addon' ? 'e.g. Diwali Bonus / Extra shift' : 'e.g. 2 days absent / Cash advance'}
                  />
                </div>
                <div className="pt-2 flex justify-end gap-2">
                  <button type="button" onClick={() => setAdjModal(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700">
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={adjSaving}
                    className={`px-4 py-2 rounded-xl text-white text-xs font-bold ${adjModal.type === 'addon' ? 'bg-emerald-600' : 'bg-rose-600'}`}
                  >
                    {adjSaving ? 'Saving...' : adjModal.type === 'addon' ? 'Add to Salary' : 'Deduct from Salary'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Pay Salary Modal */}
      {slipModal &&
        createPortal(
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-4" onClick={() => setSlipModal(null)}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200 overflow-hidden" onClick={(e) => e.stopPropagation()}>
              <div className="px-5 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50 print:hidden">
                <h3 className="text-sm font-black text-slate-900">Salary Slip — {slipModal.employee?.name} ({month})</h3>
                <button type="button" onClick={() => setSlipModal(null)} className="text-slate-400 hover:text-slate-700 p-1">✕</button>
              </div>
              <div className="p-5 space-y-3 text-xs max-h-[75vh] overflow-y-auto">
                <div className="text-center border-b border-slate-100 pb-3">
                  <p className="text-base font-black text-slate-900">{slipModal.employee?.hostel?.name || 'NXHotel'}</p>
                  <p className="text-slate-500 font-semibold">Monthly Salary Slip • {month}</p>
                </div>
                <div className="grid grid-cols-2 gap-2 bg-slate-50 p-3 rounded-xl">
                  <div><span className="text-slate-500">Employee:</span> <strong className="text-slate-900">{slipModal.employee?.name}</strong></div>
                  <div><span className="text-slate-500">Role:</span> <strong>{slipModal.employee?.designation}</strong></div>
                  <div><span className="text-slate-500">Policy:</span> <strong>{slipModal.ruleApplied?.ruleName || 'Standard'}</strong></div>
                  <div><span className="text-slate-500">Payable Days:</span> <strong>{slipModal.eligibleDays ?? slipModal.daysInMonth}/{slipModal.daysInMonth || 30} days</strong></div>
                </div>
                <div className="space-y-1.5 border-t border-b border-slate-100 py-3">
                  <div className="flex justify-between"><span>Earned Base Salary (₹{Math.round(slipModal.ruleApplied?.dailyRate || 0)}/day)</span><strong>₹{(slipModal.proRataBase ?? slipModal.baseSalary ?? 0).toLocaleString('en-IN')}</strong></div>
                  {Number(slipModal.overtimePay) > 0 && (
                    <div className="flex justify-between text-sky-700"><span>+ Overtime Pay ({slipModal.attendanceSummary?.totalOvertimeHours || 0}h)</span><strong>+₹{Number(slipModal.overtimePay).toLocaleString('en-IN')}</strong></div>
                  )}
                  {(slipModal.autoAdditions || []).map((a, idx) => (
                    <div key={`sa-${idx}`} className="flex justify-between text-emerald-700"><span>+ {a.title} ({a.category})</span><strong>+₹{Number(a.amount || 0).toLocaleString('en-IN')}</strong></div>
                  ))}
                  {(slipModal.addons || []).map((a, idx) => (
                    <div key={`sma-${idx}`} className="flex justify-between text-emerald-700"><span>+ {a.title} ({a.category})</span><strong>+₹{Number(a.amount || 0).toLocaleString('en-IN')}</strong></div>
                  ))}
                  {Number(slipModal.leaveDeduction) > 0 && (
                    <div className="flex justify-between text-rose-700"><span>- Leave Deduction ({slipModal.attendanceSummary?.leave || 0}L)</span><strong>-₹{Number(slipModal.leaveDeduction).toLocaleString('en-IN')}</strong></div>
                  )}
                  {Number(slipModal.halfDayDeduction) > 0 && (
                    <div className="flex justify-between text-rose-700"><span>- Half-Day Deduction ({slipModal.attendanceSummary?.halfDay || 0}HD)</span><strong>-₹{Number(slipModal.halfDayDeduction).toLocaleString('en-IN')}</strong></div>
                  )}
                  {Number(slipModal.attendanceDeduction) > 0 && !Number(slipModal.leaveDeduction) && !Number(slipModal.halfDayDeduction) && (
                    <div className="flex justify-between text-rose-700"><span>- Attendance / Leave Cut</span><strong>-₹{Number(slipModal.attendanceDeduction).toLocaleString('en-IN')}</strong></div>
                  )}
                  {Number(slipModal.latePenalty) > 0 && (
                    <div className="flex justify-between text-amber-800"><span>- Late Coming Penalty ({slipModal.attendanceSummary?.lateCount || 0}x)</span><strong>-₹{Number(slipModal.latePenalty).toLocaleString('en-IN')}</strong></div>
                  )}
                  {(slipModal.autoDeductions || []).map((d, idx) => (
                    <div key={`sd-${idx}`} className="flex justify-between text-rose-700"><span>- {d.title} ({d.category})</span><strong>-₹{Number(d.amount || 0).toLocaleString('en-IN')}</strong></div>
                  ))}
                  {(slipModal.deductions || []).map((d, idx) => (
                    <div key={`smd-${idx}`} className="flex justify-between text-rose-700"><span>- {d.title} ({d.category})</span><strong>-₹{Number(d.amount || 0).toLocaleString('en-IN')}</strong></div>
                  ))}
                </div>
                <div className="flex justify-between text-sm font-black text-slate-900">
                  <span>Net Payable</span><span>₹{(slipModal.netSalary || 0).toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between text-emerald-700 font-bold">
                  <span>Paid</span><span>₹{(slipModal.paidAmount || 0).toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between text-amber-800 font-bold">
                  <span>Balance Due</span><span>₹{(slipModal.balance || 0).toLocaleString('en-IN')}</span>
                </div>
                {(slipModal.payments || []).length > 0 && (
                  <div className="pt-2 border-t border-slate-100 space-y-1">
                    <div className="text-[10px] font-black uppercase text-slate-500">Payout History</div>
                    {slipModal.payments.map((pm, idx) => (
                      <div key={pm._id || idx} className="flex justify-between text-[11px] text-slate-600">
                        <span>{pm.paidAt ? String(pm.paidAt).slice(0, 10) : month} • {pm.paymentMethod}{pm.notes ? ` (${pm.notes})` : ''}</span>
                        <strong className="text-emerald-700">₹{Number(pm.amount || 0).toLocaleString('en-IN')}</strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="px-5 py-3 bg-slate-50 border-t border-slate-100 flex justify-end gap-2 print:hidden">
                <button
                  type="button"
                  onClick={() => {
                    const emp = slipModal.employee || {};
                    const phone = String(emp.phone || '').replace(/\D/g, '').slice(-10);
                    const txt = encodeURIComponent(
                      `*${emp.hostel?.name || 'NXHotel'} Salary Slip (${month})*\n` +
                      `Name: ${emp.name} (${emp.designation})\n` +
                      `Policy: ${slipModal.ruleApplied?.ruleName || 'Standard Policy'}\n` +
                      `Cycle: ${slipModal.eligibleDays ?? slipModal.daysInMonth}/${slipModal.daysInMonth || 30} days\n` +
                      `Earned Base: ₹${slipModal.proRataBase ?? slipModal.baseSalary ?? 0}\n` +
                      (Number(slipModal.overtimePay) > 0 ? `Overtime (${slipModal.attendanceSummary?.totalOvertimeHours || 0}h): +₹${slipModal.overtimePay}\n` : '') +
                      `Add-ons & Allowances: +₹${(slipModal.addonTotal || 0) + (slipModal.autoAddonTotal || 0)}\n` +
                      `Deductions & Cuts: -₹${(slipModal.attendanceDeduction || 0) + (slipModal.latePenalty || 0) + (slipModal.deductionTotal || 0) + (slipModal.autoDeductionTotal || 0)}\n` +
                      `*Net Salary: ₹${slipModal.netSalary || 0}*\nPaid: ₹${slipModal.paidAmount || 0} | Due: ₹${slipModal.balance || 0}`
                    );
                    window.open(phone ? `https://wa.me/91${phone}?text=${txt}` : `https://wa.me/?text=${txt}`, '_blank');
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                >
                  <Share2 size={13} /> WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
                >
                  <Printer size={13} /> Print Slip
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Pay Salary Modal */}
      {payModal &&
        createPortal(
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-4" onClick={() => setPayModal(null)}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200 overflow-hidden" onClick={(e) => e.stopPropagation()}>
              <div className="px-5 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                <h3 className="text-sm font-black text-slate-900">Pay Salary — {payModal.row.employee.name}</h3>
                <button type="button" onClick={() => setPayModal(null)} className="text-slate-400 hover:text-slate-700 p-1">✕</button>
              </div>
              <form onSubmit={handlePaySalary} className="p-5 space-y-3.5">
                <label className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs cursor-pointer ${
                  payForm.includeInExpense
                    ? 'bg-emerald-50 border-emerald-200/70 text-emerald-900'
                    : 'bg-amber-50 border-amber-200/80 text-amber-900'
                }`}>
                  <input
                    type="checkbox"
                    checked={Boolean(payForm.includeInExpense)}
                    onChange={(e) => setPayForm({ ...payForm, includeInExpense: e.target.checked })}
                    className="w-4 h-4 mt-0.5 accent-emerald-600 rounded"
                  />
                  <div>
                    <div className="font-bold">Add Payout to Hotel Expenses ({month})</div>
                    <div className="text-[11px] opacity-90">
                      {payForm.includeInExpense
                        ? 'Creates a "Staff Salary / Advance" entry in Hotel Expenses & Cashflow.'
                        : 'Personal / Non-Expense mode: Settles payroll record ONLY (NOT added to Hotel Expenses).'}
                    </div>
                  </div>
                </label>
                {(payModal.row.payments || []).length > 0 && (
                  <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-2.5 space-y-1">
                    <div className="text-[10px] font-black uppercase text-slate-500">Previous Payouts This Month (₹{(payModal.row.paidAmount || 0).toLocaleString('en-IN')})</div>
                    {payModal.row.payments.map((pm, idx) => (
                      <div key={pm._id || idx} className="flex justify-between text-[11px] text-slate-700">
                        <span>{pm.paidAt ? String(pm.paidAt).slice(0, 10) : month} • {pm.paymentMethod}{pm.notes ? ` — ${pm.notes}` : ''}</span>
                        <strong className="text-emerald-700">₹{Number(pm.amount || 0).toLocaleString('en-IN')}</strong>
                      </div>
                    ))}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Pay Amount (₹)</label>
                    <input
                      type="number"
                      min="1"
                      required
                      value={payForm.amount}
                      onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Payment Mode</label>
                    <select
                      value={payForm.paymentMethod}
                      onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none"
                    >
                      <option value="Cash">Cash</option>
                      <option value="UPI">UPI</option>
                      <option value="Bank Transfer">Bank Transfer</option>
                      <option value="Card">Card</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Notes (Optional)</label>
                  <input
                    type="text"
                    value={payForm.notes}
                    onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none"
                    placeholder="e.g. Full salary settled"
                  />
                </div>
                <div className="pt-2 flex justify-end gap-2">
                  <button type="button" onClick={() => setPayModal(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700">
                    Cancel
                  </button>
                  <button type="submit" disabled={paySaving} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">
                    {paySaving ? 'Processing...' : 'Confirm Salary Payment'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
