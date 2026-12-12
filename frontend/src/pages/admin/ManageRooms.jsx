import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import {
  Bed, Plus, X, Users, Clock, Sparkles, Layers, Search,
  CheckSquare, Square, IndianRupee, Zap, Tag, CheckCircle2
} from 'lucide-react';
import { apiCache } from '../../utils/apiCache';
import { useToast } from '../../components/ui/Toast';

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';
const ROOM_TYPES = ['Standard Single', 'Standard Double', 'Twin', 'Triple', 'Deluxe', 'Suite', 'Family Room'];

const emptyForm = {
  roomNumber: '',
  hostel: '',
  floor: '',
  roomType: 'Standard Double',
  capacity: 2,
  pricingMode: 'flexible', // 'flexible' (₹0, enter during check-in) | 'fixed'
  price24h: '',
  price12h: '',
  extraPerPerson24h: '',
  extraPerPerson12h: '',
  gstRate: ''
};

const emptyBulkForm = {
  hostel: '',
  mode: 'range', // 'range' | 'list'
  prefix: '',
  startNumber: 101,
  endNumber: 130,
  zeroPad: false,
  customListText: '',
  floor: '1st',
  roomType: 'Standard Double',
  capacity: 2,
  pricingMode: 'flexible',
  price24h: '',
  price12h: '',
  extraPerPerson24h: '',
  extraPerPerson12h: '',
  gstRate: ''
};

/** Build generated room numbers preview from Bulk Form inputs */
function generateBulkRoomNumbers(bulkForm) {
  if (bulkForm.mode === 'list') {
    return Array.from(
      new Set(
        String(bulkForm.customListText || '')
          .split(/[\n,]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      )
    ).slice(0, 200);
  }

  const start = parseInt(bulkForm.startNumber, 10);
  const end = parseInt(bulkForm.endNumber, 10);
  if (isNaN(start) || isNaN(end) || end < start) return [];

  const cappedEnd = Math.min(end, start + 199);
  const width = bulkForm.zeroPad ? Math.max(2, String(cappedEnd).length) : 0;
  const prefix = String(bulkForm.prefix || '').trim();

  const out = [];
  for (let n = start; n <= cappedEnd; n++) {
    const numStr = width > 0 ? String(n).padStart(width, '0') : String(n);
    out.push(`${prefix}${numStr}`);
  }
  return out;
}

const PricingFields = ({ form, onChange, prefixLabel = '' }) => {
  const isFixed = form.pricingMode === 'fixed';
  return (
    <div className="p-3.5 rounded-2xl border border-gray-200 bg-gray-50/70 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <label className="block text-xs font-black text-gray-800 uppercase tracking-wide">
            {prefixLabel}Room Tariff Mode
          </label>
          <p className="text-[11px] text-gray-500">
            Fixed rate ho to auto-fill hoga check-in par; Flexible me ₹0 rahega aur receptionist check-in me dalenge.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onChange('pricingMode', 'flexible')}
          className={`py-2 px-3 rounded-xl text-xs font-black border transition-all cursor-pointer text-left ${
            !isFixed
              ? 'bg-black text-white border-black shadow-xs'
              : 'bg-white text-gray-700 border-gray-200 hover:border-gray-400'
          }`}
        >
          <div>Flexible Rate</div>
          <div className={`text-[10px] font-medium ${!isFixed ? 'text-gray-300' : 'text-gray-400'}`}>
            Enter price at Check-In
          </div>
        </button>
        <button
          type="button"
          onClick={() => onChange('pricingMode', 'fixed')}
          className={`py-2 px-3 rounded-xl text-xs font-black border transition-all cursor-pointer text-left ${
            isFixed
              ? 'bg-emerald-700 text-white border-emerald-800 shadow-xs'
              : 'bg-white text-gray-700 border-gray-200 hover:border-gray-400'
          }`}
        >
          <div>Fixed Tariff (₹)</div>
          <div className={`text-[10px] font-medium ${isFixed ? 'text-emerald-100' : 'text-gray-400'}`}>
            Auto-fills during Check-In
          </div>
        </button>
      </div>

      {isFixed && (
        <div className="grid grid-cols-2 gap-3 pt-1 animate-in fade-in duration-150">
          <div>
            <label className="block text-[11px] font-bold text-gray-700 uppercase mb-1">
              24h / Night Rate (₹) *
            </label>
            <input
              type="number"
              min="0"
              required={isFixed}
              placeholder="e.g. 1500"
              value={form.price24h}
              onChange={(e) => onChange('price24h', e.target.value)}
              className="w-full px-3 py-2.5 bg-white border border-gray-300 rounded-xl text-sm font-black outline-none focus:ring-2 focus:ring-black"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-gray-700 uppercase mb-1">
              12h / Half-Day (₹ Opt.)
            </label>
            <input
              type="number"
              min="0"
              placeholder="e.g. 900"
              value={form.price12h}
              onChange={(e) => onChange('price12h', e.target.value)}
              className="w-full px-3 py-2.5 bg-white border border-gray-300 rounded-xl text-sm font-black outline-none focus:ring-2 focus:ring-black"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-gray-600 uppercase mb-1">
              +Extra Person / 24h (₹)
            </label>
            <input
              type="number"
              min="0"
              placeholder="0"
              value={form.extraPerPerson24h}
              onChange={(e) => onChange('extraPerPerson24h', e.target.value)}
              className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-black"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-gray-600 uppercase mb-1">
              +Extra Person / 12h (₹)
            </label>
            <input
              type="number"
              min="0"
              placeholder="0"
              value={form.extraPerPerson12h}
              onChange={(e) => onChange('extraPerPerson12h', e.target.value)}
              className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-black"
            />
          </div>
        </div>
      )}
    </div>
  );
};

