import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { format } from 'date-fns';
import {
  X, Building2, Calendar, PlusCircle, Edit3, CreditCard, Printer,
  LogOut, Phone, MessageSquare, Users, CheckCircle2, AlertCircle,
  RefreshCw, Search, Plus, Check, Receipt, FileText
} from 'lucide-react';
import GuestRegistrationCardModal from './GuestRegistrationCardModal';
import PaymentMethodSelector, { validateSplitPayment, buildSplitPayments } from '../common/PaymentMethodSelector';
import { apiCache } from '../../utils/apiCache';
import { printMergedInvoice, getMergedInvoiceWhatsAppUrl } from '../../utils/invoice';

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';

const toDateTimeLocal = (d) => {
  if (!d) return '';
  const date = new Date(d);
  if (isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export default function GroupManageModal({
  isOpen,
  groupId,
  initialTab = 'overview',
  onClose,
  onChanged,
  onOpenMasterBill,
  onOpenGroupCheckout,
  onManageSingleStay
}) {
  const [activeTab, setActiveTab] = useState(initialTab || 'overview');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [groupData, setGroupData] = useState(null);
  const [showGroupGrc, setShowGroupGrc] = useState(false);

  // Vacant rooms for Add Rooms / Extend+AddRooms
  const [vacantRooms, setVacantRooms] = useState([]);
  const [roomSearch, setRoomSearch] = useState('');
  const [selectedNewRooms, setSelectedNewRooms] = useState([]); // [{ roomId, roomNumber, rate, occupants }]

  // Extend All state
  const [extNewCheckOut, setExtNewCheckOut] = useState('');
  const [extRentMode, setExtRentMode] = useState('per_room'); // 'per_room' | 'total'
  const [extRentInput, setExtRentInput] = useState('');
  const [extPayment, setExtPayment] = useState('');
  const [extPayMethod, setExtPayMethod] = useState('Cash');
  const [extSplit, setExtSplit] = useState({ cash: '', upi: '', card: '' });
  const [extIncludeAddRooms, setExtIncludeAddRooms] = useState(false);
  const [extNotes, setExtNotes] = useState('');

  // Add Rooms standalone payment state
  const [addPaymentAmt, setAddPaymentAmt] = useState('');
  const [addPayMethod, setAddPayMethod] = useState('Cash');
  const [addSplit, setAddSplit] = useState({ cash: '', upi: '', card: '' });

  // Edit Group state
  const [editForm, setEditForm] = useState({
    groupName: '',
    groupType: 'Wedding',
    fullName: '',
    mobileNumber: '',
    address: '',
    companyName: '',
    gstin: '',
    billingAddress: '',
    notes: '',
    expectedCheckOutDate: ''
  });
  const [initialEditSnapshot, setInitialEditSnapshot] = useState({ expectedCheckOutDate: '', notes: '' });

  // Payment / Extra Charge state
  const [billingMode, setBillingMode] = useState('payment'); // 'payment' | 'charge'
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [paySplit, setPaySplit] = useState({ cash: '', upi: '', card: '' });
  const [payNotes, setPayNotes] = useState('');
  const [chargeTitle, setChargeTitle] = useState('');
  const [chargeAmount, setChargeAmount] = useState('');

  useEffect(() => {
    setActiveTab(initialTab || 'overview');
  }, [initialTab, groupId, isOpen]);

  const loadGroupData = async () => {
    if (!groupId) return;
    setLoading(true);
    setError('');
    try {
      const res = await axios.get(`${API}/api/stays/group/${groupId}`);
      const d = res.data?.data;
      setGroupData(d);
      const staysList = d?.stays || [];
      const activeList = staysList.filter((s) => ['Upcoming', 'Active', 'Checkout Due', 'Overdue'].includes(s.status));
      const leader = staysList.find((s) => s.isGroupLeader) || staysList[0];
      const baseOut = activeList[0]?.expectedCheckOutDate || leader?.expectedCheckOutDate;

      if (baseOut) {
        const plus1 = new Date(new Date(baseOut).getTime() + 24 * 60 * 60 * 1000);
        setExtNewCheckOut(toDateTimeLocal(plus1));
      }

      const initOut = toDateTimeLocal(baseOut);
      const initNotes = leader?.notes || '';
      setInitialEditSnapshot({ expectedCheckOutDate: initOut, notes: initNotes });
      setEditForm({
        groupName: d?.groupName || leader?.groupName || '',
        groupType: d?.groupType || leader?.groupType || 'Corporate',
        fullName: leader?.guest?.fullName || '',
        mobileNumber: leader?.guest?.mobileNumber || '',
        address: leader?.guest?.address || '',
        companyName: leader?.companyName || '',
        gstin: leader?.gstin || '',
        billingAddress: leader?.billingAddress || '',
        notes: initNotes,
        expectedCheckOutDate: initOut
      });

      const hostelId = leader?.hostel?._id || leader?.hostel;
      if (hostelId) {
        const roomsRes = await axios.get(`${API}/api/rooms?hostel=${hostelId}&status=Active`).catch(() => ({ data: { data: [] } }));
        const allR = roomsRes.data?.data || [];
        setVacantRooms(allR.filter((r) => !r.isOccupied && r.status === 'Active'));
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Group details load nahi ho paye.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && groupId) {
      setSuccessMsg('');
      setError('');
      setSelectedNewRooms([]);
      setExtIncludeAddRooms(false);
      loadGroupData();
    }
  }, [isOpen, groupId]);

  const stays = groupData?.stays || [];
  const activeStays = useMemo(
    () => stays.filter((s) => ['Upcoming', 'Active', 'Checkout Due', 'Overdue'].includes(s.status)),
    [stays]
  );
  const leaderStay = useMemo(
    () => activeStays.find((s) => s.isGroupLeader) || activeStays[0] || stays[0],
    [activeStays, stays]
  );

  const filteredVacantRooms = useMemo(() => {
    const q = roomSearch.trim().toLowerCase();
    if (!q) return vacantRooms;
    return vacantRooms.filter((r) =>
      String(r.roomNumber || '').toLowerCase().includes(q) ||
      String(r.roomType || '').toLowerCase().includes(q) ||
      String(r.floor || '').toLowerCase().includes(q)
    );
  }, [vacantRooms, roomSearch]);

  const toggleNewRoom = (room) => {
    setSelectedNewRooms((prev) => {
      const exists = prev.find((x) => x.roomId === room._id);
      if (exists) return prev.filter((x) => x.roomId !== room._id);
      return [
        ...prev,
        {
          roomId: room._id,
          roomNumber: room.roomNumber,
          rate: Number(room.price24h) || 0,
          occupants: 2
        }
      ];
    });
  };

  const applyQuickExtendDelta = (days, morning10 = false) => {
    const base = activeStays[0]?.expectedCheckOutDate ? new Date(activeStays[0].expectedCheckOutDate) : new Date();
    const target = new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
    if (morning10) target.setHours(10, 0, 0, 0);
    setExtNewCheckOut(toDateTimeLocal(target));
  };

  const computedTotalExtraRent = useMemo(() => {
    const val = Math.max(0, Number(extRentInput) || 0);
    if (extRentMode === 'per_room') return val * activeStays.length;
    return val;
  }, [extRentInput, extRentMode, activeStays.length]);

  const addedRoomsTariffTotal = useMemo(
    () => selectedNewRooms.reduce((sum, r) => sum + (Math.max(0, Number(r.rate) || 0)), 0),
    [selectedNewRooms]
  );

  const notifyRefresh = () => {
    apiCache.invalidate();
    window.dispatchEvent(new Event('hotelDataInvalidated'));
    onChanged?.();
  };

  const handleExtendGroup = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    if (!extNewCheckOut) {
      setError('New check-out date & time select karein.');
      return;
    }
    const payAmt = Math.max(0, Number(extPayment) || 0);
    if (extPayMethod === 'Mixed' && payAmt > 0) {
      const valRes = validateSplitPayment(extPayMethod, payAmt, extSplit);
      if (!valRes.isValid) {
        setError(valRes.error);
        return;
      }
    }

    setSubmitting(true);
    let extendSucceeded = false;
    try {
      const splitPayments = extPayMethod === 'Mixed' && payAmt > 0
        ? buildSplitPayments(extPayMethod, payAmt, extSplit, 'Group Extension')
        : undefined;

      const extRes = await axios.post(`${API}/api/stays/group/${groupId}/extend`, {
        newCheckOutDate: new Date(extNewCheckOut).toISOString(),
        additionalRent: computedTotalExtraRent,
        extensionPayment: payAmt,
        paymentMethod: extPayMethod,
        splitPayments,
        notes: extNotes.trim()
      });
      extendSucceeded = true;

      let addedText = '';
      if (extIncludeAddRooms && selectedNewRooms.length > 0) {
        await axios.post(`${API}/api/stays/group/${groupId}/add-rooms`, {
          rooms: selectedNewRooms,
          expectedCheckOutDate: new Date(extNewCheckOut).toISOString(),
          notes: `Added while extending ${groupData?.groupName || 'Group'}`
        });
        addedText = ` + ${selectedNewRooms.length} naye rooms bhi add ho gaye!`;
        setSelectedNewRooms([]);
        setExtIncludeAddRooms(false);
      }

      setSuccessMsg(`${extRes.data?.message || 'Group extended!'}${addedText}`);
      setExtRentInput('');
      setExtPayment('');
      setExtNotes('');
    } catch (err) {
      const msg = err.response?.data?.message || 'Group extend karne me dikkat aayi.';
      setError(extendSucceeded ? `Rooms extend ho gaye, lekin naye rooms add karne me issue aaya: ${msg}` : msg);
    } finally {
      if (extendSucceeded) {
        await loadGroupData();
        notifyRefresh();
      }
      setSubmitting(false);
    }
  };

  const handleAddRoomsToGroup = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    if (selectedNewRooms.length === 0) {
      setError('Kam se kam 1 vacant room select karein.');
      return;
    }
    const payAmt = Math.max(0, Number(addPaymentAmt) || 0);
    if (addPayMethod === 'Mixed' && payAmt > 0) {
      const valRes = validateSplitPayment(addPayMethod, payAmt, addSplit);
      if (!valRes.isValid) {
        setError(valRes.error);
        return;
      }
    }
    setSubmitting(true);
    try {
      const splitPayments = addPayMethod === 'Mixed' && payAmt > 0
        ? buildSplitPayments(addPayMethod, payAmt, addSplit, 'Group Add Rooms Advance')
        : undefined;

      const res = await axios.post(`${API}/api/stays/group/${groupId}/add-rooms`, {
        rooms: selectedNewRooms,
        expectedCheckOutDate: leaderStay?.expectedCheckOutDate || undefined,
        paymentAmount: payAmt,
        paymentMethod: addPayMethod,
        splitPayments
      });
      setSuccessMsg(res.data?.message || 'Rooms group me add ho gaye!');
      setSelectedNewRooms([]);
      setAddPaymentAmt('');
      await loadGroupData();
      notifyRefresh();
    } catch (err) {
      setError(err.response?.data?.message || 'Rooms add nahi ho paye.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditGroup = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    if (!editForm.groupName.trim() || !editForm.fullName.trim()) {
      setError('Group Name aur Primary Contact Name zaroori hai.');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        groupName: editForm.groupName.trim(),
        groupType: editForm.groupType,
        companyName: editForm.companyName,
        gstin: editForm.gstin,
        billingAddress: editForm.billingAddress,
        primaryGuest: {
          fullName: editForm.fullName.trim(),
          mobileNumber: editForm.mobileNumber.trim(),
          address: editForm.address.trim()
        }
      };
      if (editForm.notes !== initialEditSnapshot.notes) {
        payload.notes = editForm.notes;
      }
      if (editForm.expectedCheckOutDate && editForm.expectedCheckOutDate !== initialEditSnapshot.expectedCheckOutDate) {
        payload.expectedCheckOutDate = new Date(editForm.expectedCheckOutDate).toISOString();
      }
      const res = await axios.put(`${API}/api/stays/group/${groupId}`, payload);
      setSuccessMsg(res.data?.message || 'Group details update ho gayi!');
      await loadGroupData();
      notifyRefresh();
    } catch (err) {
      setError(err.response?.data?.message || 'Group update fail ho gaya.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGroupBillingSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setSubmitting(true);
    try {
      if (billingMode === 'payment') {
        const amt = Math.max(0, Number(payAmount) || 0);
        if (amt <= 0) {
          setError('Valid positive payment amount daalein.');
          setSubmitting(false);
          return;
        }
        if (payMethod === 'Mixed') {
          const valRes = validateSplitPayment(payMethod, amt, paySplit);
          if (!valRes.isValid) {
            setError(valRes.error);
            setSubmitting(false);
            return;
          }
        }
        const splitPayments = payMethod === 'Mixed'
          ? buildSplitPayments(payMethod, amt, paySplit, 'Group Payment')
          : undefined;
        const res = await axios.post(`${API}/api/stays/group/${groupId}/payments`, {
          amount: amt,
          paymentMethod: payMethod,
          splitPayments,
          notes: payNotes.trim()
        });
        setSuccessMsg(res.data?.message || 'Group payment recorded!');
        setPayAmount('');
        setPayNotes('');
      } else {
        const amt = Math.max(0, Number(chargeAmount) || 0);
        if (!chargeTitle.trim() || amt <= 0) {
          setError('Charge title aur positive amount daalein.');
          setSubmitting(false);
          return;
        }
        const res = await axios.post(`${API}/api/stays/group/${groupId}/charges`, {
          title: chargeTitle.trim(),
          amount: amt
        });
        setSuccessMsg(res.data?.message || 'Extra charge added!');
        setChargeTitle('');
        setChargeAmount('');
      }
      await loadGroupData();
      notifyRefresh();
    } catch (err) {
      setError(err.response?.data?.message || 'Operation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen || !groupId) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100000] bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-2xl my-auto overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-slate-900 via-purple-950 to-indigo-950 p-4 sm:p-5 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-purple-500/20 border border-purple-400/30 rounded-2xl shrink-0">
              <Building2 className="w-5 h-5 text-purple-200" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-black tracking-tight truncate">
                  {groupData?.groupName || 'Group Booking'}
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-purple-500/30 border border-purple-400/40 text-purple-100">
                  {activeStays.length} Active / {stays.length} Total Rooms
                </span>
              </div>
              <p className="text-xs text-slate-300 font-medium truncate mt-0.5">
                {leaderStay?.guest?.fullName || 'Primary Booker'}
                {leaderStay?.guest?.mobileNumber ? ` • 📞 ${leaderStay.guest.mobileNumber}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-white/70 hover:text-white hover:bg-white/10 rounded-full transition-colors cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 px-4 py-2.5 bg-slate-50 border-b border-slate-200 overflow-x-auto no-scrollbar shrink-0">
          {[
            { id: 'overview', label: 'Overview & Rooms', icon: Building2 },
            { id: 'extend', label: 'Extend All', icon: Calendar },
            { id: 'add_rooms', label: '+ Add Rooms', icon: PlusCircle },
            { id: 'edit', label: 'Edit Group', icon: Edit3 },
            { id: 'billing', label: 'Pay / Charges', icon: CreditCard }
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => { setActiveTab(tab.id); setError(''); setSuccessMsg(''); }}
                className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 shrink-0 transition-all cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                <Icon size={13} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-xs text-rose-800 font-bold">
              <AlertCircle size={15} className="shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}
          {successMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2 text-xs text-emerald-800 font-bold">
              <CheckCircle2 size={15} className="shrink-0 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}

          {loading ? (
            <div className="py-12 text-center space-y-2">
              <RefreshCw size={26} className="animate-spin text-purple-600 mx-auto" />
              <p className="text-xs font-bold text-slate-500">Group folio load ho raha hai...</p>
            </div>
          ) : (
            <>
              {/* Financial Snapshot Bar */}
              <div className="grid grid-cols-3 gap-2.5 bg-slate-50 border border-slate-200 rounded-2xl p-3 text-center">
                <div>
                  <span className="text-[10px] font-bold text-slate-500 uppercase">Total Group Bill</span>
                  <p className="text-sm sm:text-base font-black text-slate-900 font-mono">
                    ₹{(groupData?.summary?.totalStayAmount || 0).toLocaleString('en-IN')}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-emerald-700 uppercase">Total Paid</span>
                  <p className="text-sm sm:text-base font-black text-emerald-700 font-mono">
                    ₹{(groupData?.summary?.totalPaid || 0).toLocaleString('en-IN')}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-rose-700 uppercase">Balance Due</span>
                  <p className="text-sm sm:text-base font-black text-rose-700 font-mono">
                    ₹{(groupData?.summary?.balanceDue || 0).toLocaleString('en-IN')}
                  </p>
                </div>
              </div>

              {/* TAB 1: OVERVIEW & ROOMS */}
              {activeTab === 'overview' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('extend')}
                      className="flex-1 min-w-[130px] px-3 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Calendar size={14} /> Extend All Rooms
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('add_rooms')}
                      className="flex-1 min-w-[130px] px-3 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <PlusCircle size={14} /> + Add More Rooms
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenMasterBill?.(leaderStay)}
                      className="px-3 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Receipt size={14} /> Master Bill
                    </button>
                    <button
                      type="button"
                      onClick={() => printMergedInvoice(stays, groupData?.payments || [])}
                      className="px-3 py-2.5 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Printer size={14} /> Print
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowGroupGrc(true)}
                      className="px-3 py-2.5 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                      title="Print Group Guest Registration Card (GRC)"
                    >
                      <FileText size={14} /> Group GRC
                    </button>
                    {activeStays.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onOpenGroupCheckout?.(groupId)}
                        className="px-3 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <LogOut size={14} /> Checkout All ({activeStays.length})
                      </button>
                    )}
                  </div>

                  {/* Contact & Dates Bar */}
                  <div className="bg-purple-50/70 border border-purple-200 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-bold text-purple-900">Checkout Scheduled: </span>
                      <span className="font-black text-slate-900">
                        {leaderStay?.expectedCheckOutDate
                          ? format(new Date(leaderStay.expectedCheckOutDate), 'dd MMM yyyy, hh:mm a')
                          : '—'}
                      </span>
                      {leaderStay?.companyName && (
                        <span className="ml-2 text-slate-600">• {leaderStay.companyName}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {leaderStay?.guest?.mobileNumber && (
                        <>
                          <a
                            href={`tel:${leaderStay.guest.mobileNumber}`}
                            className="px-2.5 py-1 bg-white border border-emerald-200 text-emerald-700 rounded-lg font-bold flex items-center gap-1"
                          >
                            <Phone size={12} /> Call
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              const url = getMergedInvoiceWhatsAppUrl(stays, { payments: groupData?.payments || [] });
                              if (url) window.open(url, '_blank');
                            }}
                            className="px-2.5 py-1 bg-emerald-600 text-white rounded-lg font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <MessageSquare size={12} /> WhatsApp Bill
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Individual Rooms Grid */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-500">
                        Rooms in this Group (Click a room for single-room action)
                      </h4>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {stays.map((st) => {
                        const isClosed = st.status === 'Checked Out' || st.status === 'Cancelled';
                        return (
                          <div
                            key={st._id}
                            onClick={() => onManageSingleStay?.(st)}
                            className="p-3 bg-white border border-slate-200 hover:border-purple-400 rounded-xl flex items-center justify-between cursor-pointer transition-all shadow-2xs"
                          >
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span className="text-sm font-black text-indigo-700">Room {st.room?.roomNumber}</span>
                                <span className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                  isClosed ? 'bg-slate-100 text-slate-600' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                }`}>
                                  {st.status}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-600 font-semibold mt-0.5">
                                {st.guest?.fullName} • <Users size={10} className="inline" /> {st.occupants || 1}
                              </p>
                            </div>
                            <div className="text-right">
                              <div className="text-xs font-black font-mono text-slate-900">
                                ₹{(Number(st.totalAmount) || 0).toLocaleString('en-IN')}
                              </div>
                              <div className="text-[10px] font-bold text-slate-400">
                                {st.expectedCheckOutDate ? format(new Date(st.expectedCheckOutDate), 'dd MMM, hh:mm a') : ''}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: EXTEND ALL ROOMS (+ OPTIONAL ADD ROOMS) */}
              {activeTab === 'extend' && (
                <form onSubmit={handleExtendGroup} className="space-y-4">
                  <div className="bg-indigo-50/70 border border-indigo-200 rounded-2xl p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-indigo-950">
                        Ek saath sabhi {activeStays.length} active rooms ki check-out date badhayein
                      </span>
                      <span className="text-[11px] font-bold text-indigo-700">
                        Current: {activeStays[0]?.expectedCheckOutDate ? format(new Date(activeStays[0].expectedCheckOutDate), 'dd MMM, hh:mm a') : '—'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" onClick={() => applyQuickExtendDelta(1)} className="px-2.5 py-1 bg-white border border-indigo-200 rounded-lg text-xs font-bold text-indigo-800 hover:bg-indigo-100 cursor-pointer">+1 Day</button>
                      <button type="button" onClick={() => applyQuickExtendDelta(2)} className="px-2.5 py-1 bg-white border border-indigo-200 rounded-lg text-xs font-bold text-indigo-800 hover:bg-indigo-100 cursor-pointer">+2 Days</button>
                      <button type="button" onClick={() => applyQuickExtendDelta(3)} className="px-2.5 py-1 bg-white border border-indigo-200 rounded-lg text-xs font-bold text-indigo-800 hover:bg-indigo-100 cursor-pointer">+3 Days</button>
                      <button type="button" onClick={() => applyQuickExtendDelta(1, true)} className="px-2.5 py-1 bg-white border border-indigo-200 rounded-lg text-xs font-bold text-indigo-800 hover:bg-indigo-100 cursor-pointer">Next Day 10 AM</button>
                    </div>
                    <div>
                      <label className="block text-[11px] font-black uppercase text-slate-600 mb-1">New Check-Out Date & Time</label>
                      <input
                        type="datetime-local"
                        value={extNewCheckOut}
                        onChange={(e) => setExtNewCheckOut(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-indigo-200 rounded-xl text-sm font-bold outline-none focus:border-indigo-600"
                        required
                      />
                    </div>
                  </div>

                  {/* Extra Rent Input */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <label className="text-xs font-black text-slate-800">Extra Extension Rent (₹)</label>
                      <div className="flex bg-slate-100 p-0.5 rounded-lg text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() => setExtRentMode('per_room')}
                          className={`px-2.5 py-1 rounded-md cursor-pointer ${extRentMode === 'per_room' ? 'bg-white shadow-2xs text-slate-900' : 'text-slate-500'}`}
                        >
                          Per Room (×{activeStays.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setExtRentMode('total')}
                          className={`px-2.5 py-1 rounded-md cursor-pointer ${extRentMode === 'total' ? 'bg-white shadow-2xs text-slate-900' : 'text-slate-500'}`}
                        >
                          Total Group Rent
                        </button>
                      </div>
                    </div>
                    <input
                      type="number"
                      min="0"
                      placeholder={extRentMode === 'per_room' ? 'e.g. 1000 per room' : 'e.g. 10000 total for group'}
                      value={extRentInput}
                      onChange={(e) => setExtRentInput(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-black outline-none focus:bg-white focus:border-black"
                    />
                    {computedTotalExtraRent > 0 && (
                      <p className="text-xs font-bold text-indigo-700">
                        Total Extra Rent Added to Group: ₹{computedTotalExtraRent.toLocaleString('en-IN')}
                      </p>
                    )}
                  </div>

                  {/* Optional: Add Extra Rooms WHILE Extending! */}
                  <div className="border border-emerald-200 rounded-2xl p-3.5 bg-emerald-50/40 space-y-2.5">
                    <label className="flex items-center justify-between cursor-pointer">
                      <span className="text-xs font-black text-emerald-950 flex items-center gap-1.5">
                        <PlusCircle size={15} className="text-emerald-600" />
                        Extend ke sath naye rooms bhi badhane hain? (+ Add Rooms)
                      </span>
                      <input
                        type="checkbox"
                        checked={extIncludeAddRooms}
                        onChange={(e) => setExtIncludeAddRooms(e.target.checked)}
                        className="w-4 h-4 accent-emerald-600"
                      />
                    </label>
                    {extIncludeAddRooms && (
                      <div className="space-y-2 pt-1">
                        <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                          {vacantRooms.length === 0 ? (
                            <p className="text-xs text-slate-500 font-medium">Abhi koi vacant room available nahi hai.</p>
                          ) : (
                            vacantRooms.map((r) => {
                              const picked = selectedNewRooms.some((x) => x.roomId === r._id);
                              return (
                                <button
                                  key={r._id}
                                  type="button"
                                  onClick={() => toggleNewRoom(r)}
                                  className={`px-2.5 py-1.5 rounded-xl text-xs font-black border flex items-center gap-1 cursor-pointer ${
                                    picked
                                      ? 'bg-emerald-600 text-white border-emerald-600'
                                      : 'bg-white text-slate-800 border-slate-200 hover:border-emerald-400'
                                  }`}
                                >
                                  {picked && <Check size={12} />}
                                  <span>Rm {r.roomNumber} (₹{r.price24h || 0})</span>
                                </button>
                              );
                            })
                          )}
                        </div>
                        {selectedNewRooms.length > 0 && (
                          <p className="text-xs font-bold text-emerald-800">
                            Selected {selectedNewRooms.length} extra room(s) • Tariff: ₹{addedRoomsTariffTotal.toLocaleString('en-IN')}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Optional Extension Payment */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-3">
                    <div>
                      <label className="block text-[11px] font-black uppercase text-slate-600 mb-1">Advance / Payment Received Now (₹, Optional)</label>
                      <input
                        type="number"
                        min="0"
                        placeholder="0"
                        value={extPayment}
                        onChange={(e) => setExtPayment(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-black outline-none focus:bg-white focus:border-black"
                      />
                    </div>
                    {Number(extPayment) > 0 && (
                      <PaymentMethodSelector
                        paymentMethod={extPayMethod}
                        onChangeMethod={setExtPayMethod}
                        totalAmount={Number(extPayment) || 0}
                        splitBreakdown={extSplit}
                        onChangeSplit={setExtSplit}
                      />
                    )}
                    <input
                      type="text"
                      placeholder="Extension notes (optional)..."
                      value={extNotes}
                      onChange={(e) => setExtNotes(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl font-black text-sm shadow-lg transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                  >
                    {submitting
                      ? 'Extending Group...'
                      : `Extend All ${activeStays.length} Rooms${extIncludeAddRooms && selectedNewRooms.length > 0 ? ` + Add ${selectedNewRooms.length} Rooms` : ''}`}
                  </button>
                </form>
              )}

              {/* TAB 3: + ADD MORE ROOMS TO GROUP */}
              {activeTab === 'add_rooms' && (
                <form onSubmit={handleAddRoomsToGroup} className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-600">
                      Vacant rooms select karein — same group ({groupData?.groupName}) & contact ke sath link honge:
                    </span>
                  </div>
                  <div className="relative">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Search vacant room number or type..."
                      value={roomSearch}
                      onChange={(e) => setRoomSearch(e.target.value)}
                      className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:bg-white focus:border-black"
                    />
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-52 overflow-y-auto pr-1">
                    {filteredVacantRooms.length === 0 ? (
                      <div className="col-span-full py-6 text-center text-xs font-bold text-slate-400">
                        Koi vacant room available nahi hai.
                      </div>
                    ) : (
                      filteredVacantRooms.map((r) => {
                        const picked = selectedNewRooms.find((x) => x.roomId === r._id);
                        return (
                          <button
                            key={r._id}
                            type="button"
                            onClick={() => toggleNewRoom(r)}
                            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                              picked
                                ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                                : 'bg-white text-slate-900 border-slate-200 hover:border-emerald-400'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-black">Room {r.roomNumber}</span>
                              {picked ? <Check size={14} /> : <Plus size={14} className="text-slate-400" />}
                            </div>
                            <div className={`text-[10px] font-semibold mt-0.5 ${picked ? 'text-emerald-100' : 'text-slate-500'}`}>
                              {r.roomType || 'Standard'} • ₹{r.price24h || 0}
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>

                  {selectedNewRooms.length > 0 && (
                    <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-3 space-y-2">
                      <div className="text-xs font-black text-emerald-950">
                        Selected Rooms ({selectedNewRooms.length}) — Rate Adjust Karein:
                      </div>
                      <div className="space-y-1.5">
                        {selectedNewRooms.map((sr) => (
                          <div key={sr.roomId} className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-xl border border-emerald-200">
                            <span className="text-xs font-black text-slate-900">Room {sr.roomNumber}</span>
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] font-bold text-slate-500">₹</span>
                              <input
                                type="number"
                                min="0"
                                value={sr.rate}
                                onChange={(e) => {
                                  const v = Math.max(0, Number(e.target.value) || 0);
                                  setSelectedNewRooms((prev) => prev.map((x) => (x.roomId === sr.roomId ? { ...x, rate: v } : x)));
                                }}
                                className="w-24 px-2 py-1 border border-slate-200 rounded-lg text-xs font-black text-right"
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="pt-2 border-t border-emerald-200/80 space-y-2">
                        <div>
                          <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Advance for Added Rooms (₹, Optional)</label>
                          <input
                            type="number"
                            min="0"
                            placeholder="0"
                            value={addPaymentAmt}
                            onChange={(e) => setAddPaymentAmt(e.target.value)}
                            className="w-full px-3 py-1.5 bg-white border border-emerald-200 rounded-xl text-xs font-black"
                          />
                        </div>
                        {Number(addPaymentAmt) > 0 && (
                          <PaymentMethodSelector
                            paymentMethod={addPayMethod}
                            onChangeMethod={setAddPayMethod}
                            totalAmount={Number(addPaymentAmt) || 0}
                            splitBreakdown={addSplit}
                            onChangeSplit={setAddSplit}
                          />
                        )}
                        {leaderStay?.gstApplied && Number(leaderStay?.gstRate) > 0 && (
                          <p className="text-[11px] font-bold text-emerald-800">
                            Note: Group ke {leaderStay.gstRate}% GST ({leaderStay.gstType}) settings naye rooms par auto-apply honge.
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || selectedNewRooms.length === 0}
                    className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-black text-sm shadow-lg transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                  >
                    {submitting
                      ? 'Adding Rooms...'
                      : `Add ${selectedNewRooms.length} Room(s) to Group (₹${addedRoomsTariffTotal.toLocaleString('en-IN')})`}
                  </button>
                </form>
              )}

              {/* TAB 4: EDIT GROUP IN ONE PLACE */}
              {activeTab === 'edit' && (
                <form onSubmit={handleEditGroup} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-black uppercase text-slate-500 mb-1">Group Name *</label>
                      <input
                        type="text"
                        value={editForm.groupName}
                        onChange={(e) => setEditForm((f) => ({ ...f, groupName: e.target.value }))}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:bg-white focus:border-black"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-black uppercase text-slate-500 mb-1">Group Type</label>
                      <select
                        value={editForm.groupType}
                        onChange={(e) => setEditForm((f) => ({ ...f, groupType: e.target.value }))}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:bg-white focus:border-black"
                      >
                        <option value="Wedding">Wedding / Baraat</option>
                        <option value="Corporate">Corporate</option>
                        <option value="Family">Family</option>
                        <option value="Tour">Tour / Group</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-black uppercase text-slate-500 mb-1">Primary Contact Name *</label>
                      <input
                        type="text"
                        value={editForm.fullName}
                        onChange={(e) => setEditForm((f) => ({ ...f, fullName: e.target.value }))}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:bg-white focus:border-black"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-black uppercase text-slate-500 mb-1">Contact Mobile</label>
                      <input
                        type="text"
                        value={editForm.mobileNumber}
                        onChange={(e) => setEditForm((f) => ({ ...f, mobileNumber: e.target.value }))}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:bg-white focus:border-black"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-black uppercase text-slate-500 mb-1">Company / Party Name</label>
                      <input
                        type="text"
                        value={editForm.companyName}
                        onChange={(e) => setEditForm((f) => ({ ...f, companyName: e.target.value }))}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:bg-white focus:border-black"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-black uppercase text-slate-500 mb-1">GSTIN (Optional)</label>
                      <input
                        type="text"
                        value={editForm.gstin}
                        onChange={(e) => setEditForm((f) => ({ ...f, gstin: e.target.value.toUpperCase() }))}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:bg-white focus:border-black"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-black uppercase text-slate-500 mb-1">Group Checkout Date & Time (Updates All Active Rooms)</label>
                    <input
                      type="datetime-local"
                      value={editForm.expectedCheckOutDate}
                      onChange={(e) => setEditForm((f) => ({ ...f, expectedCheckOutDate: e.target.value }))}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:bg-white focus:border-black"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-black uppercase text-slate-500 mb-1">Address / Billing Address</label>
                    <input
                      type="text"
                      value={editForm.address}
                      onChange={(e) => setEditForm((f) => ({ ...f, address: e.target.value, billingAddress: e.target.value }))}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:bg-white focus:border-black"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3 bg-slate-900 hover:bg-black text-white rounded-2xl font-black text-sm shadow-lg transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                  >
                    {submitting ? 'Saving...' : `Save Changes Across All ${stays.length} Rooms`}
                  </button>
                </form>
              )}

              {/* TAB 5: GROUP PAYMENTS & EXTRA CHARGES */}
              {activeTab === 'billing' && (
                <form onSubmit={handleGroupBillingSubmit} className="space-y-4">
                  <div className="flex bg-slate-100 p-1 rounded-xl text-xs font-black">
                    <button
                      type="button"
                      onClick={() => setBillingMode('payment')}
                      className={`flex-1 py-2 rounded-lg cursor-pointer ${billingMode === 'payment' ? 'bg-white shadow-xs text-emerald-700' : 'text-slate-500'}`}
                    >
                      💰 Collect Group Payment
                    </button>
                    <button
                      type="button"
                      onClick={() => setBillingMode('charge')}
                      className={`flex-1 py-2 rounded-lg cursor-pointer ${billingMode === 'charge' ? 'bg-white shadow-xs text-amber-700' : 'text-slate-500'}`}
                    >
                      ➕ Add Shared Extra Charge
                    </button>
                  </div>

                  {billingMode === 'payment' ? (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-[11px] font-black uppercase text-slate-500 mb-1">Amount Received (₹)</label>
                        <input
                          type="number"
                          min="1"
                          placeholder="e.g. 5000"
                          value={payAmount}
                          onChange={(e) => setPayAmount(e.target.value)}
                          className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-black outline-none focus:bg-white focus:border-black"
                          required
                        />
                      </div>
                      <PaymentMethodSelector
                        paymentMethod={payMethod}
                        onChangeMethod={setPayMethod}
                        totalAmount={Number(payAmount) || 0}
                        splitBreakdown={paySplit}
                        onChangeSplit={setPaySplit}
                      />
                      <input
                        type="text"
                        placeholder="Payment note (optional)..."
                        value={payNotes}
                        onChange={(e) => setPayNotes(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none"
                      />
                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-black text-sm shadow-lg cursor-pointer disabled:opacity-50"
                      >
                        {submitting ? 'Recording...' : 'Record Group Payment'}
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-[11px] font-black uppercase text-slate-500 mb-1">Charge Description</label>
                        <input
                          type="text"
                          placeholder="e.g. Extra Mattresses, Tea/Snacks, Event Misc"
                          value={chargeTitle}
                          onChange={(e) => setChargeTitle(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:bg-white focus:border-black"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-black uppercase text-slate-500 mb-1">Charge Amount (₹)</label>
                        <input
                          type="number"
                          min="1"
                          placeholder="e.g. 1500"
                          value={chargeAmount}
                          onChange={(e) => setChargeAmount(e.target.value)}
                          className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-black outline-none focus:bg-white focus:border-black"
                          required
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full py-3 bg-amber-600 hover:bg-amber-700 text-white rounded-2xl font-black text-sm shadow-lg cursor-pointer disabled:opacity-50"
                      >
                        {submitting ? 'Adding...' : 'Add Extra Charge to Group Folio'}
                      </button>
                    </div>
                  )}
                </form>
              )}
            </>
          )}
        </div>
      </div>
      {showGroupGrc && leaderStay && (
        <GuestRegistrationCardModal
          isOpen={showGroupGrc}
          onClose={() => setShowGroupGrc(false)}
          stayData={leaderStay}
          roomData={leaderStay.room}
          groupStays={stays}
          hotelData={leaderStay.hostel}
        />
      )}
    </div>,
    document.body
  );
}
