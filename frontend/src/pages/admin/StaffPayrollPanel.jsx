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
  Shield
} from 'lucide-react';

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

function currentMonthValue() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function todayDateValue() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function StaffPayrollPanel({ hostels = [] }) {
  const [subTab, setSubTab] = useState('salary'); // 'salary' | 'attendance'
  const [month, setMonth] = useState(currentMonthValue);
  const [attDate, setAttDate] = useState(todayDateValue);
  const [rows, setRows] = useState([]);
  const [attRows, setAttRows] = useState([]);
  const [summary, setSummary] = useState({
    totalBase: 0,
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
  const [payForm, setPayForm] = useState({ amount: '', paymentMethod: 'Cash', notes: '' });
  const [paySaving, setPaySaving] = useState(false);

  // Printable Salary Slip Modal
  const [slipModal, setSlipModal] = useState(null);

  // Full Employee History & Attendance Calendar Modal
  const [historyModal, setHistoryModal] = useState(null); // { employee, month, monthlyHistory, monthAttendance }
  const [historyLoading, setHistoryLoading] = useState(false);

  const fetchPayroll = useCallback(async () => {
    try {
      setLoading(true);
      const res = await axios.get(`${API}/api/staff-payroll/monthly?month=${month}`);
      setRows(res.data?.data || []);
      setSummary(res.data?.summary || {});
    } catch (err) {
      console.error('Payroll fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, [month]);

  const fetchDailyAttendance = useCallback(async () => {
    try {
      setLoading(true);
      const res = await axios.get(`${API}/api/staff-payroll/attendance?date=${attDate}`);
      setAttRows(res.data?.data || []);
    } catch (err) {
      console.error('Attendance fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, [attDate]);

  useEffect(() => {
    if (subTab === 'salary') fetchPayroll();
    else fetchDailyAttendance();
  }, [subTab, fetchPayroll, fetchDailyAttendance]);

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

  const handleMarkAttendance = async (employeeId, dateStr, status, refreshHistory = false) => {
    try {
      await axios.post(`${API}/api/staff-payroll/attendance`, { employeeId, date: dateStr, status });
      if (subTab === 'attendance') fetchDailyAttendance();
      else fetchPayroll();
      if (refreshHistory && historyModal) {
        openHistoryModal(historyModal.employee, dateStr.slice(0, 7));
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to mark attendance');
    }
  };

  const openCreateEmp = () => {
    setEmpModal({
      mode: 'create',
      data: {
        hostel: hostels[0]?._id || '',
        name: '',
        phone: '',
        designation: 'Housekeeping',
        shift: 'General',
        idProofType: 'Aadhaar',
        idProofNumber: '',
        emergencyContact: '',
        baseSalary: '',
        joiningDate: todayDateValue(),
        notes: ''
      }
    });
  };

  const openEditEmp = (emp) => {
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
        idProofType: emp.idProofType || 'Aadhaar',
        idProofNumber: emp.idProofNumber || '',
        emergencyContact: emp.emergencyContact || '',
        baseSalary: String(emp.baseSalary ?? 0),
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
        baseSalary: Math.max(0, Number(empModal.data.baseSalary) || 0)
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
      notes: ''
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
        notes: payForm.notes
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
          </div>

          {subTab === 'salary' ? (
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl">
              <Calendar size={14} className="text-slate-500" />
              <input
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="bg-transparent text-xs font-bold text-slate-800 outline-none"
              />
            </div>
          ) : (
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl">
              <Calendar size={14} className="text-slate-500" />
              <input
                type="date"
                value={attDate}
                onChange={(e) => setAttDate(e.target.value)}
                className="bg-transparent text-xs font-bold text-slate-800 outline-none"
              />
            </div>
          )}

          <button
            type="button"
            onClick={openCreateEmp}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold uppercase tracking-wider cursor-pointer"
          >
            <UserPlus size={14} /> Add Employee
          </button>
        </div>
      </div>

      {subTab === 'attendance' ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <h3 className="text-sm font-black text-slate-900">Daily Attendance Register — {attDate}</h3>
            <div className="flex flex-wrap gap-2 text-[11px] font-semibold text-slate-600">
              <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700">P = Present (Full Day)</span>
              <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800">HD = Half Day (0.5x Deduct)</span>
              <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700">L = Leave / Absent (1x Deduct)</span>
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
                return (
                  <div key={emp._id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">{emp.name}</span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">{emp.designation}</span>
                      </div>
                      <p className="text-xs text-slate-500">Joined: {emp.joiningDate ? String(emp.joiningDate).slice(0, 10) : '—'} • Base ₹{(emp.baseSalary || 0).toLocaleString('en-IN')}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {ATT_OPTIONS.map((opt) => {
                        const active = item.status === opt.code;
                        return (
                          <button
                            key={opt.code}
                            type="button"
                            onClick={() => handleMarkAttendance(emp._id, attDate, opt.code)}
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
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Summary KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80">
              <p className="text-[10px] font-bold uppercase text-slate-400">Base Salary</p>
              <p className="text-base font-black text-slate-900 mt-0.5">₹{(summary.totalBase || 0).toLocaleString('en-IN')}</p>
            </div>
            <div className="bg-emerald-50/70 p-3.5 rounded-2xl border border-emerald-200/70">
              <p className="text-[10px] font-bold uppercase text-emerald-700">+ Add-ons / Bonus</p>
              <p className="text-base font-black text-emerald-800 mt-0.5">+₹{(summary.totalAddons || 0).toLocaleString('en-IN')}</p>
            </div>
            <div className="bg-rose-50/70 p-3.5 rounded-2xl border border-rose-200/70">
              <p className="text-[10px] font-bold uppercase text-rose-700">- Manual Deduct</p>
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
                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${statusColor}`}>
                              {row.status}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                            <span>{emp.hostel?.name || 'Property'} {emp.phone ? `• ${emp.phone}` : ''}</span>
                            <span>• Joined: {emp.joiningDate ? String(emp.joiningDate).slice(0, 10) : '—'}</span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                              Cycle: {row.eligibleDays ?? row.daysInMonth}/{row.daysInMonth || 30} days
                            </span>
                            {(attSum.halfDay > 0 || attSum.leave > 0 || attSum.present > 0) && (
                              <span className="text-[11px] font-semibold text-slate-600">
                                ({attSum.present || 0}P • {attSum.halfDay || 0}HD • {attSum.leave || 0}L)
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Numbers + Action Buttons */}
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="text-xs bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200/70">
                          Pro-Rata: <strong className="text-slate-900">₹{(row.proRataBase ?? row.baseSalary ?? 0).toLocaleString('en-IN')}</strong>
                        </div>
                        {Number(row.attendanceDeduction) > 0 && (
                          <div className="text-xs bg-rose-50 text-rose-700 px-2.5 py-1.5 rounded-xl border border-rose-200/70 font-bold">
                            Att. -₹{Number(row.attendanceDeduction).toLocaleString('en-IN')}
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

                    {/* Add-ons & Deductions Chips */}
                    {((row.addons || []).length > 0 || (row.deductions || []).length > 0) && (
                      <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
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
                          const attMap = new Map((historyModal.monthAttendance || []).map((a) => [a.date, a.status]));
                          const cells = [];
                          for (let d = 1; d <= totalDays; d++) {
                            const dateStr = `${historyModal.month}-${String(d).padStart(2, '0')}`;
                            const st = attMap.get(dateStr) || '';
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
                                onClick={() => handleMarkAttendance(historyModal.employee._id, dateStr, nextSt, true)}
                                className={`p-2 rounded-xl border text-center cursor-pointer hover:ring-2 hover:ring-slate-900/20 ${bg}`}
                              >
                                <div className="text-[11px] font-bold">{d}</div>
                                <div className="text-[10px] font-black">{st || '—'}</div>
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
                              <th className="px-3 py-2 text-left">Att. Ded</th>
                              <th className="px-3 py-2 text-left">Add-ons</th>
                              <th className="px-3 py-2 text-left">Manual Ded</th>
                              <th className="px-3 py-2 text-left">Net Salary</th>
                              <th className="px-3 py-2 text-left">Paid</th>
                              <th className="px-3 py-2 text-left">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {(historyModal.monthlyHistory || []).map((mh) => {
                              const addSum = (mh.addons || []).reduce((s, x) => s + (Number(x.amount) || 0), 0);
                              const dedSum = (mh.deductions || []).reduce((s, x) => s + (Number(x.amount) || 0), 0);
                              return (
                                <tr key={mh._id}>
                                  <td className="px-3 py-2 font-bold text-slate-900">{mh.month}</td>
                                  <td className="px-3 py-2">{mh.eligibleDays ?? mh.daysInMonth}/{mh.daysInMonth || 30}</td>
                                  <td className="px-3 py-2 text-rose-700">-₹{(mh.attendanceDeduction || 0).toLocaleString('en-IN')}</td>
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
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200 overflow-hidden" onClick={(e) => e.stopPropagation()}>
              <div className="px-5 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                <h3 className="text-sm font-black text-slate-900">
                  {empModal.mode === 'create' ? 'Add Hotel Employee' : 'Edit Employee & Joining Date'}
                </h3>
                <button type="button" onClick={() => setEmpModal(null)} className="text-slate-400 hover:text-slate-700 p-1">✕</button>
              </div>
              <form onSubmit={handleSaveEmployee} className="p-5 space-y-3.5">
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
                      onChange={(e) => setEmpModal({ ...empModal, data: { ...empModal.data, shift: e.target.value } })}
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
              <div className="p-5 space-y-3 text-xs">
                <div className="text-center border-b border-slate-100 pb-3">
                  <p className="text-base font-black text-slate-900">{slipModal.employee?.hostel?.name || 'NXHotel'}</p>
                  <p className="text-slate-500 font-semibold">Monthly Salary Slip • {month}</p>
                </div>
                <div className="grid grid-cols-2 gap-2 bg-slate-50 p-3 rounded-xl">
                  <div><span className="text-slate-500">Employee:</span> <strong className="text-slate-900">{slipModal.employee?.name}</strong></div>
                  <div><span className="text-slate-500">Role:</span> <strong>{slipModal.employee?.designation}</strong></div>
                  <div><span className="text-slate-500">Shift:</span> <strong>{slipModal.employee?.shift || 'General'}</strong></div>
                  <div><span className="text-slate-500">Cycle:</span> <strong>{slipModal.eligibleDays ?? slipModal.daysInMonth}/{slipModal.daysInMonth || 30} days</strong></div>
                </div>
                <div className="space-y-1.5 border-t border-b border-slate-100 py-3">
                  <div className="flex justify-between"><span>Pro-Rata Base Salary</span><strong>₹{(slipModal.proRataBase ?? slipModal.baseSalary ?? 0).toLocaleString('en-IN')}</strong></div>
                  <div className="flex justify-between text-emerald-700"><span>+ Add-ons / Bonus</span><strong>+₹{(slipModal.addonTotal || 0).toLocaleString('en-IN')}</strong></div>
                  <div className="flex justify-between text-rose-700"><span>- Attendance Deduction</span><strong>-₹{(slipModal.attendanceDeduction || 0).toLocaleString('en-IN')}</strong></div>
                  <div className="flex justify-between text-rose-700"><span>- Manual Deductions / Advance</span><strong>-₹{(slipModal.deductionTotal || 0).toLocaleString('en-IN')}</strong></div>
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
                      `Cycle: ${slipModal.eligibleDays ?? slipModal.daysInMonth}/${slipModal.daysInMonth || 30} days\n` +
                      `Pro-Rata Base: ₹${slipModal.proRataBase ?? slipModal.baseSalary ?? 0}\n` +
                      `Add-ons: +₹${slipModal.addonTotal || 0}\n` +
                      `Deductions: -₹${(slipModal.attendanceDeduction || 0) + (slipModal.deductionTotal || 0)}\n` +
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
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200/70 text-xs text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 size={15} />
                  <span>Automatically creates a &quot;Staff Salary / Advance&quot; expense entry for {month}.</span>
                </div>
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
