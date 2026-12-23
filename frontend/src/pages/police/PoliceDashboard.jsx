import React, { useState, useEffect, useContext, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { format, startOfDay, endOfDay, subDays } from 'date-fns';
import {
  ShieldCheck,
  ShieldAlert,
  Search,
  Printer,
  Download,
  RefreshCw,
  Building2,
  Users,
  Globe,
  AlertTriangle,
  Eye,
  Phone,
  MapPin,
  LogOut,
  BadgeCheck,
  X,
  ArrowLeft,
  Calendar,
  ExternalLink,
  History,
  FileText,
  CheckCircle2,
  Flag,
  DoorOpen,
  Image as ImageIcon,
  MessageCircle
} from 'lucide-react';
import { AuthContext } from '../../context/AuthContext';
import { navigateSafe } from '../../utils/navigation';
import { getFullImageUrl } from '../../utils/imageUrl';
import {
  printPoliceRegister,
  downloadPoliceCsv,
  printStationDailyBriefing,
  printHotelComplianceNotice
} from '../../utils/policeRegisterPrint';

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';

const titleCase = (str) =>
  String(str || '')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());

const fmtDateTime = (dStr) => {
  if (!dStr) return '—';
  const d = new Date(dStr);
  return Number.isNaN(d.getTime()) ? '—' : format(d, 'dd MMM yyyy, hh:mm a');
};

const fmtShortTime = (dStr) => {
  if (!dStr) return 'No entries yet';
  const d = new Date(dStr);
  return Number.isNaN(d.getTime()) ? '—' : format(d, 'dd MMM, hh:mm a');
};

const computeWindowBounds = (preset, customStart, customEnd) => {
  const now = new Date();
  switch (preset) {
    case 'today':
      return {
        startIso: startOfDay(now).toISOString(),
        endIso: endOfDay(now).toISOString(),
        label: `Today (${format(now, 'dd MMM yyyy')})`
      };
    case 'yesterday': {
      const y = subDays(now, 1);
      return {
        startIso: startOfDay(y).toISOString(),
        endIso: endOfDay(y).toISOString(),
        label: `Yesterday (${format(y, 'dd MMM yyyy')})`
      };
    }
    case 'last7days':
      return {
        startIso: startOfDay(subDays(now, 6)).toISOString(),
        endIso: endOfDay(now).toISOString(),
        label: `Last 7 Days`
      };
    case 'custom': {
      const s = customStart ? startOfDay(new Date(customStart)) : startOfDay(now);
      const e = customEnd ? endOfDay(new Date(customEnd)) : endOfDay(now);
      return {
        startIso: s.toISOString(),
        endIso: e.toISOString(),
        label: `${format(s, 'dd MMM')} – ${format(e, 'dd MMM yyyy')}`
      };
    }
    case 'all':
    default:
      return { startIso: '', endIso: '', label: 'All History' };
  }
};

function renderIdBadge(tier) {
  if (tier === 'qr_verified') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
        <BadgeCheck size={11} /> UIDAI QR Verified
      </span>
    );
  }
  if (tier === 'complete') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">
        <CheckCircle2 size={11} /> ID &amp; Scan
      </span>
    );
  }
  if (tier === 'partial') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-bold">
        Partial ID
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
      Missing ID
    </span>
  );
}

