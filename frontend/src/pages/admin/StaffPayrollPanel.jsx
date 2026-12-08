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
  X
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

const ADDON_CATEGORIES = ['Bonus', 'Overtime', 'Incentive', 'Allowance', 'Other'];
const DEDUCTION_CATEGORIES = ['Advance', 'Absent / Leave', 'Late', 'Damage', 'Other'];

function currentMonthValue() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function StaffPayrollPanel({ hostels = [] }) {
  const [month, setMonth] = useState(currentMonthValue);
  const [rows, setRows] = useState([]);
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
  const [empModal, setEmpModal] = useState(null); // null | { mode: 'create' | 'edit', data }
  const [empSaving, setEmpSaving] = useState(false);

  // Addon / Deduction Modal
  const [adjModal, setAdjModal] = useState(null); // null | { row, type: 'addon' | 'deduction' }
  const [adjForm, setAdjForm] = useState({ title: '', category: 'Bonus', amount: '', notes: '' });
  const [adjSaving, setAdjSaving] = useState(false);

  // Pay Salary Modal
  const [payModal, setPayModal] = useState(null); // null | { row }
  const [payForm, setPayForm] = useState({ amount: '', paymentMethod: 'Cash', notes: '' });
  const [paySaving, setPaySaving] = useState(false);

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

  useEffect(() => {
    fetchPayroll();
  }, [fetchPayroll]);

  const openCreateEmp = () => {
    setEmpModal({
      mode: 'create',
      data: {
        hostel: hostels[0]?._id || '',
        name: '',
        phone: '',
        designation: 'Housekeeping',
        baseSalary: '',
        notes: ''
      }
    });
  };

  const openEditEmp = (emp) => {
    setEmpModal({
      mode: 'edit',
      id: emp._id,
      data: {
        hostel: emp.hostel?._id || emp.hostel || hostels[0]?._id || '',
        name: emp.name || '',
        phone: emp.phone || '',
        designation: emp.designation || 'Housekeeping',
        baseSalary: String(emp.baseSalary ?? 0),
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
      fetchPayroll();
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
            <h2 className="text-sm sm:text-base font-black text-slate-900">Monthly Salary, Deductions & Add-ons</h2>
            <p className="text-xs text-slate-500">Salary payouts automatically sync to your Expense Register.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl">
            <Calendar size={14} className="text-slate-500" />
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="bg-transparent text-xs font-bold text-slate-800 outline-none"
            />
          </div>
          <button
            type="button"
            onClick={openCreateEmp}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold uppercase tracking-wider cursor-pointer"
          >
            <UserPlus size={14} /> Add Hotel Employee
          </button>
        </div>
      </div>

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
          <p className="text-[10px] font-bold uppercase text-rose-700">- Deductions / Adv</p>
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
          <p className="text-xs text-slate-500 mt-1">Click &quot;Add Hotel Employee&quot; to add Housekeeping, Chef, Watchman, or Manager.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((row) => {
            const emp = row.employee || {};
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
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${statusColor}`}>
                          {row.status}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {emp.hostel?.name || 'Property'} {emp.phone ? `• ${emp.phone}` : ''}
                      </div>
                    </div>
                  </div>

                  {/* Numbers + Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                    <div className="text-xs bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200/70">
                      Base: <strong className="text-slate-900">₹{(row.baseSalary || 0).toLocaleString('en-IN')}</strong>
                    </div>
                    <div className="text-xs bg-slate-900 text-white px-3 py-1.5 rounded-xl">
                      Net: <strong>₹{(row.netSalary || 0).toLocaleString('en-IN')}</strong>
                      {row.balance > 0 ? <span className="ml-1.5 text-amber-300">(Due ₹{row.balance.toLocaleString('en-IN')})</span> : null}
                    </div>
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
                      onClick={() => openEditEmp(emp)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                      title="Edit Base Salary / Details"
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
                        <button
                          type="button"
                          onClick={() => handleRemoveAdj(emp._id, 'addon', a._id)}
                          className="hover:text-rose-600 cursor-pointer"
                          title="Remove"
                        >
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
                        <button
                          type="button"
                          onClick={() => handleRemoveAdj(emp._id, 'deduction', d._id)}
                          className="hover:text-slate-900 cursor-pointer"
                          title="Remove"
                        >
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

      {/* Create / Edit Employee Modal */}
      {empModal &&
        createPortal(
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-4" onClick={() => setEmpModal(null)}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200 overflow-hidden" onClick={(e) => e.stopPropagation()}>
              <div className="px-5 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                <h3 className="text-sm font-black text-slate-900">
                  {empModal.mode === 'create' ? 'Add Hotel Employee' : 'Edit Employee & Base Salary'}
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
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Phone</label>
                    <input
                      type="tel"
                      value={empModal.data.phone}
                      onChange={(e) => setEmpModal({ ...empModal, data: { ...empModal.data, phone: e.target.value } })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none"
                      placeholder="9876543210"
                    />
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
