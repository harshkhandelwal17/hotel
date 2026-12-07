import React, { useState, useEffect, useMemo } from 'react';
import { useOutletContext, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { format } from 'date-fns';
import {
  CalendarPlus,
  Search,
  Printer,
  LogIn,
  XCircle,
  Phone,
  BedDouble,
  Calendar,
  Plus,
  X,
  CheckCircle2,
  Clock
} from 'lucide-react';

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';

export default function Reservations() {
  const { globalProperty } = useOutletContext() || { globalProperty: 'all' };
  const navigate = useNavigate();

  const [reservations, setReservations] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('Confirmed');
  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [form, setForm] = useState({
    room: '',
    guestName: '',
    guestPhone: '',
    guestEmail: '',
    checkInDate: format(new Date(), "yyyy-MM-dd'T'12:00"),
    checkOutDate: format(new Date(Date.now() + 86400000), "yyyy-MM-dd'T'11:00"),
    occupants: 1,
    totalAmount: '',
    advancePaid: '',
    paymentMethod: 'UPI',
    notes: ''
  });

  const fetchAll = async () => {
    setLoading(true);
    try {
      const q = globalProperty && globalProperty !== 'all' ? `?hostel=${globalProperty}` : '';
      const [resRes, roomsRes] = await Promise.all([
        axios.get(`${API}/api/reservations${q}`),
        axios.get(`${API}/api/rooms${q}`)
      ]);
      setReservations(resRes.data?.data || []);
      setRooms(roomsRes.data?.data || []);
    } catch (err) {
      console.error('Failed to load reservations:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAll();
  }, [globalProperty]);

  const filtered = useMemo(() => {
    return reservations.filter((r) => {
      if (statusFilter !== 'All' && r.status !== statusFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        (r.guestName || '').toLowerCase().includes(q) ||
        (r.guestPhone || '').toLowerCase().includes(q) ||
        (r.reservationNumber || '').toLowerCase().includes(q) ||
        (r.room?.roomNumber || '').toLowerCase().includes(q)
      );
    });
  }, [reservations, statusFilter, search]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSaving(true);
    try {
      const res = await axios.post(`${API}/api/reservations`, {
        ...form,
        hostel: globalProperty !== 'all' ? globalProperty : undefined
      });
      if (res.data?.success) {
        setShowModal(false);
        setForm({
          room: '',
          guestName: '',
          guestPhone: '',
          guestEmail: '',
          checkInDate: format(new Date(), "yyyy-MM-dd'T'12:00"),
          checkOutDate: format(new Date(Date.now() + 86400000), "yyyy-MM-dd'T'11:00"),
          occupants: 1,
          totalAmount: '',
          advancePaid: '',
          paymentMethod: 'UPI',
          notes: ''
        });
        fetchAll();
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Failed to create reservation');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (id, status) => {
    try {
      await axios.put(`${API}/api/reservations/${id}/status`, { status });
      fetchAll();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to update status');
    }
  };

  const handlePrintVoucher = (r) => {
    const hostel = r.hostel || {};
    const balance = Math.max(0, (Number(r.totalAmount) || 0) - (Number(r.advancePaid) || 0));
    const win = window.open('', '_blank', 'width=800,height=900');
    if (!win) {
      alert('Please allow popups to print/download the Reservation Voucher PDF.');
      return;
    }
    win.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Reservation Voucher - ${r.reservationNumber}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; margin: 0; padding: 32px; background: #fff; }
    .card { max-width: 720px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 16px; overflow: hidden; }
    .header { background: #0f172a; color: #fff; padding: 24px 28px; display: flex; justify-content: space-between; align-items: center; }
    .brand { display: flex; align-items: center; gap: 14px; }
    .brand img { max-height: 52px; max-width: 120px; object-fit: contain; background: #fff; padding: 4px; border-radius: 8px; }
    .title { font-size: 20px; font-weight: 800; margin: 0; }
    .sub { font-size: 12px; color: #cbd5e1; margin-top: 4px; }
    .badge { background: #10b981; color: #fff; padding: 6px 12px; border-radius: 999px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; }
    .body { padding: 28px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 24px; }
    .box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px; }
    .label { font-size: 10px; font-weight: 800; text-transform: uppercase; color: #64748b; letter-spacing: 0.06em; margin-bottom: 4px; }
    .val { font-size: 14px; font-weight: 700; color: #0f172a; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 13px; }
    th { background: #f1f5f9; font-size: 11px; text-transform: uppercase; color: #475569; }
    .right { text-align: right; }
    .footer { padding: 18px 28px; background: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 11px; color: #64748b; display: flex; justify-content: space-between; }
    @media print { body { padding: 0; } .card { border: none; } }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div class="brand">
        ${hostel.logo ? `<img src="${hostel.logo}" alt="Logo" />` : ''}
        <div>
          <h1 class="title">${hostel.name || 'Hotel Reservation'}</h1>
          <div class="sub">${hostel.address || ''} ${hostel.contactNumber ? `• Ph: ${hostel.contactNumber}` : ''}</div>
        </div>
      </div>
      <div style="text-align:right">
        <span class="badge">${r.status}</span>
        <div class="sub" style="margin-top:8px">Voucher #: <strong>${r.reservationNumber}</strong></div>
      </div>
    </div>
    <div class="body">
      <div class="grid">
        <div class="box">
          <div class="label">Guest Details</div>
          <div class="val">${r.guestName}</div>
          <div style="font-size:12px;color:#475569;margin-top:2px;">Ph: ${r.guestPhone}${r.guestEmail ? ` • ${r.guestEmail}` : ''}</div>
        </div>
        <div class="box">
          <div class="label">Room &amp; Occupancy</div>
          <div class="val">Room ${r.room?.roomNumber || '—'} (${r.room?.roomType || 'Standard'})</div>
          <div style="font-size:12px;color:#475569;margin-top:2px;">${r.occupants || 1} Guest(s)</div>
        </div>
        <div class="box">
          <div class="label">Check-In Date &amp; Time</div>
          <div class="val">${format(new Date(r.checkInDate), 'dd MMM yyyy, hh:mm a')}</div>
        </div>
        <div class="box">
          <div class="label">Check-Out Date &amp; Time</div>
          <div class="val">${format(new Date(r.checkOutDate), 'dd MMM yyyy, hh:mm a')}</div>
        </div>
      </div>
      <table>
        <thead>
          <tr><th>Description</th><th class="right">Amount</th></tr>
        </thead>
        <tbody>
          <tr><td>Total Booking Tariff</td><td class="right"><strong>₹${Number(r.totalAmount || 0).toLocaleString('en-IN')}</strong></td></tr>
          <tr><td>Advance Paid (${r.paymentMethod || 'UPI'})</td><td class="right" style="color:#059669;font-weight:700;">- ₹${Number(r.advancePaid || 0).toLocaleString('en-IN')}</td></tr>
          <tr><td><strong>Balance Payable at Check-In</strong></td><td class="right"><strong>₹${balance.toLocaleString('en-IN')}</strong></td></tr>
        </tbody>
      </table>
      ${r.notes ? `<p style="font-size:12px;color:#475569;margin-top:16px;"><strong>Notes:</strong> ${r.notes}</p>` : ''}
    </div>
    <div class="footer">
      <span>Valid Govt. ID proof required at check-in.</span>
      <span>Thank you for booking with ${hostel.name || 'us'}!</span>
    </div>
  </div>
  <script>window.onload = () => { setTimeout(() => window.print(), 250); };</script>
</body>
</html>`);
    win.document.close();
  };

  return (
    <div className="space-y-6 pb-20">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2.5">
            <CalendarPlus className="text-indigo-600" size={26} />
            <span>Future Reservations</span>
          </h1>
          <p className="text-xs font-semibold text-slate-500 mt-1">
            Advance room bookings with automatic double-booking protection &amp; PDF confirmation vouchers.
          </p>
        </div>
        <button
          type="button"
          onClick={() => { setErrorMsg(''); setShowModal(true); }}
          className="px-4 py-2.5 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 shadow-sm cursor-pointer active:scale-95 self-start sm:self-auto"
        >
          <Plus size={15} />
          <span>New Reservation</span>
        </button>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
          {['Confirmed', 'Checked-In', 'Cancelled', 'All'].map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                statusFilter === tab ? 'bg-white text-slate-950 shadow-2xs font-black' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
        <div className="relative sm:w-64">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search guest, phone, room, RES#..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:bg-white focus:border-slate-900"
          />
        </div>
      </div>

      {/* List */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs font-bold text-slate-400">Loading reservations...</div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center">
            <Calendar className="mx-auto text-slate-300 mb-3" size={32} />
            <p className="text-sm font-black text-slate-800">No reservations found</p>
            <p className="text-xs text-slate-500 mt-1">Click &ldquo;New Reservation&rdquo; to book a room for future dates.</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((r) => {
              const balance = Math.max(0, (Number(r.totalAmount) || 0) - (Number(r.advancePaid) || 0));
              return (
                <div key={r._id} className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-14 h-14 rounded-2xl bg-indigo-950 text-white flex flex-col items-center justify-center shrink-0">
                      <span className="text-[9px] font-black uppercase text-indigo-300">Room</span>
                      <span className="text-base font-black">{r.room?.roomNumber || '—'}</span>
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-black text-slate-950 text-sm">{r.guestName}</span>
                        <span className={`px-2 py-0.5 rounded-md text-[9px] font-black uppercase ${
                          r.status === 'Confirmed' ? 'bg-emerald-100 text-emerald-800' :
                          r.status === 'Checked-In' ? 'bg-blue-100 text-blue-800' :
                          'bg-rose-100 text-rose-800'
                        }`}>
                          {r.status}
                        </span>
                        <span className="text-[11px] font-mono text-slate-400">{r.reservationNumber}</span>
                      </div>
                      <div className="text-xs text-slate-500 font-bold mt-1 flex items-center gap-2 flex-wrap">
                        <span className="flex items-center gap-1"><Phone size={11} /> {r.guestPhone}</span>
                        <span>•</span>
                        <span className="flex items-center gap-1"><Clock size={11} /> {format(new Date(r.checkInDate), 'dd MMM')} → {format(new Date(r.checkOutDate), 'dd MMM')}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3 shrink-0">
                    <div className="text-left lg:text-right mr-2">
                      <p className="text-[10px] font-black uppercase text-slate-400">Tariff / Advance</p>
                      <p className="text-xs font-black text-slate-900">
                        ₹{Number(r.totalAmount || 0).toLocaleString('en-IN')}
                        <span className="text-emerald-700 ml-1">(Adv: ₹{Number(r.advancePaid || 0).toLocaleString('en-IN')})</span>
                      </p>
                      <p className="text-[10px] font-bold text-rose-600">Due: ₹{balance.toLocaleString('en-IN')}</p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handlePrintVoucher(r)}
                      className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-900 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      title="Print / Save PDF Voucher"
                    >
                      <Printer size={13} />
                      <span>PDF Voucher</span>
                    </button>

                    {r.status === 'Confirmed' && (
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            await handleStatusChange(r._id, 'Checked-In');
                            navigate(`/checkin?roomId=${r.room?._id || ''}&roomNumber=${r.room?.roomNumber || ''}`);
                          }}
                          className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
                        >
                          <LogIn size={13} />
                          <span>Check-In</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStatusChange(r._id, 'Cancelled')}
                          className="p-2 text-rose-600 hover:bg-rose-50 rounded-xl cursor-pointer"
                          title="Cancel Reservation"
                        >
                          <XCircle size={16} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* New Reservation Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-lg border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
                <BedDouble size={18} className="text-indigo-600" />
                <span>New Future Reservation</span>
              </h2>
              <button type="button" onClick={() => setShowModal(false)} className="p-1.5 text-slate-400 hover:text-slate-900 cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-6 space-y-3.5 max-h-[80vh] overflow-y-auto">
              {errorMsg && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold rounded-xl">
                  {errorMsg}
                </div>
              )}
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Select Room *</label>
                <select
                  required
                  value={form.room}
                  onChange={(e) => {
                    const rm = rooms.find(x => x._id === e.target.value);
                    setForm(prev => ({
                      ...prev,
                      room: e.target.value,
                      totalAmount: prev.totalAmount || (rm?.price24h ? String(rm.price24h) : '')
                    }));
                  }}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                >
                  <option value="">-- Choose Room --</option>
                  {rooms.map(rm => (
                    <option key={rm._id} value={rm._id}>
                      Room {rm.roomNumber} ({rm.roomType || 'Standard'}) - ₹{rm.price24h || 0}/night
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Check-In Date &amp; Time *</label>
                  <input
                    type="datetime-local"
                    required
                    value={form.checkInDate}
                    onChange={(e) => setForm({ ...form, checkInDate: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Check-Out Date &amp; Time *</label>
                  <input
                    type="datetime-local"
                    required
                    value={form.checkOutDate}
                    onChange={(e) => setForm({ ...form, checkOutDate: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Guest Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="Full Name"
                    value={form.guestName}
                    onChange={(e) => setForm({ ...form, guestName: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Mobile Number *</label>
                  <input
                    type="tel"
                    required
                    placeholder="10-digit mobile"
                    value={form.guestPhone}
                    onChange={(e) => setForm({ ...form, guestPhone: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Total Tariff (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={form.totalAmount}
                    onChange={(e) => setForm({ ...form, totalAmount: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Advance Paid (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={form.advancePaid}
                    onChange={(e) => setForm({ ...form, advancePaid: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Payment Mode</label>
                  <select
                    value={form.paymentMethod}
                    onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  >
                    <option value="UPI">UPI</option>
                    <option value="Cash">Cash</option>
                    <option value="Card">Card</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Notes (Optional)</label>
                <input
                  type="text"
                  placeholder="Special requests, pickup, etc."
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl text-xs font-bold cursor-pointer">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 size={14} />
                  <span>{saving ? 'Booking...' : 'Confirm Reservation'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
