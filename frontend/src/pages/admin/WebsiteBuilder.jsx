import React, { useState, useEffect, useCallback } from 'react';
import { useOutletContext } from 'react-router-dom';
import axios from 'axios';
import {
  Globe,
  Palette,
  Image as ImageIcon,
  BedDouble,
  Sparkles,
  CreditCard,
  MapPin,
  ExternalLink,
  Copy,
  Check,
  Save,
  Upload,
  Plus,
  Trash2,
  Eye,
  EyeOff,
  ShieldCheck,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Loader2
} from 'lucide-react';
import { getFullImageUrl } from '../../utils/imageUrl';

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';

const THEME_PRESETS = [
  {
    id: 'heritage_alabaster',
    name: 'Heritage Alabaster',
    desc: 'Warm sandstone, deep espresso & antique bronze',
    primaryColor: '#1F2421',
    accentColor: '#9A7B4F',
    backgroundColor: '#FAF8F5',
    surfaceColor: '#F2EFE9',
    headingFont: 'Playfair Display'
  },
  {
    id: 'modern_obsidian',
    name: 'Modern Charcoal',
    desc: 'Crisp ivory canvas with ink charcoal & warm gold',
    primaryColor: '#18181B',
    accentColor: '#B48B4B',
    backgroundColor: '#FAF9F7',
    surfaceColor: '#EFECE6',
    headingFont: 'Cormorant Garamond'
  },
  {
    id: 'coastal_sage',
    name: 'Coastal Sage',
    desc: 'Serene botanical mist, forest pine & linen',
    primaryColor: '#1B3022',
    accentColor: '#8C6D46',
    backgroundColor: '#F7F9F7',
    surfaceColor: '#EDF2EE',
    headingFont: 'Playfair Display'
  },
  {
    id: 'royal_emerald',
    name: 'Royal Emerald',
    desc: 'Deep jewel emerald paired with soft alabaster',
    primaryColor: '#0D3B2E',
    accentColor: '#C59B5F',
    backgroundColor: '#FAF8F5',
    surfaceColor: '#EEF3F0',
    headingFont: 'Cormorant Garamond'
  }
];

const AMENITY_ICONS = [
  { id: 'utensils', label: 'Dining / Restaurant' },
  { id: 'pool', label: 'Poolside / Spa' },
  { id: 'bell', label: '24/7 Concierge / Butler' },
  { id: 'wifi', label: 'High-Speed Wi-Fi' },
  { id: 'car', label: 'Airport Transfer / Parking' },
  { id: 'coffee', label: 'Cafe / Breakfast' },
  { id: 'sparkles', label: 'Banquet / Events' },
  { id: 'shield', label: '24/7 Security' },
  { id: 'dumbbell', label: 'Fitness / Wellness' },
  { id: 'tv', label: 'Smart Entertainment' }
];

const GALLERY_CATEGORIES = ['Rooms & Suites', 'Architecture', 'Dining', 'Amenities', 'Events', 'Other'];

const TABS = [
  { id: 'brand', label: 'Brand & Theme', icon: Palette },
  { id: 'hero', label: 'Hero & Story', icon: ImageIcon },
  { id: 'rooms', label: 'Rooms Showcase', icon: BedDouble },
  { id: 'amenities', label: 'Amenities & Gallery', icon: Sparkles },
  { id: 'booking', label: 'Booking & Razorpay', icon: CreditCard },
  { id: 'contact', label: 'Contact & Policies', icon: MapPin }
];

