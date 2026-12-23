import React, { useState, useEffect, useContext } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { Building, Plus, X, MapPin, Phone, Mail, CheckCircle, ShieldCheck, Sparkles, Calendar, HelpCircle, QrCode, Receipt, FileText, Globe } from 'lucide-react';
import { AuthContext } from '../../context/AuthContext';
import { COMPANY_SUPPORT } from '../../config/support';
import { apiCache } from '../../utils/apiCache';
import OtaSyncModal from '../../components/OtaSyncModal';

const ManageProperties = () => {
  const { user } = useContext(AuthContext);
  const isSuperAdmin = user?.role === 'superadmin';
  const [properties, setProperties] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedOtaHostel, setSelectedOtaHostel] = useState(null);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formError, setFormError] = useState('');
  const initialFormState = {
    name: '', address: '', city: '', pincode: '', contactNumber: '', email: '', upiId: '', upiPayeeName: '',
    gstEnabled: false, gstin: '', taxInclusive: true, gstRate: 12, hsnSacCode: '996311',
    state: '', invoicePrefix: 'INV', nonGstInvoicePrefix: 'BIL', gstInvoiceSeq: 0, nonGstInvoiceSeq: 0,
    autoApplyGstOnCheckin: true, logo: ''
  };
  const [formData, setFormData] = useState(initialFormState);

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

  useEffect(() => { fetchProperties(); }, []);

  const fetchProperties = async () => {
    const cached = apiCache.get('manage_hostels_list');
    if (cached && properties.length === 0) {
      setProperties(cached);
      setLoading(false);
    }
    try {
      const res = await axios.get((import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001') + '/api/hostels');
      const list = res.data.data || [];
      apiCache.set('manage_hostels_list', list);
      setProperties(list);
    } catch (err) { console.error(err); }
    finally { setLoading(false); }
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingId(null);
    setFormData(initialFormState);
  };

  const handleEdit = (prop) => {
    setEditingId(prop._id);
    setFormData({ 
      name: prop.name || '', 
      address: prop.address || '', 
      city: prop.city || '',
      pincode: prop.pincode || '',
      contactNumber: prop.contactNumber || '', 
      email: prop.email || '',
      upiId: prop.upiId || '',
      upiPayeeName: prop.upiPayeeName || '',
      gstEnabled: Boolean(prop.gstEnabled),
      gstin: prop.gstin || '',
      taxInclusive: prop.taxInclusive !== undefined ? Boolean(prop.taxInclusive) : true,
      gstRate: prop.gstRate ?? 12,
      hsnSacCode: prop.hsnSacCode || '996311',
      state: prop.state || '',
      invoicePrefix: prop.invoicePrefix || 'INV',
      nonGstInvoicePrefix: prop.nonGstInvoicePrefix || 'BIL',
      gstInvoiceSeq: Number(prop.gstInvoiceSeq) || 0,
      nonGstInvoiceSeq: Number(prop.nonGstInvoiceSeq) || 0,
      autoApplyGstOnCheckin: prop.autoApplyGstOnCheckin !== undefined ? Boolean(prop.autoApplyGstOnCheckin) : true,
      logo: prop.logo || ''
    });
    setIsModalOpen(true);
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this property? This action is irreversible.')) return;
    try {
      await axios.delete(`${import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001'}/api/hostels/${id}`);
      fetchProperties();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to delete property');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      if (editingId) {
        await axios.put(`${import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001'}/api/hostels/${editingId}`, formData);
      } else {
        await axios.post((import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001') + '/api/hostels', formData);
      }
      closeModal();
      fetchProperties();
      window.dispatchEvent(new Event('propertyChanged'));
    } catch (err) {
      setFormError(err.response?.data?.message || 'Failed to save property');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return (
    <div className="flex justify-center items-center h-64">
      <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-black"></div>
    </div>
  );

  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      <div className="bg-white rounded-2xl border border-slate-200/90 px-4 py-3.5 sm:px-5 sm:py-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-black text-slate-950 tracking-tight">Property Profiles &amp; Business Licensing</h1>
          <p className="text-xs text-slate-500 font-medium mt-0.5">Manage property details, GSTIN, UPI QR payment settings &amp; OTA calendar sync</p>
        </div>
        {isSuperAdmin ? (
          <button onClick={() => { setFormError(''); setIsModalOpen(true); }}
            className="w-full sm:w-auto justify-center bg-slate-950 hover:bg-black text-white px-4 py-2 rounded-xl flex items-center gap-1.5 transition-all shadow-xs font-bold text-xs uppercase tracking-wider active:scale-95 cursor-pointer">
            <Plus size={14} /> Add Property
          </button>
        ) : (
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-800 shrink-0">
            <ShieldCheck size={15} className="text-emerald-600" />
            <span>Verified Hotel Property</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {properties.map(property => {
          const isTrial = property.planStatus === 'trial' || property.plan === 'demo';
          const isExpired = property.planStatus === 'expired' || (property.planEndDate && new Date(property.planEndDate) < new Date());
          const daysLeft = property.planEndDate ? Math.max(0, Math.ceil((new Date(property.planEndDate) - new Date()) / (1000 * 60 * 60 * 24))) : null;

          return (
            <div key={property._id} className="bg-white rounded-2xl border border-slate-200/90 shadow-[0_4px_16px_-6px_rgba(15,23,42,0.08)] overflow-hidden hover:border-slate-300 transition-all flex flex-col justify-between">
              <div>
                <div className="bg-gradient-to-b from-slate-900 to-slate-950 px-5 py-4 text-white">
                  <div className="flex justify-between items-start gap-2">
                    <div>
                      <h3 className="font-black text-white text-base">{property.name}</h3>
                      <p className="text-[11px] text-slate-400 mt-0.5">Property ID: {property._id.slice(-6).toUpperCase()}</p>
                    </div>
                    <span className={`text-[11px] font-black uppercase px-2.5 py-1 rounded-full ${
                      isExpired 
                        ? 'bg-red-500/20 text-red-300 border border-red-500/30' 
                        : isTrial 
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30' 
                        : 'bg-green-400/20 text-green-300 border border-green-500/30'
                    }`}>
                      {isExpired ? 'Expired' : isTrial ? 'Trial / Demo' : '● Active'}
                    </span>
                  </div>
                </div>

                {/* SUBSCRIPTION PLAN STRIP */}
                <div className="bg-slate-50 border-b border-gray-100 p-4 space-y-2">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-bold text-gray-500 uppercase tracking-wider text-[10px]">Active Plan:</span>
                    <span className="font-black text-gray-900 uppercase tracking-wide bg-white px-2 py-0.5 rounded border border-gray-200">
                      {property.plan || 'Demo Plan'}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-bold text-gray-500 text-[10px] uppercase tracking-wider">Validity:</span>
                    <span className={`font-bold ${isExpired ? 'text-red-600' : 'text-gray-700'}`}>
                      {property.planEndDate ? new Date(property.planEndDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Lifetime'}
                      {daysLeft !== null && !isExpired && (
                        <span className="ml-1.5 text-[10px] text-emerald-600 font-extrabold">({daysLeft} days left)</span>
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-bold text-gray-500 text-[10px] uppercase tracking-wider">Room Capacity:</span>
                    <span className="font-bold text-gray-700">Up to {property.maxRooms || 20} Rooms</span>
                  </div>
                </div>

                {/* ACTION BUTTONS */}
                <div className="flex bg-gray-50 border-b border-gray-100">
                  <button onClick={() => handleEdit(property)} className="flex-1 py-2 text-xs font-bold text-gray-700 hover:text-black hover:bg-gray-100 transition-colors">
                    Edit Info
                  </button>
                  {property.otaSyncEnabled || isSuperAdmin ? (
                    <button 
                      onClick={() => setSelectedOtaHostel(property)} 
                      className="flex-1 py-2 text-xs font-bold text-indigo-700 hover:text-indigo-900 hover:bg-indigo-50 transition-colors border-l border-gray-100 flex items-center justify-center gap-1.5 cursor-pointer"
                      title="Configure MakeMyTrip, Booking.com, Airbnb & iCal Sync"
                    >
                      <Globe size={13} className="text-indigo-600" />
                      OTA Sync
                    </button>
                  ) : (
                    <button 
                      onClick={() => alert('OTA Channel Sync module has not been activated for this property by Super Admin. Please contact Super Admin to enable MakeMyTrip and Booking.com integration.')} 
                      className="flex-1 py-2 text-xs font-bold text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors border-l border-gray-100 flex items-center justify-center gap-1.5 cursor-pointer opacity-70"
                      title="OTA Sync is disabled by Super Admin"
                    >
                      <Globe size={13} className="text-gray-400" />
                      OTA Off 🔒
                    </button>
                  )}
                  {isSuperAdmin && (
                    <button onClick={() => handleDelete(property._id)} className="flex-1 py-2 text-xs font-bold text-red-500 hover:text-red-700 hover:bg-red-50 transition-colors border-l border-gray-100">
                      Delete
                    </button>
                  )}
                </div>

                <div className="p-5 space-y-2.5">
                  {property.address && (
                    <div className="flex items-start gap-2.5 text-sm">
                      <MapPin size={14} className="text-gray-400 mt-0.5 flex-shrink-0" />
                      <span className="text-gray-600">{property.address}</span>
                    </div>
                  )}
                  {property.contactNumber && (
                    <div className="flex items-center gap-2.5 text-sm">
                      <Phone size={14} className="text-gray-400 flex-shrink-0" />
                      <span className="text-gray-600">{property.contactNumber}</span>
                    </div>
                  )}
                  {property.email && (
                    <div className="flex items-center gap-2.5 text-sm">
                      <Mail size={14} className="text-gray-400 flex-shrink-0" />
                      <span className="text-gray-600">{property.email}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-2.5 text-sm pt-1 border-t border-gray-100">
                    <QrCode size={14} className="text-purple-600 flex-shrink-0" />
                    {property.upiId ? (
                      <span className="text-xs font-mono font-bold text-purple-900 bg-purple-50 px-2 py-0.5 rounded border border-purple-200 truncate">
                        UPI: {property.upiId}
                      </span>
                    ) : (
                      <span className="text-xs text-amber-600 font-medium italic">
                        UPI QR not set (Click Edit to configure)
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5 text-sm pt-1 border-t border-gray-100">
                    <Receipt size={14} className="text-blue-600 flex-shrink-0" />
                    {property.gstEnabled ? (
                      <span className="text-xs font-mono font-bold text-blue-900 bg-blue-50 px-2 py-0.5 rounded border border-blue-200 truncate">
                        GSTIN: {property.gstin || 'Enabled'} ({property.gstRate || 12}% {property.taxInclusive ? 'Inc' : 'Exc'})
                      </span>
                    ) : (
                      <span className="text-xs text-gray-500 font-medium italic">
                        Non-GST Billing (Standard Receipts)
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {!isSuperAdmin && (
                <div className="p-3.5 bg-amber-50/60 border-t border-amber-100/80 rounded-b-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <p className="text-[11px] font-semibold text-amber-900 flex items-center gap-1.5">
                    <HelpCircle size={13} className="text-amber-600 flex-shrink-0" />
                    <span>To renew plan or upgrade rooms, contact Support: <strong>{COMPANY_SUPPORT.displayPhone}</strong></span>
                  </p>
                  <a
                    href={COMPANY_SUPPORT.getRenewalWaUrl(property.name, property.plan, isExpired ? 'expired' : 'active')}
                    target="_blank"
                    rel="noreferrer"
                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-[10px] flex items-center justify-center gap-1 shrink-0 shadow-2xs transition-all active:scale-95"
                  >
                    💬 WhatsApp ({COMPANY_SUPPORT.phone})
                  </a>
                </div>
              )}
            </div>
          );
        })}

        {properties.length === 0 && (
          <div className="col-span-full bg-white rounded-2xl p-12 text-center border border-dashed border-gray-200">
            <Building size={40} className="mx-auto text-gray-300 mb-3" />
            <p className="font-bold text-gray-600">No properties yet</p>
            <p className="text-sm text-gray-400 mt-1">Add your hotel property to get started</p>
          </div>
        )}
      </div>

      {/* Add / Edit Property Modal */}
      {isModalOpen && createPortal(
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 overflow-y-auto"
          onClick={closeModal}>
          <div className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl w-full max-w-md my-0 sm:my-auto flex flex-col max-h-[92dvh] sm:max-h-[88vh] overflow-hidden animate-in fade-in zoom-in-95 duration-200 border border-slate-200/80"
            onClick={e => e.stopPropagation()}>
            <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-slate-100 flex justify-between items-center bg-slate-50/75 shrink-0">
              <div>
                <h2 className="text-lg font-bold text-slate-900">{editingId ? 'Edit Property Details' : 'Add New Property'}</h2>
                <p className="text-xs text-slate-500 mt-0.5">{editingId ? 'Update hotel contact and address details' : 'Register a new hotel property'}</p>
              </div>
              <button onClick={closeModal} className="p-1.5 hover:bg-slate-100 rounded-lg transition-colors text-slate-400 hover:text-slate-700">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
              <div className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1 min-h-0">
                {formError && <div className="p-3 bg-rose-50 text-rose-700 text-xs font-semibold rounded-xl border border-rose-200/60">{formError}</div>}

                {/* Hotel Logo Upload (for Bills & Receipts) */}
                <div className="flex items-center gap-4 p-3 bg-slate-50 border border-slate-200 rounded-2xl">
                  {formData.logo ? (
                    <img src={formData.logo} alt="Hotel Logo" className="w-14 h-14 rounded-xl object-contain bg-white border border-slate-200 p-1 shrink-0" />
                  ) : (
                    <div className="w-14 h-14 rounded-xl bg-white border border-dashed border-slate-300 flex items-center justify-center text-[10px] font-bold text-slate-400 shrink-0 text-center leading-tight">
                      No<br />Logo
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">Hotel Logo (Bills &amp; Receipts)</label>
                    <div className="flex items-center gap-2 flex-wrap">
                      <label className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-lg cursor-pointer transition-colors">
                        {formData.logo ? 'Change Logo' : 'Upload Logo'}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            const reader = new FileReader();
                            reader.onload = (ev) => {
                              const img = new Image();
                              img.onload = () => {
                                const maxDim = 240;
                                const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
                                const canvas = document.createElement('canvas');
                                canvas.width = Math.round(img.width * scale);
                                canvas.height = Math.round(img.height * scale);
                                const ctx = canvas.getContext('2d');
                                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                                const dataUrl = canvas.toDataURL('image/png');
                                setFormData((prev) => ({ ...prev, logo: dataUrl }));
                              };
                              img.src = ev.target.result;
                            };
                            reader.readAsDataURL(file);
                          }}
                        />
                      </label>
                      {formData.logo && (
                        <button
                          type="button"
                          onClick={() => setFormData((prev) => ({ ...prev, logo: '' }))}
                          className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold rounded-lg cursor-pointer transition-colors"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5">Hotel / Property Name <span className="text-rose-500">*</span></label>
                  <input type="text" required className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-slate-900 focus:bg-white outline-none font-medium text-sm transition-all"
                    placeholder="Grand Palace Hotel" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5">Address</label>
                  <input type="text" className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-slate-900 focus:bg-white outline-none font-medium text-sm transition-all"
                    placeholder="123 MG Road" value={formData.address} onChange={e => setFormData({...formData, address: e.target.value})} />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5">City</label>
                    <input type="text" className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-slate-900 focus:bg-white outline-none font-medium text-sm transition-all"
                      placeholder="e.g. Mumbai, Jaipur" value={formData.city} onChange={e => setFormData({...formData, city: e.target.value})} />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5">Pincode</label>
                    <input type="text" className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-slate-900 focus:bg-white outline-none font-medium text-sm transition-all"
                      placeholder="e.g. 302001" value={formData.pincode} onChange={e => setFormData({...formData, pincode: e.target.value})} />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5">Contact Number</label>
                    <input type="tel" className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-slate-900 focus:bg-white outline-none font-medium text-sm transition-all"
                      placeholder="9876543210" value={formData.contactNumber} onChange={e => setFormData({...formData, contactNumber: e.target.value})} />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5">Email</label>
                    <input type="email" className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-slate-900 focus:bg-white outline-none font-medium text-sm transition-all"
                      placeholder="info@hotel.com" value={formData.email} onChange={e => setFormData({...formData, email: e.target.value})} />
                  </div>
                </div>

                {/* ⚡ DYNAMIC UPI PAYMENT QR SETTINGS */}
                <div className="p-3.5 bg-purple-50/70 rounded-2xl border border-purple-100 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase tracking-wider text-purple-900 flex items-center gap-1.5">
                      <QrCode size={14} className="text-purple-600" /> Dynamic UPI Payment QR
                    </span>
                    <span className="text-[10px] font-black bg-purple-200/60 text-purple-800 px-2 py-0.5 rounded-full">
                      Exact Amount Lock
                    </span>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1">
                      Hotel UPI ID (VPA)
                    </label>
                    <input type="text" className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-purple-600 outline-none font-bold text-sm text-gray-900 placeholder:text-gray-400 placeholder:font-normal"
                      placeholder="e.g. hotelroyal@okaxis or 9876543210@paytm" value={formData.upiId} onChange={e => setFormData({...formData, upiId: e.target.value})} />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1">
                      Payee Business Name <span className="text-gray-400 font-normal lowercase">(shown on guest's GPay/PhonePe screen)</span>
                    </label>
                    <input type="text" className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-purple-600 outline-none font-medium text-sm text-gray-900 placeholder:text-gray-400 placeholder:font-normal"
                      placeholder="e.g. Hotel Royal Taj" value={formData.upiPayeeName} onChange={e => setFormData({...formData, upiPayeeName: e.target.value})} />
                  </div>
                </div>

                {/* 🧾 GST & TAX INVOICE SETTINGS */}
                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Receipt size={16} className="text-blue-600" />
                      <span className="text-xs font-black uppercase tracking-wider text-slate-800">
                        GST & Tax Invoice Settings
                      </span>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input 
                        type="checkbox" 
                        checked={formData.gstEnabled} 
                        onChange={e => setFormData({ ...formData, gstEnabled: e.target.checked })} 
                        className="sr-only peer"
                      />
                      <div className="w-9 h-5 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
                      <span className="ml-2 text-xs font-bold text-gray-700">
                        {formData.gstEnabled ? 'GST Enabled' : 'Non-GST'}
                      </span>
                    </label>
                  </div>

                  {formData.gstEnabled ? (
                    <div className="space-y-3 pt-2 border-t border-slate-200">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1">
                            Hotel GSTIN <span className="text-red-500">*</span>
                          </label>
                          <input 
                            type="text" 
                            maxLength={15}
                            className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-600 outline-none font-mono font-bold text-sm uppercase text-gray-900 placeholder:text-gray-400 placeholder:font-normal"
                            placeholder="e.g. 08AAAAA0000A1Z5" 
                            value={formData.gstin} 
                            onChange={e => setFormData({ ...formData, gstin: e.target.value.toUpperCase() })} 
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1">
                            Hotel State
                          </label>
                          <input 
                            type="text" 
                            className="w-full px-3.5 py-2.5 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-600 outline-none font-medium text-sm text-gray-900 placeholder:text-gray-400"
                            placeholder="e.g. Rajasthan (08)" 
                            value={formData.state} 
                            onChange={e => setFormData({ ...formData, state: e.target.value })} 
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1">
                            Default GST Rate
                          </label>
                          <select 
                            value={formData.gstRate} 
                            onChange={e => setFormData({ ...formData, gstRate: Number(e.target.value) })}
                            className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-600 outline-none font-bold text-xs text-gray-900"
                          >
                            <option value={12}>12% (Rooms &lt; ₹7,500)</option>
                            <option value={18}>18% (Luxury &gt; ₹7,500)</option>
                            <option value={5}>5% (Economy / Food)</option>
                            <option value={0}>0% (Tax Exempt)</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1">
                            Tariff Tax Rule
                          </label>
                          <select 
                            value={formData.taxInclusive ? 'inclusive' : 'exclusive'} 
                            onChange={e => setFormData({ ...formData, taxInclusive: e.target.value === 'inclusive' })}
                            className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-600 outline-none font-bold text-xs text-gray-900"
                          >
                            <option value="inclusive">Price is Inclusive of GST (MRP)</option>
                            <option value="exclusive">Add GST on top of Price</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1">
                            HSN / SAC Code
                          </label>
                          <input 
                            type="text" 
                            className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-600 outline-none font-mono font-bold text-xs text-gray-900"
                            placeholder="996311" 
                            value={formData.hsnSacCode} 
                            onChange={e => setFormData({ ...formData, hsnSacCode: e.target.value })} 
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1">
                            GST Invoice Prefix
                          </label>
                          <input 
                            type="text" 
                            className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-600 outline-none font-mono font-bold text-xs text-gray-900"
                            placeholder="INV" 
                            value={formData.invoicePrefix} 
                            onChange={e => setFormData({ ...formData, invoicePrefix: e.target.value.toUpperCase() })} 
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1">
                            Non-GST Bill Prefix
                          </label>
                          <input 
                            type="text" 
                            className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-600 outline-none font-mono font-bold text-xs text-gray-900"
                            placeholder="BIL" 
                            value={formData.nonGstInvoicePrefix} 
                            onChange={e => setFormData({ ...formData, nonGstInvoicePrefix: e.target.value.toUpperCase() })} 
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1">
                            Last GST Seq # (Next: {(formData.invoicePrefix || 'INV')}-{String((Number(formData.gstInvoiceSeq) || 0) + 1).padStart(3, '0')})
                          </label>
                          <input 
                            type="number" 
                            min="0"
                            className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-600 outline-none font-mono font-bold text-xs text-gray-900"
                            value={formData.gstInvoiceSeq} 
                            onChange={e => setFormData({ ...formData, gstInvoiceSeq: Math.max(0, Number(e.target.value) || 0) })} 
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1">
                            Last Non-GST Seq # (Next: {(formData.nonGstInvoicePrefix || 'BIL')}-{String((Number(formData.nonGstInvoiceSeq) || 0) + 1).padStart(3, '0')})
                          </label>
                          <input 
                            type="number" 
                            min="0"
                            className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-600 outline-none font-mono font-bold text-xs text-gray-900"
                            value={formData.nonGstInvoiceSeq} 
                            onChange={e => setFormData({ ...formData, nonGstInvoiceSeq: Math.max(0, Number(e.target.value) || 0) })} 
                          />
                        </div>
                      </div>

                      <div className="pt-2.5 border-t border-slate-200 flex items-center justify-between">
                        <div>
                          <span className="text-xs font-bold text-gray-800 block">
                            Auto-apply GST on Check-In by default?
                          </span>
                          <span className="text-[11px] text-gray-500">
                            {formData.autoApplyGstOnCheckin 
                              ? '✓ Every new check-in will automatically have GST enabled.' 
                              : '✕ Check-in starts as Flat Non-GST. Receptionist can apply GST when required.'}
                          </span>
                        </div>
                        <label className="relative inline-flex items-center cursor-pointer shrink-0 ml-3">
                          <input 
                            type="checkbox" 
                            checked={formData.autoApplyGstOnCheckin} 
                            onChange={e => setFormData({ ...formData, autoApplyGstOnCheckin: e.target.checked })} 
                            className="sr-only peer"
                          />
                          <div className="w-9 h-5 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-600"></div>
                        </label>
                      </div>
                    </div>
                  ) : (
                    <div className="p-3 bg-white rounded-xl border border-slate-200 text-xs text-gray-600 space-y-1">
                      <p className="font-bold text-gray-800">Non-GST / Composition Scheme Active</p>
                      <p className="text-[11px] text-gray-500">
                        Hotels with turnover under ₹20 Lakh or composition dealers: Clean, standard hospitality bills will be printed without CGST/SGST breakdown.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-4 bg-slate-50 flex flex-col-reverse sm:flex-row justify-end gap-2.5 sm:gap-3 border-t border-slate-100 rounded-b-none sm:rounded-b-2xl shrink-0">
                <button type="button" onClick={closeModal} className="w-full sm:w-auto px-4 py-2.5 border border-slate-200 bg-white text-slate-700 font-bold text-xs uppercase tracking-wider rounded-xl hover:bg-slate-100 transition-colors">Cancel</button>
                <button type="submit" disabled={saving} className="w-full sm:w-auto px-5 py-2.5 bg-slate-900 text-white font-bold text-xs uppercase tracking-wider rounded-xl hover:bg-slate-800 disabled:opacity-50 flex items-center justify-center gap-2 shadow-xs active:scale-95">
                  {saving ? 'Saving...' : <><CheckCircle size={15} /> Save Property</>}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {selectedOtaHostel && (
        <OtaSyncModal
          hostel={selectedOtaHostel}
          isOpen={Boolean(selectedOtaHostel)}
          onClose={() => {
            setSelectedOtaHostel(null);
            fetchProperties();
          }}
        />
      )}
    </div>
  );
};

export default ManageProperties;
