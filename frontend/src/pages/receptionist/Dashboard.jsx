import { useState, useEffect, useCallback, useContext, useMemo, useRef } from 'react';
import { useOutletContext, Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { format, isPast, isToday } from 'date-fns';
import { 
  Users, 
  BedDouble, 
  CalendarCheck, 
  Clock, 
  CreditCard, 
  ChevronRight, 
  AlertTriangle, 
  PlusCircle, 
  RefreshCw, 
  Phone, 
  Banknote,
  Search,
  CheckCircle2,
  User,
  MessageSquare,
  Sparkles,
  X,
  CalendarRange,
  ArrowUpRight
} from 'lucide-react';
import { AuthContext } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { apiCache, prefetchRoute } from '../../utils/apiCache';
import { getStayWhatsAppUrl } from '../../utils/whatsapp';
import { COMPANY_SUPPORT } from '../../config/support';

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';

const SkeletonCard = () => (
  <div className="bg-white p-5 rounded-2xl shadow-2xs border border-gray-200/80 animate-pulse space-y-3">
    <div className="h-3.5 w-20 bg-gray-200 rounded" />
    <div className="h-8 w-24 bg-gray-200 rounded" />
    <div className="h-3 w-32 bg-gray-100 rounded" />
  </div>
);

const ReceptionistDashboard = () => {
  const { user } = useContext(AuthContext);
  const { t, isHindi } = useLanguage();
  const navigate = useNavigate();

  useEffect(() => {
    if (user?.role === 'superadmin') {
      navigate('/superadmin', { replace: true });
    }
  }, [user, navigate]);

  const [stats, setStats] = useState(null);
  const [recentStays, setRecentStays] = useState([]);
  const [activeReservations, setActiveReservations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hostels, setHostels] = useState([]);
  const [now, setNow] = useState(new Date());
  const [guestSearch, setGuestSearch] = useState('');
  const [activeFilterTab, setActiveFilterTab] = useState('all'); // 'all' | 'overdue' | 'dueToday' | 'dueBalance'
  const searchInputRef = useRef(null);
  const { globalProperty } = useOutletContext() || { globalProperty: 'all' };

  // Quick keyboard shortcut: '/' to focus guest/room search, 'Escape' to clear
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape' && document.activeElement === searchInputRef.current) {
        setGuestSearch('');
        searchInputRef.current?.blur();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Live clock
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  const fetchDashboardData = useCallback(async (showRefreshing = false) => {
    if (showRefreshing) setRefreshing(true);
    const cacheKey = `dashboard_${globalProperty}`;
    const cached = apiCache.get(cacheKey);
    if (cached && !showRefreshing) {
      setStats(cached.stats);
      setRecentStays(cached.stays);
      setActiveReservations(cached.reservations || []);
      setLoading(false);
    } else if (!cached && !stats) {
      setLoading(true);
    }

    try {
      const propQuery = globalProperty !== 'all' ? `?hostel=${globalProperty}` : '';
      const ampQuery = globalProperty !== 'all' ? `&hostel=${globalProperty}` : '';
      const [statsRes, staysRes, hostelsRes, resvRes] = await Promise.all([
        axios.get(`${API}/api/reports/dashboard${propQuery}`),
        axios.get(`${API}/api/stays?status=Active${ampQuery}`),
        axios.get(`${API}/api/hostels`).catch(() => ({ data: { data: [] } })),
        axios.get(`${API}/api/reservations?status=Active${ampQuery}`).catch(() => ({ data: { data: [] } }))
      ]);
      const newStats = statsRes.data.data;
      const newStays = staysRes.data.data || [];
      const hostelList = hostelsRes.data?.data || [];
      const newReservations = resvRes.data?.data || [];
      setHostels(hostelList);
      apiCache.set(cacheKey, { stats: newStats, stays: newStays, reservations: newReservations });
      apiCache.set(`stays_active_${globalProperty}`, newStays);
      setStats(newStats);
      setRecentStays(newStays);
      setActiveReservations(newReservations);
    } catch (error) {
      console.error(error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [globalProperty]);

  useEffect(() => {
    fetchDashboardData().then(() => {
      // Silently warm Check-In JS chunk + rooms cache right after Dashboard finishes loading
      setTimeout(() => prefetchRoute('/checkin', globalProperty), 200);
    });
  }, [fetchDashboardData, globalProperty]);
  useEffect(() => {
    const h = () => fetchDashboardData(false);
    window.addEventListener('propertyChanged', h);
    window.addEventListener('hotelDataInvalidated', h);
    return () => {
      window.removeEventListener('propertyChanged', h);
      window.removeEventListener('hotelDataInvalidated', h);
    };
  }, [fetchDashboardData]);

  const overdueStays = useMemo(() => {
    return recentStays.filter(s => isPast(new Date(s.expectedCheckOutDate)));
  }, [recentStays]);

  const dueTodayStays = useMemo(() => {
    return recentStays.filter(s => isToday(new Date(s.expectedCheckOutDate)));
  }, [recentStays]);

  const pendingDuesStays = useMemo(() => {
    return recentStays.filter(s => (Number(s.totalAmount || 0) - Number(s.paidAmount || 0)) > 0);
  }, [recentStays]);

  const expectedArrivals = useMemo(() => {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const tomorrowEnd = new Date(todayStart.getTime() + 36 * 3600000);
    return (activeReservations || []).filter((rv) => {
      if (!['Confirmed', 'Tentative'].includes(rv.status)) return false;
      const inD = new Date(rv.checkInDate);
      const outD = new Date(rv.checkOutDate);
      return inD <= tomorrowEnd && outD > new Date();
    });
  }, [activeReservations]);

  // Filtered in-house stays based on search & tab
  const filteredStays = useMemo(() => {
    return recentStays.filter(stay => {
      // Tab filter
      if (activeFilterTab === 'overdue' && !isPast(new Date(stay.expectedCheckOutDate))) return false;
      if (activeFilterTab === 'dueToday' && !isToday(new Date(stay.expectedCheckOutDate))) return false;
      if (activeFilterTab === 'dueBalance' && (Number(stay.totalAmount || 0) - Number(stay.paidAmount || 0)) <= 0) return false;

      // Search query
      if (!guestSearch.trim()) return true;
      const q = guestSearch.toLowerCase().trim();
      const name = (stay.guest?.fullName || '').toLowerCase();
      const phone = (stay.guest?.mobileNumber || '').toLowerCase();
      const room = (stay.room?.roomNumber || '').toLowerCase();
      return name.includes(q) || phone.includes(q) || room.includes(q);
    });
  }, [recentStays, activeFilterTab, guestSearch]);

  const currentHostel = useMemo(() => {
    if (!hostels || hostels.length === 0) return null;
    if (globalProperty !== 'all') {
      return hostels.find(h => h._id === globalProperty) || hostels[0];
    }
    return hostels[0];
  }, [hostels, globalProperty]);

  const subscriptionStatus = useMemo(() => {
    if (!currentHostel) return null;
    const now = new Date();
    const endDate = currentHostel.planEndDate ? new Date(currentHostel.planEndDate) : null;
    const isExpired = currentHostel.isExpired !== undefined 
      ? currentHostel.isExpired 
      : (currentHostel.planStatus === 'expired' || (endDate && endDate < now));
    const daysRemaining = currentHostel.daysRemaining !== undefined 
      ? currentHostel.daysRemaining 
      : (endDate ? Math.ceil((endDate - now) / (1000 * 60 * 60 * 24)) : 0);
    const isTrial = currentHostel.plan === 'demo' || currentHostel.planStatus === 'trial';

    const repPhone = currentHostel.assignedSalesAgent?.phone || currentHostel.onboardedBy?.phone || COMPANY_SUPPORT.phone;
    const repName = currentHostel.assignedSalesAgent?.name || currentHostel.onboardedBy?.name || 'Support Team';
    const cleanRep = repPhone.replace(/\D/g, '').slice(-10) || COMPANY_SUPPORT.phone;

    const waMsg = [
      `🏨 *NXHotel Software - Subscription Activation / Renewal*`,
      `Namaste *${repName}*,`,
      `I would like to activate / renew the subscription for our hotel *${currentHostel.name}*.`,
      `• Current Plan: ${isTrial ? '7-Day Free Trial' : (currentHostel.plan?.toUpperCase() || 'Monthly Plan')}`,
      `• Days Left: ${daysRemaining} days`,
      `Please assist with payment and plan activation. Thank you!`
    ].join('\n');

    const waUrl = `https://wa.me/91${cleanRep}?text=${encodeURIComponent(waMsg)}`;

    if (isExpired) {
      return {
        type: 'expired',
        title: 'Software Subscription Expired',
        badge: 'Action Required',
        description: 'Plan expired. Renew now to resume check-ins and billing.',
        waUrl
      };
    }

    if (isTrial) {
      return {
        type: 'trial',
        title: 'Free 7-Day Live Trial Active',
        badge: `${Math.max(0, daysRemaining)} Days Left`,
        description: 'All features active during trial.',
        waUrl
      };
    }

    if (daysRemaining <= 3 && daysRemaining >= 0) {
      return {
        type: 'expiringSoon',
        title: 'Subscription Expiring Soon',
        badge: `${daysRemaining} Days Left`,
        description: `Expires on ${endDate ? endDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : 'soon'}. Renew to avoid interruption.`,
        waUrl
      };
    }

    return null;
  }, [currentHostel]);

  if (loading && !stats) {
    return (
      <div className="space-y-6 sm:space-y-8 animate-in fade-in duration-300 w-full mx-auto pb-12">
        <div className="h-10 w-64 bg-gray-200 rounded-xl animate-pulse" />
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
          {[...Array(6)].map((_, i) => <SkeletonCard key={i} />)}
        </div>
        <div className="h-96 bg-gray-200 rounded-2xl animate-pulse" />
      </div>
    );
  }

  const totalRooms = stats?.totalRooms || ((stats?.occupiedRooms || 0) + (stats?.availableRooms || 0));
  const occupancyRate = stats ? Math.round((stats.occupiedRooms / (totalRooms || 1)) * 100) : 0;

  const getGreeting = () => {
    const hour = now.getHours();
    if (hour < 12) return t('dashboard.greetingMorning', 'Good Morning');
    if (hour < 17) return t('dashboard.greetingAfternoon', 'Good Afternoon');
    return t('dashboard.greetingEvening', 'Good Evening');
  };

  return (
    <div className="space-y-5 sm:space-y-6 animate-in fade-in duration-300 w-full mx-auto pb-12">
      
      {/* ─── Executive Greeting & Quick-Action Bar ─── */}
      <div className="bg-white rounded-2xl border border-slate-200/90 px-4 py-3.5 sm:px-5 sm:py-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-lg sm:text-2xl font-black text-slate-950 tracking-tight flex items-center gap-1.5">
              <span>{getGreeting()},</span>
              <span className="text-slate-600 font-bold">{user?.name || 'Reception'}</span>
              <span>👋</span>
            </h1>
            <span className="text-[11px] font-bold bg-emerald-50 text-emerald-800 px-2.5 py-0.5 rounded-full border border-emerald-200/80 inline-flex items-center gap-1.5 shadow-2xs tabular-nums">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              {stats?.occupiedRooms || 0}/{totalRooms} {t('dashboard.occupiedSummary', 'rooms occupied')} · {occupancyRate}%
            </span>
          </div>
          <p className="text-xs text-slate-400 font-semibold mt-0.5">
            {format(now, 'EEEE, dd MMMM yyyy')} • {format(now, 'hh:mm a')}
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button 
            type="button"
            onClick={() => fetchDashboardData(true)} 
            className={`p-2.5 text-slate-600 hover:text-slate-950 bg-slate-50 hover:bg-slate-100 border border-slate-200/90 rounded-xl transition-all cursor-pointer ${refreshing ? 'animate-spin' : ''}`}
            title={t('common.refresh', 'Refresh')}
          >
            <RefreshCw size={15} />
          </button>

          <Link
            to="/calendar"
            onMouseEnter={() => prefetchRoute('/calendar', globalProperty)}
            className="px-3 py-2 bg-slate-50 hover:bg-slate-100 text-slate-700 hover:text-slate-950 border border-slate-200/90 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <CalendarRange size={14} className="text-indigo-600" />
            <span>{isHindi ? 'कैलेंडर' : 'Calendar'}</span>
          </Link>

          <Link 
            to="/checkin"
            onMouseEnter={() => prefetchRoute('/checkin', globalProperty)}
            onTouchStart={() => prefetchRoute('/checkin', globalProperty)}
            className="px-4 py-2 bg-slate-950 hover:bg-black text-white rounded-xl font-black tracking-wide text-xs shadow-sm transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer"
          >
            <PlusCircle size={14} className="text-emerald-400" />
            <span>{t('dashboard.checkIn', 'New Check-In')}</span>
          </Link>
        </div>
      </div>

      {/* ─── ⏳ Subscription / Trial Expiry Banner ─── */}
      {subscriptionStatus && (
        <div className={`rounded-2xl p-3.5 sm:p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs transition-all ${
          subscriptionStatus.type === 'expired'
            ? 'bg-rose-50 border-rose-200 text-rose-950'
            : subscriptionStatus.type === 'trial'
            ? 'bg-amber-50/90 border-amber-200 text-amber-950'
            : 'bg-indigo-50 border-indigo-200 text-indigo-950'
        }`}>
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              subscriptionStatus.type === 'expired'
                ? 'bg-rose-600 text-white'
                : subscriptionStatus.type === 'trial'
                ? 'bg-amber-500 text-white'
                : 'bg-indigo-600 text-white'
            }`}>
              <Sparkles size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-black uppercase tracking-wide">
                  {subscriptionStatus.title}
                </span>
                <span className={`text-[10px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider ${
                  subscriptionStatus.type === 'expired'
                    ? 'bg-rose-600 text-white'
                    : subscriptionStatus.type === 'trial'
                    ? 'bg-amber-200 text-amber-900 border border-amber-300'
                    : 'bg-indigo-200 text-indigo-900 border border-indigo-300'
                }`}>
                  {subscriptionStatus.badge}
                </span>
              </div>
              <p className="text-xs font-medium mt-0.5 opacity-90 truncate sm:whitespace-normal">
                {subscriptionStatus.description}
              </p>
            </div>
          </div>

          {subscriptionStatus.waUrl && (
            <a
              href={subscriptionStatus.waUrl}
              target="_blank"
              rel="noreferrer"
              className={`px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-2xs flex items-center justify-center gap-1.5 shrink-0 cursor-pointer active:scale-95 text-white ${
                subscriptionStatus.type === 'expired'
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : subscriptionStatus.type === 'trial'
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-indigo-600 hover:bg-indigo-700'
              }`}
            >
              <MessageSquare size={13} />
              <span>{subscriptionStatus.type === 'trial' ? 'Upgrade to Paid Plan' : 'Renew Subscription'}</span>
            </a>
          )}
        </div>
      )}

      {/* ─── Urgent Overdue Checkout Banner ─── */}
      {overdueStays.length > 0 && (
        <div className="bg-red-50/90 border border-red-200 rounded-2xl p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 bg-red-600 text-white rounded-xl flex items-center justify-center shrink-0 shadow-2xs">
              <AlertTriangle size={16} className="animate-pulse" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-black text-red-950 uppercase tracking-wide">
                  {overdueStays.length} {t('dashboard.overdueBanner', 'Checkout(s) Overdue')}
                </span>
                <span className="text-[9px] font-black bg-red-600 text-white px-1.5 py-0.2 rounded uppercase tracking-wider">
                  {t('common.actionRequired', 'Action Required')}
                </span>
              </div>
              <p className="text-xs text-red-800 font-medium mt-0.5 truncate">
                Rooms: {overdueStays.map(s => `Room ${s.room?.roomNumber} (${s.guest?.fullName || 'Guest'})`).join(' • ')}
              </p>
            </div>
          </div>

          <Link 
            to="/checkouts" 
            className="self-start sm:self-auto px-3.5 py-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-black uppercase tracking-wider rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <span>{t('dashboard.processCheckouts', 'Process Checkouts')}</span>
            <ChevronRight size={13} />
          </Link>
        </div>
      )}

      {/* ─── KPI Metrics Grid (Clean Executive Cards) ─── */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-3.5">
        
        {/* 1. Occupied */}
        <Link
          to="/rooms"
          className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] hover:shadow-[0_10px_24px_-10px_rgba(15,23,42,0.14)] hover:border-slate-300 hover:-translate-y-0.5 flex flex-col justify-between transition-all group cursor-pointer"
        >
          <div>
            <div className="flex justify-between items-center mb-2.5">
              <span className="text-[11px] font-bold text-slate-500 tracking-wide">{t('dashboard.occupiedTitle', 'Occupied')}</span>
              <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 group-hover:bg-slate-900 group-hover:text-white flex items-center justify-center transition-colors">
                <BedDouble size={15} />
              </div>
            </div>
            <div className="flex items-baseline gap-1.5 tabular-nums">
              <span className="text-2xl sm:text-[26px] font-black text-slate-950 leading-none">{stats?.occupiedRooms || 0}</span>
              <span className="text-xs font-bold text-slate-400">/ {totalRooms}</span>
            </div>
          </div>
          <div className="mt-3.5">
            <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
              <div className="bg-slate-900 h-1.5 rounded-full transition-all duration-700" style={{ width: `${occupancyRate}%` }} />
            </div>
            <p className="text-[11px] text-slate-500 font-semibold mt-1.5 tabular-nums">{occupancyRate}% {t('dashboard.capacity', 'Occupancy')}</p>
          </div>
        </Link>

        {/* 2. Available */}
        <Link
          to="/checkin"
          onMouseEnter={() => prefetchRoute('/checkin', globalProperty)}
          className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] hover:shadow-[0_10px_24px_-10px_rgba(16,185,129,0.18)] hover:border-emerald-300 hover:-translate-y-0.5 flex flex-col justify-between transition-all group cursor-pointer"
        >
          <div>
            <div className="flex justify-between items-center mb-2.5">
              <span className="text-[11px] font-bold text-slate-500 tracking-wide">{t('dashboard.availableTitle', 'Available')}</span>
              <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-100 group-hover:bg-emerald-600 group-hover:text-white flex items-center justify-center transition-colors">
                <CalendarCheck size={15} />
              </div>
            </div>
            <div className="flex items-baseline gap-1.5 tabular-nums">
              <span className="text-2xl sm:text-[26px] font-black text-emerald-700 leading-none">{stats?.availableRooms || 0}</span>
              <span className="text-xs font-bold text-slate-400">{t('dashboard.roomsFree', 'free')}</span>
            </div>
          </div>
          <p className="text-[11px] text-emerald-700 font-semibold mt-3.5 flex items-center justify-between">
            <span>{t('dashboard.readyToCheckIn', 'Ready for check-in')}</span>
            <ArrowUpRight size={13} className="opacity-60 group-hover:opacity-100" />
          </p>
        </Link>

        {/* 3. Check-Ins Today */}
        <Link
          to="/checkouts"
          className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] hover:shadow-[0_10px_24px_-10px_rgba(59,130,246,0.16)] hover:border-blue-300 hover:-translate-y-0.5 flex flex-col justify-between transition-all group cursor-pointer"
        >
          <div>
            <div className="flex justify-between items-center mb-2.5">
              <span className="text-[11px] font-bold text-slate-500 tracking-wide">{t('dashboard.checkinsToday', 'Check-Ins')}</span>
              <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 group-hover:bg-blue-600 group-hover:text-white flex items-center justify-center transition-colors">
                <Users size={15} />
              </div>
            </div>
            <div className="flex items-baseline gap-1.5 tabular-nums">
              <span className="text-2xl sm:text-[26px] font-black text-slate-950 leading-none">{stats?.checkinsToday || 0}</span>
              <span className="text-xs font-bold text-slate-400">{t('dashboard.arrivals', 'arrivals')}</span>
            </div>
          </div>
          <p className="text-[11px] text-slate-500 font-semibold mt-3.5">{t('dashboard.recordedToday', 'Recorded today')}</p>
        </Link>

        {/* 4. Checkouts Today */}
        <Link 
          to="/checkouts" 
          className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] hover:shadow-[0_10px_24px_-10px_rgba(99,102,241,0.16)] hover:border-indigo-300 hover:-translate-y-0.5 flex flex-col justify-between transition-all group cursor-pointer"
        >
          <div>
            <div className="flex justify-between items-center mb-2.5">
              <span className="text-[11px] font-bold text-slate-500 tracking-wide">{t('dashboard.checkoutsToday', 'Checkouts')}</span>
              <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 group-hover:bg-indigo-600 group-hover:text-white flex items-center justify-center transition-colors">
                <Clock size={15} />
              </div>
            </div>
            <div className="flex items-baseline gap-1.5 tabular-nums">
              <span className="text-2xl sm:text-[26px] font-black text-slate-950 leading-none">{stats?.checkoutsToday || 0}</span>
              <span className="text-xs font-bold text-slate-400">{t('common.dueToday', 'due')}</span>
            </div>
          </div>
          <p className="text-[11px] text-slate-600 font-semibold mt-3.5 flex items-center justify-between group-hover:text-indigo-700">
            <span>{t('dashboard.processDepartures', 'Departures')}</span>
            <ChevronRight size={13} />
          </p>
        </Link>

        {/* 5. Pending Dues */}
        <Link
          to="/checkouts"
          className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] hover:shadow-[0_10px_24px_-10px_rgba(244,63,94,0.16)] hover:border-rose-300 hover:-translate-y-0.5 flex flex-col justify-between transition-all group cursor-pointer"
        >
          <div>
            <div className="flex justify-between items-center mb-2.5">
              <span className="text-[11px] font-bold text-slate-500 tracking-wide">{t('dashboard.pendingDues', 'Pending Dues')}</span>
              <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 border border-rose-100 group-hover:bg-rose-600 group-hover:text-white flex items-center justify-center transition-colors">
                <CreditCard size={15} />
              </div>
            </div>
            <div className="flex items-baseline tabular-nums">
              <span className={`text-xl sm:text-2xl font-black leading-none ${(stats?.pendingPayments || 0) > 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                ₹{(stats?.pendingPayments || 0).toLocaleString('en-IN')}
              </span>
            </div>
          </div>
          <p className="text-[11px] text-slate-500 font-semibold mt-3.5 truncate">{t('dashboard.uncollectedBalance', 'Uncollected balance')}</p>
        </Link>

        {/* 6. Net Cash in Drawer */}
        <Link 
          to={user?.role === 'admin' ? '/admin/reports' : '/payments'} 
          className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] hover:shadow-[0_10px_24px_-10px_rgba(16,185,129,0.18)] hover:border-emerald-300 hover:-translate-y-0.5 flex flex-col justify-between transition-all group cursor-pointer"
        >
          <div>
            <div className="flex justify-between items-center mb-2.5">
              <span className="text-[11px] font-bold text-slate-500 tracking-wide">{t('dashboard.drawerCash', 'Drawer Cash')}</span>
              <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-100 group-hover:bg-emerald-600 group-hover:text-white flex items-center justify-center transition-colors">
                <Banknote size={15} />
              </div>
            </div>
            <div className="flex items-baseline tabular-nums">
              <span className="text-xl sm:text-2xl font-black text-emerald-700 leading-none">
                ₹{(stats?.todayNetCashInDrawer || 0).toLocaleString('en-IN')}
              </span>
            </div>
          </div>
          <div className="mt-3 pt-2 border-t border-slate-100 space-y-1 text-[10.5px] font-semibold tabular-nums">
            <div className="flex items-center justify-between text-slate-500">
              <span>{t('dashboard.cashIn', 'In')}: ₹{(stats?.todayCashCollected || 0).toLocaleString('en-IN')}</span>
              <span className={(stats?.todayCashExpense || 0) > 0 ? 'text-rose-600' : 'text-slate-400'}>
                {t('dashboard.cashExp', 'Exp')}: -₹{(stats?.todayCashExpense || 0).toLocaleString('en-IN')}
              </span>
            </div>
            {stats?.isRestaurantEnabled && stats?.restaurantRevenue && (
              <div className="flex items-center justify-between text-[10px] font-bold text-slate-600">
                <span className="truncate">Rm ₹{(stats.roomRevenue?.todayTotal || 0).toLocaleString('en-IN')}</span>
                <span className="text-orange-600 truncate">Food ₹{(stats.restaurantRevenue?.todaySales || 0).toLocaleString('en-IN')}</span>
              </div>
            )}
          </div>
        </Link>
      </div>

      {/* ─── Expected Reservation Arrivals Strip ─── */}
      {expectedArrivals.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200/90 border-l-4 border-l-indigo-600 shadow-[0_2px_12px_-4px_rgba(79,70,229,0.08)] p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center shrink-0">
                <CalendarCheck size={16} />
              </div>
              <div>
                <h2 className="text-sm font-black text-slate-950 flex items-center gap-2">
                  <span>{isHindi ? 'आज के आरक्षित आगमन' : 'Expected Arrivals'}</span>
                  <span className="text-[11px] bg-indigo-600 text-white px-2 py-0.5 rounded-full font-bold tabular-nums">
                    {expectedArrivals.length}
                  </span>
                </h2>
                <p className="text-[11px] text-slate-500 font-medium">
                  {isHindi ? 'सीधे 1 क्लिक में Check-In शुरू करें' : 'Confirmed & tentative bookings arriving soon — 1-click Check-In'}
                </p>
              </div>
            </div>
            <Link
              to="/reservations"
              className="text-xs font-bold text-indigo-700 hover:text-indigo-950 flex items-center gap-1 bg-indigo-50/70 hover:bg-indigo-100 px-3 py-1.5 rounded-xl border border-indigo-200/70 transition-colors"
            >
              <span>{isHindi ? 'सभी बुकिंग देखें' : 'All Reservations'}</span>
              <ChevronRight size={13} />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {expectedArrivals.slice(0, 6).map((rv) => {
              const roomLabel = Array.isArray(rv.rooms) && rv.rooms.length > 1
                ? rv.rooms.map((r) => r?.roomNumber).filter(Boolean).join('+')
                : (rv.room?.roomNumber || '—');
              const due = Math.max(0, (Number(rv.totalAmount) || 0) - (Number(rv.advancePaid) || 0));
              const isLateOrToday = isToday(new Date(rv.checkInDate)) || isPast(new Date(rv.checkInDate));
              return (
                <div
                  key={rv._id}
                  className="bg-slate-50/70 hover:bg-white rounded-xl p-3.5 border border-slate-200/80 hover:border-indigo-300 shadow-2xs flex items-center justify-between gap-3 transition-all"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white text-[11px] font-black font-mono">
                        Rm {roomLabel}
                      </span>
                      <span className="text-xs font-bold text-slate-950 truncate max-w-[140px]">
                        {rv.guestName}
                      </span>
                      <span className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded uppercase ${
                        rv.status === 'Tentative'
                          ? 'bg-amber-100 text-amber-800'
                          : isLateOrToday
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200/80 text-slate-700'
                      }`}>
                        {rv.status === 'Tentative' ? 'Hold' : isLateOrToday ? 'Due Today' : format(new Date(rv.checkInDate), 'dd MMM')}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-semibold flex items-center gap-1.5 flex-wrap tabular-nums">
                      <span>{rv.nights || 1}N</span>
                      <span>•</span>
                      <span>{format(new Date(rv.checkInDate), 'dd MMM, hh:mm a')}</span>
                      {due > 0 ? (
                        <span className="text-amber-700 font-bold">• Bal ₹{due.toLocaleString('en-IN')}</span>
                      ) : (
                        <span className="text-emerald-700 font-bold">• Paid</span>
                      )}
                    </div>
                  </div>
                  <Link
                    to={`/checkin?reservationId=${rv._id}`}
                    onMouseEnter={() => prefetchRoute('/checkin', globalProperty)}
                    onTouchStart={() => prefetchRoute('/checkin', globalProperty)}
                    className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[11px] font-bold tracking-wide shrink-0 transition-all active:scale-95 flex items-center gap-1 shadow-xs"
                  >
                    <span>Check-In</span>
                    <ChevronRight size={12} />
                  </Link>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ─── Active Operations: In-House Guests Section ─── */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)] overflow-hidden">
        
        {/* Section Header with Tabs & Search */}
        <div className="px-4 py-4 sm:px-6 sm:py-5 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-950 tracking-tight flex items-center gap-2">
              <span>{t('dashboard.inHouseTitle', 'In-House Guests & Stays')}</span>
              <span className="text-[11px] bg-slate-100 text-slate-700 px-2.5 py-0.5 rounded-full font-bold tabular-nums">
                {recentStays.length} {t('common.active', 'Active')}
              </span>
            </h2>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              {t('dashboard.inHouseSubtitle', 'Real-time room occupancy, checkout schedule, and folio balances')}
            </p>
          </div>

          {/* Search & Tabs */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            {/* Filter Tabs */}
            <div className="flex items-center gap-1 p-1 bg-gray-100 rounded-xl border border-gray-200/60">
              <button
                type="button"
                onClick={() => setActiveFilterTab('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  activeFilterTab === 'all' ? 'bg-white text-gray-950 shadow-2xs font-black' : 'text-gray-500 hover:text-black'
                }`}
              >
                {t('common.all', 'All')} ({recentStays.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveFilterTab('overdue')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                  activeFilterTab === 'overdue' ? 'bg-white text-red-600 shadow-2xs font-black' : 'text-gray-500 hover:text-red-600'
                }`}
              >
                <span>{t('common.overdue', 'Overdue')}</span>
                {overdueStays.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-red-100 text-red-800 font-black">
                    {overdueStays.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveFilterTab('dueToday')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  activeFilterTab === 'dueToday' ? 'bg-white text-gray-950 shadow-2xs font-black' : 'text-gray-500 hover:text-black'
                }`}
              >
                {t('common.dueToday', 'Due Today')} ({dueTodayStays.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveFilterTab('dueBalance')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1 ${
                  activeFilterTab === 'dueBalance' ? 'bg-white text-amber-700 shadow-2xs font-black' : 'text-gray-500 hover:text-amber-700'
                }`}
              >
                <span>{isHindi ? 'बकाया' : 'Dues'}</span>
                {pendingDuesStays.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-amber-100 text-amber-800 font-black">
                    {pendingDuesStays.length}
                  </span>
                )}
              </button>
            </div>

            {/* Quick Search Input */}
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                ref={searchInputRef}
                type="text"
                placeholder={t('dashboard.searchGuestOrRoom', 'Search guest or room...')}
                value={guestSearch}
                onChange={(e) => setGuestSearch(e.target.value)}
                className="w-full sm:w-52 pl-9 pr-8 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-900 placeholder-gray-400 focus:outline-hidden focus:bg-white focus:border-black transition-all"
              />
              {guestSearch ? (
                <button
                  type="button"
                  onClick={() => { setGuestSearch(''); searchInputRef.current?.focus(); }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-black cursor-pointer"
                  title="Clear search"
                >
                  <X size={13} />
                </button>
              ) : (
                <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-bold text-gray-400 bg-white border border-gray-200 rounded-md absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none">
                  /
                </kbd>
              )}
            </div>
          </div>
        </div>

        {/* Guests List */}
        {filteredStays.length > 0 ? (
          <div className="divide-y divide-gray-100">
            {filteredStays.map((stay) => {
              const isOverdue = isPast(new Date(stay.expectedCheckOutDate));
              const isTodayCheckout = isToday(new Date(stay.expectedCheckOutDate));
              const balance = Number(stay.totalAmount || 0) - Number(stay.paidAmount || 0);
              const guestId = stay.guest?._id;

              return (
                <div 
                  key={stay._id} 
                  className={`p-4 sm:p-5 hover:bg-gray-50/70 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                    isOverdue ? 'bg-red-50/20' : ''
                  }`}
                >
                  {/* Left Column: Room & Guest Info */}
                  <div className="flex items-center gap-3.5 min-w-0">
                    {/* Room Pill */}
                    <div className={`w-14 h-14 rounded-2xl text-white flex flex-col items-center justify-center shrink-0 shadow-sm ${
                      isOverdue
                        ? 'bg-gradient-to-b from-rose-600 to-rose-800'
                        : 'bg-gradient-to-b from-slate-800 to-slate-950'
                    }`}>
                      <span className="text-[9px] font-bold uppercase tracking-wider opacity-75 leading-none">Room</span>
                      <span className="text-base font-black leading-tight mt-0.5 tabular-nums">{stay.room?.roomNumber || '—'}</span>
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        {guestId ? (
                          <Link 
                            to={`/guests/${guestId}`}
                            className="font-black text-slate-950 text-[15px] hover:underline hover:text-indigo-700 truncate"
                            title="Open full guest profile"
                          >
                            {stay.guest?.fullName || 'Guest'}
                          </Link>
                        ) : (
                          <span className="font-black text-slate-950 text-[15px] truncate">{stay.guest?.fullName || 'Guest'}</span>
                        )}

                        {isOverdue ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200 inline-flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-600 animate-pulse" />
                            {t('common.overdue', 'Overdue')}
                          </span>
                        ) : isTodayCheckout ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-200 inline-flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-600" />
                            {t('common.dueToday', 'Due Today')}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200/70 inline-flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            {t('common.active', 'Active')}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-gray-500 font-bold mt-1 flex items-center gap-2 flex-wrap">
                        {stay.guest?.mobileNumber && (
                          <span className="text-gray-600 font-mono">{stay.guest.mobileNumber}</span>
                        )}
                        <span className="text-gray-300">•</span>
                        <span>{stay.occupants || 1} {Number(stay.occupants) > 1 ? t('common.guests', 'Guests') : t('common.guest', 'Guest')}</span>
                        {stay.bookingNumber && (
                          <>
                            <span className="text-gray-300">•</span>
                            <span className="text-gray-400 font-mono text-[11px]">#{stay.bookingNumber}</span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>

                  {/* Right Column: Checkout Schedule, Folio Balance & Direct Actions */}
                  <div className="flex flex-wrap sm:flex-nowrap items-center justify-between md:justify-end gap-4 shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-gray-100">
                    
                    {/* Schedule */}
                    <div className="text-left md:text-right">
                      <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest">{t('dashboard.expectedCheckout', 'Expected Checkout')}</p>
                      <p className={`text-xs font-black mt-0.5 ${isOverdue ? 'text-red-600' : 'text-gray-900'}`}>
                        {format(new Date(stay.expectedCheckOutDate), 'dd MMM, hh:mm a')}
                      </p>
                      <p className="text-[10px] text-gray-400 font-medium">
                        In: {format(new Date(stay.checkInDate), 'dd MMM')}
                      </p>
                    </div>

                    {/* Folio Balance */}
                    <div className="text-left md:text-right min-w-[90px]">
                      <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest">{t('dashboard.folio', 'Folio')}</p>
                      {balance > 0 ? (
                        <p className="text-xs font-black text-red-600 mt-0.5">
                          ₹{balance.toLocaleString('en-IN')} {t('common.pending', 'Due')}
                        </p>
                      ) : (
                        <p className="text-xs font-black text-emerald-700 mt-0.5 flex md:justify-end items-center gap-1">
                          <CheckCircle2 size={11} /> {t('common.paid', 'Paid')}
                        </p>
                      )}
                      <p className="text-[10px] text-gray-400 font-medium">{t('common.total', 'Total')} ₹{Number(stay.totalAmount || 0).toLocaleString('en-IN')}</p>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-1.5">
                      {/* Direct Phone Call */}
                      {stay.guest?.mobileNumber && (
                        <a
                          href={`tel:${stay.guest.mobileNumber}`}
                          className="p-2 text-gray-600 hover:text-black bg-white hover:bg-gray-100 border border-gray-200 rounded-xl transition-all shadow-2xs cursor-pointer"
                          title={`Call ${stay.guest?.fullName}`}
                        >
                          <Phone size={14} />
                        </a>
                      )}

                      {/* WhatsApp Link with Pre-filled Stay & Bill Summary */}
                      {stay.guest?.mobileNumber && (
                        <a
                          href={getStayWhatsAppUrl(stay, 'bill') || `https://wa.me/${stay.guest.mobileNumber.replace(/\D/g, '')}`}
                          target="_blank"
                          rel="noreferrer"
                          className="p-2 text-emerald-700 hover:text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition-all shadow-2xs cursor-pointer"
                          title={isHindi ? "व्हाट्सएप पर बिल व विवरण भेजें" : "Send Bill & Stay Summary on WhatsApp"}
                        >
                          <MessageSquare size={14} />
                        </a>
                      )}

                      {/* Profile Button */}
                      {guestId && (
                        <Link
                          to={`/guests/${guestId}`}
                          className="px-3 py-2 bg-white hover:bg-gray-100 text-gray-900 border border-gray-200 rounded-xl font-bold text-xs transition-all shadow-2xs flex items-center gap-1 cursor-pointer"
                          title="Open full guest profile"
                        >
                          <span>{t('dashboard.profile', 'Profile')}</span>
                        </Link>
                      )}

                      {/* Manage / Checkout Button */}
                      <Link 
                        to={`/checkouts?stay=${stay._id}`} 
                        className={`px-3.5 py-2 text-white text-xs font-black uppercase tracking-wider rounded-xl transition-all active:scale-95 shadow-sm cursor-pointer ${
                          isOverdue 
                            ? 'bg-red-600 hover:bg-red-700' 
                            : 'bg-black hover:bg-gray-800'
                        }`}
                      >
                        {isOverdue ? t('dashboard.urgent', 'Urgent') : t('dashboard.manage', 'Manage')}
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-12 text-center">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gray-100 text-gray-400 mb-3">
              <Users size={26} />
            </div>
            <h3 className="text-base font-black text-gray-900">
              {guestSearch ? (isHindi ? 'कोई मेल खाता अतिथि नहीं मिला' : 'No matching in-house guests') : (isHindi ? 'वर्तमान में कोई इन-हाउस अतिथि नहीं है' : 'No in-house guests currently')}
            </h3>
            <p className="text-xs text-gray-500 mt-1 font-medium">
              {guestSearch 
                ? (isHindi ? `"${guestSearch}" से मिलता-जुलता कोई रिकॉर्ड नहीं मिला।` : `No stays found matching "${guestSearch}". Try a different name or room.`)
                : (isHindi ? 'सभी कमरे खाली हैं और नए चेक-इन के लिए तैयार हैं।' : 'Rooms are vacant and ready for new reservations.')}
            </p>
            {!guestSearch && (
              <Link 
                to="/checkin"
                onMouseEnter={() => prefetchRoute('/checkin', globalProperty)}
                onTouchStart={() => prefetchRoute('/checkin', globalProperty)}
                className="mt-4 inline-flex items-center gap-2 bg-black text-white px-5 py-2.5 rounded-xl font-black uppercase tracking-wider text-xs shadow-sm hover:bg-gray-800 transition-all active:scale-95"
              >
                <PlusCircle size={15} />
                <span>{t('dashboard.checkIn', 'Start Check-In')}</span>
              </Link>
            )}
          </div>
        )}

        {/* Card Footer */}
        {recentStays.length > 0 && (
          <div className="p-4 bg-gray-50/70 border-t border-gray-100 flex items-center justify-between text-xs font-bold text-gray-500">
            <span>{isHindi ? `कुल ${recentStays.length} में से ${filteredStays.length} सक्रिय स्टे दिखाए जा रहे हैं` : `Showing ${filteredStays.length} of ${recentStays.length} active stays`}</span>
            <Link to="/checkouts" className="text-gray-900 hover:underline flex items-center gap-1 font-black">
              <span>{isHindi ? 'सभी चेकआउट व फोलियो देखें' : 'View All Checkouts & Folios'}</span>
              <ChevronRight size={13} />
            </Link>
          </div>
        )}
      </div>
    </div>
  );
};

export default ReceptionistDashboard;