export default function WebsiteBuilder() {
  const { globalProperty, hostels = [] } = useOutletContext() || {};
  const [selectedHostelId, setSelectedHostelId] = useState(() =>
    globalProperty && globalProperty !== 'all' ? globalProperty : ''
  );

  const [activeTab, setActiveTab] = useState('brand');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingKey, setUploadingKey] = useState('');
  const [toastMsg, setToastMsg] = useState({ type: '', text: '' });

  const [website, setWebsite] = useState(null);
  const [hostelInfo, setHostelInfo] = useState(null);
  const [pmsRoomTypes, setPmsRoomTypes] = useState([]);
  const [hasRazorpaySecret, setHasRazorpaySecret] = useState(false);
  const [razorpaySecretInput, setRazorpaySecretInput] = useState('');
  const [showSecretInput, setShowSecretInput] = useState(false);
  const [slugStatus, setSlugStatus] = useState({ checking: false, available: true, message: '' });
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [domainInstructions, setDomainInstructions] = useState(null);
  const [verifyingDomain, setVerifyingDomain] = useState(false);
  const [copiedField, setCopiedField] = useState('');

  useEffect(() => {
    if (globalProperty && globalProperty !== 'all') {
      setSelectedHostelId(globalProperty);
    }
  }, [globalProperty]);

  const showToast = (type, text) => {
    setToastMsg({ type, text });
    setTimeout(() => setToastMsg({ type: '', text: '' }), 4000);
  };

  const loadConfig = useCallback(async (targetHostelId = selectedHostelId) => {
    setLoading(true);
    try {
      const q = targetHostelId ? `?hostel=${encodeURIComponent(targetHostelId)}` : '';
      const res = await axios.get(`${API}/api/website/config${q}`);
      if (res.data?.success && res.data.data) {
        const d = res.data.data;
        setWebsite(d.website);
        setHostelInfo(d.hostel);
        setPmsRoomTypes(d.pmsRoomTypes || []);
        setHasRazorpaySecret(Boolean(d.hasRazorpaySecret));
        setDomainInstructions(d.domainInstructions || null);
        setRazorpaySecretInput('');
        if (d.hostel?._id && !selectedHostelId) {
          setSelectedHostelId(d.hostel._id);
        }
      }
    } catch (err) {
      showToast('error', err.response?.data?.message || 'Failed to load website settings');
    } finally {
      setLoading(false);
    }
  }, [selectedHostelId]);

  useEffect(() => {
    loadConfig(selectedHostelId);
  }, [selectedHostelId]);

  const handleUploadImage = async (file, key, onUrl) => {
    if (!file) return;
    setUploadingKey(key);
    try {
      const fd = new FormData();
      fd.append('image', file);
      const res = await axios.post(`${API}/api/website/upload`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      if (res.data?.url) {
        onUrl(res.data.url);
        showToast('success', 'Image uploaded successfully');
      }
    } catch (err) {
      showToast('error', err.response?.data?.message || 'Image upload failed');
    } finally {
      setUploadingKey('');
    }
  };

  const checkSlug = async (rawSlug) => {
    if (!rawSlug || !hostelInfo?._id) return;
    setSlugStatus({ checking: true, available: true, message: 'Checking...' });
    try {
      const res = await axios.get(
        `${API}/api/website/check-slug?slug=${encodeURIComponent(rawSlug)}&hostel=${encodeURIComponent(hostelInfo._id)}`
      );
      setSlugStatus({
        checking: false,
        available: Boolean(res.data?.available),
        message: res.data?.message || ''
      });
    } catch {
      setSlugStatus({ checking: false, available: true, message: '' });
    }
  };

  const handleSave = async (e) => {
    if (e) e.preventDefault();
    if (!website || !hostelInfo?._id) return;
    setSaving(true);
    try {
      const payload = {
        ...website,
        hostel: hostelInfo._id,
        bookingSettings: {
          ...(website.bookingSettings || {}),
          ...(razorpaySecretInput.trim() ? { razorpayKeySecret: razorpaySecretInput.trim() } : {})
        }
      };
      const res = await axios.put(`${API}/api/website/config`, payload);
      if (res.data?.success) {
        setWebsite(res.data.data.website);
        setHasRazorpaySecret(Boolean(res.data.data.hasRazorpaySecret));
        if (res.data.data.domainInstructions) {
          setDomainInstructions(res.data.data.domainInstructions);
        }
        setRazorpaySecretInput('');
        showToast('success', 'Website configuration saved & published!');
      }
    } catch (err) {
      showToast('error', err.response?.data?.message || 'Failed to save website settings');
    } finally {
      setSaving(false);
    }
  };

  const copyTextValue = (val, key) => {
    if (!val) return;
    navigator.clipboard?.writeText(val);
    setCopiedField(key);
    setTimeout(() => setCopiedField(''), 2000);
  };

  const handleVerifyCustomDomain = async () => {
    if (!hostelInfo?._id) return;
    const rawDomain = String(website?.customDomain || '').trim();
    if (!rawDomain) {
      showToast('error', 'Please enter your custom domain first (e.g. www.yourhotel.com)');
      return;
    }
    setVerifyingDomain(true);
    try {
      const res = await axios.post(`${API}/api/website/verify-domain`, {
        hostel: hostelInfo._id,
        customDomain: rawDomain
      });
      if (res.data?.success && res.data.data) {
        const d = res.data.data;
        setWebsite(d.website);
        if (d.domainInstructions) setDomainInstructions(d.domainInstructions);
        const verified = d.website?.domainStatus === 'verified';
        showToast(
          verified ? 'success' : 'error',
          d.verification?.message || (verified ? 'Custom domain verified!' : 'DNS not yet updated.')
        );
      }
    } catch (err) {
      showToast('error', err.response?.data?.message || 'Unable to verify DNS records right now');
    } finally {
      setVerifyingDomain(false);
    }
  };

  const syncRoomsFromPms = () => {
    if (!website) return;
    const existing = Array.isArray(website.roomCategories) ? [...website.roomCategories] : [];
    const seen = new Set(existing.map((c) => c.roomType));
    let added = 0;
    pmsRoomTypes.forEach((rt) => {
      if (!seen.has(rt.roomType)) {
        existing.push({
          roomType: rt.roomType,
          displayName: rt.roomType,
          categoryTag: rt.roomType.toUpperCase(),
          description: `Thoughtfully appointed ${rt.roomType} with modern comforts and serene ambiance.`,
          sizeSqFt: '300 sq ft',
          bedType: 'King Bed',
          maxGuests: rt.maxCapacity || 2,
          baseRateOverride: null,
          amenities: ['High-Speed Wi-Fi', 'Air Conditioning', 'En-suite Bathroom'],
          images: [],
          featured: true
        });
        added += 1;
      }
    });
    setWebsite({ ...website, roomCategories: existing });
    showToast('success', added > 0 ? `Synced ${added} new room category from PMS!` : 'All PMS room types are already synced.');
  };

  const livePath = website?.slug ? `/site/${website.slug}` : '';
  const fullLiveUrl = typeof window !== 'undefined' && livePath ? `${window.location.origin}${livePath}` : livePath;

  const copyLiveLink = () => {
    if (!fullLiveUrl) return;
    navigator.clipboard?.writeText(fullLiveUrl);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  const updateNested = (section, key, value) => {
    setWebsite((prev) => ({
      ...prev,
      [section]: {
        ...(prev?.[section] || {}),
        [key]: value
      }
    }));
  };

  if (loading && !website) {
    return (
      <div className="p-10 flex items-center justify-center">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-500">
          <Loader2 className="animate-spin" size={18} />
          <span>Loading Hotel Website Studio...</span>
        </div>
      </div>
    );
  }

  if (!website) {
    return (
      <div className="p-8 bg-white rounded-3xl border border-slate-200 text-center space-y-3">
        <Globe className="mx-auto text-slate-400" size={32} />
        <p className="font-black text-slate-900">
          {toastMsg.text || 'No property found to configure a website.'}
        </p>
        <button
          type="button"
          onClick={() => loadConfig(selectedHostelId)}
          className="px-4 py-2 bg-slate-950 text-white rounded-xl text-xs font-black uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw size={13} />
          <span>Retry Loading</span>
        </button>
      </div>
    );
  }

  const bs = website.bookingSettings || {};

  return (
    <div className="max-w-[1520px] mx-auto w-full space-y-5 pb-24">
      {/* ─── TOP STUDIO HEADER ─── */}
      <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200 shadow-2xs flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="w-9 h-9 rounded-2xl bg-slate-950 text-amber-300 flex items-center justify-center shadow-2xs">
              <Globe size={18} />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-black text-slate-950 tracking-tight flex items-center gap-2">
                <span>Hotel Website &amp; Booking Engine Studio</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                  website.isPublished
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}>
                  {website.isPublished ? '● Live' : 'Draft'}
                </span>
              </h1>
              <p className="text-xs font-semibold text-slate-500">
                Fully editable white-label website with live room availability &amp; Razorpay online checkout.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hostels.length > 1 && (
            <select
              value={hostelInfo?._id || selectedHostelId}
              onChange={(e) => setSelectedHostelId(e.target.value)}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black text-slate-900"
            >
              {hostels.map((h) => (
                <option key={h._id} value={h._id}>{h.name}</option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => setWebsite((p) => ({ ...p, isPublished: !p.isPublished }))}
            className={`px-3 py-2 rounded-xl text-xs font-black border flex items-center gap-1.5 cursor-pointer transition-colors ${
              website.isPublished
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
            }`}
          >
            {website.isPublished ? <Eye size={14} /> : <EyeOff size={14} />}
            <span>{website.isPublished ? 'Published' : 'Unpublished'}</span>
          </button>

          {livePath && (
            <button
              type="button"
              onClick={copyLiveLink}
              className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              title={fullLiveUrl}
            >
              {copiedUrl ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
              <span>{copiedUrl ? 'Copied Link' : `/site/${website.slug}`}</span>
            </button>
          )}

          {livePath && (
            <a
              href={livePath}
              target="_blank"
              rel="noreferrer"
              className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 rounded-xl text-xs font-black flex items-center gap-1.5"
            >
              <ExternalLink size={14} />
              <span>Open Live Site</span>
            </a>
          )}

          {website.customDomain && website.domainStatus === 'verified' && (
            <a
              href={`https://${website.customDomain}`}
              target="_blank"
              rel="noreferrer"
              className="px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 rounded-xl text-xs font-black flex items-center gap-1.5"
            >
              <Globe size={14} />
              <span>{website.customDomain}</span>
            </a>
          )}

          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="px-4 py-2 bg-slate-950 hover:bg-slate-800 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            <span>{saving ? 'Saving...' : 'Save Website'}</span>
          </button>
        </div>
      </div>

      {toastMsg.text && (
        <div className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
          toastMsg.type === 'error'
            ? 'bg-rose-50 border-rose-200 text-rose-800'
            : 'bg-emerald-50 border-emerald-200 text-emerald-800'
        }`}>
          {toastMsg.type === 'error' ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
          <span>{toastMsg.text}</span>
        </div>
      )}

      {/* ─── NAVIGATION TABS ─── */}
      <div className="flex items-center gap-1.5 p-1.5 bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-2xs">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-all ${
                active ? 'bg-slate-950 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon size={14} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* ═══════════════════════════════════════════════════════════════
          TAB 1: BRAND & THEME
      ═══════════════════════════════════════════════════════════════ */}
      {activeTab === 'brand' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 space-y-4">
            <h2 className="text-sm font-black uppercase tracking-wider text-slate-800">1. Brand Identity &amp; Public URL</h2>

            <div>
              <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Public Website Slug *</label>
              <div className="flex items-center">
                <span className="px-3 py-2 bg-slate-100 border border-r-0 border-slate-200 rounded-l-xl text-xs font-mono font-bold text-slate-500">
                  {typeof window !== 'undefined' ? window.location.origin : ''}/site/
                </span>
                <input
                  type="text"
                  value={website.slug || ''}
                  onChange={(e) => {
                    const clean = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-');
                    setWebsite({ ...website, slug: clean });
                    checkSlug(clean);
                  }}
                  className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-r-xl text-xs font-mono font-black text-slate-900 focus:bg-white focus:outline-none"
                />
              </div>
              {slugStatus.message && (
                <p className={`text-[11px] font-bold mt-1 ${slugStatus.available ? 'text-emerald-700' : 'text-rose-600'}`}>
                  {slugStatus.message}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Hotel Brand Display Name *</label>
                <input
                  type="text"
                  value={website.brand?.displayName || ''}
                  onChange={(e) => updateNested('brand', 'displayName', e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Top Badge / Location Eyebrow</label>
                <input
                  type="text"
                  placeholder="e.g. UDAIPUR • LAKE PICHOLA • EST. 1894"
                  value={website.brand?.badgeText || ''}
                  onChange={(e) => updateNested('brand', 'badgeText', e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Brand Tagline</label>
                <input
                  type="text"
                  value={website.brand?.tagline || ''}
                  onChange={(e) => updateNested('brand', 'tagline', e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Established Year</label>
                <input
                  type="text"
                  placeholder="e.g. 2018"
                  value={website.brand?.establishedYear || ''}
                  onChange={(e) => updateNested('brand', 'establishedYear', e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
            </div>

            {/* Logo Uploader */}
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="w-16 h-16 rounded-xl bg-white border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
                {website.brand?.logoUrl ? (
                  <img src={getFullImageUrl(website.brand.logoUrl)} alt="Logo" className="w-full h-full object-contain p-1" />
                ) : (
                  <span className="text-[10px] font-bold text-slate-400">No Logo</span>
                )}
              </div>
              <div className="flex-1 space-y-2">
                <label className="block text-[10px] font-black uppercase text-slate-500">Hotel Logo Image URL or Upload</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="https://... or upload"
                    value={website.brand?.logoUrl || ''}
                    onChange={(e) => updateNested('brand', 'logoUrl', e.target.value)}
                    className="flex-1 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold"
                  />
                  <label className="px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer shrink-0">
                    {uploadingKey === 'logo' ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                    <span>Upload</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleUploadImage(e.target.files?.[0], 'logo', (url) => updateNested('brand', 'logoUrl', url))}
                    />
                  </label>
                </div>
              </div>
            </div>

            {/* Custom Domain Mapping & DNS Setup Wizard */}
            <div className="pt-4 border-t border-slate-100 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                    <Globe size={14} className="text-indigo-600" />
                    Custom Brand Domain (Apna Domain Lagayein)
                  </h3>
                  <p className="text-[11px] font-semibold text-slate-500 mt-0.5">
                    Connect your own domain like <span className="font-mono text-slate-700">www.hotelroyal.com</span> or <span className="font-mono text-slate-700">book.yourhotel.in</span> with automatic SSL.
                  </p>
                </div>
                {website.customDomain && (
                  <span
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase border ${
                      website.domainStatus === 'verified'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {website.domainStatus === 'verified' ? 'DNS Verified & Active' : 'Pending DNS Verification'}
                  </span>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  placeholder="e.g. www.yourhotel.com or book.yourhotel.in"
                  value={website.customDomain || ''}
                  onChange={(e) => {
                    const val = e.target.value.toLowerCase().replace(/^https?:\/\//i, '').split('/')[0].trim();
                    setWebsite({
                      ...website,
                      customDomain: val,
                      domainStatus: val ? (val === website.customDomain ? website.domainStatus : 'pending') : 'none'
                    });
                  }}
                  className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleVerifyCustomDomain}
                  disabled={verifyingDomain || !website.customDomain}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {verifyingDomain ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                  <span>{verifyingDomain ? 'Checking DNS...' : 'Verify DNS'}</span>
                </button>
              </div>

              {website.domainCheckDetails?.message && (
                <div
                  className={`p-2.5 rounded-xl border text-[11px] font-bold flex items-start gap-2 ${
                    website.domainStatus === 'verified'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  {website.domainStatus === 'verified' ? (
                    <CheckCircle2 size={15} className="shrink-0 mt-0.5 text-emerald-600" />
                  ) : (
                    <AlertCircle size={15} className="shrink-0 mt-0.5 text-amber-600" />
                  )}
                  <span>{website.domainCheckDetails.message}</span>
                </div>
              )}

              {website.customDomain && domainInstructions && (
                <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 space-y-2.5">
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-600">
                    Step-by-Step DNS Setup (GoDaddy / Cloudflare / Namecheap / BigRock)
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead>
                        <tr className="text-slate-500 border-b border-slate-200">
                          <th className="py-1.5 pr-3 font-black uppercase">Type</th>
                          <th className="py-1.5 pr-3 font-black uppercase">Host / Name</th>
                          <th className="py-1.5 pr-3 font-black uppercase">Points To / Value</th>
                          <th className="py-1.5 text-right font-black uppercase">Copy</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/70 font-mono">
                        {(() => {
                          const typedApex = website.customDomain.split('.').length === 2;
                          const useA = typedApex && Boolean(domainInstructions.aRecordIp);
                          const targetVal = useA ? domainInstructions.aRecordIp : domainInstructions.cnameTarget;
                          return (
                            <tr>
                              <td className="py-2 pr-3 font-black text-indigo-700">{useA ? 'A Record' : 'CNAME'}</td>
                              <td className="py-2 pr-3 font-bold text-slate-800">
                                {typedApex ? '@' : (website.customDomain.split('.')[0] || 'www')}
                              </td>
                              <td className="py-2 pr-3 text-slate-700 break-all">{targetVal}</td>
                              <td className="py-2 text-right">
                                <button
                                  type="button"
                                  onClick={() => copyTextValue(targetVal, 'cname')}
                                  className="px-2 py-1 bg-white border border-slate-200 rounded-lg text-[10px] font-sans font-bold hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                                >
                                  {copiedField === 'cname' ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                                  <span>{copiedField === 'cname' ? 'Copied' : 'Copy'}</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })()}
                        {domainInstructions.txtValue && (
                          <tr>
                            <td className="py-2 pr-3 font-black text-amber-700">TXT</td>
                            <td className="py-2 pr-3 font-bold text-slate-800">{domainInstructions.txtHost}</td>
                            <td className="py-2 pr-3 text-slate-700 break-all">{domainInstructions.txtValue}</td>
                            <td className="py-2 text-right">
                              <button
                                type="button"
                                onClick={() => copyTextValue(domainInstructions.txtValue, 'txt')}
                                className="px-2 py-1 bg-white border border-slate-200 rounded-lg text-[10px] font-sans font-bold hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                              >
                                {copiedField === 'txt' ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                                <span>{copiedField === 'txt' ? 'Copied' : 'Copy'}</span>
                              </button>
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <p className="text-[10.5px] font-semibold text-slate-500">
                    Tip: Add the <span className="font-bold text-slate-700">CNAME</span> record (use <span className="font-mono">www</span> or <span className="font-mono">book</span> subdomain for instant Cloudflare/Vercel SSL), click <span className="font-bold text-slate-700">Save Website</span>, and click <span className="font-bold text-slate-700">Verify DNS</span>.
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 space-y-4">
            <h2 className="text-sm font-black uppercase tracking-wider text-slate-800">2. Stitch Luxury Theme &amp; Typography</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {THEME_PRESETS.map((p) => {
                const active = website.theme?.preset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      setWebsite((prev) => ({
                        ...prev,
                        theme: {
                          ...(prev.theme || {}),
                          preset: p.id,
                          primaryColor: p.primaryColor,
                          accentColor: p.accentColor,
                          backgroundColor: p.backgroundColor,
                          surfaceColor: p.surfaceColor,
                          headingFont: p.headingFont
                        }
                      }))
                    }
                    className={`p-3 rounded-2xl border text-left cursor-pointer transition-all ${
                      active ? 'border-slate-950 bg-slate-50 shadow-2xs' : 'border-slate-200 hover:border-slate-400'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-black text-slate-950">{p.name}</span>
                      <div className="flex items-center gap-1">
                        <span className="w-3.5 h-3.5 rounded-full border border-black/10" style={{ background: p.backgroundColor }} />
                        <span className="w-3.5 h-3.5 rounded-full border border-black/10" style={{ background: p.primaryColor }} />
                        <span className="w-3.5 h-3.5 rounded-full border border-black/10" style={{ background: p.accentColor }} />
                      </div>
                    </div>
                    <p className="text-[10.5px] font-semibold text-slate-500 leading-snug">{p.desc}</p>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Primary Button / Ink</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={website.theme?.primaryColor || '#1F2421'}
                    onChange={(e) => updateNested('theme', 'primaryColor', e.target.value)}
                    className="w-9 h-9 rounded-lg border border-slate-200 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={website.theme?.primaryColor || '#1F2421'}
                    onChange={(e) => updateNested('theme', 'primaryColor', e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono font-bold"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Accent Gold / Bronze</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={website.theme?.accentColor || '#9A7B4F'}
                    onChange={(e) => updateNested('theme', 'accentColor', e.target.value)}
                    className="w-9 h-9 rounded-lg border border-slate-200 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={website.theme?.accentColor || '#9A7B4F'}
                    onChange={(e) => updateNested('theme', 'accentColor', e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono font-bold"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Page Canvas Bg</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={website.theme?.backgroundColor || '#FAF8F5'}
                    onChange={(e) => updateNested('theme', 'backgroundColor', e.target.value)}
                    className="w-9 h-9 rounded-lg border border-slate-200 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={website.theme?.backgroundColor || '#FAF8F5'}
                    onChange={(e) => updateNested('theme', 'backgroundColor', e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono font-bold"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Surface Card Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={website.theme?.surfaceColor || '#F2EFE9'}
                    onChange={(e) => updateNested('theme', 'surfaceColor', e.target.value)}
                    className="w-9 h-9 rounded-lg border border-slate-200 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={website.theme?.surfaceColor || '#F2EFE9'}
                    onChange={(e) => updateNested('theme', 'surfaceColor', e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono font-bold"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Editorial Heading Font</label>
                <select
                  value={website.theme?.headingFont || 'Playfair Display'}
                  onChange={(e) => updateNested('theme', 'headingFont', e.target.value)}
                  className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold"
                >
                  <option value="Playfair Display">Playfair Display (Classic Serif)</option>
                  <option value="Cormorant Garamond">Cormorant Garamond (Editorial)</option>
                  <option value="Plus Jakarta Sans">Plus Jakarta Sans (Modern)</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Body Copy Font</label>
                <select
                  value={website.theme?.bodyFont || 'Plus Jakarta Sans'}
                  onChange={(e) => updateNested('theme', 'bodyFont', e.target.value)}
                  className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold"
                >
                  <option value="Plus Jakarta Sans">Plus Jakarta Sans</option>
                  <option value="Inter">Inter</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════
          TAB 2: HERO & STORY
      ═══════════════════════════════════════════════════════════════ */}
      {activeTab === 'hero' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 space-y-4">
            <h2 className="text-sm font-black uppercase tracking-wider text-slate-800">Hero Banner Section</h2>
            <div>
              <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Hero Headline</label>
              <input
                type="text"
                value={website.hero?.headline || ''}
                onChange={(e) => updateNested('hero', 'headline', e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Hero Subtitle</label>
              <textarea
                rows={3}
                value={website.hero?.subtitle || ''}
                onChange={(e) => updateNested('hero', 'subtitle', e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Search CTA Label</label>
              <input
                type="text"
                value={website.hero?.ctaLabel || 'Check Availability'}
                onChange={(e) => updateNested('hero', 'ctaLabel', e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
              />
            </div>
            <div className="space-y-2">
              <label className="block text-[10px] font-black uppercase text-slate-500">Hero Banner Photograph</label>
              {website.hero?.heroImageUrl && (
                <img
                  src={getFullImageUrl(website.hero.heroImageUrl)}
                  alt="Hero"
                  className="w-full h-40 object-cover rounded-2xl border border-slate-200"
                />
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Paste image URL or upload file"
                  value={website.hero?.heroImageUrl || ''}
                  onChange={(e) => updateNested('hero', 'heroImageUrl', e.target.value)}
                  className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
                <label className="px-3.5 py-2 bg-slate-900 text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shrink-0">
                  {uploadingKey === 'hero' ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                  <span>Upload</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleUploadImage(e.target.files?.[0], 'hero', (url) => updateNested('hero', 'heroImageUrl', url))}
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 space-y-4">
            <h2 className="text-sm font-black uppercase tracking-wider text-slate-800">About &amp; Hotel Story</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Eyebrow Label</label>
                <input
                  type="text"
                  value={website.about?.eyebrow || ''}
                  onChange={(e) => updateNested('about', 'eyebrow', e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Section Title</label>
                <input
                  type="text"
                  value={website.about?.title || ''}
                  onChange={(e) => updateNested('about', 'title', e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Brand Story / Description</label>
              <textarea
                rows={4}
                value={website.about?.story || ''}
                onChange={(e) => updateNested('about', 'story', e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-[10px] font-black uppercase text-slate-500">About Feature Photo</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Image URL or upload"
                  value={website.about?.imageUrl || ''}
                  onChange={(e) => updateNested('about', 'imageUrl', e.target.value)}
                  className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
                <label className="px-3.5 py-2 bg-slate-900 text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shrink-0">
                  {uploadingKey === 'about' ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                  <span>Upload</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleUploadImage(e.target.files?.[0], 'about', (url) => updateNested('about', 'imageUrl', url))}
                  />
                </label>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase text-slate-500">Key Property Highlights</span>
                <button
                  type="button"
                  onClick={() => {
                    const list = [...(website.about?.highlights || []), { label: 'Highlight', value: 'Value' }];
                    updateNested('about', 'highlights', list);
                  }}
                  className="text-xs font-black text-indigo-700 flex items-center gap-1 cursor-pointer"
                >
                  <Plus size={13} /> Add Stat
                </button>
              </div>
              {(website.about?.highlights || []).map((hl, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="Label (e.g. Concierge)"
                    value={hl.label}
                    onChange={(e) => {
                      const next = [...(website.about?.highlights || [])];
                      next[idx] = { ...next[idx], label: e.target.value };
                      updateNested('about', 'highlights', next);
                    }}
                    className="flex-1 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold"
                  />
                  <input
                    type="text"
                    placeholder="Value (e.g. 24/7)"
                    value={hl.value}
                    onChange={(e) => {
                      const next = [...(website.about?.highlights || [])];
                      next[idx] = { ...next[idx], value: e.target.value };
                      updateNested('about', 'highlights', next);
                    }}
                    className="w-32 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-black"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const next = (website.about?.highlights || []).filter((_, i) => i !== idx);
                      updateNested('about', 'highlights', next);
                    }}
                    className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════
          TAB 3: ROOMS SHOWCASE
      ═══════════════════════════════════════════════════════════════ */}
      {activeTab === 'rooms' && (
        <div className="space-y-4">
          <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-slate-800">Room Categories Linked to Live PMS Inventory</h2>
              <p className="text-xs font-semibold text-slate-500">
                Real-time availability &amp; base tariffs sync automatically from your Manage Rooms inventory ({pmsRoomTypes.length} active room types found).
              </p>
            </div>
            <button
              type="button"
              onClick={syncRoomsFromPms}
              className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw size={13} />
              <span>Sync Room Types from PMS</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4">
            {(website.roomCategories || []).map((cat, idx) => {
              const pmsMatch = pmsRoomTypes.find((r) => r.roomType === cat.roomType);
              return (
                <div key={cat.roomType + idx} className="bg-white p-5 rounded-3xl border border-slate-200 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-1 bg-slate-950 text-white rounded-lg text-xs font-black">{cat.roomType}</span>
                      {pmsMatch ? (
                        <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                          {pmsMatch.roomCount} PMS Room(s) • Min ₹{pmsMatch.minPrice || 0}/night
                        </span>
                      ) : (
                        <span className="text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-full">
                          No active PMS rooms in this category
                        </span>
                      )}
                    </div>
                    <label className="flex items-center gap-1.5 text-xs font-black text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cat.featured !== false}
                        onChange={(e) => {
                          const next = [...website.roomCategories];
                          next[idx] = { ...next[idx], featured: e.target.checked };
                          setWebsite({ ...website, roomCategories: next });
                        }}
                      />
                      <span>Show on Homepage</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Website Display Name</label>
                      <input
                        type="text"
                        value={cat.displayName || ''}
                        onChange={(e) => {
                          const next = [...website.roomCategories];
                          next[idx] = { ...next[idx], displayName: e.target.value };
                          setWebsite({ ...website, roomCategories: next });
                        }}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Category Eyebrow Tag</label>
                      <input
                        type="text"
                        value={cat.categoryTag || ''}
                        onChange={(e) => {
                          const next = [...website.roomCategories];
                          next[idx] = { ...next[idx], categoryTag: e.target.value };
                          setWebsite({ ...website, roomCategories: next });
                        }}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Size / Bed Type</label>
                      <input
                        type="text"
                        placeholder="e.g. 450 sq ft • King Bed"
                        value={cat.sizeSqFt || ''}
                        onChange={(e) => {
                          const next = [...website.roomCategories];
                          next[idx] = { ...next[idx], sizeSqFt: e.target.value };
                          setWebsite({ ...website, roomCategories: next });
                        }}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Website Rate Override (₹/N)</label>
                      <input
                        type="number"
                        min="0"
                        placeholder={pmsMatch?.minPrice ? `PMS Default: ₹${pmsMatch.minPrice}` : 'Auto from PMS'}
                        value={cat.baseRateOverride ?? ''}
                        onChange={(e) => {
                          const next = [...website.roomCategories];
                          next[idx] = { ...next[idx], baseRateOverride: e.target.value === '' ? null : Number(e.target.value) };
                          setWebsite({ ...website, roomCategories: next });
                        }}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Room Description</label>
                      <textarea
                        rows={2}
                        value={cat.description || ''}
                        onChange={(e) => {
                          const next = [...website.roomCategories];
                          next[idx] = { ...next[idx], description: e.target.value };
                          setWebsite({ ...website, roomCategories: next });
                        }}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Room Amenities (comma separated)</label>
                      <textarea
                        rows={2}
                        value={(cat.amenities || []).join(', ')}
                        onChange={(e) => {
                          const next = [...website.roomCategories];
                          next[idx] = {
                            ...next[idx],
                            amenities: e.target.value.split(',').map((s) => s.trim()).filter(Boolean)
                          };
                          setWebsite({ ...website, roomCategories: next });
                        }}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                      />
                    </div>
                  </div>

                  {/* Room Photos */}
                  <div className="space-y-2 pt-2 border-t border-slate-100">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase text-slate-500">Room Photos ({(cat.images || []).length})</span>
                      <label className="px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer">
                        {uploadingKey === `room_${idx}` ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
                        <span>Upload Room Photo</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) =>
                            handleUploadImage(e.target.files?.[0], `room_${idx}`, (url) => {
                              const next = [...website.roomCategories];
                              next[idx] = { ...next[idx], images: [...(next[idx].images || []), url] };
                              setWebsite({ ...website, roomCategories: next });
                            })
                          }
                        />
                      </label>
                    </div>
                    {(cat.images || []).length > 0 && (
                      <div className="flex flex-wrap gap-2.5">
                        {cat.images.map((imgUrl, imgIdx) => (
                          <div key={imgIdx} className="relative w-28 h-20 rounded-xl overflow-hidden border border-slate-200 group">
                            <img src={getFullImageUrl(imgUrl)} alt="" className="w-full h-full object-cover" />
                            <button
                              type="button"
                              onClick={() => {
                                const next = [...website.roomCategories];
                                next[idx] = { ...next[idx], images: next[idx].images.filter((_, j) => j !== imgIdx) };
                                setWebsite({ ...website, roomCategories: next });
                              }}
                              className="absolute top-1 right-1 p-1 bg-rose-600 text-white rounded-md opacity-90 hover:opacity-100 cursor-pointer"
                            >
                              <Trash2 size={11} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════
          TAB 4: AMENITIES, GALLERY & REVIEWS
      ═══════════════════════════════════════════════════════════════ */}
      {activeTab === 'amenities' && (
        <div className="space-y-5">
          {/* Experiences & Amenities */}
          <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black uppercase tracking-wider text-slate-800">Amenities &amp; Experiences</h2>
              <button
                type="button"
                onClick={() =>
                  setWebsite({
                    ...website,
                    amenities: [...(website.amenities || []), { title: 'New Experience', subtitle: 'Describe this service or facility.', icon: 'sparkles' }]
                  })
                }
                className="px-3 py-1.5 bg-slate-900 text-white rounded-xl text-xs font-black flex items-center gap-1 cursor-pointer"
              >
                <Plus size={13} /> Add Amenity
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Section Eyebrow</label>
                <input
                  type="text"
                  placeholder="e.g. FACILITIES & SERVICES"
                  value={website.experiencesEyebrow || ''}
                  onChange={(e) => setWebsite({ ...website, experiencesEyebrow: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Section Title</label>
                <input
                  type="text"
                  value={website.experiencesTitle || ''}
                  onChange={(e) => setWebsite({ ...website, experiencesTitle: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Section Subtitle</label>
                <input
                  type="text"
                  value={website.experiencesSubtitle || ''}
                  onChange={(e) => setWebsite({ ...website, experiencesSubtitle: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Featured Side Image</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    placeholder="Image URL"
                    value={website.experiencesImageUrl || ''}
                    onChange={(e) => setWebsite({ ...website, experiencesImageUrl: e.target.value })}
                    className="flex-1 px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  />
                  <label className="px-3 py-2 bg-slate-900 text-white rounded-xl text-xs font-black cursor-pointer">
                    <Upload size={13} />
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) =>
                        handleUploadImage(e.target.files?.[0], 'exp_img', (url) => setWebsite({ ...website, experiencesImageUrl: url }))
                      }
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-slate-100">
              {(website.amenities || []).map((am, idx) => (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 p-3 bg-slate-50 rounded-2xl border border-slate-200 items-center">
                  <div className="sm:col-span-3">
                    <select
                      value={am.icon || 'sparkles'}
                      onChange={(e) => {
                        const next = [...website.amenities];
                        next[idx] = { ...next[idx], icon: e.target.value };
                        setWebsite({ ...website, amenities: next });
                      }}
                      className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold"
                    >
                      {AMENITY_ICONS.map((ic) => (
                        <option key={ic.id} value={ic.id}>{ic.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <input
                      type="text"
                      placeholder="Amenity Title"
                      value={am.title || ''}
                      onChange={(e) => {
                        const next = [...website.amenities];
                        next[idx] = { ...next[idx], title: e.target.value };
                        setWebsite({ ...website, amenities: next });
                      }}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-black"
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <input
                      type="text"
                      placeholder="Short editorial description"
                      value={am.subtitle || ''}
                      onChange={(e) => {
                        const next = [...website.amenities];
                        next[idx] = { ...next[idx], subtitle: e.target.value };
                        setWebsite({ ...website, amenities: next });
                      }}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold"
                    />
                  </div>
                  <div className="sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setWebsite({ ...website, amenities: website.amenities.filter((_, i) => i !== idx) })}
                      className="p-2 text-rose-600 hover:bg-rose-50 rounded-xl cursor-pointer"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Photo Gallery */}
          <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-black uppercase tracking-wider text-slate-800">Photo Gallery Mosaic</h2>
              <label className="px-3.5 py-2 bg-slate-900 text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer">
                {uploadingKey === 'gallery_add' ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                <span>Upload Gallery Photo</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) =>
                    handleUploadImage(e.target.files?.[0], 'gallery_add', (url) =>
                      setWebsite({
                        ...website,
                        gallery: [...(website.gallery || []), { url, caption: '', category: 'Architecture' }]
                      })
                    )
                  }
                />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {(website.gallery || []).map((g, idx) => (
                <div key={idx} className="p-3 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
                  <div className="relative h-32 rounded-xl overflow-hidden bg-slate-200">
                    <img src={getFullImageUrl(g.url)} alt={g.caption} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setWebsite({ ...website, gallery: website.gallery.filter((_, i) => i !== idx) })}
                      className="absolute top-2 right-2 p-1.5 bg-rose-600 text-white rounded-lg cursor-pointer"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                  <input
                    type="text"
                    placeholder="Caption"
                    value={g.caption || ''}
                    onChange={(e) => {
                      const next = [...website.gallery];
                      next[idx] = { ...next[idx], caption: e.target.value };
                      setWebsite({ ...website, gallery: next });
                    }}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold"
                  />
                  <select
                    value={g.category || 'Architecture'}
                    onChange={(e) => {
                      const next = [...website.gallery];
                      next[idx] = { ...next[idx], category: e.target.value };
                      setWebsite({ ...website, gallery: next });
                    }}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold"
                  >
                    {GALLERY_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>

          {/* Testimonials */}
          <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black uppercase tracking-wider text-slate-800">Verified Guest Impressions</h2>
              <button
                type="button"
                onClick={() =>
                  setWebsite({
                    ...website,
                    testimonials: [...(website.testimonials || []), { guestName: 'Guest Name', location: 'City, India', rating: 5, quote: 'Wonderful stay!' }]
                  })
                }
                className="px-3 py-1.5 bg-slate-900 text-white rounded-xl text-xs font-black flex items-center gap-1 cursor-pointer"
              >
                <Plus size={13} /> Add Review
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {(website.testimonials || []).map((rev, idx) => (
                <div key={idx} className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      placeholder="Guest Name"
                      value={rev.guestName || ''}
                      onChange={(e) => {
                        const next = [...website.testimonials];
                        next[idx] = { ...next[idx], guestName: e.target.value };
                        setWebsite({ ...website, testimonials: next });
                      }}
                      className="flex-1 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-black"
                    />
                    <button
                      type="button"
                      onClick={() => setWebsite({ ...website, testimonials: website.testimonials.filter((_, i) => i !== idx) })}
                      className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                  <input
                    type="text"
                    placeholder="City / Country"
                    value={rev.location || ''}
                    onChange={(e) => {
                      const next = [...website.testimonials];
                      next[idx] = { ...next[idx], location: e.target.value };
                      setWebsite({ ...website, testimonials: next });
                    }}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold"
                  />
                  <textarea
                    rows={3}
                    value={rev.quote || ''}
                    onChange={(e) => {
                      const next = [...website.testimonials];
                      next[idx] = { ...next[idx], quote: e.target.value };
                      setWebsite({ ...website, testimonials: next });
                    }}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════
          TAB 5: BOOKING ENGINE & RAZORPAY
      ═══════════════════════════════════════════════════════════════ */}
      {activeTab === 'booking' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-6 bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 space-y-4">
            <h2 className="text-sm font-black uppercase tracking-wider text-slate-800 flex items-center gap-2">
              <ShieldCheck size={16} className="text-indigo-600" />
              <span>Razorpay Payment Gateway Setup</span>
            </h2>
            <p className="text-xs font-semibold text-slate-500">
              Connect your hotel&apos;s Razorpay account so guests pay booking advance or full tariff directly into your bank via UPI, Cards &amp; Netbanking.
            </p>

            <div className="flex items-center justify-between p-3.5 bg-slate-50 rounded-2xl border border-slate-200">
              <div>
                <div className="text-xs font-black text-slate-900">Enable Online Razorpay Checkout</div>
                <div className="text-[11px] font-semibold text-slate-500">Shows &quot;Proceed to Secure Payment (Razorpay)&quot; on website</div>
              </div>
              <input
                type="checkbox"
                checked={Boolean(bs.razorpayEnabled)}
                onChange={(e) => updateNested('bookingSettings', 'razorpayEnabled', e.target.checked)}
                className="w-5 h-5 accent-slate-950 cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Environment Mode</label>
                <select
                  value={bs.razorpayMode || 'test'}
                  onChange={(e) => updateNested('bookingSettings', 'razorpayMode', e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                >
                  <option value="test">Test Mode (rzp_test_...)</option>
                  <option value="live">Live Production (rzp_live_...)</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Razorpay Key ID</label>
                <input
                  type="text"
                  placeholder="rzp_live_xxxxxxxxxxxx"
                  value={bs.razorpayKeyId || ''}
                  onChange={(e) => updateNested('bookingSettings', 'razorpayKeyId', e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                Razorpay Key Secret {hasRazorpaySecret && <span className="text-emerald-700 ml-1">✓ Configured Securely</span>}
              </label>
              <div className="flex gap-2">
                <input
                  type={showSecretInput ? 'text' : 'password'}
                  placeholder={hasRazorpaySecret ? '•••••••••••• (Leave blank to keep existing)' : 'Enter Razorpay Key Secret'}
                  value={razorpaySecretInput}
                  onChange={(e) => setRazorpaySecretInput(e.target.value)}
                  className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold"
                />
                <button
                  type="button"
                  onClick={() => setShowSecretInput((v) => !v)}
                  className="px-3 py-2 bg-slate-100 rounded-xl text-xs font-bold text-slate-700 cursor-pointer"
                >
                  {showSecretInput ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Minimum Online Advance (%)</label>
                <select
                  value={bs.advancePercent || 30}
                  onChange={(e) => updateNested('bookingSettings', 'advancePercent', Number(e.target.value))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black"
                >
                  <option value={20}>20% Advance</option>
                  <option value={30}>30% Advance (Recommended)</option>
                  <option value={50}>50% Advance</option>
                  <option value={100}>100% Full Prepayment Only</option>
                </select>
              </div>
              <div className="space-y-2 pt-4">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bs.allowPayAtHotel !== false}
                    onChange={(e) => updateNested('bookingSettings', 'allowPayAtHotel', e.target.checked)}
                  />
                  <span>Allow &quot;Pay at Hotel (Reserve Hold)&quot;</span>
                </label>
                <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bs.allowFullPayment !== false}
                    onChange={(e) => updateNested('bookingSettings', 'allowFullPayment', e.target.checked)}
                  />
                  <span>Allow 100% Full Payment Option</span>
                </label>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 space-y-4">
            <h2 className="text-sm font-black uppercase tracking-wider text-slate-800">Meal Plans &amp; Direct Booking Perks</h2>
            <div className="space-y-2.5">
              {['EP', 'CP', 'MAP', 'AP'].map((code) => {
                const mp = bs.mealPlans?.[code] || { enabled: true, label: code, ratePerRoomNight: 0 };
                return (
                  <div key={code} className="grid grid-cols-12 gap-2 items-center p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                    <label className="col-span-2 flex items-center gap-1.5 text-xs font-black cursor-pointer">
                      <input
                        type="checkbox"
                        checked={mp.enabled !== false}
                        onChange={(e) => {
                          const nextPlans = { ...(bs.mealPlans || {}), [code]: { ...mp, enabled: e.target.checked } };
                          updateNested('bookingSettings', 'mealPlans', nextPlans);
                        }}
                      />
                      <span>{code}</span>
                    </label>
                    <input
                      type="text"
                      value={mp.label || ''}
                      onChange={(e) => {
                        const nextPlans = { ...(bs.mealPlans || {}), [code]: { ...mp, label: e.target.value } };
                        updateNested('bookingSettings', 'mealPlans', nextPlans);
                      }}
                      className="col-span-6 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold"
                    />
                    <div className="col-span-4 relative">
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400">+₹</span>
                      <input
                        type="number"
                        min="0"
                        value={mp.ratePerRoomNight ?? 0}
                        onChange={(e) => {
                          const nextPlans = { ...(bs.mealPlans || {}), [code]: { ...mp, ratePerRoomNight: Number(e.target.value) || 0 } };
                          updateNested('bookingSettings', 'mealPlans', nextPlans);
                        }}
                        className="w-full pl-7 pr-8 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-black"
                      />
                      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[9px] font-bold text-slate-400">/rm/N</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-2">
              <label className="block text-[10px] font-black uppercase text-slate-500">
                Direct Booking Perks (1 per line — shown on Checkout Folio)
              </label>
              <textarea
                rows={3}
                value={(website.policies?.directBookingPerks || []).join('\n')}
                onChange={(e) =>
                  updateNested(
                    'policies',
                    'directBookingPerks',
                    e.target.value.split('\n').map((s) => s.trim()).filter(Boolean)
                  )
                }
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
              />
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════
          TAB 6: CONTACT, POLICIES & SEO
      ═══════════════════════════════════════════════════════════════ */}
      {activeTab === 'contact' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 space-y-3.5">
            <h2 className="text-sm font-black uppercase tracking-wider text-slate-800">Contact, Location &amp; Socials</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Front Desk Phone</label>
                <input
                  type="text"
                  value={website.contact?.phone || ''}
                  onChange={(e) => updateNested('contact', 'phone', e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">WhatsApp Number</label>
                <input
                  type="text"
                  value={website.contact?.whatsapp || ''}
                  onChange={(e) => updateNested('contact', 'whatsapp', e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Reservations Email</label>
                <input
                  type="email"
                  value={website.contact?.email || ''}
                  onChange={(e) => updateNested('contact', 'email', e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Street Address</label>
                <input
                  type="text"
                  value={website.contact?.address || ''}
                  onChange={(e) => updateNested('contact', 'address', e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">City</label>
                <input
                  type="text"
                  value={website.contact?.city || ''}
                  onChange={(e) => updateNested('contact', 'city', e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Directions &amp; Arrival Notes</label>
              <textarea
                rows={2}
                value={website.contact?.directionsText || ''}
                onChange={(e) => updateNested('contact', 'directionsText', e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Google Maps Embed URL (optional)</label>
              <input
                type="text"
                placeholder="https://www.google.com/maps/embed?pb=..."
                value={website.contact?.mapEmbedUrl || ''}
                onChange={(e) => updateNested('contact', 'mapEmbedUrl', e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Instagram URL</label>
                <input
                  type="text"
                  placeholder="https://instagram.com/yourhotel"
                  value={website.contact?.instagramUrl || ''}
                  onChange={(e) => updateNested('contact', 'instagramUrl', e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Facebook URL</label>
                <input
                  type="text"
                  placeholder="https://facebook.com/yourhotel"
                  value={website.contact?.facebookUrl || ''}
                  onChange={(e) => updateNested('contact', 'facebookUrl', e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
            </div>

            {/* Dedicated Google SEO & Social Share Configuration */}
            <div className="pt-4 border-t border-slate-100 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
                  Google SEO, Schema.org &amp; Social Share Preview
                </h3>
                {website.slug && (
                  <a
                    href={`${API}/api/public/site/${website.slug}/sitemap.xml`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[10px] font-black uppercase text-indigo-700 hover:underline inline-flex items-center gap-1"
                  >
                    <ExternalLink size={11} /> View Sitemap XML
                  </a>
                )}
              </div>

              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-1">
                <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  Live Google Search Preview
                </div>
                <div className="text-xs text-emerald-700 font-medium truncate">
                  {website.customDomain && website.domainStatus === 'verified'
                    ? `https://${website.customDomain}`
                    : fullLiveUrl}
                </div>
                <div className="text-sm font-bold text-indigo-700 leading-snug line-clamp-1">
                  {website.seo?.metaTitle || `${website.brand?.displayName || hostelInfo?.name || 'Hotel'} | Official Direct Website`}
                </div>
                <div className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                  {website.seo?.metaDescription || website.hero?.subtitle || hostelInfo?.description || 'Direct hotel room booking with instant confirmation.'}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[10px] font-black uppercase text-slate-500">SEO Meta Title</label>
                  <span className="text-[10px] font-bold text-slate-400">{(website.seo?.metaTitle || '').length} / 60</span>
                </div>
                <input
                  type="text"
                  placeholder="Hotel Name City | Official Direct Booking Website"
                  value={website.seo?.metaTitle || ''}
                  onChange={(e) => updateNested('seo', 'metaTitle', e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[10px] font-black uppercase text-slate-500">SEO Meta Description</label>
                  <span className="text-[10px] font-bold text-slate-400">{(website.seo?.metaDescription || '').length} / 160</span>
                </div>
                <textarea
                  rows={2}
                  placeholder="Concise summary with location landmarks and direct booking benefits..."
                  value={website.seo?.metaDescription || ''}
                  onChange={(e) => updateNested('seo', 'metaDescription', e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Target Keywords (comma separated)</label>
                <input
                  type="text"
                  placeholder="e.g. hotel in ujjain, hotel near mahakal temple, family suite ujjain"
                  value={website.seo?.keywords || ''}
                  onChange={(e) => updateNested('seo', 'keywords', e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Price Range (Schema.org)</label>
                  <input
                    type="text"
                    placeholder="e.g. ₹2,500 - ₹6,500"
                    value={website.seo?.priceRange || ''}
                    onChange={(e) => updateNested('seo', 'priceRange', e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Google Search Verification Code</label>
                  <input
                    type="text"
                    placeholder="Optional Search Console meta content"
                    value={website.seo?.googleSiteVerification || ''}
                    onChange={(e) => updateNested('seo', 'googleSiteVerification', e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Social Share Image (WhatsApp / Facebook OG Image)</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Defaults to Hero Photo if blank"
                    value={website.seo?.ogImageUrl || ''}
                    onChange={(e) => updateNested('seo', 'ogImageUrl', e.target.value)}
                    className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                  />
                  <label className="px-3 py-2 bg-slate-900 text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shrink-0">
                    {uploadingKey === 'og_img' ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                    <span>Upload</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) =>
                        handleUploadImage(e.target.files?.[0], 'og_img', (url) => updateNested('seo', 'ogImageUrl', url))
                      }
                    />
                  </label>
                </div>
              </div>

              <label className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded-xl cursor-pointer">
                <div>
                  <div className="text-xs font-black text-slate-900">Allow Google &amp; Search Engine Indexing</div>
                  <div className="text-[10.5px] font-semibold text-slate-500">
                    Turn off only if this website is a private test draft.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={!website.seo?.noIndex}
                  onChange={(e) => updateNested('seo', 'noIndex', !e.target.checked)}
                  className="w-4 h-4 accent-slate-950"
                />
              </label>
            </div>
          </div>

          <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 space-y-3.5">
            <h2 className="text-sm font-black uppercase tracking-wider text-slate-800">House Policies &amp; FAQs</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Check-In Time</label>
                <input
                  type="text"
                  value={website.policies?.checkInTime || '12:00 PM'}
                  onChange={(e) => updateNested('policies', 'checkInTime', e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Check-Out Time</label>
                <input
                  type="text"
                  value={website.policies?.checkOutTime || '11:00 AM'}
                  onChange={(e) => updateNested('policies', 'checkOutTime', e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Cancellation &amp; Modification Policy</label>
              <textarea
                rows={2}
                value={website.policies?.cancellationPolicy || ''}
                onChange={(e) => updateNested('policies', 'cancellationPolicy', e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
              />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">ID Proof Requirement</label>
              <textarea
                rows={2}
                value={website.policies?.idRequirement || ''}
                onChange={(e) => updateNested('policies', 'idRequirement', e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
              />
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase text-slate-500">Frequently Asked Questions</span>
                <button
                  type="button"
                  onClick={() =>
                    updateNested('policies', 'faqs', [...(website.policies?.faqs || []), { question: '', answer: '' }])
                  }
                  className="text-xs font-black text-indigo-700 flex items-center gap-1 cursor-pointer"
                >
                  <Plus size={13} /> Add FAQ
                </button>
              </div>
              {(website.policies?.faqs || []).map((f, idx) => (
                <div key={idx} className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="Question"
                      value={f.question}
                      onChange={(e) => {
                        const next = [...(website.policies?.faqs || [])];
                        next[idx] = { ...next[idx], question: e.target.value };
                        updateNested('policies', 'faqs', next);
                      }}
                      className="flex-1 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-black"
                    />
                    <button
                      type="button"
                      onClick={() => updateNested('policies', 'faqs', (website.policies?.faqs || []).filter((_, i) => i !== idx))}
                      className="p-1.5 text-rose-600 cursor-pointer"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                  <input
                    type="text"
                    placeholder="Answer"
                    value={f.answer}
                    onChange={(e) => {
                      const next = [...(website.policies?.faqs || [])];
                      next[idx] = { ...next[idx], answer: e.target.value };
                      updateNested('policies', 'faqs', next);
                    }}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
