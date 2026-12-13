import React, { useContext, useMemo } from 'react';
import { useOutletContext, useNavigate } from 'react-router-dom';
import { AuthContext } from '../../context/AuthContext';
import { Globe, AlertCircle, Building, ShieldCheck, MessageSquare, ExternalLink } from 'lucide-react';
import OtaSyncModal from '../../components/OtaSyncModal';

const OtaSyncPage = () => {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const context = useOutletContext() || {};
  const { activeHostel, hostels = [], globalProperty, setGlobalProperty } = context;

  // Determine target hostel
  const targetHostel = useMemo(() => {
    if (user?.role === 'receptionist') {
      return user.assignedHostel || activeHostel;
    }
    if (globalProperty && globalProperty !== 'all') {
      return hostels.find(h => h._id === globalProperty) || activeHostel || hostels[0];
    }
    return activeHostel || hostels[0] || null;
  }, [user, activeHostel, hostels, globalProperty]);

  // Check if Super Admin enabled OTA Sync for this property
  const isOtaEnabled = useMemo(() => {
    if (user?.role === 'superadmin') return true;
    if (!targetHostel) return false;
    return Boolean(targetHostel.otaSyncEnabled);
  }, [user, targetHostel]);

  if (!targetHostel) {
    return (
      <div className="max-w-2xl mx-auto my-12 bg-white rounded-3xl p-8 sm:p-10 border border-slate-200 text-center space-y-4">
        <Building size={32} className="mx-auto text-slate-400" />
        <h2 className="text-xl font-bold text-slate-900">No Property Selected</h2>
        <p className="text-sm text-slate-500">Please register or select a hotel property to manage OTA calendar sync.</p>
      </div>
    );
  }

  // 🔒 LOCKED STATE: When Super Admin has turned OFF OTA Sync for this property
  if (!isOtaEnabled) {
    return (
      <div className="space-y-6 max-w-4xl mx-auto py-6 px-4">
        {/* Multi-property selector if owner has multiple hotels */}
        {hostels.length > 1 && user?.role === 'admin' && (
          <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between gap-3">
            <span className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
              <Building size={14} className="text-slate-500" />
              <span>Select Property:</span>
            </span>
            <select
              value={targetHostel._id}
              onChange={(e) => setGlobalProperty && setGlobalProperty(e.target.value)}
              className="text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-slate-900 outline-none cursor-pointer"
            >
              {hostels.map(h => (
                <option key={h._id} value={h._id}>
                  {h.name} {h.otaSyncEnabled ? '(OTA Active)' : '(OTA Locked)'}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="bg-white rounded-3xl p-8 sm:p-12 border border-slate-200 shadow-xl text-center space-y-5 animate-in fade-in duration-300">
          <div className="w-16 h-16 bg-slate-100 text-slate-400 rounded-2xl flex items-center justify-center mx-auto shadow-inner border border-slate-200">
            <Globe size={32} />
          </div>

          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-rose-50 text-rose-700 border border-rose-200 rounded-full text-xs font-bold uppercase tracking-wider">
              <span>Module Disabled by Super Admin</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              OTA Channel Sync Locked
            </h2>
            <p className="text-sm font-medium text-slate-500 max-w-lg mx-auto leading-relaxed">
              2-Way MakeMyTrip, Booking.com, Goibibo & iCal Synchronization module has not been activated for{' '}
              <strong className="text-slate-900">{targetHostel.name}</strong>.
            </p>
          </div>

          <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl text-xs font-bold text-amber-900 max-w-lg mx-auto text-left flex items-start gap-3">
            <AlertCircle size={20} className="text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-extrabold text-amber-950">Super Admin Feature Control</p>
              <p className="text-amber-800 font-medium">
                Jaise Laundry, POS aur Register modules ko Super Admin control karta hai, waise hi OTA channel sync bhi Super Admin control ke under hai. Is property ke liye OTA sync enable karwane ke liye apne Super Admin se sampark karein.
              </p>
            </div>
          </div>

          <div className="pt-2 flex items-center justify-center gap-3">
            <a
              href={`https://wa.me/?text=${encodeURIComponent(`Namaste Super Admin ji, please enable 'OTA Channel Sync' module for my hotel '${targetHostel.name}'.`)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition-all cursor-pointer"
            >
              <MessageSquare size={14} />
              <span>Contact Super Admin for Activation</span>
            </a>
          </div>
        </div>
      </div>
    );
  }

  // 🟢 ACTIVE STATE: When OTA Sync is enabled for this property
  return (
    <div className="space-y-5 max-w-5xl mx-auto py-2 px-2 sm:px-4">
      {/* Property Switcher (if owner has multiple hotels) */}
      {hostels.length > 1 && user?.role === 'admin' && (
        <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Building size={16} className="text-indigo-600" />
            <span className="text-xs font-black text-slate-800">Active Property:</span>
            <span className="text-xs font-bold text-slate-600">{targetHostel.name}</span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 font-medium">Switch Hotel:</span>
            <select
              value={targetHostel._id}
              onChange={(e) => setGlobalProperty && setGlobalProperty(e.target.value)}
              className="text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-slate-900 outline-none cursor-pointer"
            >
              {hostels.map(h => (
                <option key={h._id} value={h._id}>
                  {h.name} {h.otaSyncEnabled ? '(OTA ON)' : '(OTA OFF)'}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Embedded Full-Page OTA Hub */}
      <OtaSyncModal
        hostel={targetHostel}
        isOpen={true}
        embedded={true}
        onClose={() => navigate(-1)}
      />
    </div>
  );
};

export default OtaSyncPage;
