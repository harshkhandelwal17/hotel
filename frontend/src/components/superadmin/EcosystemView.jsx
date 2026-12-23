import React, { useState } from 'react';
import { 
  Crown, Building, Users, Mail, Phone, LogIn, KeyRound, 
  Pencil, Plus, Lock, Unlock, Sparkles, MessageSquare, 
  Shirt, ShieldCheck, ArrowRight, ExternalLink, Calendar, CheckCircle2, AlertTriangle, Clock,
  Network, Briefcase, BookOpen, UtensilsCrossed, Globe, Mic, Trash2
} from 'lucide-react';

const EcosystemView = ({ 
  owners = [], 
  hostels = [], 
  users = [], 
  salesAgents = [],
  onAssignSalesAgent,
  onImpersonate, 
  onResetPassword, 
  onEditUser, 
  onToggleUserStatus,
  onDeleteUser,
  onOpenAddProperty, 
  onOpenPlanModal, 
  onEditProperty, 
  onDeleteHostel,
  onToggleHostelStatus, 
  onToggleAiOcr, 
  onToggleWhatsAppSync, 
  onToggleWhatsAppAutoSend,
  onToggleLaundry,
  onToggleDailyRegister,
  onToggleRestaurantPos,
  onToggleDigitalAadhaar,
  onToggleOtaSync,
  onToggleAiVoice,
  onToggleBanquet,
  onToggleWebsite,
  onOpenOtaSync,
  onOpenCreateStaffForHotel,
  onOpenCreateOwner,
  onOpenRegisterProperty,
  onOpenOnboardingWizard,
  impersonating = false,
  quickFilter = 'all'
}) => {
  const [salesFilter, setSalesFilter] = useState('all');

  const getRenewalWhatsAppUrl = (owner, hotel) => {
    const phone = owner.phone ? owner.phone.replace(/\D/g, '').slice(-10) : '';
    if (!phone) return null;
    const daysRemaining = hotel.daysRemaining !== undefined ? hotel.daysRemaining : 0;
    const endDate = hotel.planEndDate ? new Date(hotel.planEndDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    
    const msg = [
      `🏨 *NexisParkX Hotel SaaS - Subscription Update*`,
      `──────────────────────`,
      `Namaste *${owner.name}* ji,`,
      `This is a friendly reminder regarding your hotel software subscription for *${hotel.name}*.`,
      `📦 *Plan:* ${hotel.plan?.toUpperCase() || 'Starter'} (₹${(hotel.planPrice || 0).toLocaleString()} / ${hotel.billingCycle || 'mo'})`,
      hotel.isExpired 
        ? `⚠️ *Status:* Subscription has Expired.` 
        : `📅 *Expiry Date:* ${endDate} (${daysRemaining} days remaining).`,
      `──────────────────────`,
      `Please contact Super Admin to renew your subscription and ensure continuous front desk operations without disruption.`,
      `Thank you! ✨`
    ].join('\n');

    return `https://wa.me/91${phone}?text=${encodeURIComponent(msg)}`;
  };

  // Filter hostels if a quick filter or sales filter is active
  const filterHotel = (h) => {
    if (quickFilter === 'active' && (h.isActive === false || h.isExpired || h.planStatus === 'trial')) return false;
    if (quickFilter === 'expiringSoon' && !(h.daysRemaining >= 0 && h.daysRemaining <= 7 && !h.isExpired)) return false;
    if (quickFilter === 'expired' && !h.isExpired) return false;
    if (quickFilter === 'locked' && h.isActive !== false) return false;

    if (salesFilter !== 'all') {
      const assignedId = (h.assignedSalesAgent?._id || h.assignedSalesAgent)?.toString();
      const onboardedId = (h.onboardedBy?._id || h.onboardedBy)?.toString();

      if (salesFilter === 'unassigned') {
        if (assignedId || onboardedId) return false;
      } else {
        if (assignedId !== salesFilter && onboardedId !== salesFilter) return false;
      }
    }

    return true;
  };

  return (
    <div className="space-y-6">
      {/* Ecosystem Header Card with Fast Actions & Sales Filter */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-2xs flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-800 flex items-center justify-center shrink-0">
            <Network size={20} />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">Hotel Business Hierarchy</h2>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Multi-tenant architecture: Owner ➔ Registered Properties ➔ Front Desk Staff
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 w-full lg:w-auto justify-between lg:justify-end flex-wrap">
          {salesAgents.length > 0 && (
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 shadow-2xs">
              <Briefcase size={13} className="text-slate-600 shrink-0" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 shrink-0">Filter By Sales Rep:</span>
              <select
                value={salesFilter}
                onChange={(e) => setSalesFilter(e.target.value)}
                className="bg-transparent font-bold text-xs text-slate-900 outline-none cursor-pointer"
              >
                <option value="all">All Portfolios ({hostels.length} Hotels)</option>
                <option value="unassigned">Direct / Unassigned ({hostels.filter(h => !(h.assignedSalesAgent || h.onboardedBy)).length})</option>
                {salesAgents.map(sa => {
                  const count = hostels.filter(h => 
                    (h.assignedSalesAgent?._id || h.assignedSalesAgent)?.toString() === sa._id.toString() ||
                    (h.onboardedBy?._id || h.onboardedBy)?.toString() === sa._id.toString()
                  ).length;
                  return (
                    <option key={sa._id} value={sa._id}>
                      {sa.name} ({count} Hotels)
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          <button
            onClick={() => onOpenOnboardingWizard ? onOpenOnboardingWizard() : (onOpenRegisterProperty && onOpenRegisterProperty())}
            className="px-3 py-1.5 bg-slate-950 hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer shrink-0"
            title="Launch Fast Client Onboarding Wizard"
          >
            <Sparkles size={13} className="text-amber-300" />
            <span>+ Onboard Hotel</span>
          </button>
        </div>
      </div>

      {/* Calculate visible owners matching active status and rep filters */}
      {(() => {
        const displayedOwners = owners.map(owner => {
          let ownerProps = hostels.filter(h => (h.owner?._id || h.owner) === owner._id);
          const totalPropsCount = ownerProps.length;
          if (quickFilter !== 'all' || salesFilter !== 'all') {
            ownerProps = ownerProps.filter(filterHotel);
          }
          return { owner, ownerProps, totalPropsCount };
        }).filter(item => (quickFilter === 'all' && salesFilter === 'all') || item.ownerProps.length > 0);

        const ownerIdsSet = new Set(owners.map(o => String(o._id)));
        const orphanHostels = hostels.filter(h => !ownerIdsSet.has(String(h.owner?._id || h.owner || '')));
        const visibleOrphans = (quickFilter !== 'all' || salesFilter !== 'all') ? orphanHostels.filter(filterHotel) : orphanHostels;

        if (displayedOwners.length === 0 && visibleOrphans.length === 0) {
          const filterLabel = quickFilter === 'active' ? 'Active Paid' :
                              quickFilter === 'expiringSoon' ? 'Expiring Soon' :
                              quickFilter === 'expired' ? 'Expired' :
                              quickFilter === 'locked' ? 'Locked / Inactive' : quickFilter;
          return (
            <div className="p-12 text-center bg-white rounded-2xl border border-slate-200 text-slate-400">
              <Building size={36} className="mx-auto mb-2 opacity-30 text-slate-400" />
              <p className="font-bold text-slate-700 text-sm">
                {quickFilter !== 'all' 
                  ? `No properties match the "${filterLabel}" status filter`
                  : salesFilter !== 'all'
                  ? 'No properties found for the selected sales representative'
                  : 'No hotel owners found matching search criteria'}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                {quickFilter !== 'all' || salesFilter !== 'all'
                  ? 'Switch back to "All Properties" or "All Portfolios" to view your complete hotel hierarchy.'
                  : 'Create a new hotel owner account using the button above to begin onboarding.'}
              </p>
            </div>
          );
        }

        return (
          <>
            {displayedOwners.map(({ owner, ownerProps, totalPropsCount }) => {
          const totalRevenueForOwner = ownerProps.reduce((sum, h) => sum + (Number(h.planPrice) || 0), 0);
          const propContact = ownerProps.find(p => p.contactNumber && p.contactNumber !== 'N/A' && p.contactNumber.trim() !== '')?.contactNumber;
          const displayPhone = owner.phone || propContact || '';

          return (
            <div key={owner._id} className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden transition-all hover:border-slate-300">
              {/* 👑 OWNER BANNER ROW */}
              <div className="p-5 sm:p-6 bg-slate-900 text-white flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-11 h-11 rounded-xl bg-slate-800 text-slate-200 border border-slate-700 flex items-center justify-center font-bold text-base shrink-0">
                    {owner.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base sm:text-lg font-bold tracking-tight truncate">{owner.name}</h3>
                      <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 border border-slate-700 flex items-center gap-1">
                        <Crown size={10} className="text-slate-400" />
                        <span>Hotel Owner</span>
                      </span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-slate-800 text-slate-300">
                        {totalPropsCount} {totalPropsCount === 1 ? 'Property' : 'Properties'}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-xs text-slate-400 font-medium mt-1.5 flex-wrap">
                      <span className="flex items-center gap-1 text-slate-300 font-medium truncate max-w-[200px] sm:max-w-none">
                        <Mail size={12} className="text-slate-400 shrink-0" />
                        <span className="truncate">{owner.email}</span>
                      </span>
                      {displayPhone && (
                        <a href={`tel:${displayPhone}`} className="flex items-center gap-1 text-emerald-400 hover:underline font-mono font-medium">
                          <Phone size={12} />
                          {displayPhone}
                        </a>
                      )}
                      <span className="text-slate-400">
                        • SaaS Collections: <strong className="text-white">₹{totalRevenueForOwner.toLocaleString()}</strong>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Owner Actions */}
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0 w-full md:w-auto justify-start md:justify-end">
                  <button
                    onClick={(e) => onImpersonate(owner._id, e)}
                    disabled={impersonating || owner.isActive === false}
                    className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer disabled:opacity-50"
                    title={owner.isActive === false ? 'Account is locked' : 'Login directly into this Hotel Owner account'}
                  >
                    <LogIn size={13} />
                    <span>Login As Owner</span>
                  </button>

                  <button
                    onClick={() => onResetPassword(owner._id, owner.name)}
                    className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 rounded-xl transition-all cursor-pointer"
                    title="Reset Password to default (123456)"
                  >
                    <KeyRound size={14} />
                  </button>

                  <button
                    onClick={() => onEditUser(owner, displayPhone)}
                    className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 rounded-xl transition-all cursor-pointer"
                    title="Edit Owner Phone & Name"
                  >
                    <Pencil size={14} />
                  </button>

                  {onToggleUserStatus && (
                    <button
                      onClick={() => onToggleUserStatus(owner._id)}
                      className={`p-2 border border-slate-700 rounded-xl transition-all cursor-pointer ${
                        owner.isActive !== false
                          ? 'bg-slate-800 hover:bg-amber-900/60 text-amber-400'
                          : 'bg-emerald-900/60 hover:bg-emerald-800 text-emerald-300'
                      }`}
                      title={owner.isActive !== false ? 'Lock / Disable Owner Account' : 'Enable Owner Account'}
                    >
                      {owner.isActive !== false ? <Lock size={14} /> : <Unlock size={14} />}
                    </button>
                  )}

                  {onDeleteUser && (
                    <button
                      onClick={() => onDeleteUser(owner._id, owner.name, totalPropsCount)}
                      className="p-2 bg-slate-800 hover:bg-rose-900/70 text-rose-400 hover:text-rose-200 border border-slate-700 rounded-xl transition-all cursor-pointer"
                      title="Delete Owner Account"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}

                  <button
                    onClick={() => onOpenAddProperty(owner._id)}
                    className="px-3 py-1.5 bg-white text-slate-900 hover:bg-slate-100 rounded-xl text-xs font-bold transition-all flex items-center gap-1 cursor-pointer"
                  >
                    <Plus size={13} />
                    <span>Add Hotel</span>
                  </button>
                </div>
              </div>

              {/* 🏨 NESTED PROPERTIES */}
              <div className="p-5 sm:p-6 bg-slate-50/50">
                {ownerProps.length === 0 ? (
                  <div className="p-8 text-center border-2 border-dashed border-slate-200 rounded-2xl bg-white text-slate-400">
                    <Building size={32} className="mx-auto mb-2 opacity-40 text-slate-400" />
                    <p className="font-bold text-slate-700 text-sm">No properties registered under this owner yet</p>
                    <button
                      onClick={() => onOpenAddProperty(owner._id)}
                      className="mt-3 px-4 py-2 bg-slate-900 text-white text-xs font-bold rounded-xl hover:bg-slate-800 transition-all inline-flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95"
                    >
                      <Plus size={13} />
                      <span>Attach First Hotel</span>
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                    {ownerProps.map((h) => {
                      const now = new Date();
                      const endDate = h.planEndDate ? new Date(h.planEndDate) : null;
                      const isExpired = h.isExpired !== undefined ? h.isExpired : (h.planStatus === 'expired' || (endDate && endDate < now));
                      const daysRemaining = h.daysRemaining !== undefined ? h.daysRemaining : (endDate ? Math.ceil((endDate - now) / (1000 * 60 * 60 * 24)) : 0);
                      const staffList = h.staffMembers || users.filter(u => u.role === 'receptionist' && (u.assignedHostel?._id || u.assignedHostel) === h._id);
                      const waReminderUrl = getRenewalWhatsAppUrl(owner, h);

                      return (
                        <div key={h._id} className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs hover:border-slate-300 transition-all flex flex-col justify-between space-y-4">
                          {/* Property Header */}
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-base sm:text-lg">🏨</span>
                                  <h4 className="font-bold text-base text-slate-900 tracking-tight truncate">{h.name}</h4>
                                  <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                                    h.isActive !== false ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80' : 'bg-rose-50 text-rose-700 border border-rose-200/80'
                                  }`}>
                                    {h.isActive !== false ? 'Active' : 'Locked'}
                                  </span>
                                </div>
                                <p className="text-xs text-slate-500 font-medium mt-0.5 truncate">
                                  📍 {h.address || 'Address not recorded'} {h.contactNumber ? `• 📞 ${h.contactNumber}` : ''}
                                </p>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                {onOpenOtaSync && (
                                  <button
                                    onClick={() => onOpenOtaSync(h)}
                                    className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                                      h.otaSyncEnabled 
                                        ? 'text-indigo-600 bg-indigo-50 hover:bg-indigo-100' 
                                        : 'text-slate-400 hover:text-slate-900 hover:bg-slate-100'
                                    }`}
                                    title="OTA Channel & Calendar Sync"
                                  >
                                    <Globe size={13} />
                                  </button>
                                )}
                                <button
                                  onClick={() => onEditProperty(h)}
                                  className="p-1.5 text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                                  title="Edit Hotel Info"
                                >
                                  <Pencil size={13} />
                                </button>
                                <button
                                  onClick={() => onToggleHostelStatus(h._id, h.isActive)}
                                  className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                                    h.isActive !== false ? 'text-amber-600 hover:bg-amber-50' : 'text-emerald-600 hover:bg-emerald-50'
                                  }`}
                                  title={h.isActive !== false ? 'Lock / Deactivate Hotel' : 'Activate Hotel'}
                                >
                                  {h.isActive !== false ? <Lock size={13} /> : <Unlock size={13} />}
                                </button>
                                {onDeleteHostel && (
                                  <button
                                    onClick={() => onDeleteHostel(h._id, h.name)}
                                    className="p-1.5 text-rose-400 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                    title="Delete Hotel & All Data"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* SaaS Plan & Billing Card */}
                            <div className="mt-3 p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2 flex-wrap">
                              <div>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md border ${
                                    h.plan === 'demo'
                                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                                      : h.plan === 'yearly' || h.plan === 'annual'
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                      : 'bg-indigo-50 text-indigo-800 border-indigo-200'
                                  }`}>
                                    {h.plan === 'demo' ? '7-Day Free Trial' : h.plan === 'yearly' || h.plan === 'annual' ? 'Annual Plan' : 'Monthly Plan'}
                                  </span>
                                  <span className="text-xs font-bold text-slate-900">
                                    ₹{(h.planPrice !== undefined ? h.planPrice : (h.plan === 'demo' ? 0 : (h.plan === 'yearly' || h.plan === 'annual' ? 9600 : 1000))).toLocaleString()} <span className="text-[10px] text-slate-500 font-normal">/{h.billingCycle || 'mo'}</span>
                                  </span>
                                  {h.discountAmount > 0 && (
                                    <span className="text-[10px] text-emerald-600 font-bold bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                                      -₹{h.discountAmount}
                                    </span>
                                  )}
                                  {h.extraCharges > 0 && (
                                    <span className="text-[10px] text-blue-600 font-bold bg-blue-50 px-1.5 py-0.2 rounded border border-blue-200">
                                      +₹{h.extraCharges}
                                    </span>
                                  )}
                                </div>
                                <p className="text-[10px] text-slate-500 font-medium mt-1">
                                  {endDate ? `Expires: ${new Date(endDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : 'No expiry set'}
                                </p>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                  isExpired 
                                    ? 'bg-rose-50 text-rose-700 border border-rose-200' 
                                    : daysRemaining <= 7 
                                    ? 'bg-amber-50 text-amber-700 border border-amber-200' 
                                    : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                }`}>
                                  {isExpired ? '⚠️ Expired' : `${daysRemaining}d left`}
                                </span>

                                <button
                                  onClick={() => onOpenPlanModal(h)}
                                  className="px-2.5 py-1 text-[11px] font-bold text-slate-800 hover:text-black bg-white border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                                >
                                  Edit Plan
                                </button>

                                {waReminderUrl && (
                                  <a
                                    href={waReminderUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="p-1 px-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-bold flex items-center gap-1 transition-colors shadow-2xs"
                                    title="Send WhatsApp Renewal Reminder to Owner"
                                  >
                                    <MessageSquare size={10} />
                                    <span>Remind</span>
                                  </a>
                                )}
                              </div>
                            </div>

                            {/* 💼 Sales Representative / Account Manager Assignment */}
                            <div className="mt-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <Briefcase size={12} className="text-slate-500 shrink-0" />
                                <span className="text-[11px] font-medium text-slate-500">Sales Rep:</span>
                                <span className="text-[11px] font-bold text-slate-900 truncate">
                                  {h.assignedSalesAgent?.name || h.onboardedBy?.name || 'Direct (No Rep)'}
                                </span>
                                {h.assignedSalesAgent && (
                                  <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 shrink-0">
                                    Assigned
                                  </span>
                                )}
                                {h.onboardedBy && !h.assignedSalesAgent && (
                                  <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 shrink-0">
                                    Onboarded
                                  </span>
                                )}
                              </div>

                              {onAssignSalesAgent && (
                                <select
                                  value={h.assignedSalesAgent?._id || (typeof h.assignedSalesAgent === 'string' ? h.assignedSalesAgent : '')}
                                  onChange={(e) => onAssignSalesAgent(h._id, e.target.value)}
                                  className="px-2 py-1 bg-white border border-slate-200 rounded-lg text-[10px] font-bold text-slate-800 outline-none focus:ring-1 focus:ring-black cursor-pointer shadow-2xs"
                                  title="Assign or reassign hotel to a Sales Executive"
                                >
                                  <option value="">— Direct / None —</option>
                                  {salesAgents.map(sa => (
                                    <option key={sa._id} value={sa._id}>
                                      {sa.name}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>

                            {/* Live Stats: Rooms & Active Guests */}
                            <div className="mt-3 grid grid-cols-2 gap-2 text-center text-xs">
                              <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                                <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">Rooms / Limit</span>
                                <div className="flex items-center justify-center gap-1.5 mt-0.5">
                                  <span className="font-bold text-slate-900 text-sm">
                                    {h.roomCount || 0} / {h.maxRooms || 20}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => onEditProperty(h)}
                                    className="text-[10px] font-bold text-indigo-600 hover:underline cursor-pointer"
                                    title="Edit Max Rooms Limit"
                                  >
                                    Edit
                                  </button>
                                </div>
                              </div>
                              <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                                <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">Active Stays</span>
                                <span className="font-bold text-slate-900 text-sm">{h.activeStaysCount || 0} Checked In</span>
                              </div>
                            </div>

                            {/* Feature Toggles */}
                            <div className="mt-3 flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 text-[10px]">
                              {onToggleAiVoice && (
                                <button
                                  onClick={() => onToggleAiVoice(h._id)}
                                  className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 transition-all cursor-pointer ${
                                    h.aiVoiceEnabled
                                      ? 'bg-emerald-600 text-white shadow-xs ring-1 ring-emerald-700/20'
                                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200/80'
                                  }`}
                                  title="Enable or disable NX AI Voice Assistant for this hotel"
                                >
                                  <Mic size={11} />
                                  <span>AI Voice: {h.aiVoiceEnabled ? 'ON' : 'OFF'}</span>
                                </button>
                              )}

                              <button
                                onClick={() => onToggleAiOcr(h._id)}
                                className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition-all cursor-pointer ${
                                  h.aiOcrEnabled ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                                }`}
                              >
                                <Sparkles size={11} />
                                <span>AI Scanner: {h.aiOcrEnabled ? 'ON' : 'OFF'}</span>
                              </button>

                              <button
                                onClick={() => onToggleWhatsAppSync(h._id)}
                                className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition-all cursor-pointer ${
                                  h.whatsappSyncEnabled ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                                }`}
                              >
                                <MessageSquare size={11} />
                                <span>WhatsApp: {h.whatsappSyncEnabled ? 'ON' : 'OFF'}</span>
                              </button>

                              {onToggleWhatsAppAutoSend && (
                                <button
                                  onClick={() => onToggleWhatsAppAutoSend(h._id)}
                                  className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition-all cursor-pointer ${
                                    h.whatsappAutoSendEnabled ? 'bg-emerald-700 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                                  }`}
                                  title="Enable or disable Automatic WhatsApp Guest Messages & PDF Vouchers/Bills"
                                >
                                  <MessageSquare size={11} />
                                  <span>Auto Msg: {h.whatsappAutoSendEnabled ? 'ON' : 'OFF'}</span>
                                </button>
                              )}

                              <button
                                onClick={() => onToggleLaundry(h._id)}
                                className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition-all cursor-pointer ${
                                  h.laundryEnabled ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                                }`}
                              >
                                <Shirt size={11} />
                                <span>Laundry: {h.laundryEnabled ? 'ON' : 'OFF'}</span>
                              </button>

                              {onToggleDailyRegister && (
                                <button
                                  onClick={() => onToggleDailyRegister(h._id)}
                                  className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition-all cursor-pointer ${
                                    h.dailyRegisterEnabled ? 'bg-amber-600 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                                  }`}
                                  title="Toggle Daily Register (रोकड़ बही)"
                                >
                                  <BookOpen size={11} />
                                  <span>Register: {h.dailyRegisterEnabled ? 'ON' : 'OFF'}</span>
                                </button>
                              )}

                              {onToggleRestaurantPos && (
                                <button
                                  onClick={() => onToggleRestaurantPos(h._id)}
                                  className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition-all cursor-pointer ${
                                    h.restaurantPosEnabled ? 'bg-orange-600 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                                  }`}
                                  title="Toggle Restaurant & Food POS"
                                >
                                  <UtensilsCrossed size={11} />
                                  <span>POS: {h.restaurantPosEnabled ? 'ON' : 'OFF'}</span>
                                </button>
                              )}

                              {onToggleBanquet && (
                                <button
                                  onClick={() => onToggleBanquet(h._id)}
                                  className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition-all cursor-pointer ${
                                    h.banquetEnabled ? 'bg-purple-600 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                                  }`}
                                  title="Toggle Banquet & Conference Hall module"
                                >
                                  <Sparkles size={11} />
                                  <span>Banquet: {h.banquetEnabled ? 'ON' : 'OFF'}</span>
                                </button>
                              )}
                              {onToggleWebsite && (
                                <button
                                  onClick={() => onToggleWebsite(h._id)}
                                  className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition-all cursor-pointer ${
                                    h.websiteEnabled !== false ? 'bg-amber-700 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                                  }`}
                                  title="Toggle Direct Hotel Website & Razorpay Booking Engine"
                                >
                                  <Globe size={11} />
                                  <span>Site: {h.websiteEnabled !== false ? 'ON' : 'OFF'}</span>
                                </button>
                              )}

                              {onToggleDigitalAadhaar && (
                                <button
                                  onClick={() => onToggleDigitalAadhaar(h._id)}
                                  className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition-all cursor-pointer ${
                                    h.digitalAadhaarEnabled ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                                  }`}
                                  title="UIDAI Secure QR Verification Audit"
                                >
                                  <ShieldCheck size={11} />
                                  <span>UIDAI QR: {h.digitalAadhaarEnabled ? 'ON' : 'OFF'}</span>
                                </button>
                              )}

                              {onToggleOtaSync && (
                                <button
                                  onClick={() => onToggleOtaSync(h._id)}
                                  className={`px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition-all cursor-pointer ${
                                    h.otaSyncEnabled ? 'bg-indigo-600 text-white shadow-xs' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                                  }`}
                                  title="Toggle MakeMyTrip & OTA Channel Sync (Zero Cost)"
                                >
                                  <Globe size={11} />
                                  <span>OTA: {h.otaSyncEnabled ? 'ON' : 'OFF'}</span>
                                </button>
                              )}

                              {onOpenOtaSync && (
                                <button
                                  onClick={() => onOpenOtaSync(h)}
                                  className="px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition-all cursor-pointer bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 shadow-2xs"
                                  title="Open OTA iCal & Channel Setup"
                                >
                                  <ExternalLink size={10} />
                                  <span>OTA Setup</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {/* 👥 FRONT DESK STAFF ASSIGNED TO THIS HOTEL */}
                          <div className="pt-3 border-t border-slate-100">
                            <div className="flex items-center justify-between mb-2">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                                <Users size={12} className="text-slate-700" />
                                <span>Front Desk Staff ({staffList.length})</span>
                              </span>
                              <button
                                onClick={() => onOpenCreateStaffForHotel(h._id)}
                                className="text-[10px] font-bold text-slate-900 hover:text-slate-700 transition-colors cursor-pointer"
                              >
                                + Add Receptionist
                              </button>
                            </div>

                            {staffList.length === 0 ? (
                              <p className="text-[11px] text-slate-400 italic">No receptionists created for this hotel yet.</p>
                            ) : (
                              <div className="flex flex-wrap gap-1.5">
                                {staffList.map((sm) => (
                                  <div key={sm._id} className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-50 border border-slate-200/80 rounded-lg text-xs font-semibold text-slate-800">
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                    <span className="truncate max-w-[110px]">{sm.name}</span>
                                    {sm.phone && (
                                      <a href={`tel:${sm.phone}`} className="text-[10px] text-slate-500 hover:text-slate-900 font-mono">
                                        📞 {sm.phone}
                                      </a>
                                    )}
                                    <button
                                      onClick={(e) => onImpersonate(sm._id, e)}
                                      disabled={impersonating || sm.isActive === false}
                                      className="text-[10px] font-bold text-slate-900 hover:underline ml-1 cursor-pointer disabled:opacity-40"
                                      title={sm.isActive === false ? 'Account is deactivated' : `Login as ${sm.name}`}
                                    >
                                      Login
                                    </button>
                                    {onToggleUserStatus && (
                                      <button
                                        type="button"
                                        onClick={() => onToggleUserStatus(sm._id)}
                                        className={`p-0.5 rounded cursor-pointer ${sm.isActive !== false ? 'text-amber-600 hover:bg-amber-50' : 'text-emerald-600 hover:bg-emerald-50'}`}
                                        title={sm.isActive !== false ? 'Disable staff' : 'Enable staff'}
                                      >
                                        {sm.isActive !== false ? <Lock size={10} /> : <Unlock size={10} />}
                                      </button>
                                    )}
                                    {onDeleteUser && (
                                      <button
                                        type="button"
                                        onClick={() => onDeleteUser(sm._id, sm.name)}
                                        className="p-0.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded cursor-pointer"
                                        title={`Delete receptionist ${sm.name}`}
                                      >
                                        <Trash2 size={10} />
                                      </button>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
            })}

            {visibleOrphans.length > 0 && (
              <div className="bg-amber-50/70 rounded-2xl border border-amber-300 p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-black text-amber-950 flex items-center gap-2">
                      <AlertTriangle size={15} className="text-amber-600" />
                      <span>Unassigned / Orphaned Properties ({visibleOrphans.length})</span>
                    </h3>
                    <p className="text-xs text-amber-800">Properties whose owner account is missing. Reassign an owner via Edit Info or delete safely.</p>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {visibleOrphans.map((h) => (
                    <div key={h._id} className="bg-white rounded-xl border border-amber-200 p-3.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-black text-sm text-slate-900 truncate">{h.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {h.roomCount || 0} / {h.maxRooms || 20} Rooms • {h.contactNumber || 'No phone'}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => onEditProperty(h)}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[10px] font-bold cursor-pointer"
                        >
                          Assign Owner / Edit
                        </button>
                        {onDeleteHostel && (
                          <button
                            onClick={() => onDeleteHostel(h._id, h.name)}
                            className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                            title="Delete Property"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        );
      })()}
    </div>
  );
};

export default EcosystemView;