export default function PoliceDashboard() {
  const { user, logout } = useContext(AuthContext);

  // 3 clean primary tabs: 'register' | 'hotels' | 'watchlist'
  const [activeTab, setActiveTab] = useState('register');
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [loadingRecords, setLoadingRecords] = useState(true);

  const [overview, setOverview] = useState(null);
  const [records, setRecords] = useState([]);
  const [watchlist, setWatchlist] = useState([]);

  // Smart default: show active & today guests immediately so table is never blank when guests are in-house
  const [selectedHostelId, setSelectedHostelId] = useState('all');
  const [datePreset, setDatePreset] = useState('today');
  const [customStart, setCustomStart] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [customEnd, setCustomEnd] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [quickScope, setQuickScope] = useState('inHouseAndToday'); // 'inHouseAndToday' | 'all' | 'inHouse' | 'checkedOut' | 'foreign' | 'missingId'
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  // Selected hotel in Hotels & Room Board tab
  const [boardHotelId, setBoardHotelId] = useState('');

  const [selectedKeys, setSelectedKeys] = useState(new Set());

  // Guest inspection modal
  const [inspectRow, setInspectRow] = useState(null);
  const [inspectionStatus, setInspectionStatus] = useState('Verified');
  const [inspectionRemark, setInspectionRemark] = useState('');
  const [savingInspection, setSavingInspection] = useState(false);
  const [timelineData, setTimelineData] = useState({ timeline: [], distinctHotelsCount: 0 });
  const [loadingTimeline, setLoadingTimeline] = useState(false);
  const [lightboxImage, setLightboxImage] = useState(null);

  // Watchlist form
  const [watchlistForm, setWatchlistForm] = useState({
    fullName: '',
    mobileNumber: '',
    idProofNumber: '',
    reason: ''
  });
  const [savingWatchlist, setSavingWatchlist] = useState(false);

  const isImpersonating = Boolean(localStorage.getItem('superAdminToken'));

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery), 250);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const windowBounds = useMemo(
    () => computeWindowBounds(datePreset, customStart, customEnd),
    [datePreset, customStart, customEnd]
  );

  const fetchOverview = useCallback(async () => {
    try {
      setLoadingOverview(true);
      const todayBounds = computeWindowBounds('today');
      const res = await axios.get(`${API}/api/police/overview`, {
        params: {
          startIso: todayBounds.startIso,
          endIso: todayBounds.endIso
        }
      });
      const data = res.data?.data || null;
      setOverview(data);
      if (data?.hotels?.length > 0) {
        setBoardHotelId((prev) => prev || data.hotels[0]._id);
      }
    } catch (err) {
      console.error('Overview error:', err);
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  const fetchRecords = useCallback(async () => {
    try {
      setLoadingRecords(true);
      const statusParam =
        quickScope === 'inHouse'
          ? 'Checked In'
          : quickScope === 'checkedOut'
          ? 'Checked Out'
          : 'all';

      const useStayActiveBasis = quickScope === 'inHouseAndToday' || quickScope === 'inHouse';

      const res = await axios.get(`${API}/api/police/records`, {
        params: {
          hostelId: selectedHostelId,
          datePreset,
          startIso: windowBounds.startIso,
          endIso: windowBounds.endIso,
          filterBasis: useStayActiveBasis ? 'stayActive' : 'checkIn',
          status: statusParam,
          onlyForeign: String(quickScope === 'foreign'),
          onlyMissingId: String(quickScope === 'missingId'),
          search: debouncedSearch,
          limit: 1000
        }
      });
      const rows = res.data?.data?.rows || [];
      setRecords(rows);
      setSelectedKeys(new Set(rows.map((r) => r.uniqueId)));
    } catch (err) {
      console.error('Records error:', err);
    } finally {
      setLoadingRecords(false);
    }
  }, [
    selectedHostelId,
    datePreset,
    windowBounds.startIso,
    windowBounds.endIso,
    quickScope,
    debouncedSearch
  ]);

  const fetchWatchlist = useCallback(async () => {
    try {
      const res = await axios.get(`${API}/api/police/watchlist`, {
        params: { includeResolved: 'true' }
      });
      setWatchlist(res.data?.data || []);
    } catch (err) {
      console.error('Watchlist error:', err);
    }
  }, []);

  useEffect(() => {
    fetchOverview();
    fetchWatchlist();
  }, [fetchOverview, fetchWatchlist]);

  useEffect(() => {
    fetchRecords();
  }, [fetchRecords]);

  useEffect(() => {
    const id = setInterval(() => {
      fetchOverview();
      fetchRecords();
    }, 60000);
    return () => clearInterval(id);
  }, [fetchOverview, fetchRecords]);

  const handleReturnToSuperAdmin = () => {
    const saToken = localStorage.getItem('superAdminToken');
    if (!saToken) return;
    localStorage.setItem('token', saToken);
    localStorage.removeItem('superAdminToken');
    localStorage.removeItem('impersonateReturnUrl');
    axios.defaults.headers.common['Authorization'] = `Bearer ${saToken}`;
    axios.get(`${API}/api/auth/me`).then((res) => {
      if (res.data?.data) localStorage.setItem('user', JSON.stringify(res.data.data));
      navigateSafe('/superadmin');
    }).catch(() => navigateSafe('/superadmin'));
  };

  const officer = overview?.officer || user || {};
  const pp = officer?.policeProfile || {};
  const hotels = overview?.hotels || [];
  const kpis = overview?.kpis || {};
  const watchlistHits = overview?.watchlistHits || [];
  const jurisdictionConfigured = overview?.jurisdictionConfigured !== false;

  const rawStation = pp.policeStation || pp.policeZone || 'Police Station';
  const stationDisplayName = /station|thana|command/i.test(rawStation)
    ? titleCase(rawStation)
    : `${titleCase(rawStation)} Police Station`;
  const showZonePill =
    Boolean(pp.policeZone) &&
    pp.policeZone.trim().toLowerCase() !== rawStation.trim().toLowerCase();

  const boardHotel = useMemo(
    () => hotels.find((h) => h._id === boardHotelId) || hotels[0] || null,
    [hotels, boardHotelId]
  );

  const selectedRows = useMemo(
    () => records.filter((r) => selectedKeys.has(r.uniqueId)),
    [records, selectedKeys]
  );

  const isAllSelected = records.length > 0 && selectedRows.length === records.length;

  const toggleSelectAll = () => {
    if (isAllSelected) setSelectedKeys(new Set());
    else setSelectedKeys(new Set(records.map((r) => r.uniqueId)));
  };

  const toggleRow = (uid) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const openInspectModal = async (row) => {
    setInspectRow(row);
    setInspectionStatus(
      row.policeInspection?.status && row.policeInspection.status !== 'Pending'
        ? row.policeInspection.status
        : 'Verified'
    );
    setInspectionRemark(row.policeInspection?.remark || '');
    setTimelineData({ timeline: [], distinctHotelsCount: 0 });
    try {
      setLoadingTimeline(true);
      const res = await axios.get(`${API}/api/police/guest-timeline`, {
        params: {
          guestId: row.guestId,
          mobile: row.mobileNumber,
          idProofNumber: row.idProofNumber,
          passportNumber: row.passportNumber
        }
      });
      setTimelineData(res.data?.data || { timeline: [], distinctHotelsCount: 0 });
    } catch (_) {
      setTimelineData({ timeline: [], distinctHotelsCount: 0 });
    } finally {
      setLoadingTimeline(false);
    }
  };

  const handleRoomBoardInspect = (roomItem, hotelObj) => {
    openInspectModal({
      stayId: roomItem.stayId,
      guestId: roomItem.guestId,
      fullName: roomItem.guestName,
      mobileNumber: roomItem.mobileNumber || 'N/A',
      hotelName: hotelObj.name,
      hotelAddress: hotelObj.address || '',
      hotelPhone: hotelObj.contactNumber || '',
      roomNumber: roomItem.roomNumber,
      idProofType: roomItem.idProofType || 'Aadhaar',
      idProofNumber: roomItem.idProofNumber || '',
      idProofImage: roomItem.idProofImage || '',
      idProofImageBack: roomItem.idProofImageBack || '',
      isAadhaarVerified: roomItem.isAadhaarVerified,
      idVerificationTier: roomItem.idVerificationTier,
      missingId: roomItem.idVerificationTier === 'missing',
      address: roomItem.address || '—',
      occupants: roomItem.occupants || 1,
      isInHouse: true,
      isForeignGuest: roomItem.isForeignGuest,
      nationality: roomItem.nationality || 'Indian',
      checkInDate: roomItem.checkInDate,
      policeInspection: { status: roomItem.policeInspectionStatus || 'Pending', remark: '' }
    });
  };

  const handleSaveInspection = async (e) => {
    e.preventDefault();
    if (!inspectRow) return;
    try {
      setSavingInspection(true);
      const res = await axios.put(`${API}/api/police/stays/${inspectRow.stayId}/inspect`, {
        status: inspectionStatus,
        remark: inspectionRemark
      });
      const updated = res.data?.data;
      setRecords((prev) =>
        prev.map((r) => (String(r.stayId) === String(inspectRow.stayId) ? { ...r, policeInspection: updated } : r))
      );
      setInspectRow((prev) => (prev ? { ...prev, policeInspection: updated } : null));
      fetchOverview();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to update status');
    } finally {
      setSavingInspection(false);
    }
  };

  const handlePrintSheet = (rowsToPrint = selectedRows, hotelOverride = null) => {
    const chosenHotel = hotelOverride || (selectedHostelId !== 'all' ? hotels.find((h) => h._id === selectedHostelId) : null);
    printPoliceRegister({
      rows: rowsToPrint,
      stationLabel: stationDisplayName,
      zoneLabel: showZonePill ? pp.policeZone : (pp.district || ''),
      hotelLabel: chosenHotel ? chosenHotel.name : `All Assigned Hotels (${hotels.length})`,
      hotelAddress: chosenHotel?.address || '',
      hotelPhone: chosenHotel?.contactNumber || '',
      rangeLabel: hotelOverride ? `Active & Today (${format(new Date(), 'dd MMM yyyy')})` : windowBounds.label,
      officerName: officer.name || '',
      officerRank: pp.rank || '',
      officerBadge: pp.badgeNumber || ''
    });
  };

  const handleHotelTodaySheet = async (hotel) => {
    try {
      const todayBounds = computeWindowBounds('today');
      const res = await axios.get(`${API}/api/police/records`, {
        params: {
          hostelId: hotel._id,
          datePreset: 'today',
          startIso: todayBounds.startIso,
          endIso: todayBounds.endIso,
          filterBasis: 'stayActive',
          limit: 1000
        }
      });
      const hotelRows = res.data?.data?.rows || [];
      if (hotelRows.length === 0) {
        alert(`No active or arrived guests found today at ${hotel.name}.`);
        return;
      }
      handlePrintSheet(hotelRows, hotel);
    } catch (_) {
      alert('Failed to load today sheet for this hotel.');
    }
  };

  const openWhatsAppAlert = (phone, hotelName, msg) => {
    const digits = String(phone || '').replace(/\D/g, '');
    const num = digits.length === 10 ? `91${digits}` : digits;
    if (!num) return alert('Hotel phone number not available.');
    const text = encodeURIComponent(
      `${stationDisplayName}\nTo Manager, ${hotelName}:\n${msg}\n— ${pp.rank ? `${pp.rank} ` : ''}${officer.name || ''}`
    );
    window.open(`https://wa.me/${num}?text=${text}`, '_blank');
  };

  const handleCreateWatchlist = async (e) => {
    e.preventDefault();
    if (!watchlistForm.reason.trim()) return alert('Please add a brief alert reason.');
    if (!watchlistForm.fullName.trim() && !watchlistForm.mobileNumber.trim() && !watchlistForm.idProofNumber.trim()) {
      return alert('Provide Name, Mobile Number, or ID Number.');
    }
    try {
      setSavingWatchlist(true);
      await axios.post(`${API}/api/police/watchlist`, { ...watchlistForm, severity: 'high' });
      setWatchlistForm({ fullName: '', mobileNumber: '', idProofNumber: '', reason: '' });
      await Promise.all([fetchWatchlist(), fetchOverview(), fetchRecords()]);
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to add watchlist alert');
    } finally {
      setSavingWatchlist(false);
    }
  };

  const handleToggleWatchlist = async (item) => {
    try {
      await axios.patch(`${API}/api/police/watchlist/${item._id}/resolve`, { isActive: !item.isActive });
      await Promise.all([fetchWatchlist(), fetchOverview(), fetchRecords()]);
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to update alert');
    }
  };

  const activeWatchlistCount = watchlist.filter((w) => w.isActive).length;

  return (
    <div className="min-h-screen bg-[#F4F6F9] text-slate-900 font-sans pb-16">
      {/* SuperAdmin Demo/Preview Return Strip */}
      {isImpersonating && (
        <div className="bg-amber-400 text-slate-950 px-4 py-1.5 text-xs font-bold flex items-center justify-between gap-3 sticky top-0 z-50">
          <span>Preview Mode · Viewing as {titleCase(officer.name)} ({stationDisplayName})</span>
          <button
            onClick={handleReturnToSuperAdmin}
            className="px-3 py-1 bg-slate-950 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
          >
            <ArrowLeft size={12} /> Return to Superadmin
          </button>
        </div>
      )}

      {/* Authoritative Dark Navy Gov-Tech Command Header */}
      <header className="bg-[#0B1426] text-white border-b border-slate-800 sticky top-0 z-40 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-amber-400 to-amber-500 text-slate-950 flex items-center justify-center shadow-md shrink-0">
              <ShieldCheck size={24} className="stroke-[2.3]" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-white">
                  {stationDisplayName}
                </h1>
                {showZonePill && (
                  <span className="px-2 py-0.5 rounded-md bg-white/10 text-slate-200 text-[11px] font-semibold">
                    {titleCase(pp.policeZone)}
                  </span>
                )}
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/25 text-[10px] font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> Live
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                {pp.rank ? `${pp.rank} · ` : ''}{titleCase(officer.name)}
                {pp.badgeNumber ? ` · Badge #${pp.badgeNumber}` : ''}
                {pp.district ? ` · ${titleCase(pp.district)}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => { fetchOverview(); fetchRecords(); fetchWatchlist(); }}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-slate-200 cursor-pointer"
              title="Refresh Live Data"
            >
              <RefreshCw size={15} className={(loadingOverview || loadingRecords) ? 'animate-spin' : ''} />
            </button>

            <button
              onClick={() => printStationDailyBriefing({
                overview,
                stationLabel: stationDisplayName,
                zoneLabel: showZonePill ? pp.policeZone : (pp.district || ''),
                officerName: officer.name || '',
                officerRank: pp.rank || '',
                officerBadge: pp.badgeNumber || ''
              })}
              disabled={hotels.length === 0}
              className="hidden sm:inline-flex px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-40 text-white border border-white/15 text-xs font-bold items-center gap-1.5 cursor-pointer"
            >
              <FileText size={14} className="text-amber-300" /> Station Briefing (DSR)
            </button>

            <button
              onClick={() => handlePrintSheet(selectedRows)}
              disabled={selectedRows.length === 0}
              className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Printer size={14} />
              <span>Print Register ({selectedRows.length})</span>
            </button>

            <button
              onClick={() => downloadPoliceCsv({
                rows: selectedRows,
                filename: `${stationDisplayName.replace(/[^a-z0-9]/gi, '_')}_${format(new Date(), 'yyyy-MM-dd')}.csv`
              })}
              disabled={selectedRows.length === 0}
              className="hidden md:inline-flex px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-950 text-xs font-bold items-center gap-1.5 cursor-pointer"
            >
              <Download size={14} /> CSV
            </button>

            <button
              onClick={() => {
                if (logout) logout();
                else { localStorage.clear(); navigateSafe('/login'); }
              }}
              className="p-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/25 text-rose-300 cursor-pointer"
              title="Sign Out"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 space-y-5">
        {!jurisdictionConfigured && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-center gap-3 text-sm text-amber-950">
            <AlertTriangle size={18} className="text-amber-600 shrink-0" />
            <span>No hotels assigned yet. Ask SuperAdmin to assign hotels to {stationDisplayName}.</span>
          </div>
        )}

        {watchlistHits.length > 0 && (
          <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <ShieldAlert size={20} className="text-rose-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-extrabold text-rose-950">
                  {watchlistHits.length} Watchlist Match{watchlistHits.length > 1 ? 'es' : ''} Detected
                </p>
                <p className="text-xs text-rose-800 mt-0.5">
                  {watchlistHits.slice(0, 2).map((h) => `${h.guestName} — ${h.hotelName} (Room ${h.roomNumber})`).join(' · ')}
                </p>
              </div>
            </div>
            <button
              onClick={() => setActiveTab('watchlist')}
              className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shrink-0 cursor-pointer"
            >
              Inspect Match
            </button>
          </div>
        )}

        {/* 4 Clean Summary Cards */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <button
            type="button"
            onClick={() => setActiveTab('hotels')}
            className="text-left bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs hover:border-slate-300 transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-bold uppercase tracking-wider">Assigned Hotels</span>
              <div className="p-1.5 rounded-lg bg-slate-100 text-slate-700"><Building2 size={15} /></div>
            </div>
            <div className="text-2xl font-black text-slate-950 mt-2">{kpis.totalHotels ?? 0}</div>
            <p className="text-[11px] text-slate-500 mt-0.5">Active properties under station</p>
          </button>

          <button
            type="button"
            onClick={() => { setActiveTab('register'); setQuickScope('inHouseAndToday'); setDatePreset('today'); }}
            className="text-left bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs hover:border-slate-300 transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-bold uppercase tracking-wider">Currently In-House</span>
              <div className="p-1.5 rounded-lg bg-blue-50 text-blue-700"><Users size={15} /></div>
            </div>
            <div className="text-2xl font-black text-slate-950 mt-2">{kpis.currentlyInHouseGuests ?? 0}</div>
            <p className="text-[11px] text-slate-500 mt-0.5">{kpis.currentlyInHouseStays ?? 0} occupied room(s) right now</p>
          </button>

          <button
            type="button"
            onClick={() => { setActiveTab('register'); setQuickScope('all'); setDatePreset('today'); }}
            className="text-left bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs hover:border-slate-300 transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-bold uppercase tracking-wider">Today's Check-Ins</span>
              <div className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700"><Calendar size={15} /></div>
            </div>
            <div className="text-2xl font-black text-slate-950 mt-2">{kpis.todayCheckIns ?? 0}</div>
            <p className="text-[11px] text-slate-500 mt-0.5">{kpis.aadhaarVerifiedCount ?? 0} UIDAI QR Verified</p>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('register');
              setQuickScope((kpis.missingIdCount || 0) > 0 ? 'missingId' : 'foreign');
            }}
            className={`text-left p-4 rounded-2xl border shadow-2xs transition-all cursor-pointer ${
              (kpis.missingIdCount || 0) > 0
                ? 'bg-amber-50/70 border-amber-200 hover:border-amber-300'
                : 'bg-white border-slate-200/90 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-bold uppercase tracking-wider">Missing IDs / Foreign</span>
              <div className="p-1.5 rounded-lg bg-indigo-50 text-indigo-700"><Globe size={15} /></div>
            </div>
            <div className="text-2xl font-black text-slate-950 mt-2">
              {kpis.missingIdCount ?? 0} <span className="text-sm font-bold text-slate-400">/ {kpis.foreignGuestsCount ?? 0}</span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {(kpis.missingIdCount || 0) === 0 ? 'All IDs submitted · ' : 'Missing both ID# & scan · '}
              {kpis.foreignGuestsCount ?? 0} Foreign
            </p>
          </button>
        </section>

        {/* Clean 3-Tab Switcher */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {[
            { id: 'register', label: 'Guest Register', icon: Users, count: records.length },
            { id: 'hotels', label: 'Hotels & Live Room Board', icon: Building2, count: hotels.length },
            { id: 'watchlist', label: 'Watchlist Alerts', icon: ShieldAlert, count: activeWatchlistCount }
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 whitespace-nowrap transition-all cursor-pointer ${
                  active
                    ? 'bg-[#0B1426] text-white shadow-sm'
                    : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                <Icon size={14} className={active ? 'text-amber-400' : 'text-slate-400'} />
                <span>{tab.label}</span>
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${active ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-600'}`}>
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* ============================================================== */}
        {/* TAB 1: CLEAN GUEST REGISTER                                    */}
        {/* ============================================================== */}
        {activeTab === 'register' && (
          <section className="space-y-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-2xs">
              <div className="flex flex-col md:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search guest name, mobile number, Aadhaar / Passport #, room, or hotel..."
                    className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>

                <select
                  value={selectedHostelId}
                  onChange={(e) => setSelectedHostelId(e.target.value)}
                  className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none min-w-[200px]"
                >
                  <option value="all">All Assigned Hotels ({hotels.length})</option>
                  {hotels.map((h) => (
                    <option key={h._id} value={h._id}>{h.name}</option>
                  ))}
                </select>

                <select
                  value={quickScope}
                  onChange={(e) => setQuickScope(e.target.value)}
                  className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none"
                >
                  <option value="inHouseAndToday">Currently In Hotel + Today</option>
                  <option value="inHouse">Currently In Hotel Only</option>
                  <option value="all">All Arrivals in Date Range</option>
                  <option value="checkedOut">Checked Out Only</option>
                  <option value="foreign">Foreign Guests (Form-C)</option>
                  <option value="missingId">Missing ID Proof Only</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { id: 'today', label: 'Today' },
                    { id: 'yesterday', label: 'Yesterday' },
                    { id: 'last7days', label: 'Last 7 Days' },
                    { id: 'custom', label: 'Custom Dates' },
                    { id: 'all', label: 'All History' }
                  ].map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setDatePreset(d.id)}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                        datePreset === d.id
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}

                  {datePreset === 'custom' && (
                    <div className="flex items-center gap-1.5 ml-1">
                      <input
                        type="date"
                        value={customStart}
                        onChange={(e) => setCustomStart(e.target.value)}
                        className="px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                      />
                      <span className="text-xs text-slate-400">to</span>
                      <input
                        type="date"
                        value={customEnd}
                        onChange={(e) => setCustomEnd(e.target.value)}
                        className="px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                      />
                    </div>
                  )}
                </div>

                <span className="text-[11px] text-slate-500 font-medium">
                  <strong>{records.length}</strong> guest record(s) · {windowBounds.label}
                </span>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
              {loadingRecords ? (
                <div className="p-12 text-center text-xs text-slate-500">
                  <RefreshCw size={22} className="mx-auto animate-spin text-slate-400 mb-2" />
                  Loading guest records...
                </div>
              ) : records.length === 0 ? (
                <div className="p-12 text-center text-slate-500">
                  <Users size={28} className="mx-auto text-slate-300 mb-2" />
                  <p className="text-sm font-bold text-slate-700">No guest records for this filter</p>
                  <p className="text-xs mt-1">Switch date range to <strong>Last 7 Days</strong> or <strong>All History</strong>.</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[980px] text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                      <tr>
                        <th className="px-3.5 py-3 text-center w-10">
                          <input
                            type="checkbox"
                            checked={isAllSelected}
                            onChange={toggleSelectAll}
                            className="w-3.5 h-3.5 rounded cursor-pointer"
                          />
                        </th>
                        <th className="px-3.5 py-3">Hotel &amp; Room</th>
                        <th className="px-3.5 py-3">Guest &amp; Mobile</th>
                        <th className="px-3.5 py-3">Govt ID &amp; Verification</th>
                        <th className="px-3.5 py-3">Address</th>
                        <th className="px-3.5 py-3">Check-In &amp; Status</th>
                        <th className="px-3.5 py-3 text-right">Inspect</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {records.map((r) => {
                        const checked = selectedKeys.has(r.uniqueId);
                        const auditStatus = r.policeInspection?.status || 'Pending';
                        const hasScan = Boolean(r.idProofImage || r.idProofImageBack);
                        return (
                          <tr
                            key={r.uniqueId}
                            className={`transition-colors ${
                              r.hasWatchlistMatch
                                ? 'bg-rose-50/70 hover:bg-rose-50'
                                : checked
                                ? 'hover:bg-slate-50/90'
                                : 'opacity-55'
                            }`}
                          >
                            <td className="px-3.5 py-3 text-center">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleRow(r.uniqueId)}
                                className="w-3.5 h-3.5 rounded cursor-pointer"
                              />
                            </td>
                            <td className="px-3.5 py-3">
                              <p className="font-bold text-slate-900">{titleCase(r.hotelName)}</p>
                              <span className="inline-block mt-0.5 px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-bold text-[10px]">
                                Room {r.roomNumber}
                              </span>
                            </td>
                            <td className="px-3.5 py-3">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-slate-950">{titleCase(r.fullName)}</span>
                                {!r.isPrimary && (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold">
                                    Co-Guest
                                  </span>
                                )}
                                {r.isPrimary && r.coGuestCount > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 text-[10px] font-semibold">
                                    +{r.coGuestCount} Guest{r.coGuestCount > 1 ? 's' : ''}
                                  </span>
                                )}
                                {r.isForeignGuest && (
                                  <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                                    {r.nationality}
                                  </span>
                                )}
                                {r.hasWatchlistMatch && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold">
                                    Watchlist Alert
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] font-mono text-slate-600 mt-0.5">{r.mobileNumber}</p>
                            </td>
                            <td className="px-3.5 py-3">
                              <p className="font-semibold text-slate-800">
                                {r.idProofType} {r.idProofNumber ? `· ${r.idProofNumber}` : ''}
                              </p>
                              <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                                {renderIdBadge(r.idVerificationTier)}
                                {auditStatus !== 'Pending' && (
                                  <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                    auditStatus === 'Verified' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                                  }`}>
                                    {auditStatus}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-3.5 py-3 max-w-[210px]">
                              <p className="text-slate-600 line-clamp-2" title={r.address}>{r.address}</p>
                            </td>
                            <td className="px-3.5 py-3 whitespace-nowrap">
                              <p className="text-slate-800 font-medium">{fmtDateTime(r.checkInDate)}</p>
                              <span className={`inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                r.isInHouse ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                              }`}>
                                {r.isInHouse ? 'In Hotel' : 'Checked Out'}
                              </span>
                            </td>
                            <td className="px-3.5 py-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                {hasScan && (
                                  <button
                                    onClick={() => setLightboxImage(getFullImageUrl(r.idProofImage || r.idProofImageBack))}
                                    className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                                    title="Quick View ID Photo"
                                  >
                                    <ImageIcon size={13} />
                                  </button>
                                )}
                                <button
                                  onClick={() => openInspectModal(r)}
                                  className="px-3 py-1.5 bg-[#0B1426] hover:bg-slate-800 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Eye size={12} /> View ID
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}

        {/* ============================================================== */}
        {/* TAB 2: HOTELS COMPLIANCE TABLE + LIVE ROOM OCCUPANCY BOARD     */}
        {/* ============================================================== */}
        {activeTab === 'hotels' && (
          <section className="space-y-5">
            {hotels.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500">
                No hotels assigned to {stationDisplayName} yet.
              </div>
            ) : (
              <>
                {/* Full-width Hotel Compliance Table */}
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                  <div className="px-5 py-3.5 bg-slate-50/70 border-b border-slate-200 flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-extrabold text-slate-900">Hotels Reporting Under {stationDisplayName}</h2>
                      <p className="text-[11px] text-slate-500">Select any hotel row below to inspect its live room-by-room guest occupancy.</p>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[820px] text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                        <tr>
                          <th className="px-5 py-3">Property &amp; Address</th>
                          <th className="px-4 py-3">Reception Contact</th>
                          <th className="px-4 py-3 text-center">In-House</th>
                          <th className="px-4 py-3 text-center">Today In</th>
                          <th className="px-4 py-3">ID Compliance</th>
                          <th className="px-4 py-3">Last Entry</th>
                          <th className="px-5 py-3 text-right">Quick Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {hotels.map((h) => {
                          const totalSeen = (h.verifiedIdGuests || 0) + (h.missingIdGuests || 0);
                          const pct = totalSeen > 0 ? Math.round(((h.verifiedIdGuests || 0) / totalSeen) * 100) : 100;
                          const isSelectedBoard = boardHotel?._id === h._id;
                          return (
                            <tr
                              key={h._id}
                              onClick={() => setBoardHotelId(h._id)}
                              className={`cursor-pointer transition-colors ${isSelectedBoard ? 'bg-blue-50/50' : 'hover:bg-slate-50'}`}
                            >
                              <td className="px-5 py-3.5">
                                <div className="flex items-center gap-2">
                                  <span className="font-extrabold text-slate-950 text-sm">{titleCase(h.name)}</span>
                                  {h.isSilentOver48h && (
                                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                                      48h+ No Entry
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
                                  <MapPin size={11} /> {[h.address, h.city].filter(Boolean).join(', ') || '—'}
                                </p>
                              </td>
                              <td className="px-4 py-3.5" onClick={(e) => e.stopPropagation()}>
                                {h.contactNumber ? (
                                  <div className="flex items-center gap-2">
                                    <a href={`tel:${h.contactNumber}`} className="font-mono font-bold text-blue-700 hover:underline flex items-center gap-1">
                                      <Phone size={11} /> {h.contactNumber}
                                    </a>
                                    <button
                                      onClick={() => openWhatsAppAlert(h.contactNumber, h.name, 'Please ensure all current guest Govt IDs are updated on the NXHotel Police Register.')}
                                      className="p-1 rounded bg-green-50 text-green-700 hover:bg-green-100 cursor-pointer"
                                      title="WhatsApp Hotel Manager"
                                    >
                                      <MessageCircle size={12} />
                                    </button>
                                  </div>
                                ) : '—'}
                              </td>
                              <td className="px-4 py-3.5 text-center font-black text-slate-900 text-sm">{h.inHouseGuests}</td>
                              <td className="px-4 py-3.5 text-center font-bold text-emerald-700 text-sm">{h.todayCheckIns}</td>
                              <td className="px-4 py-3.5 min-w-[140px]">
                                <div className="flex items-center justify-between text-[10px] font-bold mb-1">
                                  <span className={pct < 100 ? 'text-amber-700' : 'text-emerald-700'}>{pct}% IDs Logged</span>
                                  {h.missingIdGuests > 0 && <span className="text-amber-700">{h.missingIdGuests} missing</span>}
                                </div>
                                <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                  <div className={`h-full rounded-full ${pct >= 90 ? 'bg-emerald-500' : pct >= 50 ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${pct}%` }} />
                                </div>
                              </td>
                              <td className="px-4 py-3.5 text-[11px] text-slate-500 whitespace-nowrap">
                                {fmtShortTime(h.lastCheckInAt)}
                              </td>
                              <td className="px-5 py-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    onClick={() => { setSelectedHostelId(h._id); setActiveTab('register'); }}
                                    className="px-2.5 py-1.5 bg-[#0B1426] hover:bg-slate-800 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                                  >
                                    Guests
                                  </button>
                                  <button
                                    onClick={() => handleHotelTodaySheet(h)}
                                    className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Printer size={12} /> Sheet
                                  </button>
                                  <button
                                    onClick={() => printHotelComplianceNotice({
                                      hotel: h,
                                      stationLabel: stationDisplayName,
                                      zoneLabel: showZonePill ? pp.policeZone : '',
                                      officerName: officer.name || '',
                                      officerRank: pp.rank || '',
                                      officerBadge: pp.badgeNumber || ''
                                    })}
                                    className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded-lg text-[11px] font-bold cursor-pointer"
                                  >
                                    Notice
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Live Room-by-Room Occupancy Inspector for Selected Hotel */}
                {boardHotel && (
                  <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 rounded-xl bg-slate-900 text-amber-400">
                          <DoorOpen size={18} />
                        </div>
                        <div>
                          <h3 className="text-sm font-extrabold text-slate-950">
                            Live Room-by-Room Occupancy · {titleCase(boardHotel.name)}
                          </h3>
                          <p className="text-[11px] text-slate-500">
                            Currently staying guests mapped by room number ({(boardHotel.roomBoard || []).length} occupied room(s))
                          </p>
                        </div>
                      </div>
                      <button
                        onClick={() => handleHotelTodaySheet(boardHotel)}
                        className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Printer size={13} /> Print {titleCase(boardHotel.name)} Sheet
                      </button>
                    </div>

                    {(boardHotel.roomBoard || []).length === 0 ? (
                      <div className="p-8 text-center text-xs text-slate-500">
                        No currently occupied rooms at {titleCase(boardHotel.name)}.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {boardHotel.roomBoard
                          .slice()
                          .sort((a, b) => String(a.roomNumber).localeCompare(String(b.roomNumber), undefined, { numeric: true }))
                          .map((rm) => (
                            <div
                              key={rm.stayId}
                              onClick={() => handleRoomBoardInspect(rm, boardHotel)}
                              className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 hover:bg-white hover:border-slate-300 hover:shadow-xs transition-all cursor-pointer flex flex-col justify-between gap-2.5"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <span className="px-2 py-0.5 rounded-md bg-[#0B1426] text-white font-black text-xs">
                                    Room {rm.roomNumber}
                                  </span>
                                  {rm.roomType && <span className="ml-1.5 text-[10px] text-slate-500 font-semibold">{rm.roomType}</span>}
                                </div>
                                {renderIdBadge(rm.idVerificationTier)}
                              </div>

                              <div>
                                <p className="text-sm font-extrabold text-slate-950">{titleCase(rm.guestName)}</p>
                                <p className="text-xs font-mono text-slate-600 mt-0.5">{rm.mobileNumber || '—'}</p>
                                {rm.coGuestNames && rm.coGuestNames.length > 0 && (
                                  <p className="text-[11px] text-slate-500 mt-1 truncate">
                                    + {rm.coGuestNames.map(titleCase).join(', ')}
                                  </p>
                                )}
                              </div>

                              <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between text-[11px] text-slate-500">
                                <span>In: {fmtShortTime(rm.checkInDate)}</span>
                                <span className="font-bold text-slate-900 flex items-center gap-1">
                                  <Eye size={11} /> Inspect ID
                                </span>
                              </div>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {/* ============================================================== */}
        {/* TAB 3: WATCHLIST ALERTS                                        */}
        {/* ============================================================== */}
        {activeTab === 'watchlist' && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 h-fit shadow-2xs">
              <h3 className="text-sm font-extrabold text-slate-950 mb-1">Add Lookout / Watchlist Alert</h3>
              <p className="text-xs text-slate-500 mb-4">Get alerted automatically if this person checks into any assigned hotel.</p>
              <form onSubmit={handleCreateWatchlist} className="space-y-3">
                <input
                  type="text"
                  placeholder="Full Name (optional)"
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none"
                  value={watchlistForm.fullName}
                  onChange={(e) => setWatchlistForm({ ...watchlistForm, fullName: e.target.value })}
                />
                <input
                  type="text"
                  placeholder="Mobile Number"
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none"
                  value={watchlistForm.mobileNumber}
                  onChange={(e) => setWatchlistForm({ ...watchlistForm, mobileNumber: e.target.value })}
                />
                <input
                  type="text"
                  placeholder="Aadhaar / Passport / DL Number"
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium uppercase outline-none"
                  value={watchlistForm.idProofNumber}
                  onChange={(e) => setWatchlistForm({ ...watchlistForm, idProofNumber: e.target.value })}
                />
                <textarea
                  rows={3}
                  required
                  placeholder="Reason / instruction for duty officer *"
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none"
                  value={watchlistForm.reason}
                  onChange={(e) => setWatchlistForm({ ...watchlistForm, reason: e.target.value })}
                />
                <button
                  type="submit"
                  disabled={savingWatchlist}
                  className="w-full py-2.5 bg-[#0B1426] hover:bg-slate-800 text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingWatchlist ? 'Saving...' : 'Activate Alert'}
                </button>
              </form>
            </div>

            <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
              <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/70">
                <h3 className="text-sm font-extrabold text-slate-900">Active &amp; Past Alerts</h3>
              </div>
              {watchlist.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500">No watchlist alerts added yet.</div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {watchlist.map((item) => {
                    const hits = item.matchedStays || [];
                    return (
                      <div key={item._id} className={`p-4 ${!item.isActive ? 'opacity-50' : ''}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-bold text-slate-950">
                              {item.fullName || 'Lookout Entry'}
                              {!item.isActive && <span className="ml-2 text-[10px] text-emerald-700 font-bold">(Resolved)</span>}
                            </p>
                            <p className="text-xs text-slate-500 mt-0.5">
                              {[item.mobileNumber && `Ph: ${item.mobileNumber}`, item.idProofNumber && `ID: ${item.idProofNumber}`].filter(Boolean).join(' · ')}
                            </p>
                            <p className="text-xs text-slate-700 mt-1">{item.reason}</p>
                          </div>
                          <button
                            onClick={() => handleToggleWatchlist(item)}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
                          >
                            {item.isActive ? 'Resolve' : 'Re-open'}
                          </button>
                        </div>

                        {hits.length > 0 && (
                          <div className="mt-2.5 p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-1">
                            {hits.map((m, idx) => (
                              <p key={idx}>
                                <strong>Match:</strong> {m.guestName} at <strong>{m.hotelName}</strong> (Room {m.roomNumber}) · {fmtDateTime(m.checkInDate)}
                              </p>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}
      </main>

      {/* ============================================================== */}
      {/* GUEST INSPECTION & ID VIEWER MODAL                             */}
      {/* ============================================================== */}
      {inspectRow && createPortal(
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[9999] overflow-y-auto p-3 sm:p-6 flex items-center justify-center" onClick={() => setInspectRow(null)}>
          <div className="bg-white rounded-3xl max-w-2xl w-full overflow-hidden shadow-2xl border border-slate-200 max-h-[90vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="p-5 bg-[#0B1426] text-white flex items-start justify-between gap-3 shrink-0">
              <div>
                <p className="text-[11px] text-amber-300 font-bold uppercase tracking-wider">
                  {titleCase(inspectRow.hotelName)} · Room {inspectRow.roomNumber}
                </p>
                <h2 className="text-xl font-extrabold mt-0.5">{titleCase(inspectRow.fullName)}</h2>
                <p className="text-xs text-slate-300 mt-0.5">
                  {inspectRow.mobileNumber} · Checked in {fmtDateTime(inspectRow.checkInDate)}
                </p>
              </div>
              <button onClick={() => setInspectRow(null)} className="p-2 rounded-full hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer">
                <X size={18} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                  <p className="text-[10px] font-bold uppercase text-slate-400">Identity Details</p>
                  <p><strong>Govt ID:</strong> {inspectRow.idProofType} {inspectRow.idProofNumber ? `(${inspectRow.idProofNumber})` : ''}</p>
                  <p><strong>Status:</strong> {renderIdBadge(inspectRow.idVerificationTier)}</p>
                  <p><strong>Address:</strong> {inspectRow.address}</p>
                  {inspectRow.emergencyContactNumber && (
                    <p><strong>Emergency:</strong> {inspectRow.emergencyContactNumber}</p>
                  )}
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                  <p className="text-[10px] font-bold uppercase text-slate-400">Hotel &amp; Stay Info</p>
                  <p><strong>Occupancy:</strong> {inspectRow.isInHouse ? 'Currently In Hotel' : 'Checked Out'} ({inspectRow.occupants} person(s))</p>
                  <p><strong>Hotel Phone:</strong> {inspectRow.hotelPhone || '—'}</p>
                  {inspectRow.coGuestNames && inspectRow.coGuestNames.length > 0 && (
                    <p><strong>Co-Guests:</strong> {inspectRow.coGuestNames.map(titleCase).join(', ')}</p>
                  )}
                  {(inspectRow.arrivedFrom || inspectRow.nextDestination) && (
                    <p><strong>Travel:</strong> {inspectRow.arrivedFrom || '—'} → {inspectRow.nextDestination || '—'}</p>
                  )}
                </div>
              </div>

              {(inspectRow.isForeignGuest || inspectRow.passportNumber) && (
                <div className="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200 space-y-1">
                  <p className="text-[10px] font-bold uppercase text-indigo-700">Foreign Guest / Form-C</p>
                  <p><strong>Nationality:</strong> {inspectRow.nationality} · <strong>Passport:</strong> {inspectRow.passportNumber || '—'} · <strong>Visa:</strong> {inspectRow.visaNumber || '—'}</p>
                  <p><strong>Form-C Status:</strong> {inspectRow.cFormStatus || 'Pending'} {inspectRow.cFormNumber ? `(${inspectRow.cFormNumber})` : ''}</p>
                </div>
              )}

              {/* Front / Back ID Proof */}
              <div>
                <p className="text-[11px] font-bold uppercase text-slate-500 mb-2">Uploaded ID Proof Scans</p>
                {!inspectRow.idProofImage && !inspectRow.idProofImageBack ? (
                  <div className="p-4 rounded-2xl border border-dashed border-amber-300 bg-amber-50 text-amber-900 font-medium">
                    No ID proof image scan uploaded on this record.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {inspectRow.idProofImage && (
                      <div className="border border-slate-200 rounded-2xl overflow-hidden">
                        <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex justify-between text-[10px] font-bold text-slate-500">
                          <span>Front Side</span>
                          <button onClick={() => setLightboxImage(getFullImageUrl(inspectRow.idProofImage))} className="text-blue-600 cursor-pointer flex items-center gap-1">
                            Zoom <ExternalLink size={10} />
                          </button>
                        </div>
                        <img
                          src={getFullImageUrl(inspectRow.idProofImage)}
                          alt="Front ID"
                          className="w-full h-44 object-contain bg-white cursor-pointer"
                          onClick={() => setLightboxImage(getFullImageUrl(inspectRow.idProofImage))}
                        />
                      </div>
                    )}
                    {inspectRow.idProofImageBack && (
                      <div className="border border-slate-200 rounded-2xl overflow-hidden">
                        <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex justify-between text-[10px] font-bold text-slate-500">
                          <span>Back Side</span>
                          <button onClick={() => setLightboxImage(getFullImageUrl(inspectRow.idProofImageBack))} className="text-blue-600 cursor-pointer flex items-center gap-1">
                            Zoom <ExternalLink size={10} />
                          </button>
                        </div>
                        <img
                          src={getFullImageUrl(inspectRow.idProofImageBack)}
                          alt="Back ID"
                          className="w-full h-44 object-contain bg-white cursor-pointer"
                          onClick={() => setLightboxImage(getFullImageUrl(inspectRow.idProofImageBack))}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {(loadingTimeline || (timelineData.timeline || []).length > 1) && (
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                  <span className="font-bold text-slate-800 flex items-center gap-1.5">
                    <History size={14} /> Other Stays Under Station ({timelineData.distinctHotelsCount || 0} hotels)
                  </span>
                  {loadingTimeline ? (
                    <p className="text-slate-500">Checking station history...</p>
                  ) : (
                    <div className="space-y-1.5 max-h-32 overflow-y-auto">
                      {timelineData.timeline.map((t) => (
                        <div key={t.stayId} className="flex justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200">
                          <span className="font-semibold text-slate-900">{titleCase(t.hotelName)} · Rm {t.roomNumber}</span>
                          <span className="text-slate-500">{fmtDateTime(t.checkInDate)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <form onSubmit={handleSaveInspection} className="p-4 rounded-2xl bg-slate-100 border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">Officer Verification Status</span>
                  <button
                    type="button"
                    onClick={() => printHotelComplianceNotice({
                      hotel: { name: inspectRow.hotelName, address: inspectRow.hotelAddress, contactNumber: inspectRow.hotelPhone },
                      stationLabel: stationDisplayName,
                      zoneLabel: showZonePill ? pp.policeZone : '',
                      officerName: officer.name || '',
                      officerRank: pp.rank || '',
                      officerBadge: pp.badgeNumber || '',
                      guestContext: inspectRow
                    })}
                    className="text-[11px] font-bold text-slate-700 hover:text-slate-950 underline cursor-pointer"
                  >
                    Print Verification Notice for Hotel
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  {[
                    { id: 'Verified', label: 'Verified OK', icon: CheckCircle2 },
                    { id: 'Flagged', label: 'Flag for Inquiry', icon: Flag }
                  ].map((opt) => {
                    const Icon = opt.icon;
                    const active = inspectionStatus === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setInspectionStatus(opt.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 cursor-pointer ${
                          active
                            ? opt.id === 'Verified'
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'bg-rose-600 border-rose-600 text-white'
                            : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        <Icon size={13} /> {opt.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={inspectionRemark}
                    onChange={(e) => setInspectionRemark(e.target.value)}
                    placeholder="Optional officer note..."
                    className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs outline-none"
                  />
                  <button
                    type="submit"
                    disabled={savingInspection}
                    className="px-4 py-2 bg-[#0B1426] hover:bg-slate-800 text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {savingInspection ? 'Saving...' : 'Save'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Lightbox */}
      {lightboxImage && createPortal(
        <div className="fixed inset-0 bg-black/90 z-[10000] flex items-center justify-center p-4" onClick={() => setLightboxImage(null)}>
          <button onClick={() => setLightboxImage(null)} className="absolute top-5 right-5 p-2 rounded-full bg-white/15 text-white cursor-pointer">
            <X size={20} />
          </button>
          <img src={lightboxImage} alt="ID Proof" className="max-w-full max-h-[90vh] object-contain rounded-xl" />
        </div>,
        document.body
      )}
    </div>
  );
}
