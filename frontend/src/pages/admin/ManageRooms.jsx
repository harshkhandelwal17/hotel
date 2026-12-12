import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { Bed, Plus, X, Users, Clock, Building, Sparkles } from 'lucide-react';
import { apiCache } from '../../utils/apiCache';

const emptyForm = {
  roomNumber: '', hostel: '', floor: '', roomType: 'Standard Double', gstRate: '',
};

const ManageRooms = () => {
  const [rooms, setRooms] = useState([]);
  const [hostels, setHostels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formData, setFormData] = useState(emptyForm);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [seedingRooms, setSeedingRooms] = useState(false);

  const handleSeedStarterRooms = async () => {
    try {
      setSeedingRooms(true);
      const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';
      await axios.post(`${API}/api/rooms/seed-starter`, {
        hostelId: hostels[0]?._id
      });
      fetchData();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to seed starter rooms');
    } finally {
      setSeedingRooms(false);
    }
  };

  useEffect(() => {
    if (isModalOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [isModalOpen]);

  useEffect(() => { fetchData(); }, []);

  async function fetchData() {
    const cachedRooms = apiCache.get('rooms_all');
    if (cachedRooms && rooms.length === 0) {
      setRooms(cachedRooms);
      setLoading(false);
    }
    try {
      const [roomsRes, hostelsRes] = await Promise.all([
        axios.get((import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001') + '/api/rooms'),
        axios.get((import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001') + '/api/hostels')
      ]);
      const nextRooms = roomsRes.data.data || [];
      apiCache.set('rooms_all', nextRooms);
      setRooms(nextRooms);
      setHostels(hostelsRes.data.data);
      if (hostelsRes.data.data.length > 0) {
        setFormData(prev => ({ ...prev, hostel: hostelsRes.data.data[0]._id }));
      }
    } catch (err) { console.error(err); }
    finally { setLoading(false); }
  };

  const openModal = () => {
    setFormError('');
    setFormData(prev => ({ ...emptyForm, hostel: prev.hostel }));
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingId(null);
    setFormData({ ...emptyForm, hostel: hostels[0]?._id || '' });
  };

  const handleEdit = (room) => {
    setEditingId(room._id);
    setFormData({
      roomNumber: room.roomNumber || '',
      hostel: room.hostel?._id || room.hostel || '',
      floor: room.floor || '',
      roomType: room.roomType || 'Standard Double',
      gstRate: (room.gstRate !== undefined && room.gstRate !== null) ? room.gstRate : ''
    });
    setIsModalOpen(true);
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this room? This action cannot be undone.')) return;
    try {
      await axios.delete(`${import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001'}/api/rooms/${id}`);
      fetchData();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to delete room');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      const payload = {
        ...formData,
        gstRate: formData.gstRate === '' ? null : Number(formData.gstRate)
      };
      if (editingId) {
        await axios.put(`${import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001'}/api/rooms/${editingId}`, payload);
      } else {
        await axios.post((import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001') + '/api/rooms', payload);
      }
      closeModal();
      fetchData();
    } catch (err) {
      setFormError(err.response?.data?.message || 'Failed to save room');
    } finally {
      setSaving(false);
    }
  };

  const set = (field, val) => setFormData(prev => ({ ...prev, [field]: val }));

  if (loading) return (
    <div className="flex justify-center items-center h-64">
      <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-black"></div>
    </div>
  );

  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-1">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">Room Inventory & Configuration</h1>
        </div>
        <button onClick={openModal}
          className="w-full sm:w-auto justify-center bg-slate-900 text-white px-4 py-2 rounded-xl flex items-center gap-1.5 hover:bg-slate-800 transition-all shadow-xs font-bold text-xs uppercase tracking-wider active:scale-95 cursor-pointer">
          <Plus size={14} /> Add Room
        </button>
      </div>

      {/* Rooms Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {rooms.map(room => (
          <div key={room._id} className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden hover:border-slate-300 transition-all flex flex-col justify-between">
            <div className="bg-slate-50/80 px-4 py-3.5 border-b border-slate-100 flex justify-between items-center">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-black text-slate-900 text-base">Room {room.roomNumber}</h3>
                  {room.gstRate !== undefined && room.gstRate !== null && (
                    <span className={`text-[10px] font-black px-1.5 py-0.5 rounded ${
                      room.gstRate >= 18 ? 'bg-purple-100 text-purple-800 border border-purple-200' :
                      room.gstRate === 12 ? 'bg-blue-100 text-blue-800 border border-blue-200' :
                      room.gstRate === 5 ? 'bg-amber-100 text-amber-800 border border-amber-200' :
                      'bg-gray-100 text-gray-700'
                    }`}>
                      {room.gstRate}% GST
                    </span>
                  )}
                </div>
                <p className="text-[11px] font-bold text-indigo-700 mt-0.5">{room.roomType || 'Standard Double'}</p>
              </div>
              <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${room.status === 'Active' ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-600'}`}>
                {room.status}
              </span>
            </div>
            <div className="flex bg-gray-100 border-b border-gray-200">
              <button onClick={() => handleEdit(room)} className="flex-1 py-1.5 text-[11px] uppercase tracking-wider font-bold text-gray-600 hover:text-black hover:bg-gray-200 transition-colors border-r border-gray-200">Edit</button>
              <button onClick={() => handleDelete(room._id)} className="flex-1 py-1.5 text-[11px] uppercase tracking-wider font-bold text-red-500 hover:text-red-700 hover:bg-red-100 transition-colors">Delete</button>
            </div>
            <div className="p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm text-gray-600">
                <Users size={14} className="text-gray-400" />
                <span className="font-medium">Capacity: {room.capacity} persons</span>
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between text-sm">
                  <span className="flex items-center gap-1 text-gray-500"><Clock size={12} />12h Base</span>
                  <span className="font-bold text-gray-900">₹{room.price12h || 0}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="flex items-center gap-1 text-gray-500"><Clock size={12} />24h Base</span>
                  <span className="font-bold text-gray-900">₹{room.price24h || 0}</span>
                </div>
                {room.extraPerPerson24h > 0 && (
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-500">+Per Person/night</span>
                    <span className="font-bold text-blue-700">+₹{room.extraPerPerson24h}</span>
                  </div>
                )}
                {room.extraPerPerson12h > 0 && (
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-500">+Per Person/12h</span>
                    <span className="font-bold text-blue-700">+₹{room.extraPerPerson12h}</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}

        {/* Empty State */}
        {rooms.length === 0 && (
          <div className="col-span-full bg-white rounded-3xl p-8 sm:p-12 text-center border-2 border-dashed border-gray-200 space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto text-2xl">
              🏨
            </div>
            <div>
              <p className="font-black text-gray-900 text-base">No rooms configured yet</p>
              <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
                Add rooms individually or generate 6 starter rooms with realistic pricing (Deluxe, Standard, Suite & Family) in 1-click.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={handleSeedStarterRooms}
                disabled={seedingRooms}
                className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-md active:scale-95 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Sparkles size={14} className="text-amber-400" />
                <span>{seedingRooms ? 'Generating Rooms...' : '⚡ Setup 6 Starter Demo Rooms (1-Click)'}</span>
              </button>
              <button
                type="button"
                onClick={openModal}
                className="px-4 py-2.5 bg-white border border-gray-200 hover:border-gray-400 text-gray-800 font-bold text-xs rounded-xl transition-all cursor-pointer"
              >
                + Add Custom Room
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Add Room Modal */}
      {isModalOpen && createPortal(
        <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm z-[9999] flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 overflow-y-auto"
          onClick={closeModal}>
          <div className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl w-full max-w-lg my-0 sm:my-auto flex flex-col max-h-[92dvh] sm:max-h-[88vh] overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-300"
            onClick={e => e.stopPropagation()}>
            <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-gray-100 flex justify-between items-center bg-gray-50/50 shrink-0">
              <div>
                <h2 className="text-xl font-bold text-gray-900">Add New Room</h2>
                <p className="text-xs text-gray-500 mt-0.5">Configure pricing per person for accurate billing</p>
              </div>
              <button onClick={closeModal} className="p-1.5 hover:bg-gray-100 rounded-full transition-colors">
                <X size={20} className="text-gray-400" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
              <div className="p-4 sm:p-6 space-y-4 sm:space-y-5 overflow-y-auto flex-1 min-h-0">
                {formError && (
                  <div className="p-3 bg-red-50 text-red-700 text-sm rounded-xl border border-red-100">{formError}</div>
                )}

                <div>
                  <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">Property</label>
                  <select required className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-black outline-none text-sm font-medium"
                    value={formData.hostel} onChange={e => set('hostel', e.target.value)}>
                    {hostels.map(h => <option key={h._id} value={h._id}>{h.name}</option>)}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">Room Type</label>
                  <select required className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-black outline-none text-sm font-medium"
                    value={formData.roomType} onChange={e => set('roomType', e.target.value)}>
                    {['Standard Single', 'Standard Double', 'Twin', 'Triple', 'Deluxe', 'Suite', 'Family Room'].map(t => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">Room No.</label>
                    <input type="text" required className="w-full px-3 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-black outline-none text-sm font-medium"
                      placeholder="A-101" value={formData.roomNumber} onChange={e => set('roomNumber', e.target.value)} />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide mb-1.5">Floor</label>
                    <input type="text" required className="w-full px-3 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-black outline-none text-sm font-medium"
                      placeholder="1st" value={formData.floor} onChange={e => set('floor', e.target.value)} />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-bold text-gray-600 uppercase tracking-wide">
                      Default GST Tax Slab (Optional Room Override)
                    </label>
                    <span className="text-[10px] text-gray-400 font-semibold">5%, 12%, 18% or Hotel Default</span>
                  </div>
                  <select 
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-black outline-none text-sm font-medium"
                    value={formData.gstRate} 
                    onChange={e => set('gstRate', e.target.value)}
                  >
                    <option value="">🏢 Use Hotel Property Default Setting</option>
                    <option value="5">5% — Budget / Non-AC / Services</option>
                    <option value="12">12% — Standard Hotel Room (&lt; ₹7,500)</option>
                    <option value="18">18% — Luxury Room / Suite (&ge; ₹7,500)</option>
                    <option value="0">0% — Tax Exempt / Non-GST Room</option>
                  </select>
                  <p className="text-[11px] text-gray-400 mt-1">
                    When checking in a guest for this room, this rate will be auto-selected (receptionist can still change it on runtime).
                  </p>
                </div>
              </div>
              <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-5 bg-gray-50 border-t border-gray-100 flex flex-col-reverse sm:flex-row gap-2.5 sm:gap-3 rounded-b-none sm:rounded-b-2xl shrink-0">
                <button type="button" onClick={closeModal} className="w-full sm:flex-1 py-3 bg-white border border-gray-200 rounded-xl font-bold text-gray-700 hover:bg-gray-100 transition-colors text-sm">Cancel</button>
                <button type="submit" disabled={saving} className="w-full sm:flex-1 py-3 bg-black rounded-xl font-bold text-white hover:bg-gray-800 transition-colors disabled:opacity-50 text-sm shadow-md active:scale-95">
                  {saving ? 'Saving...' : 'Save Room'}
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
