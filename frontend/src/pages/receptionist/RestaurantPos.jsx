import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { 
  UtensilsCrossed, Plus, PlusCircle, Search, ShoppingBag, Trash2, Printer, 
  CreditCard, Wallet, Smartphone, Building, RefreshCw, CheckCircle2, 
  X, Edit3, ArrowRight, Clock, Coffee, ShieldCheck, Flame, Leaf, Receipt,
  FileText, Building2, Hash, Tag, Check, ChevronDown, ChevronUp, Sparkles,
  ChefHat, Share2, MessageSquare, AlertCircle, QrCode, SlidersHorizontal,
  Layers, CheckSquare, CornerDownLeft, Volume2, VolumeX, ArrowRightLeft,
  Percent, Zap
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../components/ui/Toast';
import { 
  printRestaurantReceipt, 
  printRestaurantGstInvoice, 
  printKitchenKOT, 
  getRestaurantWhatsAppShareUrl 
} from '../../utils/restaurantReceiptPrint';
import DynamicUpiQr from '../../components/DynamicUpiQr';
import PrinterSetupModal from '../../components/reception/PrinterSetupModal';
import { getPrinterConfig, savePrinterConfig } from '../../utils/thermalPrinter';
import { apiCache } from '../../utils/apiCache';

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';

// 🔊 Web Audio API tactile sound generator (Zero external audio files, zero latency)
function playPosSound(type = 'beep', soundEnabled = true) {
  if (!soundEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();

    if (type === 'beep') {
      // Crisp 800Hz tactile punch beep
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(800, ctx.currentTime);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.07);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.07);
    } else if (type === 'success') {
      // Cheerful 2-tone chime (523Hz C5 -> 659Hz E5)
      const now = ctx.currentTime;
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(523.25, now);
      osc1.connect(gain);

      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(659.25, now + 0.1);
      osc2.connect(gain);

      gain.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.12);
      osc2.start(now + 0.1);
      osc2.stop(now + 0.35);
    }
  } catch (_) {}
}

const CATEGORIES = [
  'All',
  'Tea & Beverages',
  'Breakfast',
  'Snacks & Starters',
  'Main Course',
  'Breads & Rice',
  'Chinese',
  'Desserts',
  'Other'
];

const STANDARD_TABLES = [
  'Table 1', 'Table 2', 'Table 3', 'Table 4', 
  'Table 5', 'Table 6', 'Table 7', 'Table 8', 
  'Table 9', 'Table 10', 'Table 11', 'Table 12'
];

const QUICK_INSTRUCTIONS = [
  'Less Spicy',
  'No Onion Garlic',
  'Jain Preparation',
  'Extra Butter',
  'Crispy',
  'Pack Separately'
];

