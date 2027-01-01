import React, { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import {
  Calendar, ShieldCheck, CheckCircle2, Minus, Plus,
  CreditCard, Building2, AlertCircle, Lock, ArrowRight,
  ArrowLeft, Phone, MessageCircle, Users, BedDouble
} from 'lucide-react';
import {
  resolveMedia,
  getRoomDefaultImage,
  formatCurrencyINR,
  formatRoomSize,
  toDateInputValue,
  addDaysISO,
  loadRazorpayCheckoutScript,
} from './siteTheme';

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';

function formatShortDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

export default function PublicBookingEngine({
  slug,
  site,
  initialCatalog = [],
  prefill = {},
  onBookingSuccess,
}) {
  const today = toDateInputValue(new Date());
  const defaultOut = addDaysISO(today, 1);
  const safeInitialIn = prefill.checkInDate && prefill.checkInDate >= today ? prefill.checkInDate : today;
  const safeInitialOut =
    prefill.checkOutDate && prefill.checkOutDate > safeInitialIn
      ? prefill.checkOutDate
      : addDaysISO(safeInitialIn, 1);

  const [step, setStep] = useState('rooms'); // 'rooms' | 'checkout'
  const [checkInDate, setCheckInDate] = useState(safeInitialIn);
  const [checkOutDate, setCheckOutDate] = useState(safeInitialOut);
  const [adults, setAdults] = useState(Number(prefill.adults) || 2);
  const [children, setChildren] = useState(0);
  const [mealPlan, setMealPlan] = useState('EP');

  const [catalog, setCatalog] = useState(initialCatalog);
  const [nights, setNights] = useState(1);
  const [loadingAvail, setLoadingAvail] = useState(false);
  const [availError, setAvailError] = useState('');

  // { [roomType]: qty }
  const [quantities, setQuantities] = useState(() => {
    if (prefill.roomType) {
      return { [prefill.roomType]: 1 };
    }
    return {};
  });

  const bookingSettings = site?.bookingSettings || {};
  const advancePercent = Math.min(100, Math.max(10, Number(bookingSettings.advancePercent) || 30));
  const allowFullPayment = bookingSettings.allowFullPayment !== false;
  const allowPayAtHotel = bookingSettings.allowPayAtHotel !== false;
  const razorpayReady = Boolean(bookingSettings.razorpayEnabled && bookingSettings.razorpayReady && bookingSettings.razorpayKeyId);

  const [payOption, setPayOption] = useState(advancePercent < 100 || !allowFullPayment ? 'advance' : 'full');

  // Guest details form
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestCity, setGuestCity] = useState('');
  const [expectedArrivalTime, setExpectedArrivalTime] = useState(site?.policies?.checkInTime || '02:00 PM');
  const [showCorporate, setShowCorporate] = useState(false);
  const [companyName, setCompanyName] = useState('');
  const [gstin, setGstin] = useState('');
  const [specialRequests, setSpecialRequests] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  // Fetch live availability whenever dates change
  useEffect(() => {
    let active = true;
    const fetchAvailability = async () => {
      if (!slug || !checkInDate || !checkOutDate || checkOutDate <= checkInDate) return;
      setLoadingAvail(true);
      setAvailError('');
      try {
        const res = await axios.get(`${API}/api/public/site/${slug}/availability`, {
          params: {
            checkInDate: `${checkInDate}T12:00:00`,
            checkOutDate: `${checkOutDate}T11:00:00`,
          },
        });
        if (!active) return;
        const payload = res.data?.data || {};
        const nextCat = payload.roomCatalog || [];
        setCatalog(nextCat);
        setNights(Number(payload.nights) || 1);

        // Clamp selections if room availability or tariff changed
        setQuantities((prev) => {
          const updated = {};
          nextCat.forEach((item) => {
            const cur = prev[item.roomType] || 0;
            if (cur > 0 && Number(item.nightlyRate) > 0) {
              updated[item.roomType] = Math.min(cur, item.availableCount || 0);
            }
          });
          return updated;
        });
      } catch (err) {
        if (!active) return;
        setAvailError(err.response?.data?.message || 'Unable to load room availability for selected dates.');
      } finally {
        if (active) setLoadingAvail(false);
      }
    };

    fetchAvailability();
    return () => {
      active = false;
    };
  }, [slug, checkInDate, checkOutDate]);

  // Sort priced bookable categories above tariff-on-request categories
  const sortedCatalog = useMemo(() => {
    return [...catalog].sort((a, b) => {
      const aBookable = Number(a.nightlyRate) > 0 && (a.availableCount || 0) > 0 ? 1 : 0;
      const bBookable = Number(b.nightlyRate) > 0 && (b.availableCount || 0) > 0 ? 1 : 0;
      if (aBookable !== bBookable) return bBookable - aBookable;
      const aHasRate = Number(a.nightlyRate) > 0 ? 1 : 0;
      const bHasRate = Number(b.nightlyRate) > 0 ? 1 : 0;
      return bHasRate - aHasRate;
    });
  }, [catalog]);

  const enabledMealPlans = useMemo(() => {
    const mp = bookingSettings.mealPlans || {};
    const keys = ['EP', 'CP', 'MAP', 'AP'];
    const list = keys
      .map((code) => ({ code, ...(mp[code] || {}) }))
      .filter((item) => item.enabled || item.code === 'EP');
    return list.length > 0 ? list : [{ code: 'EP', label: 'Room Only (EP)', ratePerRoomNight: 0, enabled: true }];
  }, [bookingSettings.mealPlans]);

  const selectedLines = useMemo(() => {
    return catalog
      .filter((item) => (quantities[item.roomType] || 0) > 0 && Number(item.nightlyRate) > 0)
      .map((item) => ({
        ...item,
        qty: quantities[item.roomType],
      }));
  }, [catalog, quantities]);

  const totalRoomsSelected = useMemo(
    () => selectedLines.reduce((sum, item) => sum + item.qty, 0),
    [selectedLines]
  );

  // Client-side preview quote aligned strictly with backend calculatePublicQuote
  const quote = useMemo(() => {
    const activeMeal = enabledMealPlans.find((m) => m.code === mealPlan) || enabledMealPlans[0];
    const mealRatePerNight = Math.max(0, Number(activeMeal?.ratePerRoomNight) || 0);

    const roomSubtotal = selectedLines.reduce(
      (sum, item) => sum + (Number(item.nightlyRate) || 0) * item.qty * nights,
      0
    );
    const mealCharges = mealRatePerNight * totalRoomsSelected * nights;
    const baseTotal = roomSubtotal + mealCharges;

    const hotel = site?.hostel || {};
    const gstEnabled = Boolean(hotel.gstEnabled);
    const gstRate = gstEnabled ? Math.max(0, hotel.gstRate !== undefined && hotel.gstRate !== null ? Number(hotel.gstRate) : 12) : 0;
    const taxInclusive = Boolean(hotel.taxInclusive);

    let taxableAmount = baseTotal;
    let taxAmount = 0;
    let grandTotal = baseTotal;

    if (gstEnabled && gstRate > 0 && baseTotal > 0) {
      if (taxInclusive) {
        taxableAmount = Math.round((baseTotal / (1 + gstRate / 100)) * 100) / 100;
        taxAmount = Math.round((baseTotal - taxableAmount) * 100) / 100;
        grandTotal = Math.round(baseTotal * 100) / 100;
      } else {
        taxableAmount = Math.round(baseTotal * 100) / 100;
        taxAmount = Math.round(((baseTotal * gstRate) / 100) * 100) / 100;
        grandTotal = Math.round((baseTotal + taxAmount) * 100) / 100;
      }
    }

    const advanceAmount =
      payOption === 'full'
        ? Math.round(grandTotal)
        : Math.max(1, Math.round((grandTotal * advancePercent) / 100));

    return {
      roomSubtotal,
      mealCharges,
      taxableAmount,
      taxAmount,
      gstEnabled,
      gstRate,
      taxInclusive,
      grandTotal,
      payableNow: grandTotal > 0 ? advanceAmount : 0,
      balanceAtHotel: Math.max(0, Math.round(grandTotal - (grandTotal > 0 ? advanceAmount : 0))),
      mealPlanLabel: activeMeal?.label || mealPlan,
    };
  }, [selectedLines, nights, totalRoomsSelected, enabledMealPlans, mealPlan, site?.hostel, payOption, advancePercent]);

  const updateRoomQty = (roomType, delta, maxAvail) => {
    setSubmitError('');
    setQuantities((prev) => {
      const next = Math.max(0, Math.min(maxAvail, (prev[roomType] || 0) + delta));
      return { ...prev, [roomType]: next };
    });
  };

  const handleContinueToCheckout = () => {
    if (totalRoomsSelected < 1) {
      setSubmitError('Please select at least 1 room to proceed to guest registration.');
      return;
    }
    setSubmitError('');
    setStep('checkout');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const totalGuestCapacitySelected = useMemo(
    () => selectedLines.reduce((sum, item) => sum + (Number(item.maxGuests) || 2) * item.qty, 0),
    [selectedLines]
  );

  const validateBeforeSubmit = () => {
    if (totalRoomsSelected < 1) {
      return 'Please select at least 1 room to continue.';
    }
    if (totalRoomsSelected > 20) {
      return 'For bookings over 20 rooms, please contact our Reservations Desk directly.';
    }
    if (!guestName.trim()) {
      return 'Please enter the primary guest full name.';
    }
    const cleanPhone = guestPhone.replace(/\D/g, '');
    if (cleanPhone.length < 10) {
      return 'Please enter a valid 10-digit mobile number.';
    }
    if (guestEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guestEmail.trim())) {
      return 'Please enter a valid email address.';
    }
    const cleanGstin = gstin.trim().toUpperCase();
    if (cleanGstin && !/^[0-9A-Z]{15}$/.test(cleanGstin)) {
      return 'Company GSTIN must be 15 alphanumeric characters.';
    }
    return '';
  };

  const buildPayloadDatesAndRooms = () => ({
    checkInDate: `${checkInDate}T12:00:00`,
    checkOutDate: `${checkOutDate}T11:00:00`,
    mealPlan,
    roomSelections: selectedLines.map((item) => ({
      roomType: item.roomType,
      qty: item.qty,
    })),
    guestDetails: {
      guestName: guestName.trim(),
      guestPhone: guestPhone.replace(/\D/g, '').slice(-10),
      guestEmail: guestEmail.trim(),
      guestCity: guestCity.trim(),
      adults,
      children,
      expectedArrivalTime,
      companyName: companyName.trim(),
      gstin: gstin.trim().toUpperCase(),
      specialRequests: specialRequests.trim(),
    },
  });

  const handlePayWithRazorpay = async () => {
    const errMsg = validateBeforeSubmit();
    if (errMsg) {
      setSubmitError(errMsg);
      return;
    }
    setSubmitError('');
    setSubmitting(true);

    try {
      const loaded = await loadRazorpayCheckoutScript();
      if (!loaded || !window.Razorpay) {
        throw new Error('Could not load Razorpay Checkout. Please check your connection or use Pay at Hotel.');
      }

      const payload = buildPayloadDatesAndRooms();
      const orderRes = await axios.post(`${API}/api/public/site/${slug}/razorpay/create-order`, {
        ...payload,
        payOption,
        guestName: payload.guestDetails.guestName,
        guestPhone: payload.guestDetails.guestPhone,
      });

      const orderData = orderRes.data?.data;
      if (!orderData?.orderId || !orderData?.keyId) {
        throw new Error('Invalid payment order received from server.');
      }

      const hotelName = site?.brand?.displayName || site?.hostel?.name || 'Hotel Direct';

      const rzp = new window.Razorpay({
        key: orderData.keyId,
        amount: orderData.amountPaise,
        currency: orderData.currency || 'INR',
        name: hotelName,
        description: `${totalRoomsSelected} Room(s) • ${nights} ${nights === 1 ? 'Night' : 'Nights'} (${mealPlan})`,
        order_id: orderData.orderId,
        prefill: {
          name: payload.guestDetails.guestName,
          contact: payload.guestDetails.guestPhone,
          email: payload.guestDetails.guestEmail || undefined,
        },
        theme: {
          color: site?.theme?.primaryColor || '#1F2421',
        },
        modal: {
          ondismiss: () => {
            setSubmitting(false);
          },
        },
        handler: async (response) => {
          try {
            const verifyRes = await axios.post(`${API}/api/public/site/${slug}/razorpay/verify-and-book`, {
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              ...payload,
              payOption,
            });
            const reservation = verifyRes.data?.data;
            onBookingSuccess(reservation);
          } catch (verifyErr) {
            setSubmitError(
              verifyErr.response?.data?.message ||
                'Payment succeeded but booking confirmation encountered a delay. Please contact our desk with your Payment ID.'
            );
            setSubmitting(false);
          }
        },
      });

      rzp.on('payment.failed', (resp) => {
        setSubmitError(resp?.error?.description || 'Payment failed or was cancelled. Please try again.');
        setSubmitting(false);
      });

      rzp.open();
    } catch (err) {
      setSubmitError(err.response?.data?.message || err.message || 'Unable to start Razorpay checkout.');
      setSubmitting(false);
    }
  };

  const handlePayAtHotel = async () => {
    const errMsg = validateBeforeSubmit();
    if (errMsg) {
      setSubmitError(errMsg);
      return;
    }
    setSubmitError('');
    setSubmitting(true);
    try {
      const payload = buildPayloadDatesAndRooms();
      const res = await axios.post(`${API}/api/public/site/${slug}/book-pay-at-hotel`, payload);
      onBookingSuccess(res.data?.data);
    } catch (err) {
      setSubmitError(err.response?.data?.message || 'Unable to confirm booking right now.');
      setSubmitting(false);
    }
  };

  const deskPhone = site?.contact?.phone || site?.hostel?.contactNumber;
  const deskWhatsapp = site?.contact?.whatsapp || deskPhone;

  if (bookingSettings.allowOnlineBooking === false) {
    return (
      <div className="max-w-2xl mx-auto px-5 py-24 text-center space-y-6">
        <div className="border p-10 space-y-4" style={{ backgroundColor: 'var(--site-surface)', borderColor: 'color-mix(in srgb, var(--site-primary) 14%, transparent)' }}>
          <h1 className="text-3xl font-normal" style={{ fontFamily: 'var(--site-heading-font)' }}>
            Direct Online Reservations Paused
          </h1>
          <p className="text-sm opacity-80">
            Please contact our 24/7 Reservations Desk directly for instant room availability and custom group tariffs.
          </p>
          <div className="flex justify-center gap-3 pt-2">
            {deskPhone && (
              <a
                href={`tel:${deskPhone}`}
                className="px-5 py-3 text-xs uppercase tracking-[0.15em] font-semibold inline-flex items-center gap-2"
                style={{ backgroundColor: 'var(--site-primary)', color: 'var(--site-bg)' }}
              >
                <Phone size={14} /> Call {deskPhone}
              </a>
            )}
            {deskWhatsapp && (
              <a
                href={`https://wa.me/${String(deskWhatsapp).replace(/\D/g, '')}`}
                target="_blank"
                rel="noreferrer"
                className="px-5 py-3 text-xs uppercase tracking-[0.15em] font-semibold bg-emerald-800 text-white inline-flex items-center gap-2"
              >
                <MessageCircle size={14} /> WhatsApp Desk
              </a>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1480px] mx-auto px-4 sm:px-6 lg:px-10 xl:px-12 py-10 sm:py-14 space-y-8 w-full">
      {/* Guided Stepper & Title */}
      <div className="border-b pb-6 flex flex-col lg:flex-row lg:items-end justify-between gap-5" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)' }}>
        <div className="space-y-3">
          {/* Interactive 2-Step Bar */}
          <div className="flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-[0.16em]">
            <button
              type="button"
              onClick={() => setStep('rooms')}
              className="inline-flex items-center gap-1.5 font-semibold px-3 py-1.5 border transition"
              style={{
                backgroundColor: step === 'rooms' ? 'var(--site-primary)' : 'transparent',
                color: step === 'rooms' ? 'var(--site-bg)' : 'var(--site-primary)',
                borderColor: 'color-mix(in srgb, var(--site-primary) 22%, transparent)',
              }}
            >
              <span>01. Select Rooms</span>
            </button>
            <span className="opacity-35">→</span>
            <button
              type="button"
              disabled={totalRoomsSelected < 1}
              onClick={() => totalRoomsSelected >= 1 && setStep('checkout')}
              className="inline-flex items-center gap-1.5 font-semibold px-3 py-1.5 border transition disabled:opacity-40"
              style={{
                backgroundColor: step === 'checkout' ? 'var(--site-primary)' : 'transparent',
                color: step === 'checkout' ? 'var(--site-bg)' : 'var(--site-primary)',
                borderColor: 'color-mix(in srgb, var(--site-primary) 22%, transparent)',
              }}
            >
              <span>02. Guest Details &amp; Payment</span>
            </button>
          </div>

          <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-normal tracking-tight" style={{ fontFamily: 'var(--site-heading-font)' }}>
            {step === 'rooms' ? 'Choose Your Dates & Suite(s)' : 'Complete Your Reservation'}
          </h1>
        </div>

        {step === 'rooms' ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] uppercase tracking-[0.16em] opacity-60 mr-1">Quick Stay:</span>
            {[1, 2, 3, 5, 7].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setCheckOutDate(addDaysISO(checkInDate, n))}
                className="px-3 py-1.5 text-xs font-semibold border transition"
                style={{
                  backgroundColor: nights === n ? 'var(--site-primary)' : 'transparent',
                  color: nights === n ? 'var(--site-bg)' : 'var(--site-primary)',
                  borderColor: 'color-mix(in srgb, var(--site-primary) 20%, transparent)',
                }}
              >
                {n}N
              </button>
            ))}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setStep('rooms')}
            className="self-start lg:self-auto px-4 py-2.5 text-xs uppercase tracking-[0.15em] font-semibold border inline-flex items-center gap-2 hover:opacity-75 transition"
            style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 25%, transparent)' }}
          >
            <ArrowLeft size={14} /> Change Rooms or Dates
          </button>
        )}
      </div>

      {/* Step 1 Date & Search Strip (Compact Editable Summary shown in Step 2) */}
      {step === 'rooms' && (
        <div
          className="p-4 sm:p-5 border grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 items-end"
          style={{
            backgroundColor: 'var(--site-surface)',
            borderColor: 'color-mix(in srgb, var(--site-primary) 14%, transparent)',
          }}
        >
          <div>
            <label className="block text-[10px] uppercase tracking-[0.18em] font-semibold opacity-65 mb-1.5">
              Check-In Date
            </label>
            <div className="flex items-center gap-2 bg-white px-3 h-11 border" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 15%, transparent)' }}>
              <Calendar size={14} className="opacity-60 shrink-0" />
              <input
                type="date"
                min={today}
                value={checkInDate}
                onChange={(e) => {
                  const nextIn = e.target.value;
                  setCheckInDate(nextIn);
                  if (nextIn >= checkOutDate) {
                    setCheckOutDate(addDaysISO(nextIn, 1));
                  }
                }}
                className="w-full bg-transparent text-sm font-medium outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-[0.18em] font-semibold opacity-65 mb-1.5">
              Check-Out ({nights} {nights === 1 ? 'Night' : 'Nights'})
            </label>
            <div className="flex items-center gap-2 bg-white px-3 h-11 border" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 15%, transparent)' }}>
              <Calendar size={14} className="opacity-60 shrink-0" />
              <input
                type="date"
                min={addDaysISO(checkInDate, 1)}
                value={checkOutDate}
                onChange={(e) => setCheckOutDate(e.target.value)}
                className="w-full bg-transparent text-sm font-medium outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-[0.18em] font-semibold opacity-65 mb-1.5">
              Adults
            </label>
            <select
              value={adults}
              onChange={(e) => setAdults(Number(e.target.value))}
              className="w-full bg-white px-3 h-11 border text-sm font-medium outline-none"
              style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 15%, transparent)' }}
            >
              {[1, 2, 3, 4, 5, 6, 8, 10, 12, 16].map((n) => (
                <option key={n} value={n}>{n} {n === 1 ? 'Adult' : 'Adults'}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-[0.18em] font-semibold opacity-65 mb-1.5">
              Children
            </label>
            <select
              value={children}
              onChange={(e) => setChildren(Number(e.target.value))}
              className="w-full bg-white px-3 h-11 border text-sm font-medium outline-none"
              style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 15%, transparent)' }}
            >
              {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>{n} {n === 1 ? 'Child' : 'Children'}</option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2 lg:col-span-1">
            <label className="block text-[10px] uppercase tracking-[0.18em] font-semibold opacity-65 mb-1.5">
              Meal Plan
            </label>
            <select
              value={mealPlan}
              onChange={(e) => setMealPlan(e.target.value)}
              className="w-full bg-white px-3 h-11 border text-sm font-medium outline-none"
              style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 15%, transparent)' }}
            >
              {enabledMealPlans.map((mp) => (
                <option key={mp.code} value={mp.code}>
                  {mp.label || mp.code} {mp.ratePerRoomNight > 0 ? `(+${formatCurrencyINR(mp.ratePerRoomNight)}/rm/nt)` : '(Included)'}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {availError && (
        <div className="p-4 border border-rose-300 bg-rose-50 text-rose-800 text-sm flex items-center gap-2">
          <AlertCircle size={16} /> {availError}
        </div>
      )}

      {/* Main 12-Col Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* LEFT COLUMN (Step 1 = Room List | Step 2 = Guest Registration Form RIGHT AT TOP) */}
        <div className="lg:col-span-7 space-y-6">
          {step === 'rooms' ? (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xl sm:text-2xl font-normal" style={{ fontFamily: 'var(--site-heading-font)' }}>
                  Available Room Categories
                </h2>
                {loadingAvail && (
                  <span className="text-xs uppercase tracking-[0.14em] opacity-60">Refreshing live rooms...</span>
                )}
              </div>

              {totalRoomsSelected > 1 && (
                <div
                  className="p-3.5 border flex items-center justify-between gap-3 text-xs"
                  style={{
                    backgroundColor: 'var(--site-surface)',
                    borderColor: 'var(--site-accent)',
                  }}
                >
                  <div className="flex items-start gap-2.5">
                    <Users size={15} className="shrink-0 mt-0.5" style={{ color: 'var(--site-accent)' }} />
                    <div>
                      <span className="font-semibold uppercase tracking-[0.12em]" style={{ color: 'var(--site-accent)' }}>
                        Multi-Room Group Booking ({totalRoomsSelected} Suites)
                      </span>
                      <span className="block opacity-75 mt-0.5">
                        All suites will be reserved together under one Group Reference in the hotel front desk system.
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {sortedCatalog.length === 0 ? (
                <div className="p-8 border text-center text-sm opacity-75" style={{ backgroundColor: 'var(--site-surface)' }}>
                  No room categories found for this property yet.
                </div>
              ) : (
                <div className="space-y-4">
                  {sortedCatalog.map((room, idx) => {
                    const qty = quantities[room.roomType] || 0;
                    const avail = room.availableCount || 0;
                    const rate = Number(room.nightlyRate) || 0;
                    const isBookable = avail > 0 && rate > 0;
                    const photo = resolveMedia(room.images?.[0], getRoomDefaultImage(idx));
                    const sizeText = formatRoomSize(room.sizeSqFt);

                    return (
                      <div
                        key={room.roomType}
                        className="border grid grid-cols-1 sm:grid-cols-12 overflow-hidden transition-all"
                        style={{
                          backgroundColor: qty > 0 ? 'var(--site-surface)' : 'var(--site-bg)',
                          borderColor: qty > 0 ? 'var(--site-accent)' : 'color-mix(in srgb, var(--site-primary) 15%, transparent)',
                        }}
                      >
                        <div className="sm:col-span-4 h-44 sm:h-auto sm:min-h-[175px] sm:max-h-[210px] bg-black/5">
                          <img
                            src={photo}
                            alt={room.displayName || room.roomType}
                            className="w-full h-full object-cover"
                          />
                        </div>

                        <div className="sm:col-span-8 p-5 flex flex-col justify-between gap-4">
                          <div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[10px] uppercase tracking-[0.18em]" style={{ color: 'var(--site-accent)' }}>
                                {room.categoryTag || room.roomType}
                              </span>
                              <span
                                className={`text-[11px] font-semibold px-2 py-0.5 border ${
                                  avail > 0
                                    ? 'text-emerald-900 bg-emerald-950/5 border-emerald-900/20'
                                    : 'text-rose-800 bg-rose-50 border-rose-200'
                                }`}
                              >
                                {avail > 0 ? `${avail} available` : 'Sold out'}
                              </span>
                            </div>

                            <h3 className="text-xl font-normal mt-1" style={{ fontFamily: 'var(--site-heading-font)' }}>
                              {room.displayName || room.roomType}
                            </h3>

                            <div className="flex flex-wrap gap-2.5 text-xs opacity-65 mt-1.5">
                              {sizeText && <span>{sizeText}</span>}
                              {room.bedType && <span>• {room.bedType}</span>}
                              <span>• Max {room.maxGuests || 2} Guests</span>
                            </div>

                            {room.description && (
                              <p className="text-xs opacity-75 mt-2 line-clamp-2 leading-relaxed">{room.description}</p>
                            )}
                          </div>

                          <div className="flex items-center justify-between gap-4 pt-3 border-t" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 10%, transparent)' }}>
                            {rate > 0 ? (
                              <div>
                                <span className="text-xl font-semibold">{formatCurrencyINR(rate)}</span>
                                <span className="text-xs opacity-60"> / room / night</span>
                              </div>
                            ) : (
                              <div className="text-xs font-semibold opacity-70">Tariff on Request</div>
                            )}

                            {isBookable ? (
                              <div className="flex items-center border bg-white" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 20%, transparent)' }}>
                                <button
                                  type="button"
                                  onClick={() => updateRoomQty(room.roomType, -1, avail)}
                                  disabled={qty === 0}
                                  className="p-2.5 disabled:opacity-30 hover:bg-stone-100 transition"
                                  aria-label="Decrease rooms"
                                >
                                  <Minus size={14} />
                                </button>
                                <span className="px-4 text-sm font-semibold min-w-[44px] text-center">
                                  {qty}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => updateRoomQty(room.roomType, 1, avail)}
                                  disabled={qty >= avail}
                                  className="p-2.5 disabled:opacity-30 hover:bg-stone-100 transition"
                                  aria-label="Increase rooms"
                                >
                                  <Plus size={14} />
                                </button>
                              </div>
                            ) : rate <= 0 && deskPhone ? (
                              <a
                                href={`tel:${deskPhone}`}
                                className="px-3.5 py-2 text-[11px] uppercase tracking-[0.14em] font-semibold border hover:opacity-75 transition inline-flex items-center gap-1.5"
                                style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 24%, transparent)' }}
                              >
                                <Phone size={12} /> Inquire Desk
                              </a>
                            ) : (
                              <span className="text-xs opacity-50 italic">Unavailable</span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          ) : (
            /* STEP 2: PRIMARY GUEST REGISTRATION FORM IMMEDIATELY AT TOP */
            <section className="space-y-5">
              {/* Compact Stay Summary Pill Strip */}
              <div
                className="p-4 border flex flex-wrap items-center justify-between gap-3 text-xs"
                style={{
                  backgroundColor: 'var(--site-surface)',
                  borderColor: 'color-mix(in srgb, var(--site-primary) 14%, transparent)',
                }}
              >
                <div className="space-y-0.5">
                  <div className="font-semibold text-sm">
                    {formatShortDate(checkInDate)} → {formatShortDate(checkOutDate)} ({nights} {nights === 1 ? 'Night' : 'Nights'})
                  </div>
                  <div className="opacity-75">
                    {selectedLines.map((l) => `${l.qty}x ${l.displayName || l.roomType}`).join(' + ')} • {adults} Adults{children ? `, ${children} Children` : ''} • {mealPlan}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setStep('rooms')}
                  className="text-[11px] uppercase tracking-[0.14em] font-semibold underline opacity-80 hover:opacity-100"
                >
                  Edit Selection
                </button>
              </div>

              <div
                className="border p-6 sm:p-8 space-y-5"
                style={{
                  backgroundColor: 'var(--site-surface)',
                  borderColor: 'color-mix(in srgb, var(--site-primary) 16%, transparent)',
                }}
              >
                <div>
                  <div className="text-[10px] uppercase tracking-[0.2em]" style={{ color: 'var(--site-accent)' }}>
                    Required For Instant Voucher
                  </div>
                  <h2 className="text-2xl font-normal mt-0.5" style={{ fontFamily: 'var(--site-heading-font)' }}>
                    Guest Registration Details
                  </h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] uppercase tracking-[0.16em] font-semibold opacity-70 mb-1.5">
                      Primary Guest Full Name *
                    </label>
                    <input
                      type="text"
                      autoFocus
                      placeholder="As per Government Photo ID"
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      className="w-full h-11 px-3.5 border bg-white text-sm outline-none"
                      style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 20%, transparent)' }}
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] uppercase tracking-[0.16em] font-semibold opacity-70 mb-1.5">
                      Mobile Number (WhatsApp / SMS) *
                    </label>
                    <input
                      type="tel"
                      placeholder="10-digit mobile number"
                      value={guestPhone}
                      onChange={(e) => setGuestPhone(e.target.value)}
                      className="w-full h-11 px-3.5 border bg-white text-sm outline-none"
                      style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 20%, transparent)' }}
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] uppercase tracking-[0.16em] font-semibold opacity-70 mb-1.5">
                      Email Address (For Voucher Copy)
                    </label>
                    <input
                      type="email"
                      placeholder="guest@example.com"
                      value={guestEmail}
                      onChange={(e) => setGuestEmail(e.target.value)}
                      className="w-full h-11 px-3.5 border bg-white text-sm outline-none"
                      style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 20%, transparent)' }}
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] uppercase tracking-[0.16em] font-semibold opacity-70 mb-1.5">
                      City &amp; Estimated Arrival
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="City"
                        value={guestCity}
                        onChange={(e) => setGuestCity(e.target.value)}
                        className="w-full h-11 px-3 border bg-white text-sm outline-none"
                        style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 20%, transparent)' }}
                      />
                      <input
                        type="text"
                        placeholder="02:00 PM"
                        value={expectedArrivalTime}
                        onChange={(e) => setExpectedArrivalTime(e.target.value)}
                        className="w-full h-11 px-3 border bg-white text-sm outline-none"
                        style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 20%, transparent)' }}
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] uppercase tracking-[0.16em] font-semibold opacity-70 mb-1.5">
                    Special Requests / Airport Transfer / Bed Preference
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Early check-in request, quiet floor, airport pickup details..."
                    value={specialRequests}
                    onChange={(e) => setSpecialRequests(e.target.value)}
                    className="w-full p-3.5 border bg-white text-sm outline-none"
                    style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 20%, transparent)' }}
                  />
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => setShowCorporate((prev) => !prev)}
                    className="text-xs font-semibold underline opacity-75 hover:opacity-100"
                  >
                    {showCorporate ? 'Hide Corporate GST Billing Fields' : '+ Travelling for Work? Add Company GSTIN'}
                  </button>
                  {showCorporate && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-3">
                      <input
                        type="text"
                        placeholder="Registered Company Name"
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                        className="w-full h-11 px-3.5 border bg-white text-sm outline-none"
                      />
                      <input
                        type="text"
                        placeholder="15-digit Company GSTIN"
                        value={gstin}
                        onChange={(e) => setGstin(e.target.value.toUpperCase())}
                        className="w-full h-11 px-3.5 border bg-white text-sm font-mono uppercase outline-none"
                      />
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>

        {/* RIGHT STICKY RESERVATION FOLIO */}
        <aside className="lg:col-span-5 lg:sticky lg:top-24">
          <div
            className="border p-6 sm:p-7 space-y-5 shadow-sm"
            style={{
              backgroundColor: 'var(--site-surface)',
              borderColor: 'color-mix(in srgb, var(--site-primary) 16%, transparent)',
            }}
          >
            <div className="border-b pb-4 flex items-center justify-between gap-3" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)' }}>
              <div>
                <div className="text-[10px] uppercase tracking-[0.2em]" style={{ color: 'var(--site-accent)' }}>
                  Reservation Folio
                </div>
                <h3 className="text-2xl font-normal mt-0.5" style={{ fontFamily: 'var(--site-heading-font)' }}>
                  Stay Summary
                </h3>
              </div>
              <div className="text-right text-xs opacity-75">
                <div className="font-semibold">
                  {formatShortDate(checkInDate)} → {formatShortDate(checkOutDate)}
                </div>
                <div>{nights} {nights === 1 ? 'Night' : 'Nights'} • {adults} Adults</div>
              </div>
            </div>

            {selectedLines.length === 0 ? (
              <div className="py-8 px-4 text-center text-sm opacity-70 border border-dashed" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 20%, transparent)' }}>
                Select at least one room using the <strong>+</strong> button to calculate your stay tariff and proceed.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-2.5 text-sm">
                  {selectedLines.map((line) => (
                    <div key={line.roomType} className="flex justify-between gap-2">
                      <span>
                        <strong className="font-semibold">{line.qty} &times;</strong> {line.displayName || line.roomType}
                        <span className="block text-xs opacity-60">
                          {formatCurrencyINR(line.nightlyRate)} &times; {nights}N
                        </span>
                      </span>
                      <span className="font-semibold">
                        {formatCurrencyINR(line.nightlyRate * line.qty * nights)}
                      </span>
                    </div>
                  ))}

                  {quote.mealCharges > 0 && (
                    <div className="flex justify-between gap-2 pt-2 border-t" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 8%, transparent)' }}>
                      <span>Meal Plan ({mealPlan})</span>
                      <span className="font-semibold">{formatCurrencyINR(quote.mealCharges)}</span>
                    </div>
                  )}

                  {selectedLines.length > 0 && adults > totalGuestCapacitySelected && (
                    <div className="p-2.5 border border-amber-300 bg-amber-50 text-amber-900 text-xs">
                      Advisory: {adults} adults exceed standard suite capacity ({totalGuestCapacitySelected} guests). Extra bed charges may apply at check-in, or consider adding a room.
                    </div>
                  )}

                  {quote.gstEnabled && quote.taxAmount > 0 && (
                    <div className="flex justify-between gap-2 text-xs opacity-80">
                      <span>
                        GST ({quote.gstRate}% {quote.taxInclusive ? 'Included in Rate' : 'CGST + SGST'})
                      </span>
                      <span>{formatCurrencyINR(quote.taxAmount)}</span>
                    </div>
                  )}
                </div>

                <div className="border-t pt-4 flex items-baseline justify-between" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 15%, transparent)' }}>
                  <span className="text-xs uppercase tracking-[0.14em] font-semibold">Total Stay Value</span>
                  <span className="text-2xl font-semibold" style={{ fontFamily: 'var(--site-heading-font)' }}>
                    {formatCurrencyINR(quote.grandTotal)}
                  </span>
                </div>

                {step === 'rooms' ? (
                  /* STEP 1 PRIMARY CTA: Clean step progression */
                  <div className="space-y-3 pt-1">
                    {submitError && (
                      <div className="p-3 border border-rose-300 bg-rose-50 text-rose-800 text-xs flex items-start gap-2">
                        <AlertCircle size={14} className="shrink-0 mt-0.5" />
                        <span>{submitError}</span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={handleContinueToCheckout}
                      className="w-full py-4 px-5 text-xs uppercase tracking-[0.16em] font-semibold transition hover:opacity-90 flex items-center justify-center gap-2"
                      style={{ backgroundColor: 'var(--site-primary)', color: 'var(--site-bg)' }}
                    >
                      <span>Continue to Guest Details</span>
                      <ArrowRight size={14} />
                    </button>
                    <div className="flex items-center justify-center gap-2 text-[11px] opacity-65">
                      <CheckCircle2 size={13} style={{ color: 'var(--site-accent)' }} />
                      Instant Voucher • Free Direct Support
                    </div>
                  </div>
                ) : (
                  /* STEP 2 PAYMENT & CONFIRMATION CONTROLS */
                  <div className="space-y-4 pt-1">
                    {razorpayReady && advancePercent < 100 && allowFullPayment && (
                      <div className="space-y-2">
                        <div className="text-[10px] uppercase tracking-[0.16em] font-semibold opacity-65">
                          Online Payment Option
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setPayOption('advance')}
                            className="p-3 border text-left transition"
                            style={{
                              backgroundColor: payOption === 'advance' ? 'var(--site-bg)' : 'transparent',
                              borderColor: payOption === 'advance' ? 'var(--site-accent)' : 'color-mix(in srgb, var(--site-primary) 16%, transparent)',
                            }}
                          >
                            <div className="text-xs font-semibold">Pay {advancePercent}% Deposit</div>
                            <div className="text-[11px] opacity-70 mt-0.5">Pay rest at check-in</div>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPayOption('full')}
                            className="p-3 border text-left transition"
                            style={{
                              backgroundColor: payOption === 'full' ? 'var(--site-bg)' : 'transparent',
                              borderColor: payOption === 'full' ? 'var(--site-accent)' : 'color-mix(in srgb, var(--site-primary) 16%, transparent)',
                            }}
                          >
                            <div className="text-xs font-semibold">Pay Full 100%</div>
                            <div className="text-[11px] opacity-70 mt-0.5">Zero balance on arrival</div>
                          </button>
                        </div>
                      </div>
                    )}

                    {razorpayReady && (
                      <div className="p-3.5 border text-xs space-y-1" style={{ backgroundColor: 'var(--site-bg)', borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)' }}>
                        <div className="flex justify-between font-semibold text-sm">
                          <span>Payable Now Online</span>
                          <span>{formatCurrencyINR(quote.payableNow)}</span>
                        </div>
                        {quote.balanceAtHotel > 0 && (
                          <div className="flex justify-between opacity-70">
                            <span>Balance at Hotel Check-In</span>
                            <span>{formatCurrencyINR(quote.balanceAtHotel)}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {submitError && (
                      <div className="p-3 border border-rose-300 bg-rose-50 text-rose-800 text-xs flex items-start gap-2">
                        <AlertCircle size={14} className="shrink-0 mt-0.5" />
                        <span>{submitError}</span>
                      </div>
                    )}

                    <div className="space-y-2.5">
                      {razorpayReady && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={handlePayWithRazorpay}
                          className="w-full py-4 px-5 text-xs uppercase tracking-[0.16em] font-semibold transition hover:opacity-90 disabled:opacity-50 flex items-center justify-center gap-2"
                          style={{ backgroundColor: 'var(--site-primary)', color: 'var(--site-bg)' }}
                        >
                          <Lock size={14} />
                          {submitting
                            ? 'Processing Payment...'
                            : `Pay ${formatCurrencyINR(quote.payableNow)} Securely via Razorpay`}
                        </button>
                      )}

                      {allowPayAtHotel && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={handlePayAtHotel}
                          className="w-full py-3.5 px-5 text-xs uppercase tracking-[0.15em] font-semibold border transition hover:opacity-80 disabled:opacity-50 flex items-center justify-center gap-2"
                          style={{
                            borderColor: 'color-mix(in srgb, var(--site-primary) 28%, transparent)',
                            backgroundColor: razorpayReady ? 'transparent' : 'var(--site-primary)',
                            color: razorpayReady ? 'var(--site-primary)' : 'var(--site-bg)',
                          }}
                        >
                          <Building2 size={14} />
                          {submitting ? 'Confirming Reservation...' : 'Confirm Booking • Pay at Hotel'}
                        </button>
                      )}

                      {!razorpayReady && !allowPayAtHotel && (
                        <div className="p-3 border border-amber-300 bg-amber-50 text-amber-900 text-xs">
                          Online checkout is currently being configured by the property. Please contact the hotel desk directly.
                        </div>
                      )}
                    </div>

                    {razorpayReady && (
                      <div className="flex items-center justify-center gap-2 text-[11px] opacity-65 pt-1">
                        <CreditCard size={13} />
                        UPI, Credit/Debit Cards, NetBanking powered by Razorpay
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="border-t pt-3.5 flex items-center justify-between text-[11px] opacity-70" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 10%, transparent)' }}>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck size={13} style={{ color: 'var(--site-accent)' }} />
                Direct Hotel Guarantee
              </span>
              {deskPhone && (
                <a href={`tel:${deskPhone}`} className="underline hover:opacity-100">
                  Help: {deskPhone}
                </a>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
