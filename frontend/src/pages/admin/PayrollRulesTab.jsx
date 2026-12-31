import React, { useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import {
  Sliders,
  Plus,
  Trash2,
  Pencil,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Sparkles,
  IndianRupee,
  CalendarDays,
  Zap,
  ShieldCheck,
  Utensils,
  ChevronDown,
  ChevronUp,
  HelpCircle
} from 'lucide-react';

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';

const SALARY_BASES = [
  { id: 'fixed_30', short: 'Fixed 30 Days', desc: 'Always divide monthly salary by 30 (Simple & Best)' },
  { id: 'calendar_days', short: 'Actual Month Days', desc: 'Divide by 28 / 30 / 31 depending on month' },
  { id: 'fixed_26', short: '26 Working Days', desc: 'Divide by 26 (excludes 4 Sundays — higher daily rate)' },
  { id: 'working_days', short: 'Month Minus WOs', desc: 'Divide by (Month days minus Paid Week-Offs)' }
];

const WO_POLICIES = [
  { id: 'paid', short: 'Normal Paid Week-Off', desc: 'Weekly off par koi paisa nahi katega' },
  { id: 'sandwich', short: 'Sandwich Rule', desc: 'Week-off ke aage aur peeche dono din Leave ho to WO bhi katega' },
  { id: 'excess_only', short: 'Cap Paid Week-Offs', desc: 'Sirf allowed Paid WOs free; extra Week-Off lene par katega' }
];

const LATE_MODES = [
  { id: 'none', short: 'No Late Fine', desc: 'Late aane par koi cut nahi' },
  { id: 'grace_count_to_half_day', short: 'N Lates = Half Day', desc: 'Jaise har 3 late = 1 Half Day cut' },
  { id: 'fixed_per_late', short: 'Fixed ₹ / Late', desc: 'Har late par fixed rupaye fine' },
  { id: 'per_minute', short: 'Per-Minute Cut', desc: 'Jitne minute late, utna hisab katega' }
];

const OT_MODES = [
  { id: 'hourly_multiplier', short: 'Hourly Multiplier (1.5x)', desc: 'Normal ghante ke rate ka 1x / 1.5x / 2x milega' },
  { id: 'fixed_hourly_rate', short: 'Fixed ₹ Per Hour', desc: 'Har overtime ghante ka fixed ₹ rate' },
  { id: 'fixed_per_extra_shift', short: 'Fixed ₹ Per Extra Shift', desc: 'Extra poori shift karne ka fixed ₹ rate' }
];

const COMP_PRESETS = [
  { label: '+ Food ₹50/day', title: 'Food Allowance', type: 'addition', calcMode: 'per_present_day', value: 50, minSalaryThreshold: 0, maxSalaryThreshold: 0, capAmount: 0 },
  { label: '+ Night Shift ₹800', title: 'Night Shift Allowance', type: 'addition', calcMode: 'fixed_monthly', value: 800, minSalaryThreshold: 0, maxSalaryThreshold: 0, capAmount: 0 },
  { label: '- PF 12% (Cap ₹1800)', title: 'PF Employee Share', type: 'deduction', calcMode: 'percent_of_base', value: 12, minSalaryThreshold: 0, maxSalaryThreshold: 0, capAmount: 1800 },
  { label: '- ESIC 0.75% (≤21k)', title: 'ESIC Share', type: 'deduction', calcMode: 'percent_of_earned', value: 0.75, minSalaryThreshold: 0, maxSalaryThreshold: 21000, capAmount: 0 },
  { label: '- Prof. Tax ₹200 (≥15k)', title: 'Professional Tax', type: 'deduction', calcMode: 'fixed_monthly', value: 200, minSalaryThreshold: 15000, maxSalaryThreshold: 0, capAmount: 0 },
  { label: '- Room / Mess ₹1200', title: 'Staff Room & Mess', type: 'deduction', calcMode: 'fixed_monthly', value: 1200, minSalaryThreshold: 0, maxSalaryThreshold: 0, capAmount: 0 }
];

// 1-Tap Full Hotel Rule Templates so owners don't have to guess numbers
const FULL_RULE_TEMPLATES = [
  {
    id: 'standard',
    badge: 'Recommended',
    title: 'Normal Hotel Policy (Easy)',
    subtitle: '30 days • 1 Free Leave • 15m Late Grace (3 Late = Half Day) • 1.5x OT',
    color: 'border-indigo-200 bg-indigo-50/50 hover:bg-indigo-50',
    icon: ShieldCheck,
    values: {
      name: 'Standard Hotel Policy',
      salaryBasis: 'fixed_30',
      standardShiftHours: 9,
      defaultShiftStartTime: '09:00',
      defaultShiftEndTime: '18:00',
      paidWeekOffsPerMonth: 4,
      freePaidLeavesPerMonth: 1,
      leaveDeductionMultiplier: 1,
      halfDayDeductionMultiplier: 0.5,
      weeklyOffPolicy: 'paid',
      lateRuleMode: 'grace_count_to_half_day',
      lateGraceMinutes: 15,
      freeLatesPerMonth: 1,
      latesPerHalfDay: 3,
      fixedPenaltyPerLate: 100,
      latePerMinuteMultiplier: 1,
      overtimeEnabled: true,
      overtimeMinThresholdMinutes: 30,
      overtimeCalculationMode: 'hourly_multiplier',
      overtimeMultiplier: 1.5,
      overtimeFixedHourlyRate: 0,
      overtimeFixedShiftRate: 0,
      overtimeHolidayMultiplier: 2,
      dynamicComponents: []
    }
  },
  {
    id: 'kitchen',
    badge: 'Kitchen / HK',
    title: '10h Shift + ₹50/day Food',
    subtitle: '30 days • 10h duty • 1 Free Leave • Auto +₹50/day Food • 1.5x OT',
    color: 'border-emerald-200 bg-emerald-50/50 hover:bg-emerald-50',
    icon: Utensils,
    values: {
      name: 'Kitchen & Housekeeping 10h',
      salaryBasis: 'fixed_30',
      standardShiftHours: 10,
      defaultShiftStartTime: '08:00',
      defaultShiftEndTime: '18:00',
      paidWeekOffsPerMonth: 4,
      freePaidLeavesPerMonth: 1,
      leaveDeductionMultiplier: 1,
      halfDayDeductionMultiplier: 0.5,
      weeklyOffPolicy: 'paid',
      lateRuleMode: 'grace_count_to_half_day',
      lateGraceMinutes: 15,
      freeLatesPerMonth: 2,
      latesPerHalfDay: 3,
      fixedPenaltyPerLate: 100,
      latePerMinuteMultiplier: 1,
      overtimeEnabled: true,
      overtimeMinThresholdMinutes: 30,
      overtimeCalculationMode: 'hourly_multiplier',
      overtimeMultiplier: 1.5,
      overtimeFixedHourlyRate: 0,
      overtimeFixedShiftRate: 0,
      overtimeHolidayMultiplier: 2,
      dynamicComponents: [
        { title: 'Food Allowance', type: 'addition', calcMode: 'per_present_day', value: 50, minSalaryThreshold: 0, maxSalaryThreshold: 0, capAmount: 0, isActive: true }
      ]
    }
  },
  {
    id: 'strict',
    badge: 'Strict',
    title: 'Strict + Sandwich + Late Fine',
    subtitle: '0 Free Leave • Sandwich WO Rule • ₹100 Late Fine (after 10m) • 1.5x OT',
    color: 'border-amber-200 bg-amber-50/50 hover:bg-amber-50',
    icon: Zap,
    values: {
      name: 'Strict Attendance Policy',
      salaryBasis: 'fixed_30',
      standardShiftHours: 9,
      defaultShiftStartTime: '09:00',
      defaultShiftEndTime: '18:00',
      paidWeekOffsPerMonth: 4,
      freePaidLeavesPerMonth: 0,
      leaveDeductionMultiplier: 1,
      halfDayDeductionMultiplier: 0.5,
      weeklyOffPolicy: 'sandwich',
      lateRuleMode: 'fixed_per_late',
      lateGraceMinutes: 10,
      freeLatesPerMonth: 0,
      latesPerHalfDay: 3,
      fixedPenaltyPerLate: 100,
      latePerMinuteMultiplier: 1,
      overtimeEnabled: true,
      overtimeMinThresholdMinutes: 30,
      overtimeCalculationMode: 'hourly_multiplier',
      overtimeMultiplier: 1.5,
      overtimeFixedHourlyRate: 0,
      overtimeFixedShiftRate: 0,
      overtimeHolidayMultiplier: 2,
      dynamicComponents: []
    }
  },
  {
    id: 'simple',
    badge: 'Simple',
    title: 'Simple Fixed Salary (No Late Fine)',
    subtitle: 'Actual month days • Paid Week-Off • No Late Fine • Overtime Optional',
    color: 'border-slate-200 bg-slate-50/70 hover:bg-slate-100',
    icon: CalendarDays,
    values: {
      name: 'Simple Fixed Salary',
      salaryBasis: 'calendar_days',
      standardShiftHours: 9,
      defaultShiftStartTime: '09:00',
      defaultShiftEndTime: '18:00',
      paidWeekOffsPerMonth: 4,
      freePaidLeavesPerMonth: 1,
      leaveDeductionMultiplier: 1,
      halfDayDeductionMultiplier: 0.5,
      weeklyOffPolicy: 'paid',
      lateRuleMode: 'none',
      lateGraceMinutes: 15,
      freeLatesPerMonth: 0,
      latesPerHalfDay: 3,
      fixedPenaltyPerLate: 0,
      latePerMinuteMultiplier: 1,
      overtimeEnabled: false,
      overtimeMinThresholdMinutes: 30,
      overtimeCalculationMode: 'hourly_multiplier',
      overtimeMultiplier: 1,
      overtimeFixedHourlyRate: 0,
      overtimeFixedShiftRate: 0,
      overtimeHolidayMultiplier: 1.5,
      dynamicComponents: []
    }
  }
];

function emptyRuleForm(hostelId) {
  return {
    hostel: hostelId || '',
    name: '',
    description: '',
    isDefault: false,
    ...FULL_RULE_TEMPLATES[0].values
  };
}

function basisLabel(basis) {
  return SALARY_BASES.find((b) => b.id === basis)?.short || 'Fixed 30 Days';
}

function woLabel(wo, paidWos) {
  if (wo === 'sandwich') return 'Sandwich Rule (Leave on both sides cuts WO)';
  if (wo === 'excess_only') return `Max ${paidWos ?? 4} Paid WOs (extra WOs cut)`;
  return 'Paid Week-Off (No Cut)';
}

function lateLabel(r) {
  if (r.lateRuleMode === 'none') return 'No Late Cut';
  const grace = `${r.lateGraceMinutes ?? 15}m grace`;
  const free = r.freeLatesPerMonth > 0 ? `${r.freeLatesPerMonth} free/mo` : '0 free';
  if (r.lateRuleMode === 'fixed_per_late') {
    return `${grace} • ${free} • ₹${r.fixedPenaltyPerLate || 0} fine/late`;
  }
  if (r.lateRuleMode === 'per_minute') {
    return `${grace} • ${free} • ${r.latePerMinuteMultiplier || 1}x per-min cut`;
  }
  return `${grace} • ${free} • Every ${r.latesPerHalfDay || 3} lates = Half Day cut`;
}

function otLabel(r) {
  if (r.overtimeEnabled === false) return 'Overtime Pay Off';
  const minT = `${r.overtimeMinThresholdMinutes ?? 30}m+ extra`;
  if (r.overtimeCalculationMode === 'fixed_hourly_rate') {
    return `₹${r.overtimeFixedHourlyRate || 0}/hr (${minT})`;
  }
  if (r.overtimeCalculationMode === 'fixed_per_extra_shift') {
    return `₹${r.overtimeFixedShiftRate || 0}/extra shift (${minT})`;
  }
  return `${r.overtimeMultiplier || 1.5}x hourly pay • Holiday ${r.overtimeHolidayMultiplier || 2}x`;
}

export default function PayrollRulesTab({ rules = [], hostels = [], selectedHostel = 'all', onRefresh }) {
  const [modal, setModal] = useState(null); // { mode: 'create'|'edit', id?, data }
  const [saving, setSaving] = useState(false);
  const [showCompAdvanced, setShowCompAdvanced] = useState({});

  // Live Rule Simulator state
  const [simBase, setSimBase] = useState(15000);
  const [simLeaves, setSimLeaves] = useState(2);
  const [simHalfDays, setSimHalfDays] = useState(1);
  const [simLates, setSimLates] = useState(3);
  const [simOtHours, setSimOtHours] = useState(4);

  const openCreate = (template = null) => {
    setShowCompAdvanced({});
    const targetHostelId = (selectedHostel && selectedHostel !== 'all') ? selectedHostel : hostels[0]?._id;
    const baseData = emptyRuleForm(targetHostelId);
    if (template?.values) {
      setModal({
        mode: 'create',
        data: {
          ...baseData,
          ...template.values,
          dynamicComponents: (template.values.dynamicComponents || []).map((c) => ({ ...c }))
        }
      });
    } else {
      setModal({ mode: 'create', data: { ...baseData, name: '' } });
    }
  };

  const openEdit = (rule) => {
    const comps = Array.isArray(rule.dynamicComponents) ? rule.dynamicComponents.map((c) => ({ ...c })) : [];
    const advState = {};
    comps.forEach((c, idx) => {
      if ((c.minSalaryThreshold || 0) > 0 || (c.maxSalaryThreshold || 0) > 0 || (c.capAmount || 0) > 0) {
        advState[idx] = true;
      }
    });
    setShowCompAdvanced(advState);
    setModal({
      mode: 'edit',
      id: rule._id,
      data: {
        ...emptyRuleForm(rule.hostel?._id || rule.hostel),
        ...rule,
        hostel: rule.hostel?._id || rule.hostel,
        dynamicComponents: comps
      }
    });
  };

  const updateField = (k, v) => {
    setModal((prev) => ({ ...prev, data: { ...prev.data, [k]: v } }));
  };

  const applyTemplateToModal = (tpl) => {
    setModal((prev) => ({
      ...prev,
      data: {
        ...prev.data,
        ...tpl.values,
        name: prev.mode === 'edit' ? prev.data.name : tpl.values.name,
        dynamicComponents: (tpl.values.dynamicComponents || []).map((c) => ({ ...c }))
      }
    }));
  };

  const addComponent = (preset = null) => {
    const item = preset
      ? {
          title: preset.title,
          type: preset.type,
          calcMode: preset.calcMode,
          value: preset.value,
          minSalaryThreshold: preset.minSalaryThreshold,
          maxSalaryThreshold: preset.maxSalaryThreshold,
          capAmount: preset.capAmount,
          isActive: true
        }
      : {
          title: '',
          type: 'addition',
          calcMode: 'fixed_monthly',
          value: 500,
          minSalaryThreshold: 0,
          maxSalaryThreshold: 0,
          capAmount: 0,
          isActive: true
        };
    const nextIdx = (modal.data.dynamicComponents || []).length;
    if (item.minSalaryThreshold > 0 || item.maxSalaryThreshold > 0 || item.capAmount > 0) {
      setShowCompAdvanced((p) => ({ ...p, [nextIdx]: true }));
    }
    updateField('dynamicComponents', [...(modal.data.dynamicComponents || []), item]);
  };

  const updateComp = (idx, key, val) => {
    const next = [...(modal.data.dynamicComponents || [])];
    next[idx] = { ...next[idx], [key]: val };
    updateField('dynamicComponents', next);
  };

  const removeComp = (idx) => {
    const next = [...(modal.data.dynamicComponents || [])];
    next.splice(idx, 1);
    updateField('dynamicComponents', next);
  };

  const simPreview = useMemo(() => {
    if (!modal) return null;
    const d = modal.data;
    const base = Math.max(0, Number(simBase) || 0);
    const woCount = d.paidWeekOffsPerMonth !== undefined && d.paidWeekOffsPerMonth !== null ? Number(d.paidWeekOffsPerMonth) : 4;
    const divisor =
      d.salaryBasis === 'fixed_30' ? 30
        : d.salaryBasis === 'fixed_26' ? 26
          : d.salaryBasis === 'working_days' ? Math.max(1, 30 - woCount)
            : 30;
    const daily = divisor > 0 ? base / divisor : 0;
    const shiftHrs = Math.max(1, Number(d.standardShiftHours) || 9);
    const hourly = daily / shiftHrs;

    const freeLeaves = Math.max(0, Number(d.freePaidLeavesPerMonth) || 0);
    const chargeLeaves = Math.max(0, (Number(simLeaves) || 0) - freeLeaves);
    const leaveMult = Number(d.leaveDeductionMultiplier ?? 1);
    const hdMult = Number(d.halfDayDeductionMultiplier ?? 0.5);
    const leaveCut = Math.round(daily * chargeLeaves * leaveMult);
    const hdCut = Math.round(daily * (Number(simHalfDays) || 0) * hdMult);

    const freeLates = Math.max(0, Number(d.freeLatesPerMonth) || 0);
    const chargeLates = Math.max(0, (Number(simLates) || 0) - freeLates);
    let lateCut = 0;
    if (d.lateRuleMode === 'grace_count_to_half_day') {
      lateCut = Math.round(Math.floor(chargeLates / Math.max(1, Number(d.latesPerHalfDay) || 3)) * hdMult * daily);
    } else if (d.lateRuleMode === 'fixed_per_late') {
      lateCut = Math.round(chargeLates * (Number(d.fixedPenaltyPerLate) || 0));
    } else if (d.lateRuleMode === 'per_minute') {
      lateCut = Math.round((hourly / 60) * 15 * chargeLates * (Number(d.latePerMinuteMultiplier) || 1));
    }

    let otRatePerHr = 0;
    let otPay = 0;
    if (d.overtimeEnabled !== false) {
      const otMultVal = Math.max(0.5, Number(d.overtimeMultiplier) || 1.5);
      if (d.overtimeCalculationMode === 'fixed_hourly_rate') {
        otRatePerHr = Number(d.overtimeFixedHourlyRate) > 0 ? Number(d.overtimeFixedHourlyRate) : hourly * otMultVal;
        otPay = Math.round(Number(simOtHours) * otRatePerHr);
      } else if (d.overtimeCalculationMode === 'fixed_per_extra_shift') {
        const shiftRate = Number(d.overtimeFixedShiftRate) > 0 ? Number(d.overtimeFixedShiftRate) : daily * otMultVal;
        otRatePerHr = shiftHrs > 0 ? shiftRate / shiftHrs : 0;
        otPay = Math.round((Number(simOtHours) / shiftHrs) * shiftRate);
      } else {
        otRatePerHr = hourly * otMultVal;
        otPay = Math.round(Number(simOtHours) * otRatePerHr);
      }
    }

    const gross = Math.max(0, base - leaveCut - hdCut - lateCut + otPay);
    let compAdd = 0;
    let compDed = 0;
    for (const c of d.dynamicComponents || []) {
      if (!c.title || c.isActive === false) continue;
      if (c.minSalaryThreshold > 0 && base < c.minSalaryThreshold) continue;
      if (c.maxSalaryThreshold > 0 && base > c.maxSalaryThreshold) continue;
      let val = 0;
      if (c.calcMode === 'fixed_monthly') val = Number(c.value) || 0;
      else if (c.calcMode === 'percent_of_base') val = Math.round((base * (Number(c.value) || 0)) / 100);
      else if (c.calcMode === 'percent_of_earned') val = Math.round((gross * (Number(c.value) || 0)) / 100);
      else if (c.calcMode === 'per_present_day') val = Math.round(24 * (Number(c.value) || 0));
      if (c.capAmount > 0 && val > c.capAmount) val = Number(c.capAmount);
      if (c.type === 'addition') compAdd += val;
      else compDed += val;
    }

    // Build plain-English 1-line summary for ₹15,000 example
    const singleLeaveAmt = Math.round(daily * leaveMult);
    const leaveSentence =
      freeLeaves > 0
        ? `${freeLeaves} chhutti free, uske baad ₹${singleLeaveAmt}/chhutti katega`
        : leaveMult === 0
          ? 'Chhutti par koi cut nahi'
          : `Har chhutti par ₹${singleLeaveAmt} katega`;

    const lateSentence =
      d.lateRuleMode === 'none'
        ? 'Late fine OFF'
        : d.lateRuleMode === 'fixed_per_late'
          ? `${d.lateGraceMinutes || 0}m grace, uske baad ₹${d.fixedPenaltyPerLate || 0}/late`
          : d.lateRuleMode === 'per_minute'
            ? `${d.lateGraceMinutes || 0}m grace, uske baad per-minute hisab se cut`
            : `${d.lateGraceMinutes || 0}m grace, har ${d.latesPerHalfDay || 3} late = Half Day (₹${Math.round(daily * hdMult)}) cut`;

    const otSentence =
      d.overtimeEnabled === false
        ? 'Overtime pay OFF'
        : `Extra kaam (${d.overtimeMinThresholdMinutes || 0}m+) par ₹${Math.round(otRatePerHr)}/hr overtime`;

    return {
      daily: Math.round(daily),
      hourly: Math.round(hourly),
      leaveCut,
      hdCut,
      lateCut,
      otPay,
      compAdd,
      compDed,
      net: Math.max(0, Math.round(gross + compAdd - compDed)),
      story: `₹${base.toLocaleString('en-IN')} salary wale staff ka 1 din = ₹${Math.round(daily)} • ${leaveSentence} • ${lateSentence} • ${otSentence}.`
    };
  }, [modal, simBase, simLeaves, simHalfDays, simLates, simOtHours]);

  const handleSaveRule = async (e) => {
    e.preventDefault();
    if (!modal?.data?.name?.trim()) return;
    setSaving(true);
    try {
      const cleanComps = (modal.data.dynamicComponents || [])
        .filter((c) => c.title && String(c.title).trim())
        .map((c) => ({
          ...c,
          title: String(c.title).trim(),
          value: Math.max(0, Number(c.value) || 0),
          minSalaryThreshold: Math.max(0, Number(c.minSalaryThreshold) || 0),
          maxSalaryThreshold: Math.max(0, Number(c.maxSalaryThreshold) || 0),
          capAmount: Math.max(0, Number(c.capAmount) || 0)
        }));
      const payload = { ...modal.data, dynamicComponents: cleanComps };
      if (modal.mode === 'create') {
        await axios.post(`${API}/api/staff-payroll/rules`, payload);
      } else {
        await axios.put(`${API}/api/staff-payroll/rules/${modal.id}`, payload);
      }
      setModal(null);
      onRefresh?.();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to save payroll rule');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRule = async (rule) => {
    if (!window.confirm(`Delete payroll rule "${rule.name}"?`)) return;
    try {
      await axios.delete(`${API}/api/staff-payroll/rules/${rule._id}`);
      onRefresh?.();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to delete rule');
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm sm:text-base font-black text-slate-900 flex items-center gap-2">
            <Sliders size={16} className="text-indigo-600" /> Salary Rules (Chhutti, Late Fine &amp; Overtime Setup)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Ek baar apna rule set kar dein — system har mahine staff ki chhutti, late fine, overtime aur PF/Food khud calculate karega.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openCreate()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer shrink-0"
        >
          <Plus size={14} /> Naya Rule Banayein
        </button>
      </div>

      {/* Quick Start 1-Click Hotel Templates */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <p className="text-xs font-black text-slate-800 flex items-center gap-1.5">
            <Sparkles size={14} className="text-indigo-600" /> Quick Start — Ready-Made Hotel Templates (1 Click me Start Karein)
          </p>
          <span className="text-[11px] text-slate-400 hidden sm:inline">Click any template to customize &amp; save</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {FULL_RULE_TEMPLATES.map((tpl) => {
            const Icon = tpl.icon;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => openCreate(tpl)}
                className={`text-left p-3 rounded-xl border transition-all cursor-pointer space-y-1 ${tpl.color}`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-900">
                    <Icon size={13} className="text-indigo-600" /> {tpl.title}
                  </span>
                  <span className="px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-white/90 text-slate-700 border border-slate-200/80">
                    {tpl.badge}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 leading-snug">{tpl.subtitle}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Existing Active Rule Cards (Plain Language Summary) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {rules.map((rule) => (
          <div key={rule._id} className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-sm sm:text-base font-black text-slate-900">{rule.name}</h4>
                  {rule.isDefault && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      <CheckCircle2 size={10} /> Default Rule
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {rule.hostel?.name || 'Property'} • Daily Salary: <strong className="text-slate-800">{basisLabel(rule.salaryBasis)}</strong> • {rule.standardShiftHours} hrs/shift
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => openEdit(rule)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-xs font-bold text-white cursor-pointer"
                >
                  <Pencil size={12} /> Edit Rule
                </button>
                {!rule.isDefault && (
                  <button
                    type="button"
                    onClick={() => handleDeleteRule(rule)}
                    className="p-1.5 rounded-xl text-rose-600 hover:bg-rose-50 cursor-pointer"
                    title="Delete Rule"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-rose-50/50 border border-rose-200/60">
                <AlertTriangle size={14} className="text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-[10px] font-black uppercase text-rose-800">Chhutti &amp; Half-Day Cut</p>
                  <p className="font-semibold text-slate-800 mt-0.5">
                    {rule.freePaidLeavesPerMonth > 0 ? `${rule.freePaidLeavesPerMonth} Chhutti Free/mo` : '0 Free Leave'} • Extra Leave ={' '}
                    {rule.leaveDeductionMultiplier === 0 ? 'No Cut' : `${rule.leaveDeductionMultiplier}x Din`} • Half Day = {rule.halfDayDeductionMultiplier}x Din
                  </p>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    Week-Off: {woLabel(rule.weeklyOffPolicy, rule.paidWeekOffsPerMonth)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="p-2.5 rounded-xl bg-amber-50/60 border border-amber-200/60">
                  <p className="text-[10px] font-black uppercase text-amber-800">Late Aane Par Rule</p>
                  <p className="font-semibold text-slate-800 mt-0.5 leading-snug">{lateLabel(rule)}</p>
                </div>

                <div className="p-2.5 rounded-xl bg-emerald-50/60 border border-emerald-200/60">
                  <p className="text-[10px] font-black uppercase text-emerald-800 flex items-center gap-1">
                    <Clock size={11} /> Overtime Rate
                  </p>
                  <p className="font-semibold text-slate-800 mt-0.5 leading-snug">{otLabel(rule)}</p>
                </div>
              </div>
            </div>

            {(rule.dynamicComponents || []).length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {rule.dynamicComponents.map((c, idx) => (
                  <span
                    key={c._id || idx}
                    className={`px-2 py-0.5 rounded-lg text-[11px] font-bold border ${
                      c.type === 'addition'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-rose-50 text-rose-800 border-rose-200'
                    }`}
                  >
                    {c.type === 'addition' ? '+' : '-'} {c.title}:{' '}
                    {c.calcMode === 'percent_of_base' || c.calcMode === 'percent_of_earned'
                      ? `${c.value}%`
                      : c.calcMode === 'per_present_day'
                        ? `₹${c.value}/day`
                        : `₹${c.value}/mo`}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Easy Guided Rule Editor + Live Calculator Modal */}
      {modal &&
        createPortal(
          <div className="fixed inset-0 bg-slate-900/65 backdrop-blur-sm z-[9999] flex items-center justify-center p-2.5 sm:p-5" onClick={() => setModal(null)}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[93vh] flex flex-col border border-slate-200 overflow-hidden" onClick={(e) => e.stopPropagation()}>
              {/* Modal Header */}
              <div className="px-5 py-3.5 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    {modal.mode === 'create' ? 'Naya Salary Rule Banayein' : `Rule Settings: ${modal.data.name}`}
                  </h3>
                  <p className="text-xs text-slate-500">Har option ke neeche simple example diya hai. Save karte hi mahine ki salary update ho jayegi.</p>
                </div>
                <button type="button" onClick={() => setModal(null)} className="text-slate-400 hover:text-slate-700 p-1 text-base font-bold">✕</button>
              </div>

              <form onSubmit={handleSaveRule} className="p-4 sm:p-5 overflow-y-auto space-y-5 text-xs">
                {/* Quick Switch Template Bar inside Modal */}
                <div className="flex flex-wrap items-center gap-1.5 bg-slate-50 px-3 py-2 rounded-xl border border-slate-200/70">
                  <span className="text-[11px] font-black text-slate-600 mr-1">Auto-Fill Preset:</span>
                  {FULL_RULE_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => applyTemplateToModal(tpl)}
                      className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-indigo-400 hover:text-indigo-700 font-bold text-[11px] text-slate-700 cursor-pointer"
                    >
                      {tpl.title}
                    </button>
                  ))}
                </div>

                {/* Live Plain-English Summary Story */}
                {simPreview && (
                  <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-950 flex items-start gap-2">
                    <HelpCircle size={15} className="text-indigo-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-[10px] font-black uppercase text-indigo-700">Is Setting Ka Asli Matlab (Simple Summary)</p>
                      <p className="text-xs font-semibold mt-0.5 leading-relaxed">{simPreview.story}</p>
                    </div>
                  </div>
                )}

                {/* STEP 1: Name & Daily Salary Calculation */}
                <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-3.5">
                  <h4 className="font-black text-slate-900 text-xs flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-full bg-slate-900 text-white inline-flex items-center justify-center text-[10px]">1</span>
                    Rule Ka Naam &amp; 1 Din Ki Salary Kaise Nikale
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">Rule Name *</label>
                      <input
                        type="text"
                        required
                        value={modal.data.name}
                        onChange={(e) => updateField('name', e.target.value)}
                        placeholder="e.g. Housekeeping / Kitchen Rule"
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-bold outline-none focus:ring-2 focus:ring-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">Hotel / Property</label>
                      <select
                        value={modal.data.hostel}
                        disabled={modal.mode === 'edit'}
                        onChange={(e) => updateField('hostel', e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-bold outline-none"
                      >
                        {hostels.map((h) => (
                          <option key={h._id} value={h._id}>{h.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-end pb-1">
                      <label className="inline-flex items-center gap-2 cursor-pointer font-bold text-slate-800 bg-white px-3 py-2 rounded-xl border border-slate-200 w-full">
                        <input
                          type="checkbox"
                          checked={Boolean(modal.data.isDefault)}
                          onChange={(e) => updateField('isDefault', e.target.checked)}
                          className="w-4 h-4 rounded accent-indigo-600"
                        />
                        Sabhi Naye Staff Par Default Lagao
                      </label>
                    </div>
                  </div>

                  {/* Visual Salary Basis Cards */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1.5">1 Din Ka Rate Nikalne Ka Tarika (Daily Salary Basis)</label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                      {SALARY_BASES.map((b) => {
                        const active = modal.data.salaryBasis === b.id;
                        return (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => updateField('salaryBasis', b.id)}
                            className={`text-left p-2.5 rounded-xl border cursor-pointer transition-all ${
                              active ? 'bg-slate-900 text-white border-slate-900 shadow-xs' : 'bg-white text-slate-800 border-slate-200 hover:border-slate-400'
                            }`}
                          >
                            <div className="font-black text-xs">{b.short}</div>
                            <div className={`text-[10px] mt-0.5 leading-snug ${active ? 'text-slate-300' : 'text-slate-500'}`}>{b.desc}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">1 Shift Kitne Ghante Ki Hai? (Hours/Day)</label>
                      <div className="flex items-center gap-1.5">
                        {[8, 9, 10, 12].map((hr) => (
                          <button
                            key={hr}
                            type="button"
                            onClick={() => updateField('standardShiftHours', hr)}
                            className={`px-3 py-1.5 rounded-lg font-bold border cursor-pointer ${
                              Number(modal.data.standardShiftHours) === hr
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-700 border-slate-200'
                            }`}
                          >
                            {hr}h
                          </button>
                        ))}
                        <input
                          type="number"
                          min="1"
                          max="24"
                          step="0.5"
                          value={modal.data.standardShiftHours}
                          onChange={(e) => updateField('standardShiftHours', Number(e.target.value))}
                          className="w-20 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-bold text-center"
                        />
                      </div>
                      <p className="text-[10px] text-slate-500 mt-1">Isse 1 ghante ka rate aur overtime calculate hota hai.</p>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">Default Shift Start / End Time</label>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="time"
                          value={modal.data.defaultShiftStartTime || '09:00'}
                          onChange={(e) => updateField('defaultShiftStartTime', e.target.value)}
                          className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg font-bold"
                        />
                        <span className="text-slate-400 font-bold">–</span>
                        <input
                          type="time"
                          value={modal.data.defaultShiftEndTime || '18:00'}
                          onChange={(e) => updateField('defaultShiftEndTime', e.target.value)}
                          className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg font-bold"
                        />
                      </div>
                      <p className="text-[10px] text-slate-500 mt-1">In/Out time se auto Late aur OT nikalne ke liye.</p>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">Mahine Me Kitni Paid Week-Off Chhutti? (WO)</label>
                      <div className="flex items-center gap-1.5">
                        {[0, 2, 4, 5].map((wo) => (
                          <button
                            key={wo}
                            type="button"
                            onClick={() => updateField('paidWeekOffsPerMonth', wo)}
                            className={`px-3 py-1.5 rounded-lg font-bold border cursor-pointer ${
                              Number(modal.data.paidWeekOffsPerMonth) === wo
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-700 border-slate-200'
                            }`}
                          >
                            {wo}
                          </button>
                        ))}
                        <input
                          type="number"
                          min="0"
                          max="10"
                          value={modal.data.paidWeekOffsPerMonth}
                          onChange={(e) => updateField('paidWeekOffsPerMonth', Number(e.target.value))}
                          className="w-20 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-bold text-center"
                        />
                      </div>
                      <p className="text-[10px] text-slate-500 mt-1">Normally mahine me 4 Sunday/Week-Off paid hote hain.</p>
                    </div>
                  </div>
                </div>

                {/* STEP 2 & 3: Leave Deduction + Late Rules */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Step 2: Leave & Cut */}
                  <div className="p-4 rounded-2xl border border-rose-200/80 bg-rose-50/30 space-y-3.5">
                    <h4 className="font-black text-rose-900 text-xs flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-full bg-rose-600 text-white inline-flex items-center justify-center text-[10px]">2</span>
                      Chhutti (Leave) &amp; Half-Day Cut Rules
                    </h4>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">Free Paid Chhutti / Month (Bina Cut)</label>
                      <div className="flex items-center gap-1.5">
                        {[0, 1, 2, 3].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => updateField('freePaidLeavesPerMonth', n)}
                            className={`px-3 py-1.5 rounded-lg font-bold border cursor-pointer ${
                              Number(modal.data.freePaidLeavesPerMonth) === n
                                ? 'bg-rose-600 text-white border-rose-600'
                                : 'bg-white text-slate-700 border-slate-200'
                            }`}
                          >
                            {n === 0 ? '0 (None)' : n}
                          </button>
                        ))}
                        <input
                          type="number"
                          min="0"
                          max="15"
                          value={modal.data.freePaidLeavesPerMonth}
                          onChange={(e) => updateField('freePaidLeavesPerMonth', Number(e.target.value))}
                          className="w-16 px-2 py-1.5 bg-white border border-slate-200 rounded-lg font-bold text-center"
                        />
                      </div>
                      <p className="text-[10px] text-slate-500 mt-1">Itni chhutti lene par koi paisa nahi katega.</p>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">Extra Leave Cut</label>
                        <select
                          value={modal.data.leaveDeductionMultiplier}
                          onChange={(e) => updateField('leaveDeductionMultiplier', Number(e.target.value))}
                          className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-xl font-bold"
                        >
                          <option value={1}>Full Day (1x Din)</option>
                          <option value={0.5}>Half Day (0.5x)</option>
                          <option value={1.5}>1.5x Cut</option>
                          <option value={2}>Double Cut (2x)</option>
                          <option value={0}>No Cut (0x)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">Half-Day Cut</label>
                        <select
                          value={modal.data.halfDayDeductionMultiplier}
                          onChange={(e) => updateField('halfDayDeductionMultiplier', Number(e.target.value))}
                          className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-xl font-bold"
                        >
                          <option value={0.5}>Aadha Din (0.5x)</option>
                          <option value={0.25}>Quarter (0.25x)</option>
                          <option value={1}>Full Day (1x)</option>
                          <option value={0}>No Cut (0x)</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Weekly Off (Sunday/WO) Policy</label>
                      <div className="space-y-1.5">
                        {WO_POLICIES.map((w) => {
                          const active = modal.data.weeklyOffPolicy === w.id;
                          return (
                            <button
                              key={w.id}
                              type="button"
                              onClick={() => updateField('weeklyOffPolicy', w.id)}
                              className={`w-full text-left px-3 py-2 rounded-xl border cursor-pointer transition-all ${
                                active ? 'bg-rose-600 text-white border-rose-600' : 'bg-white text-slate-800 border-slate-200 hover:border-rose-300'
                              }`}
                            >
                              <div className="font-bold text-xs">{w.short}</div>
                              <div className={`text-[10px] ${active ? 'text-rose-100' : 'text-slate-500'}`}>{w.desc}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Step 3: Late Coming Penalty */}
                  <div className="p-4 rounded-2xl border border-amber-200/80 bg-amber-50/30 space-y-3.5">
                    <h4 className="font-black text-amber-900 text-xs flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-full bg-amber-600 text-white inline-flex items-center justify-center text-[10px]">3</span>
                      Late Aane Par Penalty Rule
                    </h4>

                    <div className="grid grid-cols-2 gap-1.5">
                      {LATE_MODES.map((m) => {
                        const active = modal.data.lateRuleMode === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => updateField('lateRuleMode', m.id)}
                            className={`text-left p-2.5 rounded-xl border cursor-pointer transition-all ${
                              active ? 'bg-amber-600 text-white border-amber-600' : 'bg-white text-slate-800 border-slate-200 hover:border-amber-300'
                            }`}
                          >
                            <div className="font-bold text-[11px]">{m.short}</div>
                            <div className={`text-[10px] mt-0.5 leading-snug ${active ? 'text-amber-100' : 'text-slate-500'}`}>{m.desc}</div>
                          </button>
                        );
                      })}
                    </div>

                    {modal.data.lateRuleMode !== 'none' && (
                      <div className="grid grid-cols-2 gap-2.5 pt-1">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">Grace Time (Minutes)</label>
                          <input
                            type="number"
                            min="0"
                            max="180"
                            value={modal.data.lateGraceMinutes}
                            onChange={(e) => updateField('lateGraceMinutes', Number(e.target.value))}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-bold"
                          />
                          <p className="text-[10px] text-slate-500 mt-0.5">Itne minute tak late nahi mana jayega.</p>
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">Free Lates / Month</label>
                          <input
                            type="number"
                            min="0"
                            max="31"
                            value={modal.data.freeLatesPerMonth}
                            onChange={(e) => updateField('freeLatesPerMonth', Number(e.target.value))}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-bold"
                          />
                          <p className="text-[10px] text-slate-500 mt-0.5">Mahine me itni baar late maaf.</p>
                        </div>
                        {modal.data.lateRuleMode === 'grace_count_to_half_day' && (
                          <div className="col-span-2">
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">Kitne Late = 1 Half-Day Cut?</label>
                            <div className="flex items-center gap-1.5">
                              {[2, 3, 4, 5].map((cnt) => (
                                <button
                                  key={cnt}
                                  type="button"
                                  onClick={() => updateField('latesPerHalfDay', cnt)}
                                  className={`px-3 py-1.5 rounded-lg font-bold border cursor-pointer ${
                                    Number(modal.data.latesPerHalfDay) === cnt
                                      ? 'bg-amber-600 text-white border-amber-600'
                                      : 'bg-white text-slate-700 border-slate-200'
                                  }`}
                                >
                                  {cnt} Lates
                                </button>
                              ))}
                              <input
                                type="number"
                                min="1"
                                max="15"
                                value={modal.data.latesPerHalfDay}
                                onChange={(e) => updateField('latesPerHalfDay', Number(e.target.value))}
                                className="w-16 px-2 py-1.5 bg-white border border-slate-200 rounded-lg font-bold text-center"
                              />
                            </div>
                          </div>
                        )}
                        {modal.data.lateRuleMode === 'fixed_per_late' && (
                          <div className="col-span-2">
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">Fine Per Late (₹)</label>
                            <input
                              type="number"
                              min="0"
                              value={modal.data.fixedPenaltyPerLate}
                              onChange={(e) => updateField('fixedPenaltyPerLate', Number(e.target.value))}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-bold"
                            />
                          </div>
                        )}
                        {modal.data.lateRuleMode === 'per_minute' && (
                          <div className="col-span-2">
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">Per-Minute Cut Rate (1x = Normal Hourly/60)</label>
                            <select
                              value={modal.data.latePerMinuteMultiplier}
                              onChange={(e) => updateField('latePerMinuteMultiplier', Number(e.target.value))}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-bold"
                            >
                              <option value={1}>1x (Actual salary per minute)</option>
                              <option value={1.5}>1.5x (1.5 guna strict cut)</option>
                              <option value={2}>2x (Double per-minute cut)</option>
                            </select>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* STEP 4: Overtime Rules */}
                <div className="p-4 rounded-2xl border border-emerald-200/80 bg-emerald-50/30 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-black text-emerald-900 text-xs flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-full bg-emerald-600 text-white inline-flex items-center justify-center text-[10px]">4</span>
                      Overtime Pay Rules (Extra Kaam Ke Paise Kaise Dene Hain)
                    </h4>
                    <label className="inline-flex items-center gap-2 font-bold text-emerald-900 cursor-pointer bg-white px-3 py-1.5 rounded-xl border border-emerald-200">
                      <input
                        type="checkbox"
                        checked={modal.data.overtimeEnabled !== false}
                        onChange={(e) => updateField('overtimeEnabled', e.target.checked)}
                        className="w-4 h-4 accent-emerald-600"
                      />
                      Overtime Pay {modal.data.overtimeEnabled !== false ? 'ON' : 'OFF'}
                    </label>
                  </div>

                  {modal.data.overtimeEnabled !== false && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {OT_MODES.map((m) => {
                          const active = modal.data.overtimeCalculationMode === m.id;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => updateField('overtimeCalculationMode', m.id)}
                              className={`text-left p-2.5 rounded-xl border cursor-pointer transition-all ${
                                active ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-800 border-slate-200 hover:border-emerald-300'
                              }`}
                            >
                              <div className="font-bold text-xs">{m.short}</div>
                              <div className={`text-[10px] mt-0.5 ${active ? 'text-emerald-100' : 'text-slate-500'}`}>{m.desc}</div>
                            </button>
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">Kam Se Kam Extra Kaam (Mins)</label>
                          <input
                            type="number"
                            min="0"
                            max="240"
                            value={modal.data.overtimeMinThresholdMinutes}
                            onChange={(e) => updateField('overtimeMinThresholdMinutes', Number(e.target.value))}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-bold"
                          />
                          <p className="text-[10px] text-slate-500 mt-0.5">Isse kam extra rukne par OT nahi judega (e.g. 30m).</p>
                        </div>

                        {modal.data.overtimeCalculationMode === 'hourly_multiplier' ? (
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">Normal OT Rate (Kitna Guna?)</label>
                            <div className="flex items-center gap-1.5">
                              {[1, 1.5, 2].map((x) => (
                                <button
                                  key={x}
                                  type="button"
                                  onClick={() => updateField('overtimeMultiplier', x)}
                                  className={`px-3 py-1.5 rounded-lg font-bold border cursor-pointer ${
                                    Number(modal.data.overtimeMultiplier) === x
                                      ? 'bg-emerald-600 text-white border-emerald-600'
                                      : 'bg-white text-slate-700 border-slate-200'
                                  }`}
                                >
                                  {x}x
                                </button>
                              ))}
                              <input
                                type="number"
                                min="0.5"
                                max="5"
                                step="0.25"
                                value={modal.data.overtimeMultiplier}
                                onChange={(e) => updateField('overtimeMultiplier', Number(e.target.value))}
                                className="w-16 px-2 py-1.5 bg-white border border-slate-200 rounded-lg font-bold text-center"
                              />
                            </div>
                          </div>
                        ) : modal.data.overtimeCalculationMode === 'fixed_hourly_rate' ? (
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">Fixed ₹ / Overtime Hour</label>
                            <input
                              type="number"
                              min="0"
                              value={modal.data.overtimeFixedHourlyRate}
                              onChange={(e) => updateField('overtimeFixedHourlyRate', Number(e.target.value))}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-bold"
                            />
                          </div>
                        ) : (
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">Fixed ₹ / Extra Full Shift</label>
                            <input
                              type="number"
                              min="0"
                              value={modal.data.overtimeFixedShiftRate}
                              onChange={(e) => updateField('overtimeFixedShiftRate', Number(e.target.value))}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-bold"
                            />
                          </div>
                        )}

                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">Week-Off / Holiday OT Rate (x)</label>
                          <div className="flex items-center gap-1.5">
                            {[1.5, 2, 2.5].map((x) => (
                              <button
                                key={x}
                                type="button"
                                onClick={() => updateField('overtimeHolidayMultiplier', x)}
                                className={`px-2.5 py-1.5 rounded-lg font-bold border cursor-pointer ${
                                  Number(modal.data.overtimeHolidayMultiplier) === x
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-white text-slate-700 border-slate-200'
                                }`}
                              >
                                {x}x
                              </button>
                            ))}
                            <input
                              type="number"
                              min="1"
                              max="5"
                              step="0.25"
                              value={modal.data.overtimeHolidayMultiplier}
                              onChange={(e) => updateField('overtimeHolidayMultiplier', Number(e.target.value))}
                              className="w-16 px-2 py-1.5 bg-white border border-slate-200 rounded-lg font-bold text-center"
                            />
                          </div>
                          <p className="text-[10px] text-slate-500 mt-0.5">Agar staff apne Week-Off din duty kare.</p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* STEP 5: Monthly Auto Additions & Deductions */}
                <div className="p-4 rounded-2xl border border-indigo-200/80 bg-indigo-50/30 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h4 className="font-black text-indigo-900 text-xs flex items-center gap-1.5">
                        <span className="w-5 h-5 rounded-full bg-indigo-600 text-white inline-flex items-center justify-center text-[10px]">5</span>
                        Auto Monthly Jodna / Katna (Food, Night Shift, PF, Room Rent)
                      </h4>
                      <p className="text-[10px] text-slate-500 mt-0.5">Optional: Agar har mahine automatic kuch jodna ya katna ho to niche button dabakar add karein.</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => addComponent()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer shrink-0"
                    >
                      <Plus size={12} /> Custom Item Jodein
                    </button>
                  </div>

                  {/* 1-Tap Quick Rule Templates */}
                  <div className="flex flex-wrap gap-1.5">
                    {COMP_PRESETS.map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => addComponent(p)}
                        className="px-2.5 py-1 rounded-lg bg-white border border-indigo-200 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100 cursor-pointer"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  {(modal.data.dynamicComponents || []).length === 0 ? (
                    <p className="text-[11px] text-slate-500">Abhi koi extra monthly allowance/deduction add nahi hai.</p>
                  ) : (
                    <div className="space-y-2">
                      {modal.data.dynamicComponents.map((c, idx) => (
                        <div key={idx} className="bg-white p-3 rounded-xl border border-slate-200 space-y-2">
                          <div className="grid grid-cols-12 gap-2 items-center">
                            <input
                              type="text"
                              placeholder="Naam (e.g. Food, PF)"
                              value={c.title}
                              onChange={(e) => updateComp(idx, 'title', e.target.value)}
                              className="col-span-12 sm:col-span-3 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-bold"
                            />
                            <select
                              value={c.type}
                              onChange={(e) => updateComp(idx, 'type', e.target.value)}
                              className="col-span-5 sm:col-span-2 px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-bold"
                            >
                              <option value="addition">+ Jodna (Add)</option>
                              <option value="deduction">- Katna (Cut)</option>
                            </select>
                            <select
                              value={c.calcMode}
                              onChange={(e) => updateComp(idx, 'calcMode', e.target.value)}
                              className="col-span-7 sm:col-span-3 px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-bold"
                            >
                              <option value="fixed_monthly">Fixed ₹ Har Mahine</option>
                              <option value="per_present_day">₹ Har Present Din</option>
                              <option value="percent_of_base">% Base Salary Ka</option>
                              <option value="percent_of_earned">% Kamayi Hui Salary Ka</option>
                            </select>
                            <input
                              type="number"
                              min="0"
                              step="0.25"
                              placeholder="Amount / %"
                              value={c.value}
                              onChange={(e) => updateComp(idx, 'value', Number(e.target.value))}
                              className="col-span-5 sm:col-span-2 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-bold"
                            />
                            <button
                              type="button"
                              onClick={() => setShowCompAdvanced((p) => ({ ...p, [idx]: !p[idx] }))}
                              className="col-span-5 sm:col-span-1 inline-flex items-center justify-center gap-0.5 px-2 py-1.5 rounded-lg bg-slate-100 text-[10px] font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
                              title="Limit & Salary Condition"
                            >
                              Limit {showCompAdvanced[idx] ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                            </button>
                            <button
                              type="button"
                              onClick={() => removeComp(idx)}
                              className="col-span-2 sm:col-span-1 flex justify-center text-rose-500 hover:text-rose-700 cursor-pointer"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                          {showCompAdvanced[idx] && (
                            <div className="flex flex-wrap items-center gap-3 pt-1.5 border-t border-slate-100 text-[10px] text-slate-600">
                              <label className="inline-flex items-center gap-1 font-bold">
                                <span>Max Cap ₹ (0 = no limit):</span>
                                <input
                                  type="number"
                                  min="0"
                                  placeholder="0"
                                  value={c.capAmount || ''}
                                  onChange={(e) => updateComp(idx, 'capAmount', Number(e.target.value))}
                                  className="w-20 px-2 py-1 bg-slate-50 border border-slate-200 rounded font-bold text-slate-800"
                                />
                              </label>
                              <label className="inline-flex items-center gap-1 font-bold">
                                <span>Sirf Agar Salary ≥ ₹</span>
                                <input
                                  type="number"
                                  min="0"
                                  placeholder="0"
                                  value={c.minSalaryThreshold || ''}
                                  onChange={(e) => updateComp(idx, 'minSalaryThreshold', Number(e.target.value))}
                                  className="w-20 px-2 py-1 bg-slate-50 border border-slate-200 rounded font-bold text-slate-800"
                                />
                              </label>
                              <label className="inline-flex items-center gap-1 font-bold">
                                <span>Aur ≤ ₹</span>
                                <input
                                  type="number"
                                  min="0"
                                  placeholder="No limit"
                                  value={c.maxSalaryThreshold || ''}
                                  onChange={(e) => updateComp(idx, 'maxSalaryThreshold', Number(e.target.value))}
                                  className="w-20 px-2 py-1 bg-slate-50 border border-slate-200 rounded font-bold text-slate-800"
                                />
                              </label>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* STEP 6: Interactive Test Calculator */}
                {simPreview && (
                  <div className="p-4 rounded-2xl bg-slate-900 text-white space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-black text-xs flex items-center gap-1.5 text-emerald-300">
                        <IndianRupee size={13} /> Example Calculator (Save Karne Se Pehle Check Karein)
                      </span>
                      <span className="text-[11px] text-slate-300">
                        1 Day: <strong>₹{simPreview.daily}</strong> • 1 Hour: <strong>₹{simPreview.hourly}</strong>
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      <div>
                        <label className="block text-[9px] text-slate-400 uppercase">Monthly Salary (₹)</label>
                        <input type="number" value={simBase} onChange={(e) => setSimBase(e.target.value)} className="w-full px-2 py-1 rounded bg-slate-800 text-white font-bold" />
                      </div>
                      <div>
                        <label className="block text-[9px] text-slate-400 uppercase">Chhutti (Leaves)</label>
                        <input type="number" value={simLeaves} onChange={(e) => setSimLeaves(e.target.value)} className="w-full px-2 py-1 rounded bg-slate-800 text-white font-bold" />
                      </div>
                      <div>
                        <label className="block text-[9px] text-slate-400 uppercase">Half-Days</label>
                        <input type="number" value={simHalfDays} onChange={(e) => setSimHalfDays(e.target.value)} className="w-full px-2 py-1 rounded bg-slate-800 text-white font-bold" />
                      </div>
                      <div>
                        <label className="block text-[9px] text-slate-400 uppercase">Lates</label>
                        <input type="number" value={simLates} onChange={(e) => setSimLates(e.target.value)} className="w-full px-2 py-1 rounded bg-slate-800 text-white font-bold" />
                      </div>
                      <div>
                        <label className="block text-[9px] text-slate-400 uppercase">Extra OT Hours</label>
                        <input type="number" value={simOtHours} onChange={(e) => setSimOtHours(e.target.value)} className="w-full px-2 py-1 rounded bg-slate-800 text-white font-bold" />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-700 text-[11px]">
                      <span>Leave/HD Cut: <strong className="text-rose-300">-₹{simPreview.leaveCut + simPreview.hdCut}</strong></span>
                      <span>Late Cut: <strong className="text-amber-300">-₹{simPreview.lateCut}</strong></span>
                      <span>Overtime: <strong className="text-emerald-300">+₹{simPreview.otPay}</strong></span>
                      <span>Auto Items: <strong className="text-sky-300">+₹{simPreview.compAdd} / -₹{simPreview.compDed}</strong></span>
                      <span className="text-sm font-black text-emerald-400">In-Hand Total: ₹{simPreview.net.toLocaleString('en-IN')}</span>
                    </div>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-1">
                  <button type="button" onClick={() => setModal(null)} className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-700 cursor-pointer">
                    Cancel
                  </button>
                  <button type="submit" disabled={saving} className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer">
                    {saving ? 'Saving...' : 'Save Rule & Apply to Staff'}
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