const ManageRooms = () => {
  const toast = useToast();
  const [rooms, setRooms] = useState([]);
  const [hostels, setHostels] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters & Selection for large inventories
  const [searchQuery, setSearchQuery] = useState('');
  const [floorFilter, setFloorFilter] = useState('All');
  const [typeFilter, setTypeFilter] = useState('All');
  const [selectedIds, setSelectedIds] = useState([]);

  // Single Room Modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formData, setFormData] = useState(emptyForm);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [seedingRooms, setSeedingRooms] = useState(false);

  // Bulk Create Modal
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [bulkForm, setBulkForm] = useState(emptyBulkForm);
  const [bulkError, setBulkError] = useState('');
  const [savingBulk, setSavingBulk] = useState(false);

  // Bulk Update Price / Type Modal
  const [isBulkUpdateOpen, setIsBulkUpdateOpen] = useState(false);
  const [bulkUpdatePricingMode, setBulkUpdatePricingMode] = useState('fixed');
  const [bulkUpdatePrice24h, setBulkUpdatePrice24h] = useState('');
  const [bulkUpdatePrice12h, setBulkUpdatePrice12h] = useState('');
  const [bulkUpdateExtra24h, setBulkUpdateExtra24h] = useState('');
  const [bulkUpdateRoomType, setBulkUpdateRoomType] = useState('');
  const [bulkUpdateGst, setBulkUpdateGst] = useState('keep');
  const [savingBulkUpdate, setSavingBulkUpdate] = useState(false);

  useEffect(() => {
    const anyModal = isModalOpen || isBulkModalOpen || isBulkUpdateOpen;
    document.body.style.overflow = anyModal ? 'hidden' : 'unset';
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [isModalOpen, isBulkModalOpen, isBulkUpdateOpen]);

  useEffect(() => {
    fetchData();
  }, []);

  async function fetchData() {
    const cachedRooms = apiCache.get('rooms_all');
    if (cachedRooms && rooms.length === 0) {
      setRooms(cachedRooms);
      setLoading(false);
    }
    try {
      const [roomsRes, hostelsRes] = await Promise.all([
        axios.get(`${API}/api/rooms`),
        axios.get(`${API}/api/hostels`)
      ]);
      const nextRooms = roomsRes.data.data || [];
      const nextHostels = hostelsRes.data.data || [];
      apiCache.set('rooms_all', nextRooms);
      setRooms(nextRooms);
      setHostels(nextHostels);
      if (nextHostels.length > 0) {
        const defaultId = nextHostels[0]._id;
        setFormData((prev) => ({ ...prev, hostel: prev.hostel || defaultId }));
        setBulkForm((prev) => ({ ...prev, hostel: prev.hostel || defaultId }));
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  const uniqueFloors = useMemo(() => {
    return Array.from(new Set(rooms.map((r) => String(r.floor || '').trim()).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [rooms]);

  const uniqueTypes = useMemo(() => {
    return Array.from(new Set(rooms.map((r) => String(r.roomType || 'Standard Double').trim())));
  }, [rooms]);

  const filteredRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rooms
      .filter((r) => {
        if (floorFilter !== 'All' && String(r.floor || '').trim() !== floorFilter) return false;
        if (typeFilter !== 'All' && String(r.roomType || 'Standard Double').trim() !== typeFilter) return false;
        if (q) {
          return (
            String(r.roomNumber || '').toLowerCase().includes(q) ||
            String(r.roomType || '').toLowerCase().includes(q) ||
            String(r.floor || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => String(a.roomNumber || '').localeCompare(String(b.roomNumber || ''), undefined, { numeric: true }));
  }, [rooms, floorFilter, typeFilter, searchQuery]);

  const bulkPreviewNumbers = useMemo(() => generateBulkRoomNumbers(bulkForm), [bulkForm]);

  const existingNumbersInTargetHostel = useMemo(() => {
    const set = new Set();
    rooms
      .filter((r) => String(r.hostel?._id || r.hostel) === String(bulkForm.hostel))
      .forEach((r) => set.add(String(r.roomNumber || '').trim().toLowerCase()));
    return set;
  }, [rooms, bulkForm.hostel]);

  const handleSeedStarterRooms = async () => {
    try {
      setSeedingRooms(true);
      await axios.post(`${API}/api/rooms/seed-starter`, {
        hostelId: hostels[0]?._id
      });
      apiCache.invalidate('rooms');
      fetchData();
      toast({ message: '6 starter rooms generated!', type: 'success' });
    } catch (err) {
      toast({ message: err.response?.data?.message || 'Failed to seed starter rooms', type: 'error' });
    } finally {
      setSeedingRooms(false);
    }
  };

  const openModal = () => {
    setFormError('');
    setEditingId(null);
    setFormData({ ...emptyForm, hostel: hostels[0]?._id || '' });
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingId(null);
    setFormData({ ...emptyForm, hostel: hostels[0]?._id || '' });
  };

  const openBulkModal = () => {
    setBulkError('');
    setBulkForm({ ...emptyBulkForm, hostel: hostels[0]?._id || '' });
    setIsBulkModalOpen(true);
  };

  const handleEdit = (room) => {
    const hasFixed = Number(room.price24h) > 0 || Number(room.price12h) > 0;
    setEditingId(room._id);
    setFormError('');
    setFormData({
      roomNumber: room.roomNumber || '',
      hostel: room.hostel?._id || room.hostel || '',
      floor: room.floor || '',
      roomType: room.roomType || 'Standard Double',
      capacity: room.capacity || 2,
      pricingMode: hasFixed ? 'fixed' : 'flexible',
      price24h: room.price24h ? String(room.price24h) : '',
      price12h: room.price12h ? String(room.price12h) : '',
      extraPerPerson24h: room.extraPerPerson24h ? String(room.extraPerPerson24h) : '',
      extraPerPerson12h: room.extraPerPerson12h ? String(room.extraPerPerson12h) : '',
      gstRate: room.gstRate !== undefined && room.gstRate !== null ? String(room.gstRate) : ''
    });
    setIsModalOpen(true);
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this room? This action cannot be undone.')) return;
    try {
      await axios.delete(`${API}/api/rooms/${id}`);
      apiCache.invalidate('rooms');
      setSelectedIds((prev) => prev.filter((x) => x !== id));
      fetchData();
      toast({ message: 'Room deleted', type: 'success' });
    } catch (err) {
      toast({ message: err.response?.data?.message || 'Failed to delete room', type: 'error' });
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      const isFixed = formData.pricingMode === 'fixed';
      const payload = {
        roomNumber: formData.roomNumber,
        hostel: formData.hostel,
        floor: formData.floor,
        roomType: formData.roomType,
        capacity: Math.max(1, Number(formData.capacity) || 2),
        price24h: isFixed ? Math.max(0, Number(formData.price24h) || 0) : 0,
        price12h: isFixed ? Math.max(0, Number(formData.price12h) || 0) : 0,
        extraPerPerson24h: isFixed ? Math.max(0, Number(formData.extraPerPerson24h) || 0) : 0,
        extraPerPerson12h: isFixed ? Math.max(0, Number(formData.extraPerPerson12h) || 0) : 0,
        gstRate: formData.gstRate === '' ? null : Number(formData.gstRate)
      };
      if (editingId) {
        await axios.put(`${API}/api/rooms/${editingId}`, payload);
        toast({ message: `Room ${payload.roomNumber} updated`, type: 'success' });
      } else {
        await axios.post(`${API}/api/rooms`, payload);
        toast({ message: `Room ${payload.roomNumber} created`, type: 'success' });
      }
      apiCache.invalidate('rooms');
      closeModal();
      fetchData();
    } catch (err) {
      setFormError(err.response?.data?.message || 'Failed to save room');
    } finally {
      setSaving(false);
    }
  };

  const handleBulkSubmit = async (e) => {
    e.preventDefault();
    setBulkError('');
    if (bulkPreviewNumbers.length === 0) {
      setBulkError('Please enter valid start/end range or room list.');
      return;
    }
    setSavingBulk(true);
    try {
      const isFixed = bulkForm.pricingMode === 'fixed';
      const res = await axios.post(`${API}/api/rooms/bulk`, {
        hostel: bulkForm.hostel,
        roomNumbers: bulkPreviewNumbers,
        floor: bulkForm.floor,
        roomType: bulkForm.roomType,
        capacity: Math.max(1, Number(bulkForm.capacity) || 2),
        price24h: isFixed ? Math.max(0, Number(bulkForm.price24h) || 0) : 0,
        price12h: isFixed ? Math.max(0, Number(bulkForm.price12h) || 0) : 0,
        extraPerPerson24h: isFixed ? Math.max(0, Number(bulkForm.extraPerPerson24h) || 0) : 0,
        extraPerPerson12h: isFixed ? Math.max(0, Number(bulkForm.extraPerPerson12h) || 0) : 0,
        gstRate: bulkForm.gstRate === '' ? null : Number(bulkForm.gstRate)
      });
      apiCache.invalidate('rooms');
      setIsBulkModalOpen(false);
      toast({ message: res.data?.message || 'Bulk rooms created!', type: 'success' });
      fetchData();
    } catch (err) {
      setBulkError(err.response?.data?.message || 'Failed to create rooms in bulk');
    } finally {
      setSavingBulk(false);
    }
  };

  const handleBulkUpdateSubmit = async (e) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    setSavingBulkUpdate(true);
    try {
      const updates = {};
      if (bulkUpdatePricingMode === 'fixed') {
        updates.price24h = Math.max(0, Number(bulkUpdatePrice24h) || 0);
        if (bulkUpdatePrice12h !== '') updates.price12h = Math.max(0, Number(bulkUpdatePrice12h) || 0);
        if (bulkUpdateExtra24h !== '') updates.extraPerPerson24h = Math.max(0, Number(bulkUpdateExtra24h) || 0);
      } else if (bulkUpdatePricingMode === 'flexible') {
        updates.price24h = 0;
        updates.price12h = 0;
        updates.extraPerPerson24h = 0;
        updates.extraPerPerson12h = 0;
      }
      if (bulkUpdateRoomType) updates.roomType = bulkUpdateRoomType;
      if (bulkUpdateGst !== 'keep') updates.gstRate = bulkUpdateGst === '' ? null : Number(bulkUpdateGst);

      const res = await axios.put(`${API}/api/rooms/bulk-update`, {
        roomIds: selectedIds,
        updates
      });
      apiCache.invalidate('rooms');
      setIsBulkUpdateOpen(false);
      setSelectedIds([]);
      toast({ message: res.data?.message || 'Rooms updated!', type: 'success' });
      fetchData();
    } catch (err) {
      toast({ message: err.response?.data?.message || 'Bulk update failed', type: 'error' });
    } finally {
      setSavingBulkUpdate(false);
    }
  };

  const toggleSelectRoom = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const allVisibleSelected =
    filteredRooms.length > 0 && filteredRooms.every((r) => selectedIds.includes(r._id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visSet = new Set(filteredRooms.map((r) => r._id));
      setSelectedIds((prev) => prev.filter((id) => !visSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...filteredRooms.map((r) => r._id)])));
    }
  };

  const set = (field, val) => setFormData((prev) => ({ ...prev, [field]: val }));
  const setBulk = (field, val) => setBulkForm((prev) => ({ ...prev, [field]: val }));

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-black"></div>
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-1">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            Room Inventory & Tariff Setup
          </h1>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            {rooms.length} Total Rooms • Optional Fixed Rate or Flexible Rate at Check-In
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openBulkModal}
            className="flex-1 sm:flex-none justify-center bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl flex items-center gap-1.5 transition-all shadow-xs font-bold text-xs uppercase tracking-wider active:scale-95 cursor-pointer"
          >
            <Layers size={14} /> Bulk Create Rooms
          </button>
          <button
            type="button"
            onClick={openModal}
            className="flex-1 sm:flex-none justify-center bg-slate-900 text-white px-4 py-2 rounded-xl flex items-center gap-1.5 hover:bg-slate-800 transition-all shadow-xs font-bold text-xs uppercase tracking-wider active:scale-95 cursor-pointer"
          >
            <Plus size={14} /> Add Single Room
          </button>
        </div>
      </div>

      {/* Filter & Bulk Action Toolbar */}
      {rooms.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 space-y-3 shadow-2xs">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search room no, floor or type..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:border-black"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={toggleSelectAllVisible}
                className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer"
              >
                {allVisibleSelected ? <CheckSquare size={14} className="text-indigo-600" /> : <Square size={14} />}
                <span>{allVisibleSelected ? 'Deselect Shown' : `Select All (${filteredRooms.length})`}</span>
              </button>

              {selectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setIsBulkUpdateOpen(true)}
                  className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <Tag size={13} /> Set Price / Config ({selectedIds.length})
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
            <span className="text-[10px] font-black uppercase text-slate-400 mr-1">Type:</span>
            {['All', ...uniqueTypes].map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  typeFilter === t ? 'bg-black text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {t}
              </button>
            ))}

            {uniqueFloors.length > 1 && (
              <>
                <span className="text-[10px] font-black uppercase text-slate-400 ml-2 mr-1">Floor:</span>
                {['All', ...uniqueFloors].map((fl) => (
                  <button
                    key={fl}
                    type="button"
                    onClick={() => setFloorFilter(fl)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                      floorFilter === fl ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {fl === 'All' ? 'All Floors' : `Fl. ${fl}`}
                  </button>
                ))}
              </>
            )}
          </div>
        </div>
      )}

      {/* Rooms Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {filteredRooms.map((room) => {
          const isSelected = selectedIds.includes(room._id);
          const hasFixed = Number(room.price24h) > 0 || Number(room.price12h) > 0;
          return (
            <div
              key={room._id}
              className={`bg-white rounded-2xl border shadow-2xs overflow-hidden transition-all flex flex-col justify-between ${
                isSelected ? 'border-indigo-500 ring-2 ring-indigo-500/20' : 'border-slate-200/80 hover:border-slate-300'
              }`}
            >
              <div className="bg-slate-50/80 px-4 py-3.5 border-b border-slate-100 flex justify-between items-center gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => toggleSelectRoom(room._id)}
                    className="mt-0.5 text-slate-400 hover:text-indigo-600 cursor-pointer shrink-0"
                    title="Select room for bulk edit"
                  >
                    {isSelected ? <CheckSquare size={16} className="text-indigo-600" /> : <Square size={16} />}
                  </button>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="font-black text-slate-900 text-base">Room {room.roomNumber}</h3>
                      {room.gstRate !== undefined && room.gstRate !== null && (
                        <span
                          className={`text-[10px] font-black px-1.5 py-0.5 rounded ${
                            room.gstRate >= 18
                              ? 'bg-purple-100 text-purple-800 border border-purple-200'
                              : room.gstRate === 12
                              ? 'bg-blue-100 text-blue-800 border border-blue-200'
                              : room.gstRate === 5
                              ? 'bg-amber-100 text-amber-800 border border-amber-200'
                              : 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {room.gstRate}% GST
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-bold text-indigo-700 mt-0.5 truncate">
                      {room.roomType || 'Standard Double'} • Fl. {room.floor}
                    </p>
                  </div>
                </div>
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                    room.status === 'Active' ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'
                  }`}
                >
                  {room.status}
                </span>
              </div>

              <div className="flex bg-gray-100 border-b border-gray-200">
                <button
                  onClick={() => handleEdit(room)}
                  className="flex-1 py-1.5 text-[11px] uppercase tracking-wider font-bold text-gray-600 hover:text-black hover:bg-gray-200 transition-colors border-r border-gray-200 cursor-pointer"
                >
                  Edit / Price
                </button>
                <button
                  onClick={() => handleDelete(room._id)}
                  className="flex-1 py-1.5 text-[11px] uppercase tracking-wider font-bold text-red-500 hover:text-red-700 hover:bg-red-100 transition-colors cursor-pointer"
                >
                  Delete
                </button>
              </div>

              <div className="p-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs text-gray-600">
                  <span className="flex items-center gap-1.5 font-medium">
                    <Users size={13} className="text-gray-400" />
                    Capacity: {room.capacity} pax
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                      hasFixed ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {hasFixed ? 'Fixed Tariff' : 'Flexible Rate'}
                  </span>
                </div>

                {hasFixed ? (
                  <div className="space-y-1 bg-emerald-50/40 rounded-xl p-2.5 border border-emerald-100">
                    <div className="flex justify-between text-xs">
                      <span className="flex items-center gap-1 text-gray-600 font-semibold">
                        <Clock size={12} /> 24h / Night
                      </span>
                      <span className="font-black text-emerald-800">₹{Number(room.price24h || 0).toLocaleString('en-IN')}</span>
                    </div>
                    {Number(room.price12h) > 0 && (
                      <div className="flex justify-between text-xs">
                        <span className="flex items-center gap-1 text-gray-500">
                          <Clock size={12} /> 12h Short
                        </span>
                        <span className="font-bold text-gray-900">₹{Number(room.price12h).toLocaleString('en-IN')}</span>
                      </div>
                    )}
                    {Number(room.extraPerPerson24h) > 0 && (
                      <div className="flex justify-between text-[11px]">
                        <span className="text-gray-500">+Extra / Pax</span>
                        <span className="font-bold text-blue-700">+₹{room.extraPerPerson24h}</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-500 bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                    Price not fixed — entered directly during guest Check-In.
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* Empty State */}
        {rooms.length === 0 && (
          <div className="col-span-full bg-white rounded-3xl p-8 sm:p-12 text-center border-2 border-dashed border-gray-200 space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto text-2xl">
              🏨
            </div>
            <div>
              <p className="font-black text-gray-900 text-base">No rooms configured yet</p>
              <p className="text-xs text-gray-500 mt-1 max-w-md mx-auto">
                Create 10–100 rooms in seconds with Bulk Create (e.g. 101 to 130) or generate 6 starter rooms in 1-click.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={openBulkModal}
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-md active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Layers size={14} />
                <span>⚡ Bulk Create Rooms (e.g. 101–130)</span>
              </button>
              <button
                type="button"
                onClick={handleSeedStarterRooms}
                disabled={seedingRooms}
                className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Sparkles size={14} className="text-amber-400" />
                <span>{seedingRooms ? 'Generating...' : '6 Demo Rooms'}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* SINGLE ADD / EDIT ROOM MODAL */}
      {isModalOpen &&
        createPortal(
          <div
            className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm z-[9999] flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 overflow-y-auto"
            onClick={closeModal}
          >
            <div
              className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl w-full max-w-lg my-0 sm:my-auto flex flex-col max-h-[92dvh] sm:max-h-[90vh] overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-300"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 sm:px-6 py-4 border-b border-gray-100 flex justify-between items-center bg-gray-50/50 shrink-0">
                <div>
                  <h2 className="text-lg font-black text-gray-900">{editingId ? 'Edit Room & Tariff' : 'Add New Room'}</h2>
                  <p className="text-xs text-gray-500 mt-0.5">Choose Fixed Room Price or Flexible Check-In Rate</p>
                </div>
                <button onClick={closeModal} className="p-1.5 hover:bg-gray-100 rounded-full transition-colors cursor-pointer">
                  <X size={20} className="text-gray-400" />
                </button>
              </div>

              <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
                <div className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1 min-h-0">
                  {formError && <div className="p-3 bg-red-50 text-red-700 text-sm rounded-xl border border-red-100">{formError}</div>}

                  {!editingId && (
                    <div>
                      <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">Property</label>
                      <select
                        required
                        className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-black outline-none text-sm font-medium"
                        value={formData.hostel}
                        onChange={(e) => set('hostel', e.target.value)}
                      >
                        {hostels.map((h) => (
                          <option key={h._id} value={h._id}>{h.name}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">Room Type</label>
                      <select
                        required
                        className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-black outline-none text-sm font-medium"
                        value={formData.roomType}
                        onChange={(e) => set('roomType', e.target.value)}
                      >
                        {ROOM_TYPES.map((t) => <option key={t}>{t}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">Max Capacity (Pax)</label>
                      <input
                        type="number"
                        min="1"
                        max="20"
                        required
                        className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-black outline-none text-sm font-bold"
                        value={formData.capacity}
                        onChange={(e) => set('capacity', e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">Room No.</label>
                      <input
                        type="text"
                        required
                        className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-black outline-none text-sm font-bold"
                        placeholder="e.g. 101 or A-101"
                        value={formData.roomNumber}
                        onChange={(e) => set('roomNumber', e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">Floor</label>
                      <input
                        type="text"
                        required
                        className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-black outline-none text-sm font-bold"
                        placeholder="1st"
                        value={formData.floor}
                        onChange={(e) => set('floor', e.target.value)}
                      />
                    </div>
                  </div>

                  <PricingFields form={formData} onChange={set} />

                  <div>
                    <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">
                      Default GST Tax Slab (Optional Override)
                    </label>
                    <select
                      className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-black outline-none text-sm font-medium"
                      value={formData.gstRate}
                      onChange={(e) => set('gstRate', e.target.value)}
                    >
                      <option value="">🏢 Use Hotel Property Default Setting</option>
                      <option value="5">5% — Budget / Non-AC / Services</option>
                      <option value="12">12% — Standard Hotel Room (&lt; ₹7,500)</option>
                      <option value="18">18% — Luxury Room / Suite (&ge; ₹7,500)</option>
                      <option value="0">0% — Tax Exempt / Non-GST Room</option>
                    </select>
                  </div>
                </div>

                <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] bg-gray-50 border-t border-gray-100 flex gap-2.5 rounded-b-2xl shrink-0">
                  <button type="button" onClick={closeModal} className="flex-1 py-2.5 bg-white border border-gray-200 rounded-xl font-bold text-gray-700 hover:bg-gray-100 text-sm cursor-pointer">
                    Cancel
                  </button>
                  <button type="submit" disabled={saving} className="flex-1 py-2.5 bg-black rounded-xl font-bold text-white hover:bg-gray-800 disabled:opacity-50 text-sm shadow-md cursor-pointer">
                    {saving ? 'Saving...' : editingId ? 'Update Room' : 'Save Room'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* BULK CREATE ROOMS MODAL */}
      {isBulkModalOpen &&
        createPortal(
          <div
            className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm z-[9999] flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 overflow-y-auto"
            onClick={() => setIsBulkModalOpen(false)}
          >
            <div
              className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl w-full max-w-xl my-0 sm:my-auto flex flex-col max-h-[92dvh] sm:max-h-[90vh] overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-300"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 sm:px-6 py-4 border-b border-gray-100 flex justify-between items-center bg-indigo-50/60 shrink-0">
                <div>
                  <h2 className="text-lg font-black text-gray-950 flex items-center gap-2">
                    <Layers size={18} className="text-indigo-600" />
                    Bulk Create Rooms (Fast Setup)
                  </h2>
                  <p className="text-xs text-gray-600 mt-0.5">Generate 10, 30, or 100+ rooms together with one click</p>
                </div>
                <button onClick={() => setIsBulkModalOpen(false)} className="p-1.5 hover:bg-white rounded-full cursor-pointer">
                  <X size={20} className="text-gray-500" />
                </button>
              </div>

              <form onSubmit={handleBulkSubmit} className="flex flex-col flex-1 min-h-0">
                <div className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1 min-h-0">
                  {bulkError && <div className="p-3 bg-red-50 text-red-700 text-xs font-bold rounded-xl border border-red-200">{bulkError}</div>}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-gray-600 uppercase mb-1">Property</label>
                      <select
                        required
                        value={bulkForm.hostel}
                        onChange={(e) => setBulk('hostel', e.target.value)}
                        className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold"
                      >
                        {hostels.map((h) => <option key={h._id} value={h._id}>{h.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-gray-600 uppercase mb-1">Floor *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. 1st, 2nd, Ground"
                        value={bulkForm.floor}
                        onChange={(e) => setBulk('floor', e.target.value)}
                        className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold"
                      />
                    </div>
                  </div>

                  {/* Mode Switch */}
                  <div className="flex gap-2 bg-gray-100 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setBulk('mode', 'range')}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-black cursor-pointer ${
                        bulkForm.mode === 'range' ? 'bg-white text-black shadow-2xs' : 'text-gray-600'
                      }`}
                    >
                      Number Range (e.g. 101 → 130)
                    </button>
                    <button
                      type="button"
                      onClick={() => setBulk('mode', 'list')}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-black cursor-pointer ${
                        bulkForm.mode === 'list' ? 'bg-white text-black shadow-2xs' : 'text-gray-600'
                      }`}
                    >
                      Custom Room List
                    </button>
                  </div>

                  {bulkForm.mode === 'range' ? (
                    <div className="grid grid-cols-3 gap-2.5 items-end">
                      <div>
                        <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Prefix (Opt.)</label>
                        <input
                          type="text"
                          placeholder="e.g. A- or G"
                          value={bulkForm.prefix}
                          onChange={(e) => setBulk('prefix', e.target.value)}
                          className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Start No. *</label>
                        <input
                          type="number"
                          required
                          value={bulkForm.startNumber}
                          onChange={(e) => setBulk('startNumber', e.target.value)}
                          className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-black"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">End No. *</label>
                        <input
                          type="number"
                          required
                          value={bulkForm.endNumber}
                          onChange={(e) => setBulk('endNumber', e.target.value)}
                          className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-black"
                        />
                      </div>
                      <label className="col-span-3 flex items-center gap-2 text-xs font-semibold text-gray-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={bulkForm.zeroPad}
                          onChange={(e) => setBulk('zeroPad', e.target.checked)}
                        />
                        <span>Zero-pad numbers (e.g. A-01, A-02 ... A-30)</span>
                      </label>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">
                        Room Numbers (comma or new line separated)
                      </label>
                      <textarea
                        rows={3}
                        placeholder="101, 102, 103, 104, VIP-1, Suite-A"
                        value={bulkForm.customListText}
                        onChange={(e) => setBulk('customListText', e.target.value)}
                        className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold"
                      />
                    </div>
                  )}

                  {/* Live Preview */}
                  <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-black text-indigo-950">
                        Preview: {bulkPreviewNumbers.length} Room{bulkPreviewNumbers.length === 1 ? '' : 's'}
                      </span>
                      <span className="text-[11px] font-bold text-indigo-700">
                        (Duplicates auto-skipped)
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
                      {bulkPreviewNumbers.slice(0, 40).map((num) => {
                        const isDup = existingNumbersInTargetHostel.has(num.toLowerCase());
                        return (
                          <span
                            key={num}
                            className={`px-2 py-0.5 rounded text-[10px] font-black ${
                              isDup
                                ? 'bg-amber-100 text-amber-800 line-through'
                                : 'bg-white text-indigo-900 border border-indigo-200'
                            }`}
                            title={isDup ? 'Already exists — will skip' : 'Will be created'}
                          >
                            {num}
                          </span>
                        );
                      })}
                      {bulkPreviewNumbers.length > 40 && (
                        <span className="px-2 py-0.5 text-[10px] font-black text-indigo-700">
                          +{bulkPreviewNumbers.length - 40} more
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Room Type</label>
                      <select
                        value={bulkForm.roomType}
                        onChange={(e) => setBulk('roomType', e.target.value)}
                        className="w-full px-2.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold"
                      >
                        {ROOM_TYPES.map((t) => <option key={t}>{t}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">Capacity</label>
                      <input
                        type="number"
                        min="1"
                        max="20"
                        value={bulkForm.capacity}
                        onChange={(e) => setBulk('capacity', e.target.value)}
                        className="w-full px-2.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-black"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black uppercase text-gray-500 mb-1">GST Slab</label>
                      <select
                        value={bulkForm.gstRate}
                        onChange={(e) => setBulk('gstRate', e.target.value)}
                        className="w-full px-2.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold"
                      >
                        <option value="">Default</option>
                        <option value="5">5%</option>
                        <option value="12">12%</option>
                        <option value="18">18%</option>
                        <option value="0">0%</option>
                      </select>
                    </div>
                  </div>

                  <PricingFields form={bulkForm} onChange={setBulk} prefixLabel="Batch " />
                </div>

                <div className="p-4 bg-gray-50 border-t border-gray-100 flex gap-2.5 rounded-b-2xl shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsBulkModalOpen(false)}
                    className="flex-1 py-2.5 bg-white border border-gray-200 rounded-xl font-bold text-gray-700 text-sm cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingBulk || bulkPreviewNumbers.length === 0}
                    className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-black text-sm shadow-md disabled:opacity-50 cursor-pointer"
                  >
                    {savingBulk ? 'Creating Rooms...' : `⚡ Create ${bulkPreviewNumbers.length} Rooms`}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* BULK UPDATE SELECTED ROOMS MODAL */}
      {isBulkUpdateOpen &&
        createPortal(
          <div
            className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-4"
            onClick={() => setIsBulkUpdateOpen(false)}
          >
            <div
              className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-between items-center">
                <div>
                  <h3 className="text-base font-black text-gray-950">Update {selectedIds.length} Selected Rooms</h3>
                  <p className="text-xs text-gray-500">Apply Fixed Price, Flexible Rate, or Room Type together</p>
                </div>
                <button onClick={() => setIsBulkUpdateOpen(false)} className="p-1.5 hover:bg-gray-100 rounded-full cursor-pointer">
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleBulkUpdateSubmit} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 uppercase mb-1">Pricing Action</label>
                  <select
                    value={bulkUpdatePricingMode}
                    onChange={(e) => setBulkUpdatePricingMode(e.target.value)}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold"
                  >
                    <option value="fixed">Set Fixed Room Price (₹)</option>
                    <option value="flexible">Switch to Flexible Rate (Enter at Check-In)</option>
                    <option value="keep">Keep Existing Prices Unchanged</option>
                  </select>
                </div>

                {bulkUpdatePricingMode === 'fixed' && (
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold text-gray-600 uppercase mb-1">24h Price *</label>
                      <input
                        type="number"
                        required
                        min="0"
                        placeholder="1500"
                        value={bulkUpdatePrice24h}
                        onChange={(e) => setBulkUpdatePrice24h(e.target.value)}
                        className="w-full px-2.5 py-2 border border-gray-300 rounded-xl text-xs font-black"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-gray-600 uppercase mb-1">12h Price</label>
                      <input
                        type="number"
                        min="0"
                        placeholder="Optional"
                        value={bulkUpdatePrice12h}
                        onChange={(e) => setBulkUpdatePrice12h(e.target.value)}
                        className="w-full px-2.5 py-2 border border-gray-300 rounded-xl text-xs font-black"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-gray-600 uppercase mb-1">+Extra/Pax</label>
                      <input
                        type="number"
                        min="0"
                        placeholder="0"
                        value={bulkUpdateExtra24h}
                        onChange={(e) => setBulkUpdateExtra24h(e.target.value)}
                        className="w-full px-2.5 py-2 border border-gray-300 rounded-xl text-xs font-black"
                      />
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold text-gray-600 uppercase mb-1">Room Type (Optional)</label>
                    <select
                      value={bulkUpdateRoomType}
                      onChange={(e) => setBulkUpdateRoomType(e.target.value)}
                      className="w-full px-2.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold"
                    >
                      <option value="">Keep Unchanged</option>
                      {ROOM_TYPES.map((t) => <option key={t}>{t}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-gray-600 uppercase mb-1">GST Slab (Optional)</label>
                    <select
                      value={bulkUpdateGst}
                      onChange={(e) => setBulkUpdateGst(e.target.value)}
                      className="w-full px-2.5 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold"
                    >
                      <option value="keep">Keep Unchanged</option>
                      <option value="">Hotel Default</option>
                      <option value="5">5%</option>
                      <option value="12">12%</option>
                      <option value="18">18%</option>
                      <option value="0">0%</option>
                    </select>
                  </div>
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsBulkUpdateOpen(false)}
                    className="flex-1 py-2.5 rounded-xl bg-gray-100 text-gray-700 text-xs font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingBulkUpdate}
                    className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black uppercase cursor-pointer disabled:opacity-50"
                  >
                    {savingBulkUpdate ? 'Updating...' : 'Apply Changes'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default ManageRooms;