export default function RestaurantPos() {
  const { user } = useAuth();
  const { isHindi } = useLanguage();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [activeTab, setActiveTab] = useState(() => {
    const t = searchParams.get('tab');
    return ['pos', 'tables', 'history', 'menu'].includes(t) ? t : 'pos';
  }); // 'pos' | 'tables' | 'history' | 'menu'
  const [hostels, setHostels] = useState([]);
  const [selectedHostel, setSelectedHostel] = useState('');
  
  // Menu State
  const [menuItems, setMenuItems] = useState([]);
  const [loadingMenu, setLoadingMenu] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const searchInputRef = useRef(null);

  // Active In-House Stays for Room Service
  const [activeStays, setActiveStays] = useState([]);

  // POS Cart State
  const [cart, setCart] = useState([]);
  const [orderType, setOrderType] = useState('Room Service'); // 'Room Service' | 'Dine-In' | 'Quick Counter'
  const [selectedTable, setSelectedTable] = useState('Table 1');
  const [selectedStayId, setSelectedStayId] = useState('');
  const [customTableOrRoom, setCustomTableOrRoom] = useState('');
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [discountAmount, setDiscountAmount] = useState('');
  const [discountType, setDiscountType] = useState('flat'); // 'flat' (₹) | 'percent' (%)
  const [taxPercent, setTaxPercent] = useState(() => {
    try {
      const saved = localStorage.getItem('pos_default_gst');
      if (saved !== null && saved !== '' && !Number.isNaN(Number(saved))) {
        return Number(saved);
      }
    } catch (_) {}
    return 5;
  }); // Persisted per-hotel restaurant GST rate
  const [orderNotes, setOrderNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [cashTendered, setCashTendered] = useState('');
  const [splitCash, setSplitCash] = useState('');
  const [splitUpi, setSplitUpi] = useState('');
  const [splitCard, setSplitCard] = useState('');
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const [vegOnlyFilter, setVegOnlyFilter] = useState(false);
  const [editingNoteItemId, setEditingNoteItemId] = useState(null);
  const [printerConfig, setPrinterConfig] = useState(getPrinterConfig);
  const [preferredPrintFormat, setPreferredPrintFormatState] = useState(() => getPrinterConfig().paperWidth || '80mm'); // '80mm' | '58mm' | 'a4'
  const setPreferredPrintFormat = (fmt) => {
    setPreferredPrintFormatState(fmt);
    const updated = savePrinterConfig({ paperWidth: fmt });
    setPrinterConfig(updated);
  };
  const [showPrinterModal, setShowPrinterModal] = useState(false);

  // Active Running Order being edited (if editing an existing KOT/table order)
  const [activeRunningOrderId, setActiveRunningOrderId] = useState(null);

  // Live KOT Notification / Last Action helper
  const [lastKotOrder, setLastKotOrder] = useState(null);

  // Quick Settle Modal for Running Orders
  const [settleModalOrder, setSettleModalOrder] = useState(null);

  // Corporate & B2B GST Billing
  const [isB2B, setIsB2B] = useState(false);
  const [companyName, setCompanyName] = useState('');
  const [gstin, setGstin] = useState('');
  const [billingAddress, setBillingAddress] = useState('');

  // Modals & Popups
  const [showItemModal, setShowItemModal] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [itemForm, setItemForm] = useState({
    itemCode: '',
    name: '',
    category: 'Main Course',
    price: '',
    isVeg: true,
    isAvailable: true,
    description: ''
  });
  const [showUpiModal, setShowUpiModal] = useState(false);
  const [pendingOrderPayload, setPendingOrderPayload] = useState(null);
  const [completedOrder, setCompletedOrder] = useState(null);
  const [lastSettledOrder, setLastSettledOrder] = useState(null);
  const [showFssaiModal, setShowFssaiModal] = useState(false);
  const [tempFssai, setTempFssai] = useState('');

  // 🔊 Audio Feedback Setting
  const [soundEnabled, setSoundEnabled] = useState(() => {
    try {
      return localStorage.getItem('pos_sound') !== 'false';
    } catch (_) {
      return true;
    }
  });

  const toggleSound = () => {
    setSoundEnabled(prev => {
      const nextVal = !prev;
      try { localStorage.setItem('pos_sound', String(nextVal)); } catch (_) {}
      if (nextVal) playPosSound('beep', true);
      return nextVal;
    });
  };

  // 🍳 Open Food / Custom Item Modal State
  const [showOpenFoodModal, setShowOpenFoodModal] = useState(false);
  const [openFoodForm, setOpenFoodForm] = useState({
    name: '',
    price: '',
    quantity: 1,
    isVeg: true,
    category: 'Other',
    notes: ''
  });

  // 🔄 Table / Room Transfer Modal State
  const [transferModalOrder, setTransferModalOrder] = useState(null);
  const [transferTarget, setTransferTarget] = useState({
    mode: 'Table',
    table: 'Table 1',
    stayId: '',
    custom: ''
  });

  // ⚡ Quick Quantity Popover Item ID
  const [quickQtyItemId, setQuickQtyItemId] = useState(null);

  // Orders History
  const [orders, setOrders] = useState([]);
  const [loadingOrders, setLoadingOrders] = useState(false);

  const activeHostelId = useMemo(() => {
    if (!selectedHostel) return '';
    if (typeof selectedHostel === 'object') return selectedHostel._id || '';
    return String(selectedHostel);
  }, [selectedHostel]);

  const currentHostelDoc = useMemo(() => {
    return hostels.find(h => (h._id || h) === activeHostelId) || null;
  }, [hostels, activeHostelId]);

  const isFeatureDisabled = useMemo(() => {
    return user?.role !== 'superadmin' && currentHostelDoc && !currentHostelDoc.restaurantPosEnabled;
  }, [user, currentHostelDoc]);

  // Load Hostels (0ms cache + silent refresh)
  useEffect(() => {
    const cachedH = apiCache.get('pos_hostels');
    if (cachedH && cachedH.length > 0) {
      setHostels(cachedH);
      const userH = user?.assignedHostel;
      const userHostelId = typeof userH === 'object' ? userH?._id : userH;
      const defaultH = (userHostelId && cachedH.some(h => h._id === userHostelId)) ? userHostelId : cachedH[0]._id;
      setSelectedHostel(prev => prev || defaultH);
    }
    axios.get(`${API}/api/hostels`)
      .then(res => {
        const list = res.data?.data || [];
        apiCache.set('pos_hostels', list);
        setHostels(list);
        if (list.length > 0) {
          const userH = user?.assignedHostel;
          const userHostelId = typeof userH === 'object' ? userH?._id : userH;
          const defaultH = (userHostelId && list.some(h => h._id === userHostelId)) ? userHostelId : list[0]._id;
          setSelectedHostel(prev => prev || defaultH);
        }
      })
      .catch(() => {});
  }, [user]);

  // Load Menu Items (SWR 0ms render)
  const fetchMenu = async (hostelId = activeHostelId) => {
    if (!hostelId) return;
    const cacheKey = `pos_menu_${hostelId}`;
    const cached = apiCache.get(cacheKey);
    if (cached) {
      setMenuItems(cached);
      setLoadingMenu(false);
    } else {
      setLoadingMenu(true);
    }
    try {
      const res = await axios.get(`${API}/api/restaurant/menu?hostel=${hostelId}`);
      if (res.data?.success) {
        const list = res.data.data || [];
        apiCache.set(cacheKey, list);
        setMenuItems(list);
      }
    } catch (err) {
      if (!cached) {
        toast({ message: (isHindi ? 'मेनू लोड करने में त्रुटि: ' : 'Failed to load menu: ') + (err.response?.data?.message || err.message), type: 'error' });
      }
    } finally {
      setLoadingMenu(false);
    }
  };

  // Load Active Stays ONLY (prevents fetching all historical stays!)
  const fetchActiveStays = async (hostelId = activeHostelId) => {
    if (!hostelId) return;
    const cacheKey = `pos_stays_${hostelId}`;
    const cached = apiCache.get(cacheKey);
    if (cached) {
      setActiveStays(cached);
    }
    try {
      const res = await axios.get(`${API}/api/stays?hostel=${hostelId}&status=Active`);
      if (res.data?.data) {
        const activeList = res.data.data;
        apiCache.set(cacheKey, activeList);
        setActiveStays(activeList);
      }
    } catch (_) {}
  };

  // Load Order History (SWR 0ms render)
  const fetchOrders = async (hostelId = activeHostelId) => {
    if (!hostelId) return;
    const cacheKey = `pos_orders_${hostelId}`;
    const cached = apiCache.get(cacheKey);
    if (cached) {
      setOrders(cached);
      setLoadingOrders(false);
    } else {
      setLoadingOrders(true);
    }
    try {
      const res = await axios.get(`${API}/api/restaurant/orders?hostel=${hostelId}`);
      if (res.data?.success) {
        const list = res.data.data || [];
        apiCache.set(cacheKey, list);
        setOrders(list);
      }
    } catch (_) {
    } finally {
      setLoadingOrders(false);
    }
  };

  // Sync deep-link query params from NX Voice Assistant (e.g. /pos?tab=menu&action=add, /pos?tab=tables)
  useEffect(() => {
    const t = searchParams.get('tab');
    const act = searchParams.get('action');
    if (t && ['pos', 'tables', 'history', 'menu'].includes(t)) {
      setActiveTab(t);
    }
    if (act === 'add') {
      setActiveTab('menu');
      setEditingItem(null);
      setItemForm({ itemCode: '', name: '', category: 'Main Course', price: '', isVeg: true, isAvailable: true, description: '' });
      setShowItemModal(true);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('action');
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // Restore saved GST rate from Hostel DB (cross-device) or localStorage whenever property switches
  useEffect(() => {
    if (!activeHostelId) return;
    if (currentHostelDoc && currentHostelDoc.restaurantGstRate !== undefined && currentHostelDoc.restaurantGstRate !== null) {
      const dbRate = Number(currentHostelDoc.restaurantGstRate);
      if (!Number.isNaN(dbRate)) {
        setTaxPercent(dbRate);
        try { localStorage.setItem(`pos_default_gst_${activeHostelId}`, String(dbRate)); } catch (_) {}
        return;
      }
    }
    try {
      const saved = localStorage.getItem(`pos_default_gst_${activeHostelId}`);
      if (saved !== null && saved !== '' && !Number.isNaN(Number(saved))) {
        setTaxPercent(Number(saved));
      }
    } catch (_) {}
  }, [activeHostelId, currentHostelDoc]);

  const handleChangeTaxPercent = (val) => {
    const num = Number.isFinite(Number(val)) ? Number(val) : 0;
    setTaxPercent(num);
    try {
      localStorage.setItem('pos_default_gst', String(num));
      if (activeHostelId) {
        localStorage.setItem(`pos_default_gst_${activeHostelId}`, String(num));
      }
    } catch (_) {}
    if (activeHostelId) {
      axios.put(`${API}/api/hostels/${activeHostelId}`, { restaurantGstRate: num }).catch(() => {});
    }
  };

  useEffect(() => {
    if (activeHostelId && currentHostelDoc && !isFeatureDisabled) {
      fetchMenu(activeHostelId);
      fetchActiveStays(activeHostelId);
      fetchOrders(activeHostelId);
    }
  }, [activeHostelId, currentHostelDoc, isFeatureDisabled]);

  // Auto-sync when check-in / checkout occurs elsewhere in the app
  useEffect(() => {
    const onInvalidated = (e) => {
      if (!activeHostelId || isFeatureDisabled) return;
      const prefix = e?.detail?.prefix || '';
      if (!prefix || prefix.includes('stays')) {
        fetchActiveStays(activeHostelId);
      }
    };
    window.addEventListener('hotelDataInvalidated', onInvalidated);
    return () => window.removeEventListener('hotelDataInvalidated', onInvalidated);
  }, [activeHostelId, isFeatureDisabled]);

  // Recent named customers for 1-click Counter repeat + instant mobile lookup
  const recentCounterCustomers = useMemo(() => {
    const seen = new Set();
    const list = [];
    const skipNames = new Set(['walk-in guest', 'dine-in guest', 'in-house guest', '']);
    for (const o of orders || []) {
      const name = (o.guestName || '').trim();
      const lower = name.toLowerCase();
      if (skipNames.has(lower) || seen.has(lower)) continue;
      seen.add(lower);
      list.push({ name, phone: (o.guestPhone || '').trim() });
      if (list.length >= 4) break;
    }
    return list;
  }, [orders]);

  const handleCustomerPhoneChange = (val) => {
    setGuestPhone(val);
    const digits = val.replace(/\D/g, '');
    const clean10 = digits.length > 10 ? digits.slice(-10) : digits;
    if (clean10.length !== 10 || guestName.trim()) return;

    // 1. Instant 0ms lookup from recent POS orders or active in-house guests
    const orderHit = (orders || []).find(
      (o) => (o.guestPhone || '').replace(/\D/g, '').endsWith(clean10) &&
        o.guestName && !['Walk-in Guest', 'Dine-In Guest', 'In-House Guest'].includes(o.guestName)
    );
    if (orderHit) {
      setGuestName(orderHit.guestName);
      return;
    }
    const stayHit = (activeStays || []).find(
      (s) => (s.guest?.mobileNumber || '').replace(/\D/g, '').endsWith(clean10) && s.guest?.fullName
    );
    if (stayHit) {
      setGuestName(stayHit.guest.fullName);
      return;
    }

    // 2. Fallback lookup from hotel guest directory
    const propFilter = activeHostelId ? `&hostel=${encodeURIComponent(activeHostelId)}` : '';
    axios.get(`${API}/api/guests?mobile=${clean10}${propFilter}`)
      .then((res) => {
        const g = res.data?.data?.[0];
        if (g?.fullName) {
          setGuestName((prev) => prev.trim() || g.fullName);
        }
      })
      .catch(() => {});
  };

  // Active Running Orders (Open KOTs / Unpaid Table & Room Orders)
  const openRunningOrders = useMemo(() => {
    return orders.filter(o => o.paymentStatus === 'Pending');
  }, [orders]);

  // Map of Running Orders by Target (e.g. "Table 1" -> order)
  const runningOrdersByTarget = useMemo(() => {
    const map = {};
    openRunningOrders.forEach(o => {
      const key = (o.tableOrRoom || '').trim().toLowerCase();
      if (key) map[key] = o;
    });
    return map;
  }, [openRunningOrders]);

  // Today's Live Sales & POS Stats (IST)
  const todayStats = useMemo(() => {
    const toISTDate = (dt) => new Date(dt).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const today = toISTDate(new Date());
    const todayOrders = orders.filter(o => {
      const d = o.createdAt ? toISTDate(o.createdAt) : '';
      return d === today && o.paymentStatus !== 'Cancelled';
    });

    const totalSales = todayOrders.filter(o => o.paymentStatus !== 'Pending').reduce((sum, o) => sum + (o.totalAmount || 0), 0);
    const cashSales = todayOrders
      .filter(o => o.paymentStatus === 'Paid')
      .reduce((sum, o) => {
        if (o.paymentMethod === 'Cash') return sum + (o.totalAmount || 0);
        if (o.paymentMethod === 'Split' && Array.isArray(o.paymentBreakdown)) {
          return sum + o.paymentBreakdown.filter(b => b.method === 'Cash').reduce((s, b) => s + (Number(b.amount) || 0), 0);
        }
        return sum;
      }, 0);
    const upiSales = todayOrders
      .filter(o => o.paymentStatus === 'Paid')
      .reduce((sum, o) => {
        if (o.paymentMethod === 'UPI') return sum + (o.totalAmount || 0);
        if (o.paymentMethod === 'Split' && Array.isArray(o.paymentBreakdown)) {
          return sum + o.paymentBreakdown.filter(b => b.method === 'UPI').reduce((s, b) => s + (Number(b.amount) || 0), 0);
        }
        return sum;
      }, 0);
    const roomSales = todayOrders.filter(o => o.paymentStatus === 'Charged to Room' || (o.paymentMethod === 'Room Folio' && o.paymentStatus !== 'Pending')).reduce((sum, o) => sum + (o.totalAmount || 0), 0);
    const pendingSales = todayOrders.filter(o => o.paymentStatus === 'Pending').reduce((sum, o) => sum + (o.totalAmount || 0), 0);

    return {
      count: todayOrders.length,
      totalSales,
      cashSales,
      upiSales,
      roomSales,
      pendingCount: openRunningOrders.length,
      pendingSales
    };
  }, [orders, openRunningOrders]);

  // Merge an existing running order with any items already in cart (never wipe previous KOT items)
  const attachRunningOrderWithMerge = (existing) => {
    setActiveRunningOrderId(existing._id);
    if (existing.stay) {
      setSelectedStayId(typeof existing.stay === 'object' ? existing.stay._id : existing.stay);
    }
    if (existing.guestName) setGuestName(existing.guestName);
    if (existing.guestPhone) setGuestPhone(existing.guestPhone);
    if (existing.taxPercent !== undefined) setTaxPercent(existing.taxPercent);
    if (existing.discount) {
      setDiscountType('flat');
      setDiscountAmount(String(existing.discount));
    }
    const existingMapped = (existing.items || []).map(it => ({
      _id: it.menuItem?._id || it.menuItem || it._id || Math.random().toString(),
      name: it.name,
      price: it.price,
      quantity: it.quantity,
      notes: it.notes || ''
    }));
    setCart(prevCart => {
      if (!prevCart || prevCart.length === 0) return existingMapped;
      const merged = [...existingMapped];
      for (const ci of prevCart) {
        const matchIdx = merged.findIndex(m =>
          (m._id && ci._id && String(m._id) === String(ci._id)) ||
          (m.name && ci.name && m.name.toLowerCase().trim() === ci.name.toLowerCase().trim())
        );
        if (matchIdx !== -1) {
          merged[matchIdx] = { ...merged[matchIdx], quantity: merged[matchIdx].quantity + (ci.quantity || 1) };
        } else {
          merged.push(ci);
        }
      }
      return merged;
    });
  };

  // Handle Room Selection
  const handleSelectRoom = (stayId) => {
    setSelectedStayId(stayId);
    if (!stayId) {
      setCustomTableOrRoom('');
      setGuestName('');
      setGuestPhone('');
      setActiveRunningOrderId(null);
      return;
    }
    const found = activeStays.find(s => s._id === stayId);
    if (found) {
      const rNum = found.room?.roomNumber || 'Room';
      const targetStr = `Room ${rNum}`;
      setCustomTableOrRoom(targetStr);
      setGuestName(found.guest?.fullName || 'In-House Guest');
      setGuestPhone(found.guest?.mobileNumber || '');
      setPaymentMethod('Room Folio');

      // Check if this room already has an open running order & load/merge items safely
      const existing = runningOrdersByTarget[targetStr.toLowerCase()];
      if (existing) {
        attachRunningOrderWithMerge(existing);
        toast({ message: `${targetStr} ${isHindi ? 'का रनिंग ऑर्डर लोड/मर्ज हुआ' : 'running order loaded into cart'}`, type: 'info' });
      } else {
        setActiveRunningOrderId(null);
      }
    }
  };

  // Handle Table Selection
  const handleSelectTable = (tblName) => {
    setSelectedTable(tblName);
    setCustomTableOrRoom(tblName);
    const existing = runningOrdersByTarget[tblName.toLowerCase()];
    if (existing) {
      attachRunningOrderWithMerge(existing);
      toast({ message: `${tblName} ${isHindi ? 'का रनिंग ऑर्डर लोड/मर्ज हुआ' : 'running order loaded into cart'}`, type: 'info' });
    } else {
      setActiveRunningOrderId(null);
    }
  };

  // Load an existing running order into cart to add items or settle
  const handleResumeRunningOrder = (runningOrder) => {
    setActiveRunningOrderId(runningOrder._id);
    setOrderType(runningOrder.orderType || 'Dine-In');
    setCustomTableOrRoom(runningOrder.tableOrRoom || '');
    if (runningOrder.orderType === 'Dine-In') {
      setSelectedTable(runningOrder.tableOrRoom || 'Table 1');
    }
    if (runningOrder.stay) {
      setSelectedStayId(typeof runningOrder.stay === 'object' ? runningOrder.stay._id : runningOrder.stay);
    }
    setGuestName(runningOrder.guestName || '');
    setGuestPhone(runningOrder.guestPhone || '');
    setPaymentMethod(runningOrder.paymentMethod || 'Cash');
    setTaxPercent(runningOrder.taxPercent !== undefined ? runningOrder.taxPercent : 5);
    setDiscountType('flat');
    setDiscountAmount(runningOrder.discount ? String(runningOrder.discount) : '');
    setOrderNotes(runningOrder.notes || '');

    // Load items into cart
    setCart(runningOrder.items.map(it => ({
      _id: it.menuItem || it._id || Math.random().toString(),
      name: it.name,
      price: it.price,
      quantity: it.quantity,
      notes: it.notes || ''
    })));

    setActiveTab('pos');
    toast({ message: isHindi ? `ऑर्डर ${runningOrder.orderNumber} कार्ट में लोड हुआ` : `Order ${runningOrder.orderNumber} loaded into cart`, type: 'success' });
  };

  // Cart Calculations
  const cartSubtotal = useMemo(() => {
    return cart.reduce((sum, item) => sum + (item.price * item.quantity), 0);
  }, [cart]);

  const discount = useMemo(() => {
    const raw = Number(discountAmount) || 0;
    if (raw <= 0) return 0;
    if (discountType === 'percent') {
      const pct = Math.min(100, Math.max(0, raw));
      return Math.round((cartSubtotal * (pct / 100)) * 100) / 100;
    }
    return Math.min(cartSubtotal, Math.max(0, raw));
  }, [cartSubtotal, discountAmount, discountType]);

  const taxableAmount = Math.max(0, cartSubtotal - discount);
  const taxAmount = taxPercent > 0 ? Math.round((taxableAmount * (taxPercent / 100)) * 100) / 100 : 0;
  const grandTotal = Math.round(taxableAmount + taxAmount);

  // Cart Operations
  const addToCart = (item) => {
    playPosSound('beep', soundEnabled);
    setCart(prev => {
      const existing = prev.find(i => i._id === item._id);
      if (existing) {
        return prev.map(i => i._id === item._id ? { ...i, quantity: i.quantity + 1 } : i);
      }
      return [...prev, { ...item, quantity: 1, notes: '' }];
    });
  };

  const updateQuantity = (itemId, delta) => {
    playPosSound('beep', soundEnabled);
    setCart(prev => {
      return prev.map(i => {
        if (i._id === itemId) {
          const newQty = i.quantity + delta;
          return newQty > 0 ? { ...i, quantity: newQty } : null;
        }
        return i;
      }).filter(Boolean);
    });
  };

  // ⚡ 1-Click Explicit Quantity Setter (e.g. 5 or 10 Rotis)
  const setExplicitQuantity = (itemId, qty) => {
    const validQty = Math.max(1, parseInt(qty, 10) || 1);
    playPosSound('beep', soundEnabled);
    setCart(prev => prev.map(i => i._id === itemId ? { ...i, quantity: validQty } : i));
    setQuickQtyItemId(null);
  };

  // 🍳 Open Food / Custom Item Punch
  const handleAddOpenFood = (e) => {
    e.preventDefault();
    if (!openFoodForm.name.trim() || !openFoodForm.price) {
      toast({ message: isHindi ? 'आइटम का नाम और मूल्य दर्ज करें' : 'Name and price are required', type: 'warning' });
      return;
    }
    const customItem = {
      _id: 'custom-' + Date.now(),
      itemCode: 'OPEN',
      name: openFoodForm.name.trim(),
      price: Math.max(0, parseFloat(openFoodForm.price) || 0),
      quantity: Math.max(1, parseInt(openFoodForm.quantity, 10) || 1),
      isVeg: Boolean(openFoodForm.isVeg),
      isCustom: true,
      notes: (openFoodForm.notes || '').trim()
    };
    playPosSound('beep', soundEnabled);
    setCart(prev => [...prev, customItem]);
    setOpenFoodForm({ name: '', price: '', quantity: 1, isVeg: true, category: 'Other', notes: '' });
    setShowOpenFoodModal(false);
    toast({ message: isHindi ? `कस्टम आइटम "${customItem.name}" जोड़ा गया!` : `Custom item "${customItem.name}" added to order!`, type: 'success' });
  };

  // 🔄 Table / Room Transfer Executor
  const handleExecuteTransfer = async (e) => {
    e.preventDefault();
    if (!transferModalOrder?._id) return;

    let newTargetStr = '';
    let newOrderType = 'Dine-In';
    let newStayId = null;
    let newGuestName = transferModalOrder.guestName;
    let newGuestPhone = transferModalOrder.guestPhone;

    if (transferTarget.mode === 'Table') {
      newTargetStr = transferTarget.table || 'Table 1';
      newOrderType = 'Dine-In';
    } else if (transferTarget.mode === 'Room') {
      newOrderType = 'Room Service';
      if (transferTarget.stayId) {
        newStayId = transferTarget.stayId;
        const stayDoc = activeStays.find(s => s._id === transferTarget.stayId);
        if (stayDoc) {
          newTargetStr = `Room ${stayDoc.room?.roomNumber || 'Room'}`;
          newGuestName = stayDoc.guest?.fullName || newGuestName;
          newGuestPhone = stayDoc.guest?.mobileNumber || newGuestPhone;
        } else {
          newTargetStr = 'Room Service';
        }
      } else {
        newTargetStr = transferTarget.custom || 'Room Service';
      }
    } else {
      newOrderType = 'Quick Counter';
      newTargetStr = transferTarget.custom || 'Quick Counter';
    }

    try {
      await axios.put(`${API}/api/restaurant/orders/${transferModalOrder._id}/transfer`, {
        tableOrRoom: newTargetStr,
        orderType: newOrderType,
        stayId: newStayId,
        guestName: newGuestName,
        guestPhone: newGuestPhone
      });
      playPosSound('success', soundEnabled);
      toast({ 
        message: isHindi 
          ? `ऑर्डर सफलतापूर्वक [${newTargetStr}] में ट्रांसफर हुआ!` 
          : `Order successfully transferred to [${newTargetStr}]!`, 
        type: 'success' 
      });
      setTransferModalOrder(null);
      fetchOrders(activeHostelId);
    } catch (err) {
      toast({ message: (isHindi ? 'ट्रांसफर में त्रुटि: ' : 'Transfer failed: ') + (err.response?.data?.message || err.message), type: 'error' });
    }
  };

  // 🗑️ Cancel / Void Running Order
  const handleCancelRunningOrder = async (order) => {
    if (!order?._id) return;
    const confirmMsg = isHindi 
      ? `क्या आप वाकई ऑर्डर #${order.orderNumber} (${order.tableOrRoom}) को रद्द / कैंसिल करना चाहते हैं?` 
      : `Are you sure you want to cancel / void order #${order.orderNumber} (${order.tableOrRoom})?`;
    if (!window.confirm(confirmMsg)) return;

    try {
      await axios.put(`${API}/api/restaurant/orders/${order._id}/cancel`);
      playPosSound('beep', soundEnabled);
      toast({ 
        message: isHindi 
          ? `ऑर्डर #${order.orderNumber} कैंसिल हुआ` 
          : `Order #${order.orderNumber} cancelled successfully`, 
        type: 'info' 
      });
      if (activeRunningOrderId === order._id) {
        clearCart();
      }
      apiCache.invalidate();
      fetchOrders(activeHostelId);
    } catch (err) {
      toast({ message: (isHindi ? 'कैंसिल करने में त्रुटि: ' : 'Failed to cancel: ') + (err.response?.data?.message || err.message), type: 'error' });
    }
  };

  const updateItemNotes = (itemId, notes) => {
    setCart(prev => prev.map(i => i._id === itemId ? { ...i, notes } : i));
  };

  const removeFromCart = (itemId) => {
    setCart(prev => prev.filter(i => i._id !== itemId));
  };

  const clearCart = () => {
    setCart([]);
    setDiscountAmount('');
    setOrderNotes('');
    setCashTendered('');
    setSplitCash('');
    setSplitUpi('');
    setSplitCard('');
    if (orderType !== 'Room Service' || !selectedStayId) {
      setGuestName('');
      setGuestPhone('');
    }
    if (orderType === 'Quick Counter') {
      setCustomTableOrRoom('');
    }
    setIsB2B(false);
    setCompanyName('');
    setGstin('');
    setBillingAddress('');
    setActiveRunningOrderId(null);
  };

  // ⌨️ FAST DISH CODE / KEYBOARD SEARCH
  const handleSearchKeyDown = (e) => {
    if (e.key === 'Enter' && searchQuery.trim()) {
      const raw = searchQuery.trim();
      const mulMatch = raw.match(/^(\d+)\*(.+)$/);
      const qty = mulMatch ? Math.max(1, parseInt(mulMatch[1], 10)) : 1;
      const q = (mulMatch ? mulMatch[2] : raw).trim().toUpperCase();

      // Match exact itemCode or single filtered item
      const exactCode = menuItems.find(it => (it.itemCode || '').toUpperCase() === q && it.isAvailable);
      if (exactCode) {
        for (let k = 0; k < qty; k++) addToCart(exactCode);
        setSearchQuery('');
        return;
      }
      const nameMatches = menuItems.filter(it => it.isAvailable && it.name.toLowerCase().includes(q.toLowerCase()));
      if ((mulMatch && nameMatches.length === 1) || (!mulMatch && filteredMenuItems.length === 1 && filteredMenuItems[0].isAvailable)) {
        const target = mulMatch ? nameMatches[0] : filteredMenuItems[0];
        for (let k = 0; k < qty; k++) addToCart(target);
        setSearchQuery('');
        return;
      }
    }
  };

  // Resolve Effective Target
  const effectiveTarget = useMemo(() => {
    if (orderType === 'Dine-In') return selectedTable || 'Table 1';
    if (orderType === 'Room Service') {
      if (selectedStayId) {
        const found = activeStays.find(s => s._id === selectedStayId);
        return `Room ${found?.room?.roomNumber || 'Room'}`;
      }
      return customTableOrRoom || 'Room Service';
    }
    return customTableOrRoom || 'Quick Counter';
  }, [orderType, selectedTable, selectedStayId, customTableOrRoom, activeStays]);

  // 🍳 1. PETPOOJA ACTION: SEND KOT TO KITCHEN (Saves as Pending Running Order & Prints KOT)
  const handleSendKitchenKot = async () => {
    if (cart.length === 0) {
      toast({ message: isHindi ? 'कृपया कम से कम एक आइटम जोड़ें' : 'Please add at least one item to order', type: 'warning' });
      return;
    }

    setIsSubmittingOrder(true);
    try {
      const payload = {
        hostel: activeHostelId,
        orderType,
        tableOrRoom: effectiveTarget,
        stayId: selectedStayId || null,
        guestName: guestName.trim() || (selectedStayId ? 'In-House Guest' : orderType === 'Quick Counter' ? 'Walk-in Guest' : 'Dine-In Guest'),
        guestPhone: guestPhone.trim(),
        items: cart.map(i => ({
          menuItem: i._id,
          name: i.name,
          price: i.price,
          quantity: i.quantity,
          total: i.price * i.quantity,
          notes: (i.notes || '').trim()
        })),
        subtotal: cartSubtotal,
        discount,
        taxPercent,
        taxAmount,
        totalAmount: grandTotal,
        paymentStatus: 'Pending', // Running Order in Kitchen
        paymentMethod,
        notes: orderNotes.trim()
      };

      let orderResult;
      let kotToPrint;

      if (activeRunningOrderId) {
        // Calculate incremental new dishes only for Kitchen KOT
        const oldOrder = orders.find(o => o._id === activeRunningOrderId);
        const incrementalItems = [];

        cart.forEach(ci => {
          const oldItem = oldOrder?.items?.find(oi => 
            (oi.menuItem && (oi.menuItem === ci._id || oi.menuItem._id === ci._id)) || 
            oi.name?.toLowerCase().trim() === ci.name?.toLowerCase().trim()
          );
          const oldQty = oldItem ? oldItem.quantity : 0;
          if (ci.quantity > oldQty) {
            incrementalItems.push({
              name: ci.name,
              price: ci.price,
              quantity: ci.quantity - oldQty,
              notes: ci.notes ? `${ci.notes} (Add-on)` : '(Add-on item)'
            });
          }
        });

        const res = await axios.put(`${API}/api/restaurant/orders/${activeRunningOrderId}/items`, {
          items: payload.items,
          replaceItems: true,
          tableOrRoom: effectiveTarget,
          orderType,
          stayId: selectedStayId || null,
          guestName: payload.guestName,
          guestPhone: payload.guestPhone,
          notes: orderNotes.trim()
        });
        orderResult = res.data?.data;
        kotToPrint = (incrementalItems.length > 0)
          ? { ...orderResult, items: incrementalItems, notes: '⚡ ADD-ON DISHES KOT' }
          : orderResult;
      } else {
        const res = await axios.post(`${API}/api/restaurant/orders`, payload);
        orderResult = res.data?.data;
        kotToPrint = orderResult;
      }

      // Trigger instant Kitchen KOT print if enabled
      if (printerConfig.autoPrintKot !== false) {
        printKitchenKOT(kotToPrint, currentHostelDoc, preferredPrintFormat);
      }
      playPosSound('success', soundEnabled);
      setLastKotOrder(orderResult);
      toast({ message: isHindi ? '🍳 KOT किचन में भेजा गया एवं प्रिंट हुआ!' : '🍳 KOT sent to kitchen & printed!', type: 'success' });

      // Refresh orders
      fetchOrders(activeHostelId);
      clearCart();
      setTimeout(() => searchInputRef.current?.focus(), 30);
    } catch (err) {
      toast({ message: (isHindi ? 'KOT भेजने में त्रुटि: ' : 'Failed to send KOT: ') + (err.response?.data?.message || err.message), type: 'error' });
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  // 🖨️ DIRECT PRINT BILL FOR GUEST (Handover check/bill without settling)
  const handleDirectPrintBill = (order) => {
    if (!order) return;
    printRestaurantReceipt(order, currentHostelDoc, preferredPrintFormat);
    playPosSound('beep', soundEnabled);
    toast({ message: isHindi ? '🖨️ ग्राहक के लिए बिल प्रिंट हो रहा है...' : '🖨️ Printing guest bill receipt...', type: 'info' });
  };

  // 🖨️ PRINT BILL ESTIMATE FOR CURRENT CART
  const handlePrintCurrentCartBill = () => {
    if (cart.length === 0) {
      toast({ message: isHindi ? 'कार्ट में कोई आइटम नहीं है' : 'Cart is empty', type: 'warning' });
      return;
    }
    const tempOrder = {
      orderNumber: activeRunningOrderId 
        ? (openRunningOrders.find(o => o._id === activeRunningOrderId)?.orderNumber || 'POS-RUNNING') 
        : ('EST-' + Math.floor(1000 + Math.random() * 9000)),
      orderType,
      tableOrRoom: effectiveTarget,
      guestName: guestName.trim() || (selectedStayId ? 'In-House Guest' : orderType === 'Quick Counter' ? 'Walk-in Guest' : 'Dine-In Guest'),
      guestPhone: guestPhone.trim(),
      items: cart.map(i => ({ name: i.name, price: i.price, quantity: i.quantity, total: i.price * i.quantity, notes: i.notes })),
      subtotal: cartSubtotal,
      discount,
      taxPercent,
      taxAmount,
      totalAmount: grandTotal,
      paymentStatus: paymentMethod === 'Room Folio' ? 'Charged to Room' : 'Paid',
      paymentMethod,
      createdAt: new Date().toISOString()
    };
    printRestaurantReceipt(tempOrder, currentHostelDoc, preferredPrintFormat);
    playPosSound('beep', soundEnabled);
    toast({ message: isHindi ? '🖨️ बिल प्रिंट हो रहा है...' : '🖨️ Printing bill receipt...', type: 'info' });
  };

  // Shared helper: settle print, Turbo no-popup mode, cart reset & instant cursor focus
  const finalizeSettledOrder = (orderDoc, { clearCartMode = 'always', targetOrderId = null, customToast = null } = {}) => {
    if (!orderDoc) return;
    if (printerConfig.autoPrintOnSettle !== false) {
      if (preferredPrintFormat === '80mm' || preferredPrintFormat === '58mm') {
        printRestaurantReceipt(orderDoc, currentHostelDoc, preferredPrintFormat);
      } else {
        printRestaurantGstInvoice(orderDoc, currentHostelDoc);
      }
    }
    playPosSound('success', soundEnabled);
    setLastSettledOrder(orderDoc);
    if (!printerConfig.skipPreviewOnSettle) {
      setCompletedOrder(orderDoc);
    } else {
      setTimeout(() => {
        searchInputRef.current?.focus();
        searchInputRef.current?.select?.();
      }, 30);
    }
    if (clearCartMode === 'always') {
      clearCart();
    } else if (clearCartMode === 'if_active' && targetOrderId && activeRunningOrderId === targetOrderId) {
      clearCart();
    } else if (clearCartMode === 'null_running') {
      setActiveRunningOrderId(null);
    }
    apiCache.invalidate();
    fetchOrders(activeHostelId);
    toast({
      message: customToast || (isHindi ? `⚡ बिल #${orderDoc.orderNumber} तैयार एवं प्रिंट हुआ!` : `⚡ Bill #${orderDoc.orderNumber} printed & settled!`),
      type: 'success'
    });
  };

  // ⚡ DIRECT QUICK SETTLE FOR ANY RUNNING ORDER
  const handleDirectQuickSettle = async (order, method) => {
    if (!order?._id) return;
    setIsSubmittingOrder(true);
    try {
      const res = await axios.put(`${API}/api/restaurant/orders/${order._id}/settle`, {
        paymentMethod: method,
        stayId: order.stay ? (typeof order.stay === 'object' ? order.stay._id : order.stay) : (selectedStayId || null),
        guestName: order.guestName,
        guestPhone: order.guestPhone
      });
      const settled = res.data?.data;
      setSettleModalOrder(null);
      if (lastKotOrder?._id === order._id) setLastKotOrder(null);
      finalizeSettledOrder(settled, {
        clearCartMode: 'if_active',
        targetOrderId: order._id,
        customToast: isHindi ? `⚡ ऑर्डर #${settled.orderNumber} सेटल हुआ!` : `⚡ Order #${settled.orderNumber} settled!`
      });
    } catch (err) {
      toast({ message: (isHindi ? 'सेटलमेंट में त्रुटि: ' : 'Failed to settle: ') + (err.response?.data?.message || err.message), type: 'error' });
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  // ⚡ 2. PETPOOJA ACTION: SETTLE & FINAL BILL (Marks Paid/Charged to Room & Prints Thermal Slip)
  const handleProcessOrder = async (overrideMethod = null) => {
    if (cart.length === 0) {
      toast({ message: isHindi ? 'कृपया कम से कम एक आइटम जोड़ें' : 'Please add at least one item to cart', type: 'warning' });
      return;
    }

    const effectiveMethod = overrideMethod || paymentMethod;

    if (effectiveMethod === 'Room Folio' && !selectedStayId) {
      toast({ message: isHindi ? 'कृपया कमरा नंबर चुनें' : 'Please select an in-house room for Room Folio', type: 'warning' });
      return;
    }

    if (isB2B && !companyName.trim()) {
      toast({ message: isHindi ? 'कृपया कंपनी का नाम दर्ज करें' : 'Please enter Company / Business Name for B2B billing', type: 'warning' });
      return;
    }

    let paymentBreakdown = [];
    if (effectiveMethod === 'Split') {
      const cAmt = Math.max(0, Number(splitCash) || 0);
      const uAmt = Math.max(0, Number(splitUpi) || 0);
      const crAmt = Math.max(0, Number(splitCard) || 0);
      const sum = Math.round((cAmt + uAmt + crAmt) * 100) / 100;
      if (Math.abs(sum - grandTotal) > 1 || sum <= 0) {
        toast({
          message: isHindi
            ? `Split राशि (₹${sum}) कुल बिल (₹${grandTotal}) के बराबर होनी चाहिए`
            : `Split total (₹${sum}) must equal Net Payable (₹${grandTotal})`,
          type: 'warning'
        });
        return;
      }
      if (cAmt > 0) paymentBreakdown.push({ method: 'Cash', amount: cAmt });
      if (uAmt > 0) paymentBreakdown.push({ method: 'UPI', amount: uAmt });
      if (crAmt > 0) paymentBreakdown.push({ method: 'Card', amount: crAmt });
    }

    const payload = {
      hostel: activeHostelId,
      orderType,
      tableOrRoom: effectiveTarget,
      stayId: selectedStayId || null,
      guestName: (isB2B && companyName ? companyName : guestName.trim()) || (selectedStayId ? 'In-House Guest' : 'Walk-in Guest'),
      guestPhone: guestPhone.trim(),
      items: cart.map(i => ({
        menuItem: i._id,
        name: i.name,
        price: i.price,
        quantity: i.quantity,
        total: i.price * i.quantity,
        notes: (i.notes || '').trim()
      })),
      subtotal: cartSubtotal,
      discount,
      taxPercent,
      taxAmount,
      totalAmount: grandTotal,
      isB2B,
      companyName: companyName.trim(),
      gstin: gstin.trim().toUpperCase(),
      billingAddress: billingAddress.trim(),
      hsnSacCode: '996331',
      paymentStatus: effectiveMethod === 'Room Folio' ? 'Charged to Room' : 'Paid',
      paymentMethod: effectiveMethod,
      paymentBreakdown,
      notes: orderNotes.trim()
    };

    // If UPI selected OR Split includes UPI portion, open Dynamic UPI QR Modal for the exact UPI amount
    const splitUpiEntry = paymentBreakdown.find(b => b.method === 'UPI');
    if (effectiveMethod === 'UPI' && !overrideMethod) {
      setPendingOrderPayload(payload);
      setShowUpiModal(true);
      return;
    }
    if (effectiveMethod === 'Split' && splitUpiEntry && splitUpiEntry.amount > 0 && !overrideMethod) {
      setPendingOrderPayload({ ...payload, qrAmount: splitUpiEntry.amount });
      setShowUpiModal(true);
      return;
    }

    setIsSubmittingOrder(true);
    try {
      let createdOrder;
      if (activeRunningOrderId) {
        // Sync any items added/modified in cart before settling the running KOT
        if (Array.isArray(payload.items) && payload.items.length > 0) {
          await axios.put(`${API}/api/restaurant/orders/${activeRunningOrderId}/items`, {
            items: payload.items,
            replaceItems: true
          });
        }
        // Settle the existing pending order
        const res = await axios.put(`${API}/api/restaurant/orders/${activeRunningOrderId}/settle`, {
          paymentMethod: effectiveMethod,
          paymentBreakdown,
          discount,
          taxPercent,
          stayId: selectedStayId || null,
          guestName: payload.guestName,
          guestPhone: payload.guestPhone,
          isB2B,
          companyName,
          gstin,
          billingAddress
        });
        createdOrder = res.data?.data;
      } else {
        const res = await axios.post(`${API}/api/restaurant/orders`, payload);
        createdOrder = res.data?.data;
      }

      finalizeSettledOrder(createdOrder, {
        clearCartMode: 'always',
        customToast: isHindi ? `⚡ बिल #${createdOrder.orderNumber} प्रिंट हुआ!` : `⚡ Bill #${createdOrder.orderNumber} generated & printed!`
      });
    } catch (err) {
      toast({ message: (isHindi ? 'ऑर्डर में त्रुटि: ' : 'Order failed: ') + (err.response?.data?.message || err.message), type: 'error' });
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  // Complete UPI Order
  const handleUpiSuccess = async () => {
    setShowUpiModal(false);
    if (!pendingOrderPayload) return;
    setIsSubmittingOrder(true);
    try {
      let orderDoc;
      if (activeRunningOrderId) {
        const isQuick = Boolean(pendingOrderPayload.isQuickSettle);
        if (!isQuick && Array.isArray(pendingOrderPayload.items) && pendingOrderPayload.items.length > 0) {
          await axios.put(`${API}/api/restaurant/orders/${activeRunningOrderId}/items`, {
            items: pendingOrderPayload.items,
            replaceItems: true
          });
        }
        const settleStayId = isQuick
          ? (pendingOrderPayload.stay ? (typeof pendingOrderPayload.stay === 'object' ? pendingOrderPayload.stay._id : pendingOrderPayload.stay) : null)
          : (selectedStayId || null);
        const hasSplitBreakdown = Array.isArray(pendingOrderPayload.paymentBreakdown) && pendingOrderPayload.paymentBreakdown.length > 0;
        const res = await axios.put(`${API}/api/restaurant/orders/${activeRunningOrderId}/settle`, {
          paymentMethod: (pendingOrderPayload.paymentMethod === 'Split' && hasSplitBreakdown) ? 'Split' : 'UPI',
          paymentBreakdown: hasSplitBreakdown ? pendingOrderPayload.paymentBreakdown : [],
          discount: isQuick ? (pendingOrderPayload.discount || 0) : discount,
          taxPercent: isQuick ? (pendingOrderPayload.taxPercent ?? 5) : taxPercent,
          stayId: settleStayId,
          guestName: pendingOrderPayload.guestName,
          guestPhone: pendingOrderPayload.guestPhone,
          isB2B: isQuick ? Boolean(pendingOrderPayload.isB2B) : isB2B,
          companyName: isQuick ? (pendingOrderPayload.companyName || '') : companyName,
          gstin: isQuick ? (pendingOrderPayload.gstin || '') : gstin,
          billingAddress: isQuick ? (pendingOrderPayload.billingAddress || '') : billingAddress
        });
        orderDoc = res.data?.data;
      } else {
        const res = await axios.post(`${API}/api/restaurant/orders`, pendingOrderPayload);
        orderDoc = res.data?.data;
      }

      finalizeSettledOrder(orderDoc, {
        clearCartMode: pendingOrderPayload.isQuickSettle ? 'null_running' : 'always',
        customToast: isHindi ? 'यूपीआई भुगतान एवं बिल सफल!' : 'UPI payment & bill printed!'
      });
    } catch (err) {
      toast({ message: err.response?.data?.message || err.message || 'Order settlement failed', type: 'error' });
    } finally {
      setIsSubmittingOrder(false);
      setPendingOrderPayload(null);
    }
  };

  // Save Hostel FSSAI Number
  const handleSaveFssai = async (e) => {
    e.preventDefault();
    if (!currentHostelDoc?._id) return;
    try {
      const res = await axios.put(`${API}/api/hostels/${currentHostelDoc._id}`, {
        fssaiNumber: tempFssai.trim()
      });
      if (res.data?.success) {
        setHostels(prev => prev.map(h => h._id === currentHostelDoc._id ? { ...h, fssaiNumber: tempFssai.trim() } : h));
        setShowFssaiModal(false);
        toast({ message: isHindi ? 'FSSAI नंबर सुरक्षित हुआ!' : 'FSSAI License Number saved!', type: 'success' });
      }
    } catch (err) {
      toast({ message: err.message, type: 'error' });
    }
  };

  // Menu Item CRUD
  const handleSaveMenuItem = async (e) => {
    e.preventDefault();
    if (!itemForm.name || !itemForm.price) {
      toast({ message: isHindi ? 'नाम और मूल्य आवश्यक हैं' : 'Name and price are required', type: 'warning' });
      return;
    }

    try {
      if (editingItem) {
        const res = await axios.put(`${API}/api/restaurant/menu/${editingItem._id}`, itemForm);
        if (res.data?.success) {
          toast({ message: isHindi ? 'आइटम अपडेट हुआ' : 'Item updated successfully', type: 'success' });
          setShowItemModal(false);
          fetchMenu(activeHostelId);
        }
      } else {
        const res = await axios.post(`${API}/api/restaurant/menu`, { ...itemForm, hostel: activeHostelId });
        if (res.data?.success) {
          toast({ message: isHindi ? 'नया आइटम जोड़ा गया' : 'New item added successfully', type: 'success' });
          setShowItemModal(false);
          fetchMenu(activeHostelId);
        }
      }
    } catch (err) {
      toast({ message: err.response?.data?.message || err.message, type: 'error' });
    }
  };

  const handleDeleteMenuItem = async (itemId) => {
    if (!window.confirm(isHindi ? 'क्या आप इस आइटम को हटाना चाहते हैं?' : 'Are you sure you want to delete this menu item?')) return;
    try {
      const res = await axios.delete(`${API}/api/restaurant/menu/${itemId}`);
      if (res.data?.success) {
        toast({ message: isHindi ? 'आइटम हटाया गया' : 'Item deleted', type: 'success' });
        fetchMenu(activeHostelId);
      }
    } catch (err) {
      toast({ message: err.message, type: 'error' });
    }
  };

  // Filtered Menu Items
  const filteredMenuItems = useMemo(() => {
    return menuItems.filter(item => {
      const matchCat = selectedCategory === 'All' || item.category === selectedCategory;
      const matchVeg = !vegOnlyFilter || item.isVeg;
      const q = searchQuery.toLowerCase().trim();
      const matchSearch = !q || 
        item.name.toLowerCase().includes(q) || 
        (item.itemCode && item.itemCode.toLowerCase().includes(q));
      return matchCat && matchVeg && matchSearch;
    });
  }, [menuItems, selectedCategory, searchQuery, vegOnlyFilter]);

  // ⚡ Dynamic Top Quick-Picks (Ranked by order popularity / frequency)
  const topQuickPicks = useMemo(() => {
    if (!menuItems || menuItems.length === 0) return [];
    const freq = {};
    (orders || []).slice(0, 80).forEach(o => {
      (o.items || []).forEach(it => {
        const k = it.name?.trim().toLowerCase();
        if (k) freq[k] = (freq[k] || 0) + (it.quantity || 1);
      });
    });

    const avail = menuItems.filter(m => m.isAvailable);
    return [...avail].sort((a, b) => {
      const fa = freq[a.name?.trim().toLowerCase()] || 0;
      const fb = freq[b.name?.trim().toLowerCase()] || 0;
      return fb - fa;
    }).slice(0, 8);
  }, [menuItems, orders]);

  // Category Items Count & Dynamic Categories (only categories that actually exist in this hotel's menu!)
  const categoryCounts = useMemo(() => {
    const counts = { All: menuItems.length };
    menuItems.forEach(i => {
      const cat = String(i.category || '').trim();
      if (cat) {
        counts[cat] = (counts[cat] || 0) + 1;
      }
    });
    return counts;
  }, [menuItems]);

  const dynamicCategories = useMemo(() => {
    const seen = new Set();
    menuItems.forEach(i => {
      const cat = String(i.category || '').trim();
      if (cat) seen.add(cat);
    });
    return ['All', ...Array.from(seen).sort((a, b) => a.localeCompare(b))];
  }, [menuItems]);

  const formCategorySuggestions = useMemo(() => {
    const seen = new Set(CATEGORIES.filter(c => c !== 'All'));
    menuItems.forEach(i => {
      const cat = String(i.category || '').trim();
      if (cat) seen.add(cat);
    });
    return Array.from(seen).sort((a, b) => a.localeCompare(b));
  }, [menuItems]);

  useEffect(() => {
    if (selectedCategory !== 'All' && !dynamicCategories.includes(selectedCategory)) {
      setSelectedCategory('All');
    }
  }, [dynamicCategories, selectedCategory]);

  // ⌨️ Global POS Keyboard Shortcuts:
  // F2 or '/' -> search input
  // Ctrl+Enter -> Settle & Print Bill
  // Ctrl+K -> Send Kitchen KOT
  // Esc -> Close modals
  useEffect(() => {
    const handleGlobalKeyDown = (e) => {
      const isInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName);

      if (e.key === 'F2' || (!isInput && e.key === '/')) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        if (cart.length > 0 && !isSubmittingOrder) {
          handleProcessOrder();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        if (activeRunningOrderId) {
          const runOrder = openRunningOrders.find(o => o._id === activeRunningOrderId);
          if (runOrder) handleDirectPrintBill(runOrder);
          else handlePrintCurrentCartBill();
        } else if (cart.length > 0) {
          handlePrintCurrentCartBill();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (cart.length > 0 && !isSubmittingOrder) {
          handleSendKitchenKot();
        }
        return;
      }

      if (e.key === 'Escape') {
        if (completedOrder) {
          setCompletedOrder(null);
          searchInputRef.current?.focus();
        } else if (settleModalOrder) {
          setSettleModalOrder(null);
        } else if (transferModalOrder) {
          setTransferModalOrder(null);
        } else if (showOpenFoodModal) {
          setShowOpenFoodModal(false);
        } else if (showItemModal) {
          setShowItemModal(false);
        } else if (showUpiModal) {
          setShowUpiModal(false);
        } else if (showFssaiModal) {
          setShowFssaiModal(false);
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [cart, isSubmittingOrder, completedOrder, settleModalOrder, transferModalOrder, showOpenFoodModal, showItemModal, showUpiModal, showFssaiModal, paymentMethod, selectedStayId, orderType, activeRunningOrderId, openRunningOrders]);

  // Dynamic UPI URL for Live Preview
  const upiLinkForPreview = useMemo(() => {
    const upiId = currentHostelDoc?.upiId?.trim() || '';
    const payee = currentHostelDoc?.upiPayeeName?.trim() || currentHostelDoc?.name || 'Hotel';
    const amt = completedOrder?.totalAmount || grandTotal;
    const note = `${completedOrder?.tableOrRoom || effectiveTarget} - ${completedOrder?.orderNumber || 'POS'}`;
    return upiId ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(payee)}&am=${amt.toFixed(2)}&cu=INR&tn=${encodeURIComponent(note)}` : '';
  }, [currentHostelDoc, completedOrder, grandTotal, effectiveTarget]);

  return (
    <div className="space-y-4">
      {/* 🌟 PETPOOJA TOP CONTROL BAR */}
      <div className="bg-white p-3.5 sm:p-4 rounded-3xl border border-slate-200 shadow-2xs space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-orange-500 text-white flex items-center justify-center shrink-0 shadow-md shadow-orange-500/20">
              <UtensilsCrossed size={22} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight truncate">
                  {isHindi ? 'पेटपूजा स्टाइल रेस्टोरेंट पीओएस' : 'Restaurant & Food POS'}
                </h1>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-orange-100 text-orange-800 border border-orange-200 shrink-0">
                  ⚡ Ultra Fast
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500 font-semibold mt-0.5 truncate">
                {isHindi ? 'फास्ट कोड सर्च • किचन KOT • 58mm/80mm थर्मल प्रिंट • रूम फोलियो सिंक' : 'Fast Code Search • Kitchen KOT • 58mm/80mm Thermal Receipt • Room Folio Sync'}
              </p>
            </div>
          </div>

          {/* Utility Badges & Property Selector */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {/* Last Settled Bill Quick Actions */}
            {lastSettledOrder && (
              <div className="flex items-center gap-1 bg-emerald-50 border border-emerald-200 px-2 py-1 rounded-xl text-[11px] font-bold text-emerald-900">
                <span className="font-mono">#{lastSettledOrder.orderNumber}</span>
                <button
                  type="button"
                  onClick={() => handleDirectPrintBill(lastSettledOrder)}
                  className="px-1.5 py-0.5 bg-white hover:bg-emerald-100 rounded-lg border border-emerald-300 cursor-pointer"
                  title="Reprint Last Bill"
                >
                  🖨️
                </button>
                <button
                  type="button"
                  onClick={() => setCompletedOrder(lastSettledOrder)}
                  className="px-1.5 py-0.5 bg-white hover:bg-emerald-100 rounded-lg border border-emerald-300 cursor-pointer"
                  title="Preview / WhatsApp Share"
                >
                  👁️
                </button>
              </div>
            )}

            {/* Printer Setup & Connection Trigger */}
            <button
              type="button"
              onClick={() => setShowPrinterModal(true)}
              className="px-2.5 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-all bg-slate-900 hover:bg-black text-white border-slate-900 shadow-2xs shrink-0"
              title="Configure OS Print Agent / Wi-Fi / USB / Bluetooth Thermal Printer"
            >
              <Printer size={13} className="text-orange-400" />
              <span className="whitespace-nowrap">
                {preferredPrintFormat.toUpperCase()} • {
                  printerConfig.billTransport === 'os_bridge'
                    ? 'Agent'
                    : (printerConfig.billTransport === 'wifi_bridge' || printerConfig.billTransport === 'wifi_server')
                      ? 'Wi-Fi'
                      : printerConfig.billTransport === 'usb'
                        ? 'USB'
                        : printerConfig.billTransport === 'bluetooth'
                          ? 'BT'
                          : printerConfig.billTransport === 'serial'
                            ? 'COM'
                            : 'Printer'
                }
                {printerConfig.skipPreviewOnSettle ? ' ⚡' : ''}
              </span>
            </button>

            {/* Audio Feedback Sound Toggle */}
            <button
              type="button"
              onClick={toggleSound}
              className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-all shrink-0 ${
                soundEnabled
                  ? 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200 shadow-2xs'
                  : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200 shadow-2xs'
              }`}
              title={soundEnabled ? 'Mute Audio Beep' : 'Enable Tactile Sound Effects'}
            >
              {soundEnabled ? <Volume2 size={13} className="text-emerald-600" /> : <VolumeX size={13} />}
              <span className="hidden sm:inline whitespace-nowrap">{soundEnabled ? 'Audio ON' : 'Muted'}</span>
            </button>

            {/* FSSAI & GST Quick Info Badge */}
            <div className="hidden sm:flex items-center gap-1.5 bg-slate-50 px-2.5 py-1.5 rounded-xl border border-slate-200 text-[11px] font-bold shrink-0">
              <span className="text-slate-500">FSSAI:</span>
              {currentHostelDoc?.fssaiNumber ? (
                <span className="font-mono text-emerald-700 font-black">{currentHostelDoc.fssaiNumber}</span>
              ) : (
                <button
                  onClick={() => { setTempFssai(''); setShowFssaiModal(true); }}
                  className="text-orange-600 hover:underline cursor-pointer"
                >
                  + Add FSSAI
                </button>
              )}
            </div>

            {hostels.length > 1 && (
              <div className="flex items-center gap-1.5 bg-slate-100 px-2.5 py-1.5 rounded-xl border border-slate-200 max-w-[190px]">
                <Building size={14} className="text-slate-500 shrink-0" />
                <select
                  value={activeHostelId}
                  onChange={(e) => setSelectedHostel(e.target.value)}
                  className="bg-transparent text-xs font-bold text-slate-800 outline-hidden cursor-pointer truncate w-full"
                >
                  {hostels.map(h => (
                    <option key={h._id} value={h._id}>{h.name}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Navigation Tabs Bar */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <div className="flex bg-slate-100 p-1 rounded-2xl border border-slate-200 overflow-x-auto no-scrollbar max-w-full">
            <button
              onClick={() => setActiveTab('pos')}
              className={`px-3 py-1.5 text-xs font-black rounded-xl transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                activeTab === 'pos' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>⚡</span>
              <span>{isHindi ? 'फास्ट बिलिंग' : 'Fast POS'}</span>
            </button>
            <button
              onClick={() => setActiveTab('tables')}
              className={`px-3 py-1.5 text-xs font-black rounded-xl transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                activeTab === 'tables' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>🪑</span>
              <span>{isHindi ? 'टेबल व फ्लोर' : 'Tables & Floor'}</span>
              {openRunningOrders.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-rose-600 text-white font-black animate-pulse">
                  {openRunningOrders.length}
                </span>
              )}
            </button>
            <button
              onClick={() => setActiveTab('history')}
              className={`px-3 py-1.5 text-xs font-black rounded-xl transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                activeTab === 'history' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>📋</span>
              <span>{isHindi ? 'ऑर्डर इतिहास' : 'History'}</span>
            </button>
            <button
              onClick={() => setActiveTab('menu')}
              className={`px-3 py-1.5 text-xs font-black rounded-xl transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                activeTab === 'menu' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>🍽️</span>
              <span>{isHindi ? 'मेनू कोड्स' : 'Menu'}</span>
            </button>
          </div>

          <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-400 shrink-0">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>{menuItems.length} Dishes Ready</span>
          </span>
        </div>
      </div>

      {isFeatureDisabled ? (
        <div className="bg-white rounded-3xl p-8 sm:p-12 border border-slate-200 shadow-sm text-center max-w-lg mx-auto space-y-4 my-8 animate-in fade-in">
          <div className="w-16 h-16 rounded-3xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto shadow-xs border border-amber-200">
            <UtensilsCrossed size={32} />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-black text-slate-900">
              {isHindi ? 'रेस्टोरेंट व पीओएस फ़ीचर बंद है' : 'Restaurant & POS Module Disabled'}
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed font-semibold">
              {isHindi 
                ? `यह सुविधा वर्तमान में "${currentHostelDoc?.name || 'इस प्रॉपर्टी'}" के लिए सक्रिय नहीं है। यह अधिकार केवल सुपर एडमिन (Super Admin) के पास है। चालू करवाने के लिए सुपर एडमिन से संपर्क करें।`
                : `Restaurant & Food POS is currently disabled for "${currentHostelDoc?.name || 'this property'}". Only Super Admin can activate this feature.`}
            </p>
          </div>
          <div className="pt-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-slate-100 text-slate-600 border border-slate-200">
              <ShieldCheck size={14} className="text-amber-600" />
              <span>{isHindi ? 'सुपर एडमिन अनुमतित फ़ीचर' : 'Super Admin Controlled Module'}</span>
            </span>
          </div>
        </div>
      ) : (
        <>
          {/* 📊 Today's POS Financial Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3">
            <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-2xs flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
                <UtensilsCrossed size={18} />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">
                  {isHindi ? 'आज की कुल बिक्री' : "Today's Settled Sales"}
                </p>
                <p className="text-base font-black font-mono text-slate-900 leading-tight">
                  ₹{todayStats.totalSales.toLocaleString('en-IN')}
                </p>
              </div>
            </div>

            <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-2xs flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <ChefHat size={18} />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">
                  {isHindi ? 'रनिंग ऑर्डर्स (Open KOT)' : 'Running Orders (KOT)'}
                </p>
                <p className="text-base font-black font-mono text-rose-600 leading-tight flex items-center gap-1">
                  <span>{todayStats.pendingCount}</span>
                  {todayStats.pendingSales > 0 && (
                    <span className="text-xs text-slate-400 font-semibold">(₹{todayStats.pendingSales})</span>
                  )}
                </p>
              </div>
            </div>

            <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-2xs flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <Wallet size={18} />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">
                  {isHindi ? 'नकद / कैश' : 'Food Cash'}
                </p>
                <p className="text-base font-black font-mono text-emerald-700 leading-tight">
                  ₹{todayStats.cashSales.toLocaleString('en-IN')}
                </p>
              </div>
            </div>

            <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-2xs flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
                <Smartphone size={18} />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">
                  {isHindi ? 'यूपीआई भुगतान' : 'UPI Collections'}
                </p>
                <p className="text-base font-black font-mono text-purple-700 leading-tight">
                  ₹{todayStats.upiSales.toLocaleString('en-IN')}
                </p>
              </div>
            </div>

            <div className="col-span-2 sm:col-span-1 bg-white p-3 rounded-2xl border border-slate-200 shadow-2xs flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <Building size={18} />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">
                  {isHindi ? 'कमरा खाता (Folio)' : 'Room Folio'}
                </p>
                <p className="text-base font-black font-mono text-indigo-700 leading-tight">
                  ₹{todayStats.roomSales.toLocaleString('en-IN')}
                </p>
              </div>
            </div>
          </div>

          {/* TAB 1: FAST POS BILLING */}
          {activeTab === 'pos' && (
            <div className="space-y-4">
              {/* 🍳 RECENT KOT GOLDEN NOTIFICATION BANNER (Instant Bill Print & Settle Helper) */}
              {lastKotOrder && (
                <div className="bg-gradient-to-r from-amber-500/15 via-amber-50 to-orange-50 border-2 border-amber-400 rounded-3xl p-3.5 sm:p-4 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3 animate-in fade-in duration-200">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center font-black text-lg shadow-xs shrink-0">
                      🍳
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-black uppercase text-amber-950 bg-amber-200/80 px-2 py-0.5 rounded-md">
                          KOT Sent to Kitchen
                        </span>
                        <span className="font-mono font-black text-slate-900 text-sm">
                          [{lastKotOrder.tableOrRoom}]
                        </span>
                        <span className="text-xs font-mono font-bold text-slate-500">
                          #{lastKotOrder.orderNumber}
                        </span>
                      </div>
                      <p className="text-xs text-amber-900 font-semibold mt-0.5">
                        {isHindi ? 'शेफ खाना बना रहे हैं। जब ग्राहक बिल मांगे, तो नीचे बटन से बिल दें या सेटल करें:' : 'Order is cooking in kitchen. When guest asks for bill, print receipt or settle below:'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                      type="button"
                      onClick={() => handleDirectPrintBill(lastKotOrder)}
                      className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-900 border border-slate-300 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-2xs transition-all active:scale-95 cursor-pointer"
                      title="Print Customer Bill Receipt (1 page)"
                    >
                      <Printer size={14} className="text-orange-500" />
                      <span>{isHindi ? '🖨️ ग्राहक को बिल दें' : '🖨️ Print Guest Bill'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSettleModalOrder(lastKotOrder)}
                      className="px-3.5 py-2 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-xs transition-all active:scale-95 cursor-pointer"
                      title="Settle bill & collect payment"
                    >
                      <Sparkles size={14} className="text-amber-400" />
                      <span>{isHindi ? `⚡ पेमेंट लें • ₹${lastKotOrder.totalAmount}` : `⚡ Settle • ₹${lastKotOrder.totalAmount}`}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLastKotOrder(null)}
                      className="p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-amber-100/60 cursor-pointer"
                      title="Dismiss notification"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              )}

              {/* 🔥 ACTIVE RUNNING TABLES & ROOMS (OPEN KOTS) LIVE RIBBON */}
              {openRunningOrders.length > 0 && (
                <div className="bg-white p-3.5 sm:p-4 rounded-3xl border border-rose-200/90 shadow-2xs space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping" />
                      <h3 className="text-xs sm:text-sm font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                        <span>{isHindi ? 'सक्रिय रनिंग ऑर्डर्स (Open KOTs)' : 'Active Running Orders (Open KOTs)'}</span>
                        <span className="px-2 py-0.2 rounded-full bg-rose-100 text-rose-700 font-mono text-xs">
                          {openRunningOrders.length}
                        </span>
                      </h3>
                      <span className="hidden sm:inline text-[11px] text-slate-400 font-semibold">
                        • {isHindi ? 'खाना सर्व हो रहा है — यहाँ से डायरेक्ट बिल प्रिंट करें या पेमेंट सेटल करें' : 'Food in service — 1-click print bill or settle anytime'}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setActiveTab('tables')}
                      className="text-[11px] font-bold text-rose-600 hover:text-rose-800 underline cursor-pointer"
                    >
                      {isHindi ? 'पूरा फ्लोर मैप देखें →' : 'Floor Map View →'}
                    </button>
                  </div>

                  {/* Horizontal Running Orders Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
                    {openRunningOrders.map(ro => {
                      const isCurrentlyLoaded = activeRunningOrderId === ro._id;
                      const timeStr = ro.createdAt 
                        ? new Date(ro.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }) 
                        : '';
                      const itemsSummary = (ro.items || []).map(i => `${i.quantity}x ${i.name}`).join(', ');

                      return (
                        <div
                          key={ro._id}
                          className={`p-3 rounded-2xl border transition-all flex flex-col justify-between gap-2.5 ${
                            isCurrentlyLoaded
                              ? 'bg-orange-50/80 border-orange-400 shadow-xs ring-2 ring-orange-400/40'
                              : 'bg-slate-50/70 hover:bg-slate-50 border-slate-200 shadow-2xs'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-black text-xs text-slate-950 px-2 py-0.5 rounded-md bg-white border border-slate-200">
                                {ro.tableOrRoom || 'Counter'}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-black text-sm text-slate-950">
                                  ₹{(ro.totalAmount || 0).toLocaleString('en-IN')}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTransferModalOrder(ro);
                                    setTransferTarget({
                                      mode: ro.orderType === 'Dine-In' ? 'Table' : 'Room',
                                      table: ro.tableOrRoom || 'Table 1',
                                      stayId: ro.stay ? (typeof ro.stay === 'object' ? ro.stay._id : ro.stay) : '',
                                      custom: ro.tableOrRoom || ''
                                    });
                                  }}
                                  className="p-1 rounded-md text-slate-400 hover:text-indigo-600 hover:bg-white transition-colors cursor-pointer"
                                  title="Transfer Table or Room (टेबल/कमरा बदलें)"
                                >
                                  <ArrowRightLeft size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCancelRunningOrder(ro)}
                                  className="p-1 rounded-md text-slate-300 hover:text-rose-600 hover:bg-white transition-colors cursor-pointer"
                                  title="Cancel / Void Order (ऑर्डर रद्द करें)"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </div>

                            <div className="mt-1.5">
                              <p className="text-xs font-bold text-slate-800 truncate">
                                {ro.guestName || (ro.orderType === 'Room Service' ? 'In-House Guest' : 'Dine-In Guest')}
                              </p>
                              <p className="text-[10px] text-slate-500 truncate" title={itemsSummary}>
                                {(ro.items || []).length} items • {itemsSummary || 'Food items'}
                              </p>
                              <p className="text-[9px] text-slate-400 font-mono mt-0.5">
                                #{ro.orderNumber} • Placed at {timeStr}
                              </p>
                            </div>
                          </div>

                          {/* 3 Instant Action Buttons on Card */}
                          <div className="grid grid-cols-3 gap-1 pt-1 border-t border-slate-200/80">
                            {/* 1. Print Guest Bill */}
                            <button
                              type="button"
                              onClick={() => handleDirectPrintBill(ro)}
                              className="py-1.5 px-1 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-lg text-[10px] font-black flex items-center justify-center gap-1 shadow-2xs transition-all active:scale-95 cursor-pointer"
                              title="Print customer receipt (बिल दें)"
                            >
                              <Printer size={11} className="text-orange-500" />
                              <span>बिल दें</span>
                            </button>

                            {/* 2. Settle Bill */}
                            <button
                              type="button"
                              onClick={() => setSettleModalOrder(ro)}
                              className="py-1.5 px-1 bg-slate-900 hover:bg-black text-white rounded-lg text-[10px] font-black flex items-center justify-center gap-1 shadow-xs transition-all active:scale-95 cursor-pointer"
                              title="Settle bill & collect payment (पेमेंट लें)"
                            >
                              <Sparkles size={11} className="text-amber-400" />
                              <span>पेमेंट लें</span>
                            </button>

                            {/* 3. Add Dishes / Edit */}
                            <button
                              type="button"
                              onClick={() => handleResumeRunningOrder(ro)}
                              className="py-1.5 px-1 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 transition-all active:scale-95 cursor-pointer"
                              title="Add more dishes or modify order (और जोड़ें)"
                            >
                              <PlusCircle size={11} className="text-amber-700" />
                              <span>डिश +</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* LEFT MENU BROWSER & DISHES */}
              <div className="lg:col-span-6 xl:col-span-7 bg-white p-3.5 sm:p-4 rounded-3xl border border-slate-200 shadow-2xs space-y-3.5">
                {/* Search Bar with Numeric Code Hotkey + Veg Toggle */}
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={handleSearchKeyDown}
                      placeholder={isHindi ? "कोड (#101) या नाम टाइप करें + Enter दबाएं..." : "Type Code (#101) or Dish Name + Enter..."}
                      className="w-full pl-10 pr-20 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-900 placeholder-slate-400 focus:bg-white focus:ring-2 focus:ring-orange-500 focus:border-transparent outline-hidden transition-all shadow-inner"
                      autoFocus
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono font-bold text-slate-500 bg-slate-200/80 px-2 py-0.5 rounded-lg border border-slate-300">
                      Enter ↵
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setVegOnlyFilter(v => !v)}
                      className={`px-3 py-2 text-xs font-bold rounded-2xl transition-all flex items-center gap-1.5 cursor-pointer shrink-0 border ${
                        vegOnlyFilter 
                          ? 'bg-emerald-600 text-white border-emerald-700 shadow-xs' 
                          : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                      }`}
                      title="Filter Pure Veg Only"
                    >
                      <Leaf size={14} />
                      <span>{isHindi ? 'शुद्ध शाकाहारी' : 'Pure Veg'}</span>
                    </button>
                    <button
                      onClick={() => fetchMenu(activeHostelId)}
                      className="p-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-2xl transition-colors cursor-pointer"
                      title="Refresh Menu"
                    >
                      <RefreshCw size={15} />
                    </button>
                  </div>
                </div>

                {/* ⚡ Dynamic Fast-Picks Bar (Top popular dishes) */}
                {topQuickPicks.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                    <span className="text-[10px] font-black uppercase tracking-wider text-orange-700 bg-orange-100/80 border border-orange-200 px-2 py-1 rounded-xl shrink-0 flex items-center gap-1">
                      <Zap size={11} className="fill-orange-600 text-orange-600" />
                      <span>{isHindi ? 'फास्ट पिक्स' : 'Quick Picks'}</span>
                    </span>
                    {topQuickPicks.map(qp => (
                      <button
                        key={qp._id}
                        type="button"
                        onClick={() => addToCart(qp)}
                        className="px-2.5 py-1 bg-white hover:bg-orange-50 text-slate-800 hover:text-orange-950 border border-slate-200 hover:border-orange-300 rounded-xl text-xs font-bold shrink-0 transition-all active:scale-95 flex items-center gap-1.5 shadow-2xs cursor-pointer"
                        title={`Add ${qp.name} (₹${qp.price})`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${qp.isVeg ? 'bg-emerald-600' : 'bg-rose-600'}`} />
                        <span>{qp.name}</span>
                        <span className="font-mono text-[10px] text-slate-500 font-black">₹{qp.price}</span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Category Pills (100% Dynamic — only shows categories that have items) */}
                <div className="flex overflow-x-auto gap-1.5 pb-1 no-scrollbar">
                  {dynamicCategories.map(cat => {
                    const count = categoryCounts[cat] || 0;
                    return (
                      <button
                        key={cat}
                        onClick={() => setSelectedCategory(cat)}
                        className={`px-3.5 py-1.5 text-xs font-black rounded-xl whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 ${
                          selectedCategory === cat
                            ? 'bg-orange-500 text-white shadow-xs shadow-orange-500/20'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        <span>{cat}</span>
                        <span className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                          selectedCategory === cat ? 'bg-orange-700/60 text-white' : 'bg-slate-200/70 text-slate-500'
                        }`}>
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Dishes Grid */}
                {loadingMenu ? (
                  <div className="py-16 text-center text-xs text-slate-400 font-bold">
                    <RefreshCw size={24} className="animate-spin mx-auto text-orange-500 mb-2" />
                    {isHindi ? 'मेनू लोड हो रहा है...' : 'Loading menu items...'}
                  </div>
                ) : filteredMenuItems.length === 0 ? (
                  <div className="py-16 text-center space-y-3">
                    <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                      <UtensilsCrossed size={22} />
                    </div>
                    <p className="text-xs text-slate-500 font-bold">
                      {isHindi ? 'कोई डिश नहीं मिली — नया आइटम जोड़ें' : 'No menu items found'}
                    </p>
                    <button
                      onClick={() => {
                        setEditingItem(null);
                        setItemForm({ itemCode: '', name: '', category: 'Main Course', price: '', isVeg: true, isAvailable: true, description: '' });
                        setShowItemModal(true);
                      }}
                      className="px-4 py-2 bg-slate-900 text-white text-xs font-black rounded-xl shadow-xs"
                    >
                      + {isHindi ? 'नया आइटम जोड़ें' : 'Add Item'}
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-2.5 max-h-[640px] overflow-y-auto pr-1">
                    {filteredMenuItems.map(item => {
                      const cartItem = cart.find(c => c._id === item._id);
                      return (
                        <div
                          key={item._id}
                          onClick={() => item.isAvailable && addToCart(item)}
                          className={`p-3 rounded-2xl border transition-all text-left relative flex flex-col justify-between select-none ${
                            !item.isAvailable 
                              ? 'opacity-40 bg-slate-50 border-slate-200 cursor-not-allowed'
                              : cartItem
                                ? 'bg-orange-50/80 border-orange-300 ring-2 ring-orange-400/40 shadow-xs cursor-pointer active:scale-98'
                                : 'bg-white hover:bg-slate-50/80 border-slate-200 shadow-2xs hover:shadow-xs cursor-pointer active:scale-98'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-1 mb-1.5">
                              {/* Veg / Non-Veg Icon */}
                              <span className={`w-3.5 h-3.5 border rounded-xs flex items-center justify-center shrink-0 ${
                                item.isVeg ? 'border-emerald-600' : 'border-rose-600'
                              }`}>
                                <span className={`w-1.5 h-1.5 rounded-full ${item.isVeg ? 'bg-emerald-600' : 'bg-rose-600'}`} />
                              </span>
                              {item.itemCode && (
                                <span className="text-[10px] font-black font-mono px-1.5 py-0.5 bg-slate-100 text-slate-700 rounded-md border border-slate-200">
                                  #{item.itemCode}
                                </span>
                              )}
                            </div>
                            <h4 className="text-xs font-black text-slate-900 line-clamp-2 leading-snug">
                              {item.name}
                            </h4>
                          </div>

                          <div className="flex items-center justify-between mt-3 pt-2 border-t border-slate-100">
                            <span className="text-sm font-black text-slate-900 font-mono">
                              ₹{item.price}
                            </span>
                            {cartItem ? (
                              <div 
                                className="flex items-center gap-1 bg-orange-500 text-white rounded-lg px-1 py-0.5 shadow-2xs"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() => updateQuantity(item._id, -1)}
                                  className="w-5 h-5 flex items-center justify-center font-black hover:bg-orange-600 rounded-md cursor-pointer text-xs"
                                >
                                  -
                                </button>
                                <span className="font-mono font-black text-xs px-1">
                                  {cartItem.quantity}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => updateQuantity(item._id, 1)}
                                  className="w-5 h-5 flex items-center justify-center font-black hover:bg-orange-600 rounded-md cursor-pointer text-xs"
                                >
                                  +
                                </button>
                              </div>
                            ) : (
                              <span className="w-6 h-6 rounded-lg bg-slate-100 hover:bg-orange-500 hover:text-white text-slate-700 flex items-center justify-center text-xs font-black transition-colors">
                                +
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* RIGHT ORDER CART & DUAL ACTION BILLING */}
              <div id="pos-order-cart" className="lg:col-span-6 xl:col-span-5 bg-white p-3.5 sm:p-4 rounded-3xl border border-slate-200 shadow-2xs space-y-3 lg:sticky lg:top-20 lg:max-h-[calc(100vh-5.75rem)] lg:overflow-y-auto no-scrollbar">
                {/* Header with Active Target */}
                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-orange-100 text-orange-700 flex items-center justify-center">
                      <ShoppingBag size={15} />
                    </div>
                    <div>
                      <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider">
                        {isHindi ? 'करंट ऑर्डर एवं बिल' : 'Order & Thermal Bill'}
                      </h3>
                      {activeRunningOrderId && (
                        <span className="text-[10px] font-bold text-rose-600 flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-600 animate-pulse" />
                          <span>Editing Running Order #{activeRunningOrderId.slice(-4)}</span>
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowOpenFoodModal(true)}
                      className="text-[10px] font-black text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2.5 py-1 rounded-xl flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                      title="Add custom or off-menu dish"
                    >
                      <Plus size={11} className="text-indigo-600" />
                      <span>{isHindi ? '+ कस्टम डिश' : '+ Open Food'}</span>
                    </button>
                    {cart.length > 0 && (
                      <button
                        type="button"
                        onClick={clearCart}
                        className="text-[11px] font-bold text-rose-600 hover:text-rose-800 cursor-pointer px-1 py-0.5"
                      >
                        {isHindi ? 'खाली करें' : 'Clear'}
                      </button>
                    )}
                  </div>
                </div>

                {/* ACTIVE RUNNING ORDER RESUME INDICATOR */}
                {activeRunningOrderId && (
                  <div className="p-2.5 bg-orange-50 border border-orange-300 rounded-2xl flex items-center justify-between text-xs animate-in fade-in">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
                      <span className="font-black text-orange-950">
                        {isHindi ? 'सक्रिय ऑर्डर संपादन:' : 'Editing Running Order:'} <strong className="underline">[{customTableOrRoom || selectedTable}]</strong>
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={clearCart}
                      className="text-[10px] font-bold text-orange-700 hover:text-orange-950 underline cursor-pointer"
                    >
                      {isHindi ? 'नया ऑर्डर लें' : 'Cancel / New'}
                    </button>
                  </div>
                )}

                {/* 3 Order Modes: [🪑 Dine-In] [🏨 Room Service] [⚡ Quick Counter] */}
                <div className="space-y-2">
                  <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-2xl text-xs font-black">
                    {[
                      { key: 'Room Service', label: isHindi ? '🏨 रूम सर्विस' : '🏨 Room' },
                      { key: 'Dine-In', label: isHindi ? '🪑 डाइन-इन' : '🪑 Tables' },
                      { key: 'Quick Counter', label: isHindi ? '⚡ काउंटर' : '⚡ Counter' }
                    ].map(t => (
                      <button
                        key={t.key}
                        type="button"
                        onClick={() => {
                          const wasRoomService = orderType === 'Room Service';
                          setOrderType(t.key);
                          if (t.key === 'Dine-In') {
                            setCustomTableOrRoom(selectedTable);
                            if (wasRoomService) {
                              setSelectedStayId('');
                              setGuestName('');
                              setGuestPhone('');
                            }
                            if (paymentMethod === 'Room Folio') setPaymentMethod('Cash');
                          } else if (t.key === 'Room Service') {
                            if (selectedStayId) handleSelectRoom(selectedStayId);
                          } else {
                            setSelectedStayId('');
                            setCustomTableOrRoom('');
                            if (wasRoomService) {
                              setGuestName('');
                              setGuestPhone('');
                            }
                            if (paymentMethod === 'Room Folio') setPaymentMethod('Cash');
                          }
                        }}
                        className={`py-1.5 rounded-xl transition-all cursor-pointer ${
                          orderType === t.key 
                            ? 'bg-white text-slate-900 shadow-xs' 
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  {/* Mode-Specific Destination Controls */}
                  {orderType === 'Dine-In' && (
                    <div className="space-y-1.5">
                      <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider">
                        {isHindi ? 'डाइन-इन टेबल चुनें:' : 'Select Dine-In Table:'}
                      </label>
                      <div className="grid grid-cols-4 gap-1">
                        {STANDARD_TABLES.slice(0, 8).map(tbl => {
                          const isOccupied = !!runningOrdersByTarget[tbl.toLowerCase()];
                          const isSelected = selectedTable === tbl;
                          return (
                            <button
                              key={tbl}
                              type="button"
                              onClick={() => handleSelectTable(tbl)}
                              className={`py-1.5 px-1 rounded-xl text-[11px] font-black transition-all cursor-pointer border ${
                                isSelected
                                  ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                                  : isOccupied
                                    ? 'bg-rose-50 text-rose-700 border-rose-300 font-extrabold'
                                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {tbl.replace('Table ', 'T-')}
                              {isOccupied && <span className="ml-0.5 text-[8px] text-rose-500">●</span>}
                            </button>
                          );
                        })}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 pt-1">
                        <input
                          type="text"
                          value={guestName}
                          onChange={(e) => setGuestName(e.target.value)}
                          placeholder={isHindi ? 'ग्राहक का नाम (Optional)' : 'Customer Name (Optional)'}
                          className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-hidden focus:border-slate-400"
                        />
                        <input
                          type="text"
                          value={guestPhone}
                          onChange={(e) => handleCustomerPhoneChange(e.target.value)}
                          placeholder={isHindi ? 'मोबाइल (Optional)' : 'Mobile (Optional)'}
                          className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-hidden focus:border-slate-400 font-mono"
                        />
                      </div>
                    </div>
                  )}

                  {orderType === 'Room Service' && (
                    <div className="space-y-1.5">
                      <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider">
                        {isHindi ? 'इन-हाउस कमरा चुनें (In-House Room):' : 'Select In-House Room:'}
                      </label>
                      <select
                        value={selectedStayId}
                        onChange={(e) => handleSelectRoom(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-hidden cursor-pointer"
                      >
                        <option value="">{isHindi ? '-- कमरा चुनें --' : '-- Select Room --'}</option>
                        {activeStays.map(s => (
                          <option key={s._id} value={s._id}>
                            Room {s.room?.roomNumber} • {s.guest?.fullName || 'Guest'}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {orderType === 'Quick Counter' && (
                    <div className="space-y-1.5">
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={guestName}
                          onChange={(e) => setGuestName(e.target.value)}
                          placeholder={isHindi ? 'ग्राहक का नाम (Optional)' : 'Customer Name'}
                          className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-hidden focus:border-slate-400"
                        />
                        <input
                          type="text"
                          value={guestPhone}
                          onChange={(e) => handleCustomerPhoneChange(e.target.value)}
                          placeholder={isHindi ? 'मोबाइल (Optional)' : 'Mobile (Optional)'}
                          className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-hidden focus:border-slate-400 font-mono"
                        />
                      </div>
                      {!guestName.trim() && recentCounterCustomers.length > 0 && (
                        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                          <span className="text-[9px] font-black text-slate-400 uppercase shrink-0">Recent:</span>
                          {recentCounterCustomers.map((rc) => (
                            <button
                              key={rc.name}
                              type="button"
                              onClick={() => {
                                setGuestName(rc.name);
                                if (rc.phone) setGuestPhone(rc.phone);
                              }}
                              className="px-2 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md text-[10px] font-bold shrink-0 cursor-pointer"
                            >
                              {rc.name}
                            </button>
                          ))}
                        </div>
                      )}
                      <input
                        type="text"
                        value={customTableOrRoom}
                        onChange={(e) => setCustomTableOrRoom(e.target.value)}
                        placeholder={isHindi ? 'टोकन / टेकअवे टैग (e.g. T-10, Takeaway)' : 'Token / Tag (e.g. T-10, Takeaway)'}
                        className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-hidden focus:border-slate-400"
                      />
                    </div>
                  )}
                </div>

                {/* Cart Items List */}
                <div className="border border-slate-100 rounded-2xl p-2.5 bg-slate-50/50 min-h-[140px] max-h-[220px] overflow-y-auto space-y-1.5">
                  {cart.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400 font-bold space-y-1">
                      <p>{isHindi ? 'कार्ट खाली है — बायीं ओर से डिश चुनें' : 'Cart is empty — tap dishes or type code + Enter'}</p>
                      <p className="text-[10px] text-slate-400 font-mono">Press [F2] or [/] to search</p>
                    </div>
                  ) : (
                    cart.map(item => (
                      <div key={item._id} className="p-2 bg-white rounded-xl border border-slate-200 text-xs space-y-1 shadow-2xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1">
                              {item.itemCode && <span className="text-[10px] font-mono text-slate-400">#{item.itemCode}</span>}
                              <span className="font-bold text-slate-900 truncate">{item.name}</span>
                            </div>
                            <span className="text-[11px] text-slate-400 font-mono">₹{item.price} each</span>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => updateQuantity(item._id, -1)}
                              className="w-5 h-5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center font-black cursor-pointer"
                            >
                              -
                            </button>
                            <div className="relative">
                              <button
                                type="button"
                                onClick={() => setQuickQtyItemId(quickQtyItemId === item._id ? null : item._id)}
                                className="w-6 text-center font-black font-mono hover:bg-slate-100 rounded cursor-pointer transition-colors"
                                title="Click to pick quantity (e.g. 5, 10)"
                              >
                                {item.quantity}
                              </button>
                              {quickQtyItemId === item._id && (
                                <div className="absolute top-full left-1/2 -translate-x-1/2 mt-1 z-30 bg-slate-900 text-white p-1 rounded-xl shadow-xl flex items-center gap-1 text-[10px] font-black animate-in fade-in">
                                  {[1, 2, 3, 5, 10].map(q => (
                                    <button
                                      key={q}
                                      type="button"
                                      onClick={() => setExplicitQuantity(item._id, q)}
                                      className="px-1.5 py-0.5 rounded hover:bg-slate-700 text-amber-400 cursor-pointer"
                                    >
                                      {q}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => updateQuantity(item._id, 1)}
                              className="w-5 h-5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center font-black cursor-pointer"
                            >
                              +
                            </button>
                          </div>

                          <div className="w-14 text-right font-black font-mono shrink-0">
                            ₹{item.price * item.quantity}
                          </div>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setEditingNoteItemId(editingNoteItemId === item._id ? null : item._id)}
                              className={`p-1 rounded-md transition-colors cursor-pointer ${
                                item.notes ? 'text-amber-600 bg-amber-50' : 'text-slate-300 hover:text-slate-600'
                              }`}
                              title="Cooking instruction / निर्देश"
                            >
                              <MessageSquare size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeFromCart(item._id)}
                              className="text-slate-300 hover:text-rose-600 p-1 cursor-pointer"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>

                        {/* Cooking Note Input with 1-click Quick Tags */}
                        {editingNoteItemId === item._id && (
                          <div className="pt-1.5 border-t border-slate-100 space-y-1.5 animate-in fade-in">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={item.notes || ''}
                                onChange={(e) => updateItemNotes(item._id, e.target.value)}
                                placeholder={isHindi ? "निर्देश: कम तीखा, बिना प्याज, आदि..." : "Instruction: e.g. Less spicy, no onion..."}
                                className="flex-1 px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-[11px] outline-hidden font-medium"
                                autoFocus
                              />
                              <button
                                type="button"
                                onClick={() => setEditingNoteItemId(null)}
                                className="text-[10px] font-bold text-slate-600 hover:text-slate-900 px-2 py-1 bg-slate-100 rounded-lg cursor-pointer"
                              >
                                ✓
                              </button>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {QUICK_INSTRUCTIONS.map(q => (
                                <button
                                  key={q}
                                  type="button"
                                  onClick={() => updateItemNotes(item._id, item.notes ? `${item.notes}, ${q}` : q)}
                                  className="text-[9px] font-bold px-1.5 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md cursor-pointer"
                                >
                                  + {q}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                        {editingNoteItemId !== item._id && item.notes && (
                          <div 
                            onClick={() => setEditingNoteItemId(item._id)}
                            className="text-[10px] text-amber-700 font-medium italic cursor-pointer truncate hover:underline flex items-center gap-1 pt-0.5"
                          >
                            <span>👉</span>
                            <span>{item.notes}</span>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>

                {/* 🏢 CORPORATE B2B GST BILLING TOGGLE */}
                <div className="border border-slate-200 rounded-2xl p-2.5 bg-slate-50 space-y-2">
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <Building2 size={14} className="text-indigo-600" />
                      <span>{isHindi ? 'कंपनी / कॉर्पोरेट जीएसटी बिल (B2B)' : 'Corporate / Company GST Bill (B2B)'}</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={isB2B}
                      onChange={(e) => setIsB2B(e.target.checked)}
                      className="h-4 w-4 text-indigo-600 rounded cursor-pointer"
                    />
                  </label>

                  {isB2B && (
                    <div className="space-y-2 pt-1 border-t border-slate-200 text-xs animate-in fade-in">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-0.5">
                          {isHindi ? 'कंपनी का नाम (Company Name) *' : 'Company Name *'}
                        </label>
                        <input
                          type="text"
                          value={companyName}
                          onChange={(e) => setCompanyName(e.target.value)}
                          placeholder="e.g. Tata Consultancy Services Ltd"
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900 outline-hidden"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-0.5">
                            GSTIN
                          </label>
                          <input
                            type="text"
                            maxLength={15}
                            value={gstin}
                            onChange={(e) => setGstin(e.target.value.toUpperCase())}
                            placeholder="08AAAAA0000A1Z5"
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono font-bold text-slate-900 uppercase outline-hidden"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-0.5">
                            SAC Code
                          </label>
                          <input
                            type="text"
                            disabled
                            value="996331 (Restaurant)"
                            className="w-full px-2.5 py-1.5 bg-slate-100 border border-slate-200 rounded-lg text-[11px] font-mono font-bold text-slate-600 outline-hidden"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-0.5">
                          {isHindi ? 'कंपनी का पता' : 'Billing Address'}
                        </label>
                        <input
                          type="text"
                          value={billingAddress}
                          onChange={(e) => setBillingAddress(e.target.value)}
                          placeholder="Street, City, State"
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-900 outline-hidden"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Price Breakdown */}
                <div className="space-y-1.5 text-xs pt-1 border-t border-slate-100">
                  <div className="flex justify-between text-slate-600">
                    <span>{isHindi ? 'सबटोटल (Subtotal):' : 'Subtotal:'}</span>
                    <span className="font-mono font-bold">₹{cartSubtotal}</span>
                  </div>

                  {/* Fast Discount Box (1-Tap Toggleable Pills + Custom ₹/% Input) */}
                  <div className="bg-slate-50/90 border border-slate-200/80 rounded-2xl p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-bold text-slate-700">
                          {isHindi ? 'डिस्काउंट' : 'Discount'}
                        </span>
                        {discount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-mono text-[10px] font-black">
                            -₹{discount}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[10px] font-black shadow-2xs">
                          <button
                            type="button"
                            onClick={() => { setDiscountType('flat'); playPosSound('beep', soundEnabled); }}
                            className={`px-2 py-0.5 rounded-md cursor-pointer transition-all ${discountType === 'flat' ? 'bg-slate-900 text-white' : 'text-slate-500 hover:text-slate-800'}`}
                          >
                            ₹
                          </button>
                          <button
                            type="button"
                            onClick={() => { setDiscountType('percent'); playPosSound('beep', soundEnabled); }}
                            className={`px-2 py-0.5 rounded-md cursor-pointer transition-all ${discountType === 'percent' ? 'bg-slate-900 text-white' : 'text-slate-500 hover:text-slate-800'}`}
                          >
                            %
                          </button>
                        </div>
                        <input
                          type="number"
                          min="0"
                          max={discountType === 'percent' ? 100 : cartSubtotal}
                          value={discountAmount}
                          onChange={(e) => setDiscountAmount(e.target.value)}
                          placeholder="0"
                          className="w-16 px-2 py-1 bg-white border border-slate-200 focus:border-orange-400 rounded-lg text-right font-mono text-xs font-black text-slate-900 outline-hidden"
                        />
                        {discountAmount && (
                          <button
                            type="button"
                            onClick={() => { setDiscountAmount(''); playPosSound('beep', soundEnabled); }}
                            className="w-6 h-6 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 flex items-center justify-center cursor-pointer active:scale-95 transition-all"
                            title="Clear Discount"
                          >
                            <X size={12} />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 1-Tap Quick Discount Pills (tap again to remove) */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        { label: '5%', type: 'percent', val: '5' },
                        { label: '10%', type: 'percent', val: '10' },
                        { label: '15%', type: 'percent', val: '15' },
                        { label: '₹20', type: 'flat', val: '20' },
                        { label: '₹50', type: 'flat', val: '50' },
                        { label: '₹100', type: 'flat', val: '100' }
                      ].map((p) => {
                        const active = discountType === p.type && String(discountAmount) === p.val;
                        return (
                          <button
                            key={p.label}
                            type="button"
                            onClick={() => {
                              if (active) {
                                setDiscountAmount('');
                              } else {
                                setDiscountType(p.type);
                                setDiscountAmount(p.val);
                              }
                              playPosSound('beep', soundEnabled);
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer border transition-all active:scale-95 ${
                              active
                                ? 'bg-orange-500 text-white border-orange-600 shadow-xs'
                                : 'bg-white hover:bg-orange-50 text-slate-700 hover:text-orange-700 border-slate-200'
                            }`}
                          >
                            {p.label}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => {
                          const rem = cartSubtotal % 10;
                          if (rem > 0) {
                            setDiscountType('flat');
                            setDiscountAmount(String(rem));
                            playPosSound('beep', soundEnabled);
                          }
                        }}
                        disabled={cartSubtotal % 10 === 0}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
                        title="Round off subtotal to nearest ₹10"
                      >
                        Round
                      </button>
                    </div>
                  </div>

                  {/* 1-Tap GST Rate Pills (Persisted per hotel) */}
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="text-[11px] font-bold text-slate-600">{isHindi ? 'जीएसटी (GST):' : 'GST Rate:'}</span>
                    <div className="inline-flex items-center gap-1">
                      {[
                        { val: 0, label: '0%' },
                        { val: 5, label: '5%' },
                        { val: 12, label: '12%' },
                        { val: 18, label: '18%' }
                      ].map((g) => (
                        <button
                          key={g.val}
                          type="button"
                          onClick={() => { handleChangeTaxPercent(g.val); playPosSound('beep', soundEnabled); }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer border transition-all active:scale-95 ${
                            taxPercent === g.val
                              ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                              : 'bg-slate-100 hover:bg-slate-200 text-slate-600 border-slate-200'
                          }`}
                        >
                          {g.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {taxAmount > 0 && (
                    <div className="flex justify-between text-[11px] text-slate-500 pl-2">
                      <span>CGST ({(taxPercent/2).toFixed(1)}%) + SGST ({(taxPercent/2).toFixed(1)}%):</span>
                      <span className="font-mono">+₹{taxAmount}</span>
                    </div>
                  )}

                  {/* Grand Total */}
                  <div className="flex justify-between items-center text-sm font-black text-slate-900 border-t border-slate-200 pt-2">
                    <span>{isHindi ? 'कुल देय राशि (Net Payable):' : 'Net Payable:'}</span>
                    <span className="text-lg font-mono text-emerald-700 font-black">₹{grandTotal}</span>
                  </div>
                </div>

                {/* Payment Method Selector */}
                <div className="space-y-2 pt-1">
                  <div>
                    <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">
                      {isHindi ? 'भुगतान माध्यम (Settlement Mode):' : 'Settlement Mode:'}
                    </label>
                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-1 bg-slate-100 p-1 rounded-2xl text-[11px] font-black">
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('Cash')}
                        className={`py-1.5 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1 ${
                          paymentMethod === 'Cash' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Wallet size={12} />
                        <span>Cash</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('UPI')}
                        className={`py-1.5 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1 ${
                          paymentMethod === 'UPI' ? 'bg-purple-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Smartphone size={12} />
                        <span>UPI</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('Card')}
                        className={`py-1.5 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1 ${
                          paymentMethod === 'Card' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <CreditCard size={12} />
                        <span>Card</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentMethod('Split');
                          if (!splitCash && !splitUpi && !splitCard && grandTotal > 0) {
                            const half = Math.floor(grandTotal / 2);
                            setSplitCash(String(half));
                            setSplitUpi(String(grandTotal - half));
                            setSplitCard('');
                          }
                        }}
                        className={`py-1.5 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1 ${
                          paymentMethod === 'Split' ? 'bg-orange-500 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                        }`}
                        title="Mixed / Split Payment (Cash + UPI + Card)"
                      >
                        <Layers size={12} />
                        <span>Split</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('Room Folio')}
                        disabled={orderType !== 'Room Service'}
                        className={`py-1.5 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1 ${
                          paymentMethod === 'Room Folio' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                        } disabled:opacity-30 disabled:cursor-not-allowed`}
                        title={orderType !== 'Room Service' ? 'Only for Room Service orders' : ''}
                      >
                        <Building size={12} />
                        <span>Folio</span>
                      </button>
                    </div>
                    {paymentMethod === 'Split' && grandTotal > 0 && (() => {
                      const cVal = Math.max(0, Number(splitCash) || 0);
                      const uVal = Math.max(0, Number(splitUpi) || 0);
                      const crVal = Math.max(0, Number(splitCard) || 0);
                      const splitSum = Math.round((cVal + uVal + crVal) * 100) / 100;
                      const diff = Math.round((grandTotal - splitSum) * 100) / 100;
                      return (
                        <div className="mt-2 p-2.5 bg-orange-50/70 border border-orange-200 rounded-2xl space-y-2">
                          <div className="flex items-center justify-between text-[10px] font-black">
                            <span className="text-orange-900 uppercase tracking-wider">⚡ Mixed Payment Split</span>
                            {Math.abs(diff) <= 1 ? (
                              <span className="text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-md">✓ Matched ₹{grandTotal}</span>
                            ) : (
                              <span className="text-rose-700 bg-rose-100 px-2 py-0.5 rounded-md">
                                {diff > 0 ? `Remaining: ₹${diff}` : `Extra: ₹${Math.abs(diff)}`}
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            <div>
                              <label className="block text-[9px] font-black text-emerald-700 uppercase mb-0.5">Cash (₹)</label>
                              <input
                                type="number"
                                min="0"
                                value={splitCash}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setSplitCash(v);
                                  const rem = Math.max(0, grandTotal - (Number(v) || 0) - (Number(splitCard) || 0));
                                  setSplitUpi(rem > 0 ? String(rem) : '');
                                }}
                                placeholder="0"
                                className="w-full px-2 py-1 bg-white border border-slate-200 focus:border-emerald-500 rounded-lg font-mono text-xs font-black text-slate-900 outline-hidden"
                              />
                            </div>
                            <div>
                              <label className="block text-[9px] font-black text-purple-700 uppercase mb-0.5">UPI (₹)</label>
                              <input
                                type="number"
                                min="0"
                                value={splitUpi}
                                onChange={(e) => setSplitUpi(e.target.value)}
                                placeholder="0"
                                className="w-full px-2 py-1 bg-white border border-slate-200 focus:border-purple-500 rounded-lg font-mono text-xs font-black text-slate-900 outline-hidden"
                              />
                            </div>
                            <div>
                              <label className="block text-[9px] font-black text-blue-700 uppercase mb-0.5">Card (₹)</label>
                              <input
                                type="number"
                                min="0"
                                value={splitCard}
                                onChange={(e) => setSplitCard(e.target.value)}
                                placeholder="0"
                                className="w-full px-2 py-1 bg-white border border-slate-200 focus:border-blue-500 rounded-lg font-mono text-xs font-black text-slate-900 outline-hidden"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                    {paymentMethod === 'Cash' && grandTotal > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 text-xs">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-bold text-slate-500">Cash Given:</span>
                          <input
                            type="number"
                            min="0"
                            placeholder={`₹${grandTotal}`}
                            value={cashTendered}
                            onChange={(e) => setCashTendered(e.target.value)}
                            className="w-20 px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-900 focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                        {Number(cashTendered) >= grandTotal && (
                          <span className="text-[11px] font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-lg">
                            Change: ₹{(Number(cashTendered) - grandTotal).toLocaleString('en-IN')}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* 🌟 ACTION BUTTONS: DUAL FLOW (RUNNING ORDER vs FRESH ORDER) */}
                  {activeRunningOrderId ? (
                    <div className="space-y-1.5 pt-1">
                      <div className="grid grid-cols-2 gap-2">
                        {/* 1. Print Guest Bill */}
                        <button
                          type="button"
                          onClick={() => {
                            const runOrder = openRunningOrders.find(o => o._id === activeRunningOrderId);
                            if (runOrder) handleDirectPrintBill(runOrder);
                            else handlePrintCurrentCartBill();
                          }}
                          className="py-3 px-3 bg-white hover:bg-slate-50 text-slate-900 border-2 border-slate-300 font-black rounded-2xl text-xs uppercase tracking-wider transition-all shadow-xs active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
                          title="Print customer receipt without closing (Ctrl+P)"
                        >
                          <Printer size={15} className="text-orange-500" />
                          <span>{isHindi ? '🖨️ ग्राहक को बिल दें' : '🖨️ Print Bill'}</span>
                        </button>

                        {/* 2. Settle Bill & Collect Payment (Always syncs cart edits, discount, GST, payment mode & B2B!) */}
                        <button
                          type="button"
                          onClick={() => handleProcessOrder()}
                          disabled={isSubmittingOrder}
                          className="py-3 px-3 bg-slate-900 hover:bg-black text-white font-black rounded-2xl text-xs uppercase tracking-wider transition-all shadow-md active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
                          title="Settle bill & collect payment (Ctrl+Enter)"
                        >
                          <Sparkles size={15} className="text-amber-400" />
                          <span>{isHindi ? `⚡ पेमेंट लें • ₹${grandTotal}` : `⚡ Settle • ₹${grandTotal}`}</span>
                        </button>
                      </div>

                      {/* 3. Send Supplementary KOT (if dishes were added) */}
                      <button
                        type="button"
                        onClick={handleSendKitchenKot}
                        disabled={isSubmittingOrder || cart.length === 0}
                        className="w-full py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black rounded-xl text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs active:scale-95"
                        title="Send new dishes to kitchen KOT (Ctrl+K)"
                      >
                        <ChefHat size={14} />
                        <span>{isHindi ? '🍳 नई डिश का KOT किचन भेजें' : '🍳 Send Extra KOT to Kitchen'}</span>
                      </button>
                    </div>
                  ) : (
                    /* 🌟 ACTION BUTTONS FOR NEW ORDER */
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      {/* 1. SEND KOT TO KITCHEN BUTTON */}
                      <button
                        type="button"
                        onClick={handleSendKitchenKot}
                        disabled={isSubmittingOrder || cart.length === 0}
                        className="py-3 px-3 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black rounded-2xl text-xs uppercase tracking-wider transition-all shadow-md active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        title="Send KOT ticket to kitchen chef (Ctrl+K)"
                      >
                        <ChefHat size={16} />
                        <span>{isHindi ? '🍳 किचन KOT (चालू)' : '🍳 Send KOT'}</span>
                      </button>

                      {/* 2. DIRECT SETTLE & PRINT THERMAL BILL BUTTON */}
                      <button
                        type="button"
                        onClick={() => handleProcessOrder()}
                        disabled={isSubmittingOrder || cart.length === 0 || (orderType === 'Room Service' && paymentMethod === 'Room Folio' && !selectedStayId)}
                        className="py-3 px-3 bg-slate-900 hover:bg-black text-white font-black rounded-2xl text-xs uppercase tracking-wider transition-all shadow-md active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        title="Settle bill & print receipt directly (Ctrl+Enter)"
                      >
                        {isSubmittingOrder ? (
                          <>
                            <RefreshCw size={14} className="animate-spin text-orange-400" />
                            <span>{isHindi ? 'प्रोसेसिंग...' : 'Billing...'}</span>
                          </>
                        ) : (
                          <>
                            <Sparkles size={15} className="text-orange-400" />
                            <span>{isHindi ? `⚡ सीधा बिल • ₹${grandTotal}` : `⚡ Direct Bill • ₹${grandTotal}`}</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-slate-400 font-bold px-1">
                    <span className="leading-relaxed">⌨️ <kbd className="font-mono bg-slate-100 px-1 py-0.5 rounded border border-slate-200 text-slate-600">Ctrl+K</kbd> KOT · <kbd className="font-mono bg-slate-100 px-1 py-0.5 rounded border border-slate-200 text-slate-600">Ctrl+P</kbd> Bill · <kbd className="font-mono bg-slate-100 px-1 py-0.5 rounded border border-slate-200 text-slate-600">Ctrl+Enter</kbd> Settle</span>
                    <span className="shrink-0 font-mono text-slate-500">{cart.reduce((s, i) => s + i.quantity, 0)} items</span>
                  </div>
                </div>
              </div>
            </div>

            {/* 📱 MOBILE / TABLET FLOATING QUICK JUMP-TO-CART BAR */}
            {cart.length > 0 && (
              <div className="lg:hidden fixed bottom-20 inset-x-3 z-30 pointer-events-none">
                <button
                  type="button"
                  onClick={() => document.getElementById('pos-order-cart')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  className="w-full pointer-events-auto bg-slate-900 hover:bg-black text-white px-4 py-3 rounded-2xl shadow-xl border border-slate-700 flex items-center justify-between gap-3 active:scale-[0.98] transition-all cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-orange-500 text-white flex items-center justify-center shrink-0">
                      <ShoppingBag size={15} />
                    </div>
                    <div className="text-left min-w-0">
                      <p className="text-xs font-black leading-tight">
                        {cart.reduce((s, i) => s + i.quantity, 0)} {isHindi ? 'आइटम कार्ट में' : 'Items in Cart'} · ₹{grandTotal}
                      </p>
                      <p className="text-[10px] text-slate-300 font-semibold truncate">
                        {orderType} • {effectiveTarget}
                      </p>
                    </div>
                  </div>
                  <span className="px-3 py-1.5 rounded-xl bg-orange-500 text-white text-[11px] font-black uppercase tracking-wider shrink-0">
                    {isHindi ? 'बिल देखें ↓' : 'View Bill ↓'}
                  </span>
                </button>
              </div>
            )}
          </div>
        )}

          {/* TAB 2: TABLES & FLOOR VIEW (Petpooja Visual Dine-In & Running Orders Grid) */}
          {activeTab === 'tables' && (
            <div className="space-y-4">
              <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200 shadow-2xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-base font-black text-slate-900">
                      {isHindi ? 'डाइन-इन टेबल एवं सक्रिय ऑर्डर्स (Floor Map)' : 'Dine-In Tables & Running Floor Map'}
                    </h3>
                    <p className="text-xs text-slate-500 font-semibold mt-0.5">
                      {isHindi ? 'लाल टेबल पर सक्रिय ऑर्डर चालू है। क्लिक करके आइटम जोड़ें या बिल सेटल करें।' : 'Red tables have open running KOTs. Click any table to add items or settle bill.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-xl border border-emerald-200">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      <span>Vacant</span>
                    </span>
                    <span className="flex items-center gap-1 text-xs font-bold text-rose-700 bg-rose-50 px-2.5 py-1 rounded-xl border border-rose-200">
                      <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                      <span>Running KOT</span>
                    </span>
                  </div>
                </div>

                {/* Table Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
                  {STANDARD_TABLES.map(tbl => {
                    const running = runningOrdersByTarget[tbl.toLowerCase()];
                    return (
                      <div
                        key={tbl}
                        onClick={() => {
                          if (running) {
                            handleResumeRunningOrder(running);
                          } else {
                            setSelectedTable(tbl);
                            setCustomTableOrRoom(tbl);
                            setOrderType('Dine-In');
                            setActiveTab('pos');
                          }
                        }}
                        className={`p-4 rounded-3xl border text-center transition-all cursor-pointer relative ${
                          running
                            ? 'bg-rose-50/70 border-rose-300 shadow-xs hover:border-rose-400 active:scale-98'
                            : 'bg-white hover:bg-slate-50 border-slate-200 shadow-2xs hover:shadow-xs active:scale-98'
                        }`}
                      >
                        <div className="flex justify-between items-center mb-1">
                          <span className={`w-2 h-2 rounded-full ${running ? 'bg-rose-500 animate-pulse' : 'bg-emerald-500'}`} />
                          {running && (
                            <span className="text-[9px] font-mono font-bold text-rose-600 bg-rose-100 px-1 py-0.2 rounded">
                              {running.items?.length || 0} items
                            </span>
                          )}
                        </div>
                        <h4 className="text-base font-black text-slate-900 mt-1">{tbl}</h4>
                        {running ? (
                          <div className="mt-2 pt-2 border-t border-rose-200 space-y-0.5">
                            <p className="text-xs font-mono font-black text-rose-700">₹{running.totalAmount}</p>
                            <p className="text-[10px] text-slate-500 font-semibold truncate">{running.guestName}</p>
                            <span className="inline-block mt-1 text-[10px] font-bold text-rose-700 underline">
                              {isHindi ? 'ऑर्डर खोलें' : 'Open Order'}
                            </span>
                          </div>
                        ) : (
                          <p className="text-[11px] font-bold text-slate-400 mt-2">
                            {isHindi ? 'खाली (Tap to order)' : 'Vacant'}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* In-House Rooms with Open Food Orders */}
              <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-2xs space-y-3">
                <h3 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                  {isHindi ? '🏨 सक्रिय रूम सर्विस ऑर्डर्स (In-House Rooms)' : '🏨 Active Room Service Orders'}
                </h3>
                {activeStays.length === 0 ? (
                  <p className="text-xs text-slate-400 font-bold py-4 text-center">
                    {isHindi ? 'कोई कमरा चेक-इन नहीं है' : 'No in-house guests currently checked in'}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                    {activeStays.map(s => {
                      const rKey = `room ${s.room?.roomNumber || ''}`.trim().toLowerCase();
                      const running = runningOrdersByTarget[rKey];
                      return (
                        <div
                          key={s._id}
                          onClick={() => {
                            if (running) {
                              handleResumeRunningOrder(running);
                            } else {
                              handleSelectRoom(s._id);
                              setOrderType('Room Service');
                              setActiveTab('pos');
                            }
                          }}
                          className={`p-3.5 rounded-2xl border text-left cursor-pointer transition-all ${
                            running
                              ? 'bg-rose-50 border-rose-300'
                              : 'bg-slate-50 hover:bg-slate-100 border-slate-200'
                          }`}
                        >
                          <div className="flex justify-between items-center">
                            <span className="text-xs font-black text-slate-900">Room {s.room?.roomNumber}</span>
                            {running ? (
                              <span className="text-[10px] font-mono font-bold text-rose-700 bg-rose-100 px-1.5 py-0.5 rounded-full">
                                ₹{running.totalAmount}
                              </span>
                            ) : (
                              <span className="text-[10px] text-emerald-600 font-bold">Free</span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 font-semibold truncate mt-1">
                            {s.guest?.fullName || 'Guest'}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: ORDER HISTORY */}
          {activeTab === 'history' && (
            <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-2xs space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-sm font-black text-slate-900">
                  {isHindi ? 'हाल के रेस्टोरेंट एवं रूम सर्विस ऑर्डर्स' : 'Recent Restaurant & Room Service Orders'}
                </h3>
                <button
                  onClick={() => fetchOrders(activeHostelId)}
                  className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw size={13} />
                  <span>{isHindi ? 'रीफ्रेश' : 'Refresh'}</span>
                </button>
              </div>

              {loadingOrders ? (
                <div className="py-12 text-center text-xs text-slate-400 font-bold">
                  {isHindi ? 'ऑर्डर लोड हो रहे हैं...' : 'Loading orders...'}
                </div>
              ) : orders.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400 font-bold">
                  {isHindi ? 'अभी कोई ऑर्डर दर्ज नहीं है' : 'No restaurant orders recorded yet'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-400 uppercase font-bold text-[10px]">
                        <th className="py-2.5 px-3">Order #</th>
                        <th className="py-2.5 px-3">Type / Target</th>
                        <th className="py-2.5 px-3">Guest / Company</th>
                        <th className="py-2.5 px-3">Items Summary</th>
                        <th className="py-2.5 px-3 text-right">Amount</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3 text-right">Print Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium">
                      {orders.map(o => (
                        <tr key={o._id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-900">{o.orderNumber}</td>
                          <td className="py-2.5 px-3">
                            <span className="font-bold text-slate-800">{o.tableOrRoom || o.orderType}</span>
                            <span className="text-[10px] text-slate-400 block">{o.orderType}</span>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="font-bold block">{o.companyName || o.guestName}</span>
                            {o.gstin && <span className="text-[10px] font-mono text-indigo-600 font-bold block">{o.gstin}</span>}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 max-w-xs truncate">
                            {(o.items || []).map(i => `${i.name} x${i.quantity}`).join(', ')}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900">
                            ₹{o.totalAmount}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              o.paymentStatus === 'Cancelled'
                                ? 'bg-red-100 text-red-700'
                                : o.paymentStatus === 'Charged to Room'
                                  ? 'bg-indigo-100 text-indigo-700'
                                  : o.paymentStatus === 'Pending'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-emerald-100 text-emerald-700'
                            }`}>
                              {o.paymentStatus} ({
                                o.paymentMethod === 'Split' && Array.isArray(o.paymentBreakdown) && o.paymentBreakdown.length > 0
                                  ? o.paymentBreakdown.map(b => `${b.method} ₹${b.amount}`).join(' + ')
                                  : o.paymentMethod
                              })
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="inline-flex items-center justify-end gap-1 whitespace-nowrap">
                            {o.paymentStatus === 'Pending' && (
                              <button
                                onClick={() => handleResumeRunningOrder(o)}
                                className="px-2 py-1 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-md font-bold text-[11px] cursor-pointer inline-flex items-center gap-1"
                                title="Settle Order"
                              >
                                <span>⚡ Settle</span>
                              </button>
                            )}
                            <button
                              onClick={() => printRestaurantReceipt(o, currentHostelDoc, '80mm')}
                              className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md font-bold text-[11px] cursor-pointer inline-flex items-center gap-1"
                              title="Print 80mm POS Slip"
                            >
                              <Receipt size={12} />
                              <span>80mm</span>
                            </button>
                            <button
                              onClick={() => printRestaurantReceipt(o, currentHostelDoc, '58mm')}
                              className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md font-bold text-[11px] cursor-pointer inline-flex items-center gap-1"
                              title="Print 58mm Mini Roll"
                            >
                              <Receipt size={12} />
                              <span>58mm</span>
                            </button>
                            <button
                              onClick={() => printKitchenKOT(o, currentHostelDoc, '80mm')}
                              className="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 rounded-md font-bold text-[11px] cursor-pointer inline-flex items-center gap-1"
                              title="Print Kitchen KOT"
                            >
                              <ChefHat size={12} />
                              <span>KOT</span>
                            </button>
                            <button
                              onClick={() => printRestaurantGstInvoice(o, currentHostelDoc)}
                              className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-md font-bold text-[11px] cursor-pointer inline-flex items-center gap-1"
                              title="Print GST Tax Invoice"
                            >
                              <FileText size={12} />
                              <span>GST</span>
                            </button>
                            <a
                              href={getRestaurantWhatsAppShareUrl(o, currentHostelDoc)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2 py-1 bg-teal-50 hover:bg-teal-100 text-teal-700 border border-teal-200 rounded-md font-bold text-[11px] cursor-pointer inline-flex items-center gap-1"
                              title="Share on WhatsApp"
                            >
                              <Share2 size={12} />
                              <span>WA</span>
                            </a>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: MENU & RATES MANAGEMENT */}
          {activeTab === 'menu' && (
            <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-2xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-black text-slate-900">
                    {isHindi ? 'रेस्टोरेंट मेनू सूची, कोड एवं मूल्य (Menu & Dish Codes)' : 'Restaurant Menu, Dish Codes & Pricing'}
                  </h3>
                  <p className="text-xs text-slate-500 font-semibold mt-0.5">
                    {isHindi ? 'हर डिश का शार्ट कोड (#101), मूल्य, वेज/नॉन-वेज व उपलब्धता सेट करें' : 'Set item search codes (#101), prices, category and availability'}
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const XLSX = await import('xlsx');
                        const sampleRows = [
                          { name: 'Masala Tea', price: 30, category: 'Tea & Beverages', itemCode: '101', isVeg: true, isAvailable: true },
                          { name: 'Paneer Butter Masala', price: 240, category: 'Main Course', itemCode: '102', isVeg: true, isAvailable: true },
                          { name: 'Chicken Biryani', price: 280, category: 'Main Course', itemCode: '103', isVeg: false, isAvailable: true }
                        ];
                        const ws = XLSX.utils.json_to_sheet(sampleRows);
                        const wb = XLSX.utils.book_new();
                        XLSX.utils.book_append_sheet(wb, ws, 'Menu');
                        XLSX.writeFile(wb, 'menu_sample.xlsx');
                      } catch (err) {
                        toast({ message: 'Failed to generate sample Excel: ' + err.message, type: 'error' });
                      }
                    }}
                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl cursor-pointer transition-colors"
                    title="Download Sample Excel (.xlsx) Format"
                  >
                    Sample Excel
                  </button>
                  <label className="px-3 py-2 bg-orange-50 hover:bg-orange-100 text-orange-800 border border-orange-200 text-xs font-bold rounded-xl cursor-pointer transition-colors">
                    Bulk Upload (Excel / CSV)
                    <input
                      type="file"
                      accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        try {
                          const XLSX = await import('xlsx');
                          const buffer = await file.arrayBuffer();
                          const workbook = XLSX.read(buffer, { type: 'array' });
                          const firstSheetName = workbook.SheetNames?.[0];
                          if (!firstSheetName) {
                            toast({ message: 'No worksheet found in uploaded file.', type: 'error' });
                            return;
                          }
                          const sheet = workbook.Sheets[firstSheetName];
                          const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
                          if (!rawRows || rawRows.length === 0) {
                            toast({ message: 'File is empty — add at least 1 menu item row.', type: 'error' });
                            return;
                          }
                          const items = rawRows.map((row) => {
                            const norm = {};
                            Object.keys(row).forEach((k) => {
                              norm[String(k).trim().toLowerCase().replace(/[^a-z0-9]/g, '')] = row[k];
                            });
                            const rawPrice = norm.price ?? norm.rate ?? norm.amount ?? norm.mrp ?? 0;
                            const cleanPrice = Number(String(rawPrice).replace(/[^0-9.]/g, '')) || 0;
                            const rawVeg = norm.isveg ?? norm.veg ?? norm.type ?? norm.foodtype;
                            const rawAvail = norm.isavailable ?? norm.available ?? norm.status;
                            return {
                              name: String(norm.name || norm.dishname || norm.item || norm.itemname || norm.dish || '').trim(),
                              price: cleanPrice,
                              category: String(norm.category || norm.group || 'Main Course').trim() || 'Main Course',
                              itemCode: String(norm.itemcode || norm.code || norm.shortcode || '').trim(),
                              isVeg: rawVeg !== undefined && rawVeg !== '' ? rawVeg : true,
                              isAvailable: rawAvail !== undefined && rawAvail !== '' ? rawAvail : true,
                              description: String(norm.description || norm.notes || '').trim()
                            };
                          }).filter((it) => it.name);

                          if (items.length === 0) {
                            toast({ message: 'No valid menu items found. Make sure a "name" column exists.', type: 'error' });
                            return;
                          }
                          const res = await axios.post(`${API}/api/restaurant/menu/bulk`, { hostel: activeHostelId, items });
                          if (res.data?.success) {
                            apiCache.invalidate();
                            toast({ message: `✅ ${res.data.count || items.length} menu items uploaded!`, type: 'success' });
                            fetchMenu(activeHostelId);
                          }
                        } catch (err) {
                          toast({ message: err.response?.data?.message || err.message || 'Bulk upload failed', type: 'error' });
                        }
                      }}
                    />
                  </label>
                  {menuItems.length > 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = window.confirm(
                          isHindi
                            ? `क्या आप वाकई सभी ${menuItems.length} मेनू आइटम्स एक साथ हटाना चाहते हैं?`
                            : `Delete all ${menuItems.length} menu items for this hotel? This cannot be undone.`
                        );
                        if (!ok) return;
                        try {
                          const res = await axios.delete(`${API}/api/restaurant/menu/clear-all?hostel=${activeHostelId}`);
                          if (res.data?.success) {
                            apiCache.invalidate();
                            setMenuItems([]);
                            toast({
                              message: isHindi
                                ? `${res.data.deletedCount || 0} आइटम्स हटा दिए गए`
                                : `Cleared ${res.data.deletedCount || 0} menu items`,
                              type: 'success'
                            });
                          }
                        } catch (err) {
                          toast({ message: err.response?.data?.message || err.message, type: 'error' });
                        }
                      }}
                      className="px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer transition-colors"
                      title="Delete all menu items in 1 click"
                    >
                      <Trash2 size={13} />
                      <span>{isHindi ? 'सभी हटाएं' : 'Clear All'}</span>
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setEditingItem(null);
                      setItemForm({ itemCode: '', name: '', category: 'Main Course', price: '', isVeg: true, isAvailable: true, description: '' });
                      setShowItemModal(true);
                    }}
                    className="px-3.5 py-2 bg-slate-900 hover:bg-black text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-xs cursor-pointer active:scale-95"
                  >
                    <Plus size={14} />
                    <span>{isHindi ? 'नया आइटम जोड़ें' : 'Add New Item'}</span>
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-400 uppercase font-bold text-[10px]">
                      <th className="py-2.5 px-3">Code</th>
                      <th className="py-2.5 px-3">Type</th>
                      <th className="py-2.5 px-3">Dish / Item Name</th>
                      <th className="py-2.5 px-3">Category</th>
                      <th className="py-2.5 px-3">Price (₹)</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium">
                    {menuItems.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-slate-500">
                          <UtensilsCrossed size={28} className="mx-auto mb-2 text-slate-300" />
                          <p className="text-xs font-bold text-slate-700">
                            {isHindi ? 'अभी कोई मेनू आइटम नहीं है' : 'No menu items added yet'}
                          </p>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            {isHindi ? 'ऊपर "नया आइटम जोड़ें" या "Bulk Upload CSV" से अपना मेनू डालें।' : 'Add your own dishes using "Add New Item" or "Bulk Upload CSV" above.'}
                          </p>
                        </td>
                      </tr>
                    ) : menuItems.map(it => (
                      <tr key={it._id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 font-mono font-black text-slate-700">
                          #{it.itemCode || '—'}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className={`w-3.5 h-3.5 border rounded-xs flex items-center justify-center ${
                            it.isVeg ? 'border-emerald-600' : 'border-rose-600'
                          }`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${it.isVeg ? 'bg-emerald-600' : 'bg-rose-600'}`} />
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-bold text-slate-900">{it.name}</td>
                        <td className="py-2.5 px-3 text-slate-600">{it.category}</td>
                        <td className="py-2.5 px-3 font-mono font-black text-slate-900">₹{it.price}</td>
                        <td className="py-2.5 px-3">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            it.isAvailable ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
                          }`}>
                            {it.isAvailable ? (isHindi ? 'उपलब्ध' : 'Available') : (isHindi ? 'अनुपलब्ध' : 'Out of Stock')}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right space-x-1">
                          <button
                            onClick={() => {
                              setEditingItem(it);
                              setItemForm({
                                itemCode: it.itemCode || '',
                                name: it.name,
                                category: it.category,
                                price: it.price,
                                isVeg: it.isVeg,
                                isAvailable: it.isAvailable,
                                description: it.description || ''
                              });
                              setShowItemModal(true);
                            }}
                            className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg cursor-pointer"
                            title="Edit"
                          >
                            <Edit3 size={13} />
                          </button>
                          <button
                            onClick={() => handleDeleteMenuItem(it._id)}
                            className="p-1.5 bg-slate-100 hover:bg-rose-100 text-slate-500 hover:text-rose-600 rounded-lg cursor-pointer"
                            title="Delete"
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* 🧾 REALISTIC THERMAL BILL LIVE PREVIEW & PRINT MODAL */}
      {completedOrder && (
        <div className="fixed inset-0 z-[10000] bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-3.5 max-h-[92vh] overflow-y-auto animate-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <CheckCircle2 size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">
                    {isHindi ? 'थर्मल बिल तैयार है' : 'Thermal Bill Slip Preview'}
                  </h3>
                  <p className="text-[11px] text-slate-500 font-mono font-bold">
                    {completedOrder.orderNumber}
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setCompletedOrder(null)} 
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-full cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Print Format Selector */}
            <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-2xl text-[11px] font-black">
              <button
                type="button"
                onClick={() => setPreferredPrintFormat('80mm')}
                className={`py-1.5 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1 ${
                  preferredPrintFormat === '80mm' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Receipt size={12} />
                <span>80mm POS</span>
              </button>
              <button
                type="button"
                onClick={() => setPreferredPrintFormat('58mm')}
                className={`py-1.5 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1 ${
                  preferredPrintFormat === '58mm' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Receipt size={12} />
                <span>58mm Mini</span>
              </button>
              <button
                type="button"
                onClick={() => setPreferredPrintFormat('a4')}
                className={`py-1.5 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1 ${
                  preferredPrintFormat === 'a4' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText size={12} />
                <span>A4 GST</span>
              </button>
            </div>

            {/* REALISTIC THERMAL PAPER BILL PREVIEW */}
            <div className="bg-slate-50 border border-slate-300 rounded-2xl p-4 font-mono text-slate-900 text-[11px] leading-tight space-y-2 shadow-inner">
              <div className="text-center space-y-0.5">
                <p className="font-black text-sm uppercase">{currentHostelDoc?.name || 'Hotel Restaurant'}</p>
                {currentHostelDoc?.address && <p className="text-[10px] text-slate-600">{currentHostelDoc.address}</p>}
                {currentHostelDoc?.gstin && <p className="text-[10px] font-bold">GSTIN: {currentHostelDoc.gstin}</p>}
                {currentHostelDoc?.fssaiNumber && <p className="text-[10px] font-bold">FSSAI: {currentHostelDoc.fssaiNumber}</p>}
                <p className="text-[10px] font-bold border-y border-dashed border-slate-400 py-0.5 my-1 uppercase">
                  {completedOrder.isB2B ? 'TAX INVOICE' : 'RETAIL BILL / CASH MEMO'}
                </p>
              </div>

              <div className="flex justify-between text-[10px]">
                <span>Bill #: {completedOrder.orderNumber}</span>
                <span>{completedOrder.orderType}</span>
              </div>
              <div className="flex justify-between text-[10px]">
                <span>Target: <strong>{completedOrder.tableOrRoom}</strong></span>
                <span>{completedOrder.paymentMethod}</span>
              </div>

              <div className="border-t border-dashed border-slate-400 pt-1 space-y-1">
                {(completedOrder.items || []).map((it, idx) => (
                  <div key={idx} className="flex justify-between text-[10.5px]">
                    <span className="truncate pr-2">{it.name} x{it.quantity}</span>
                    <span className="font-bold shrink-0">₹{it.total || (it.price * it.quantity)}</span>
                  </div>
                ))}
              </div>

              <div className="border-t border-dashed border-slate-400 pt-1.5 space-y-1">
                <div className="flex justify-between">
                  <span>Subtotal:</span>
                  <span>₹{completedOrder.subtotal}</span>
                </div>
                {completedOrder.discount > 0 && (
                  <div className="flex justify-between text-rose-600">
                    <span>Discount:</span>
                    <span>-₹{completedOrder.discount}</span>
                  </div>
                )}
                {completedOrder.taxAmount > 0 && (
                  <div className="flex justify-between text-slate-600 text-[10px]">
                    <span>CGST + SGST ({completedOrder.taxPercent}%):</span>
                    <span>+₹{completedOrder.taxAmount}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-black border-y border-slate-900 py-1">
                  <span>NET PAYABLE:</span>
                  <span>₹{completedOrder.totalAmount}</span>
                </div>
              </div>

              {/* Dynamic UPI QR Code Preview inside Bill */}
              {currentHostelDoc?.upiId && (
                <div className="text-center pt-2 space-y-1">
                  <div className="inline-block p-2 bg-white rounded-lg border border-slate-300">
                    <QRCodeSVG 
                      id="thermal-preview-qr" 
                      value={upiLinkForPreview} 
                      size={95} 
                    />
                  </div>
                  <p className="text-[9px] font-bold text-slate-600">Scan to Pay via UPI</p>
                </div>
              )}

              <p className="text-center text-[9px] text-slate-500 pt-1">
                Thank You! Visit Again
              </p>
            </div>

            {/* PRIMARY PRINT BUTTON */}
            <button
              type="button"
              onClick={() => {
                if (preferredPrintFormat === '80mm' || preferredPrintFormat === '58mm') {
                  printRestaurantReceipt(completedOrder, currentHostelDoc, preferredPrintFormat);
                } else {
                  printRestaurantGstInvoice(completedOrder, currentHostelDoc);
                }
              }}
              className="w-full py-3 px-4 bg-slate-900 hover:bg-black text-white text-xs font-black uppercase tracking-wider rounded-2xl transition-all shadow-md active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
            >
              <Printer size={16} />
              <span>
                {preferredPrintFormat === '80mm'
                  ? '🖨️ Print 80mm POS Bill'
                  : preferredPrintFormat === '58mm'
                    ? '🖨️ Print 58mm Mini Roll'
                    : '🖨️ Print A4 GST Invoice'}
              </span>
            </button>

            {/* Quick Actions Grid: KOT & WhatsApp */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => printKitchenKOT(completedOrder, currentHostelDoc, preferredPrintFormat)}
                className="py-2.5 px-3 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-xs font-black rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5"
              >
                <ChefHat size={14} />
                <span>{isHindi ? '🍳 किचन KOT' : '🍳 Kitchen KOT'}</span>
              </button>
              <a
                href={getRestaurantWhatsAppShareUrl(completedOrder, currentHostelDoc)}
                target="_blank"
                rel="noopener noreferrer"
                className="py-2.5 px-3 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-300 text-xs font-black rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 text-center"
              >
                <Share2 size={14} />
                <span>WhatsApp</span>
              </a>
            </div>

            <button
              type="button"
              onClick={() => {
                setCompletedOrder(null);
                if (searchInputRef.current) searchInputRef.current.focus();
              }}
              className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-all cursor-pointer"
            >
              {isHindi ? '⚡ अगला ऑर्डर लें (Enter / Esc)' : '⚡ Next Order (Enter / Esc)'}
            </button>
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT MENU ITEM */}
      {showItemModal && (
        <div className="fixed inset-0 z-[10000] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[92dvh] overflow-y-auto animate-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-black text-slate-900">
                {editingItem ? (isHindi ? 'आइटम संपादित करें' : 'Edit Menu Item') : (isHindi ? 'नया डिश / आइटम जोड़ें' : 'Add New Menu Item')}
              </h3>
              <button onClick={() => setShowItemModal(false)} className="p-1 text-slate-400 hover:text-slate-700 rounded-full cursor-pointer">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveMenuItem} className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">
                    {isHindi ? 'कोड (#)' : 'Code (#)'}
                  </label>
                  <input
                    type="text"
                    value={itemForm.itemCode}
                    onChange={(e) => setItemForm(f => ({ ...f, itemCode: e.target.value.toUpperCase() }))}
                    placeholder="e.g. 101"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 outline-hidden"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">
                    {isHindi ? 'डिश / आइटम का नाम' : 'Dish / Item Name'} *
                  </label>
                  <input
                    type="text"
                    required
                    value={itemForm.name}
                    onChange={(e) => setItemForm(f => ({ ...f, name: e.target.value }))}
                    placeholder="e.g. Masala Chai, Paneer Butter Masala"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-hidden"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">
                    {isHindi ? 'श्रेणी (Category)' : 'Category'}
                  </label>
                  <input
                    type="text"
                    list="pos-category-options"
                    value={itemForm.category}
                    onChange={(e) => setItemForm(f => ({ ...f, category: e.target.value }))}
                    placeholder="e.g. Dal, Chinese & Starters, Main Course"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-hidden"
                  />
                  <datalist id="pos-category-options">
                    {formCategorySuggestions.map(cat => (
                      <option key={cat} value={cat} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">
                    {isHindi ? 'मूल्य (Price in ₹)' : 'Price (₹)'} *
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    value={itemForm.price}
                    onChange={(e) => setItemForm(f => ({ ...f, price: e.target.value }))}
                    placeholder="120"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold font-mono text-slate-900 outline-hidden"
                  />
                </div>
              </div>

              <div className="flex items-center gap-4 pt-1">
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={itemForm.isVeg}
                    onChange={(e) => setItemForm(f => ({ ...f, isVeg: e.target.checked }))}
                    className="h-4 w-4 text-emerald-600 rounded-sm cursor-pointer"
                  />
                  <span>Pure Veg (शाकाहारी)</span>
                </label>
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={itemForm.isAvailable}
                    onChange={(e) => setItemForm(f => ({ ...f, isAvailable: e.target.checked }))}
                    className="h-4 w-4 text-slate-900 rounded-sm cursor-pointer"
                  />
                  <span>Available (उपलब्ध है)</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowItemModal(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 bg-slate-100 rounded-xl cursor-pointer"
                >
                  {isHindi ? 'रद्द करें' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-black uppercase tracking-wider text-white bg-slate-900 hover:bg-black rounded-xl cursor-pointer"
                >
                  {isHindi ? 'सुरक्षित करें' : 'Save Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT FSSAI NUMBER */}
      {showFssaiModal && (
        <div className="fixed inset-0 z-[10000] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-black text-slate-900">
                {isHindi ? 'FSSAI लाइसेंस नंबर सेट करें' : 'Set FSSAI License Number'}
              </h3>
              <button onClick={() => setShowFssaiModal(false)} className="p-1 text-slate-400 hover:text-slate-700 rounded-full">
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleSaveFssai} className="space-y-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                  14-Digit FSSAI License Number
                </label>
                <input
                  type="text"
                  maxLength={14}
                  value={tempFssai}
                  onChange={(e) => setTempFssai(e.target.value.replace(/\D/g, ''))}
                  placeholder="e.g. 10019011000123"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 outline-hidden"
                  autoFocus
                />
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowFssaiModal(false)}
                  className="flex-1 py-2 text-xs font-bold text-slate-600 bg-slate-100 rounded-xl"
                >
                  {isHindi ? 'रद्द करें' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 text-xs font-black uppercase text-white bg-slate-900 hover:bg-black rounded-xl shadow-xs"
                >
                  {isHindi ? 'सुरक्षित करें' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DYNAMIC UPI QR MODAL FOR RESTAURANT COUNTER */}
      {showUpiModal && pendingOrderPayload && (
        <div className="fixed inset-0 z-[10000] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[92dvh] overflow-y-auto text-center">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-black text-slate-900">
                {isHindi ? 'क्यूआर स्कैन करके भुगतान करें' : 'Scan QR to Pay Food Bill'}
              </h3>
              <button onClick={() => {
                setShowUpiModal(false);
                if (pendingOrderPayload?.isQuickSettle) {
                  setActiveRunningOrderId(null);
                  setPendingOrderPayload(null);
                }
              }} className="p-1 text-slate-400 hover:text-slate-700 rounded-full">
                <X size={18} />
              </button>
            </div>

            <DynamicUpiQr
              amount={pendingOrderPayload?.qrAmount ?? pendingOrderPayload?.totalAmount ?? grandTotal}
              hostel={currentHostelDoc}
              guestName={pendingOrderPayload?.guestName || guestName || companyName || 'Restaurant Guest'}
              roomNumber={pendingOrderPayload?.tableOrRoom || effectiveTarget}
              transactionNote={`POS Bill - ${pendingOrderPayload?.tableOrRoom || effectiveTarget}`}
            />

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowUpiModal(false);
                  if (pendingOrderPayload?.isQuickSettle) {
                    setActiveRunningOrderId(null);
                    setPendingOrderPayload(null);
                  }
                }}
                className="flex-1 py-2 text-xs font-bold text-slate-600 bg-slate-100 rounded-xl"
              >
                {isHindi ? 'रद्द करें' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleUpiSuccess}
                className="flex-1 py-2 text-xs font-black uppercase text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs"
              >
                {isHindi ? 'भुगतान प्राप्त हुआ' : 'Payment Received'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: QUICK SETTLE RUNNING ORDER */}
      {settleModalOrder && (
        <div className="fixed inset-0 z-[10000] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[92dvh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-orange-600 bg-orange-50 px-2.5 py-0.5 rounded-md border border-orange-200">
                  ⚡ Settle Order & Collect Payment
                </span>
                <h3 className="text-base font-black text-slate-900 mt-1">
                  {settleModalOrder.tableOrRoom} • #{settleModalOrder.orderNumber}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSettleModalOrder(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-full hover:bg-slate-100 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Bill Amount Display */}
            <div className="bg-slate-50 p-3.5 sm:p-4 rounded-2xl border border-slate-200 flex items-center justify-between">
              <div>
                <p className="text-[11px] text-slate-500 font-bold uppercase tracking-wider">Total Bill Amount</p>
                <p className="text-2xl font-black font-mono text-slate-950 mt-0.5">
                  ₹{(settleModalOrder.totalAmount || 0).toLocaleString('en-IN')}
                </p>
                <p className="text-[10px] text-slate-500">
                  {(settleModalOrder.items || []).length} items ordered • {settleModalOrder.guestName || 'Guest'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleDirectPrintBill(settleModalOrder)}
                className="px-3 py-2 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-2xs cursor-pointer active:scale-95"
                title="Print customer receipt (1 page)"
              >
                <Printer size={14} className="text-orange-500" />
                <span>Print Bill</span>
              </button>
            </div>

            {/* 4 Quick Settlement Buttons */}
            <div className="space-y-2">
              <p className="text-[11px] font-black text-slate-700 uppercase tracking-wider">
                Select Payment Mode:
              </p>

              <div className="grid grid-cols-2 gap-2.5">
                {/* CASH */}
                <button
                  type="button"
                  onClick={() => handleDirectQuickSettle(settleModalOrder, 'Cash')}
                  disabled={isSubmittingOrder}
                  className="p-3.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-950 border-2 border-emerald-300 hover:border-emerald-500 rounded-2xl font-black text-xs flex flex-col items-center justify-center gap-1.5 transition-all shadow-xs cursor-pointer active:scale-95 disabled:opacity-50"
                >
                  <Wallet size={22} className="text-emerald-700" />
                  <span className="text-sm">💵 Cash (नकद)</span>
                  <span className="text-[10px] font-semibold text-emerald-700">Add to Drawer Cash</span>
                </button>

                {/* UPI */}
                <button
                  type="button"
                  onClick={() => {
                    setPendingOrderPayload({ ...settleModalOrder, isQuickSettle: true });
                    setActiveRunningOrderId(settleModalOrder._id);
                    setShowUpiModal(true);
                    setSettleModalOrder(null);
                  }}
                  disabled={isSubmittingOrder}
                  className="p-3.5 bg-blue-50 hover:bg-blue-100 text-blue-950 border-2 border-blue-300 hover:border-blue-500 rounded-2xl font-black text-xs flex flex-col items-center justify-center gap-1.5 transition-all shadow-xs cursor-pointer active:scale-95 disabled:opacity-50"
                >
                  <Smartphone size={22} className="text-blue-700" />
                  <span className="text-sm">📱 UPI QR Code</span>
                  <span className="text-[10px] font-semibold text-blue-700">PhonePe / GPay / Paytm</span>
                </button>

                {/* CARD */}
                <button
                  type="button"
                  onClick={() => handleDirectQuickSettle(settleModalOrder, 'Card')}
                  disabled={isSubmittingOrder}
                  className="p-3.5 bg-purple-50 hover:bg-purple-100 text-purple-950 border-2 border-purple-300 hover:border-purple-500 rounded-2xl font-black text-xs flex flex-col items-center justify-center gap-1.5 transition-all shadow-xs cursor-pointer active:scale-95 disabled:opacity-50"
                >
                  <CreditCard size={22} className="text-purple-700" />
                  <span className="text-sm">💳 Card Swipe</span>
                  <span className="text-[10px] font-semibold text-purple-700">Credit / Debit Card</span>
                </button>

                {/* ROOM FOLIO */}
                <button
                  type="button"
                  onClick={() => handleDirectQuickSettle(settleModalOrder, 'Room Folio')}
                  disabled={isSubmittingOrder || (!settleModalOrder.stay && !settleModalOrder.stayId && !selectedStayId)}
                  className="p-3.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-950 border-2 border-indigo-300 hover:border-indigo-500 rounded-2xl font-black text-xs flex flex-col items-center justify-center gap-1.5 transition-all shadow-xs cursor-pointer active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Building size={22} className="text-indigo-700" />
                  <span className="text-sm">🏨 Room Folio</span>
                  <span className="text-[10px] font-semibold text-indigo-700">
                    {settleModalOrder.stay || settleModalOrder.stayId ? 'Charge to Checkout Bill' : 'In-House Only'}
                  </span>
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSettleModalOrder(null)}
              className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-all cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* 🔄 MODAL: TRANSFER TABLE / ROOM */}
      {transferModalOrder && (
        <div className="fixed inset-0 z-[10000] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[92dvh] overflow-y-auto animate-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center">
                  <ArrowRightLeft size={16} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">
                    {isHindi ? 'ऑर्डर ट्रांसफर करें' : 'Transfer Running Order'}
                  </h3>
                  <p className="text-[10px] text-slate-400 font-mono">
                    Order #{transferModalOrder.orderNumber} • Current: [{transferModalOrder.tableOrRoom}]
                  </p>
                </div>
              </div>
              <button onClick={() => setTransferModalOrder(null)} className="p-1 text-slate-400 hover:text-slate-700 rounded-full cursor-pointer">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleExecuteTransfer} className="space-y-3.5">
              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">
                  {isHindi ? 'ट्रांसफर डेस्टिनेशन प्रकार:' : 'Transfer Destination Type:'}
                </label>
                <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-2xl text-xs font-black">
                  {['Table', 'Room', 'Counter'].map(mode => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setTransferTarget(t => ({ ...t, mode }))}
                      className={`py-1.5 rounded-xl transition-all cursor-pointer ${
                        transferTarget.mode === mode
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {mode === 'Table' ? '🪑 Table' : mode === 'Room' ? '🏨 Room' : '⚡ Counter'}
                    </button>
                  ))}
                </div>
              </div>

              {transferTarget.mode === 'Table' && (
                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">
                    {isHindi ? 'नयी टेबल चुनें:' : 'Select New Table:'}
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {STANDARD_TABLES.map(tbl => (
                      <button
                        key={tbl}
                        type="button"
                        onClick={() => setTransferTarget(t => ({ ...t, table: tbl }))}
                        className={`py-2 px-1 text-xs font-black rounded-xl border transition-all cursor-pointer ${
                          transferTarget.table === tbl
                            ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {tbl}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {transferTarget.mode === 'Room' && (
                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">
                    {isHindi ? 'इन-हाउस कमरा चुनें:' : 'Select In-House Room:'}
                  </label>
                  <select
                    value={transferTarget.stayId}
                    onChange={(e) => setTransferTarget(t => ({ ...t, stayId: e.target.value }))}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-hidden"
                  >
                    <option value="">-- {isHindi ? 'कमरा चुनें' : 'Select Room'} --</option>
                    {activeStays.map(s => (
                      <option key={s._id} value={s._id}>
                        Room {s.room?.roomNumber} • {s.guest?.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {transferTarget.mode === 'Counter' && (
                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">
                    {isHindi ? 'टोकन / टैग नाम:' : 'Token / Tag Name:'}
                  </label>
                  <input
                    type="text"
                    value={transferTarget.custom}
                    onChange={(e) => setTransferTarget(t => ({ ...t, custom: e.target.value }))}
                    placeholder="e.g. Counter-2, Takeaway-5"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-hidden"
                  />
                </div>
              )}

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTransferModalOrder(null)}
                  className="w-1/2 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="w-1/2 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black rounded-xl transition-all shadow-md active:scale-95 cursor-pointer"
                >
                  {isHindi ? '🔄 ट्रांसफर करें' : '🔄 Confirm Move'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 🍳 MODAL: OPEN FOOD / CUSTOM ITEM PUNCH */}
      {showOpenFoodModal && (
        <div className="fixed inset-0 z-[10000] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[92dvh] overflow-y-auto animate-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-orange-100 text-orange-700 flex items-center justify-center font-black">
                  🍳
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">
                    {isHindi ? 'कस्टम डिश / ओपन फूड' : 'Custom Item / Open Food'}
                  </h3>
                  <p className="text-[10px] text-slate-400">
                    {isHindi ? 'बिना मेनू वाली कोई भी डिश तुरंत बिल में जोड़ें' : 'Punch off-menu dishes or instant items'}
                  </p>
                </div>
              </div>
              <button onClick={() => setShowOpenFoodModal(false)} className="p-1 text-slate-400 hover:text-slate-700 rounded-full cursor-pointer">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleAddOpenFood} className="space-y-3">
              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">
                  {isHindi ? 'डिश / आइटम का नाम' : 'Dish / Item Name'} *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={openFoodForm.name}
                  onChange={(e) => setOpenFoodForm(f => ({ ...f, name: e.target.value }))}
                  placeholder={isHindi ? "e.g. गरम दूध, अतिरिक्त रायता, स्पेशल थाली" : "e.g. Warm Milk, Extra Raita, Special Thali"}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-hidden focus:bg-white focus:ring-2 focus:ring-orange-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">
                    {isHindi ? 'रेट / मूल्य (₹)' : 'Price (₹)'} *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    required
                    value={openFoodForm.price}
                    onChange={(e) => setOpenFoodForm(f => ({ ...f, price: e.target.value }))}
                    placeholder="e.g. 50"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 outline-hidden"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">
                    {isHindi ? 'मात्रा (Qty)' : 'Quantity'}
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={openFoodForm.quantity}
                    onChange={(e) => setOpenFoodForm(f => ({ ...f, quantity: e.target.value }))}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 outline-hidden"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between p-2 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-xs font-bold text-slate-700">
                  {isHindi ? 'शाकाहारी (Veg)?' : 'Pure Veg?'}
                </span>
                <input
                  type="checkbox"
                  checked={openFoodForm.isVeg}
                  onChange={(e) => setOpenFoodForm(f => ({ ...f, isVeg: e.target.checked }))}
                  className="h-4 w-4 text-emerald-600 rounded cursor-pointer"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">
                  {isHindi ? 'निर्देश (Optional Notes)' : 'Instruction / Notes'}
                </label>
                <input
                  type="text"
                  value={openFoodForm.notes}
                  onChange={(e) => setOpenFoodForm(f => ({ ...f, notes: e.target.value }))}
                  placeholder={isHindi ? "e.g. कम शक्कर, बिना बर्फ" : "e.g. Less sugar, hot"}
                  className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 outline-hidden"
                />
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowOpenFoodModal(false)}
                  className="w-1/2 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="w-1/2 py-2 bg-orange-600 hover:bg-orange-700 text-white text-xs font-black rounded-xl transition-all shadow-md active:scale-95 cursor-pointer"
                >
                  {isHindi ? '+ कार्ट में जोड़ें' : '+ Add to Cart'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <PrinterSetupModal
        isOpen={showPrinterModal}
        onClose={() => setShowPrinterModal(false)}
        hostel={currentHostelDoc}
        onConfigUpdated={(next) => {
          setPrinterConfig(next);
          if (next?.paperWidth) setPreferredPrintFormatState(next.paperWidth);
        }}
      />

      {/* ⌨️ BOTTOM KEYBOARD SHORTCUTS QUICK-HELPER RIBBON */}
      <div className="hidden md:flex bg-slate-950 text-slate-300 px-4 py-2.5 rounded-2xl flex-wrap items-center justify-between gap-2 shadow-lg text-[11px] font-mono border border-slate-800">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-1.5">
            <kbd className="bg-slate-800 text-amber-400 px-1.5 py-0.5 rounded border border-slate-700 font-bold">F2 / /</kbd>
            <span>{isHindi ? 'सर्च डिश' : 'Search Dish'}</span>
          </span>
          <span className="flex items-center gap-1.5">
            <kbd className="bg-slate-800 text-amber-400 px-1.5 py-0.5 rounded border border-slate-700 font-bold">Enter</kbd>
            <span>{isHindi ? 'कार्ट में जोड़ें' : 'Add Matched'}</span>
          </span>
          <span className="flex items-center gap-1.5">
            <kbd className="bg-slate-800 text-amber-400 px-1.5 py-0.5 rounded border border-slate-700 font-bold">Ctrl+K</kbd>
            <span>{isHindi ? 'किचन KOT' : 'Kitchen KOT'}</span>
          </span>
          <span className="flex items-center gap-1.5">
            <kbd className="bg-slate-800 text-amber-400 px-1.5 py-0.5 rounded border border-slate-700 font-bold">Ctrl+P</kbd>
            <span>{isHindi ? 'कस्टमर बिल' : 'Print Bill'}</span>
          </span>
          <span className="flex items-center gap-1.5">
            <kbd className="bg-slate-800 text-amber-400 px-1.5 py-0.5 rounded border border-slate-700 font-bold">Ctrl+Enter</kbd>
            <span>{isHindi ? 'पेमेंट सेटल' : 'Settle & Pay'}</span>
          </span>
          <span className="flex items-center gap-1.5">
            <kbd className="bg-slate-800 text-amber-400 px-1.5 py-0.5 rounded border border-slate-700 font-bold">Esc</kbd>
            <span>{isHindi ? 'क्लोज़' : 'Close'}</span>
          </span>
        </div>
        <div className="hidden sm:flex items-center gap-2 text-slate-500 font-sans text-xs">
          <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block animate-pulse" />
          <span>⚡ Lightning Fast POS</span>
        </div>
      </div>
    </div>
  );
}
