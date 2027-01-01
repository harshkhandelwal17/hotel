import React, { useState, useEffect } from 'react';
import {
  MapPin, Phone, Mail, Calendar, Users, ArrowRight, CheckCircle2,
  Star, Clock, X, Menu, Search, Maximize2, BedDouble,
  ShieldCheck, MessageCircle, ChevronRight, ChevronLeft,
  Wifi, Coffee, Car, Sparkles, Utensils, Wind
} from 'lucide-react';
import {
  DEFAULT_HOSPITALITY_IMAGES,
  resolveMedia,
  getRoomDefaultImage,
  formatCurrencyINR,
  formatRoomSize,
  toDateInputValue,
  addDaysISO,
} from './siteTheme';

function getAmenityIcon(title = '') {
  const s = title.toLowerCase();
  if (s.includes('wifi') || s.includes('wi-fi') || s.includes('internet')) return Wifi;
  if (s.includes('breakfast') || s.includes('dining') || s.includes('restaurant') || s.includes('food')) return Utensils;
  if (s.includes('coffee') || s.includes('tea') || s.includes('cafe') || s.includes('chai')) return Coffee;
  if (s.includes('park') || s.includes('transfer') || s.includes('pickup') || s.includes('car') || s.includes('valet')) return Car;
  if (s.includes('ac') || s.includes('air') || s.includes('climate')) return Wind;
  return Sparkles;
}

const CONTAINER = 'max-w-[1480px] mx-auto px-4 sm:px-6 lg:px-10 xl:px-12 w-full';

export function PublicNavbar({
  site,
  activePage,
  onNavigate,
  onOpenLookup,
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const brand = site?.brand || {};
  const hotel = site?.hostel || {};
  const contact = site?.contact || {};
  const hotelName = brand.displayName || hotel.name || 'Boutique Hotel';
  const logoSrc = resolveMedia(brand.logoUrl || hotel.logo);
  const phone = contact.phone || hotel.contactNumber;
  const whatsapp = contact.whatsapp || phone;
  const city = contact.city || hotel.city;

  const navLinks = [
    { key: 'home', label: 'Home', path: '' },
    { key: 'rooms', label: 'Rooms & Suites', path: 'rooms' },
    { key: 'amenities', label: 'Experiences', path: 'amenities' },
    { key: 'gallery', label: 'Gallery', path: 'gallery' },
    { key: 'about', label: 'About & Contact', path: 'about' },
  ];

  const handleNav = (path) => {
    setMobileOpen(false);
    onNavigate(path);
  };

  return (
    <>
      {/* Concierge Hospitality Utility Ribbon */}
      <div
        className="text-[11px] border-b"
        style={{
          backgroundColor: 'var(--site-primary)',
          color: 'var(--site-bg)',
          borderColor: 'color-mix(in srgb, var(--site-bg) 12%, transparent)',
        }}
      >
        <div className={`${CONTAINER} h-9 flex items-center justify-between gap-4`}>
          <div className="flex items-center gap-3 min-w-0 opacity-90">
            {city && (
              <span className="inline-flex items-center gap-1.5 truncate">
                <MapPin size={11} className="shrink-0" style={{ color: 'var(--site-accent)' }} />
                <span className="truncate">{city}</span>
              </span>
            )}
            <span className="hidden md:inline opacity-35">•</span>
            <span className="hidden md:inline-flex items-center gap-1.5 whitespace-nowrap">
              <Clock size={11} style={{ color: 'var(--site-accent)' }} />
              Check-In {site?.policies?.checkInTime || hotel.checkInTime || '12:00 PM'} • Check-Out {site?.policies?.checkOutTime || hotel.checkOutTime || '11:00 AM'}
            </span>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <span className="hidden lg:inline text-[10px] uppercase tracking-[0.18em]" style={{ color: 'var(--site-accent)' }}>
              Official Direct Website • Best Rate Guaranteed
            </span>
            {phone && (
              <a href={`tel:${phone}`} className="inline-flex items-center gap-1 hover:opacity-80 transition font-medium whitespace-nowrap">
                <Phone size={11} />
                <span>{phone}</span>
              </a>
            )}
            {whatsapp && (
              <a
                href={`https://wa.me/${String(whatsapp).replace(/\D/g, '')}`}
                target="_blank"
                rel="noreferrer"
                className="hidden sm:inline-flex items-center gap-1 text-emerald-300 hover:text-emerald-200 transition font-medium whitespace-nowrap"
              >
                <MessageCircle size={11} />
                <span>WhatsApp</span>
              </a>
            )}
          </div>
        </div>
      </div>

      {/* Main Sticky Frosted Header */}
      <header
        className="sticky top-0 z-40 border-b backdrop-blur-md transition-colors"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--site-bg) 93%, transparent)',
          borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)',
        }}
      >
        <div className={`${CONTAINER} h-[74px] sm:h-20 flex items-center justify-between gap-4`}>
          <button
            type="button"
            onClick={() => handleNav('')}
            className="flex items-center gap-3 text-left min-w-0"
          >
            {logoSrc ? (
              <img
                src={logoSrc}
                alt={hotelName}
                className="w-10 h-10 sm:w-11 sm:h-11 object-cover border shrink-0"
                style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 16%, transparent)' }}
              />
            ) : (
              <div
                className="w-10 h-10 sm:w-11 sm:h-11 flex items-center justify-center border text-sm font-semibold tracking-wider shrink-0"
                style={{
                  borderColor: 'var(--site-accent)',
                  color: 'var(--site-accent)',
                  fontFamily: 'var(--site-heading-font)',
                }}
              >
                {hotelName.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div
                className="text-base sm:text-xl font-medium tracking-tight leading-none truncate"
                style={{ fontFamily: 'var(--site-heading-font)', color: 'var(--site-primary)' }}
              >
                {hotelName}
              </div>
              {(contact.city || hotel.city || brand.badgeText) && (
                <div className="text-[10px] uppercase tracking-[0.18em] opacity-60 mt-1 hidden sm:block max-w-[240px] truncate">
                  {contact.city || hotel.city || brand.badgeText}
                </div>
              )}
            </div>
          </button>

          <nav className="hidden lg:flex items-center gap-6 xl:gap-8">
            {navLinks.map((link) => {
              const isActive = activePage === link.key;
              return (
                <button
                  key={link.key}
                  type="button"
                  onClick={() => handleNav(link.path)}
                  className="text-[11px] uppercase tracking-[0.16em] font-semibold py-1.5 border-b transition-all whitespace-nowrap"
                  style={{
                    color: isActive ? 'var(--site-primary)' : 'color-mix(in srgb, var(--site-primary) 68%, transparent)',
                    borderColor: isActive ? 'var(--site-accent)' : 'transparent',
                  }}
                >
                  {link.label}
                </button>
              );
            })}
          </nav>

          <div className="hidden lg:flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenLookup}
              className="text-[11px] uppercase tracking-[0.14em] font-semibold px-3 py-2 opacity-75 hover:opacity-100 transition flex items-center gap-1.5 whitespace-nowrap"
            >
              <Search size={13} />
              My Booking
            </button>
            <button
              type="button"
              onClick={() => handleNav('book')}
              className="px-5 py-2.5 text-[11px] uppercase tracking-[0.16em] font-semibold transition-all hover:opacity-90 flex items-center gap-2 whitespace-nowrap"
              style={{
                backgroundColor: 'var(--site-primary)',
                color: 'var(--site-bg)',
              }}
            >
              Book Direct
              <ArrowRight size={13} />
            </button>
          </div>

          <div className="flex lg:hidden items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleNav('book')}
              className="px-3.5 py-2 text-[10px] uppercase tracking-[0.14em] font-semibold whitespace-nowrap"
              style={{ backgroundColor: 'var(--site-primary)', color: 'var(--site-bg)' }}
            >
              Book Direct
            </button>
            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              className="p-2 border"
              style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 18%, transparent)' }}
              aria-label="Toggle Menu"
            >
              {mobileOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div
            className="lg:hidden border-t px-5 py-5 space-y-2.5"
            style={{
              backgroundColor: 'var(--site-bg)',
              borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)',
            }}
          >
            {navLinks.map((link) => (
              <button
                key={link.key}
                type="button"
                onClick={() => handleNav(link.path)}
                className="block w-full text-left py-2.5 text-xs uppercase tracking-[0.16em] border-b"
                style={{
                  borderColor: 'color-mix(in srgb, var(--site-primary) 8%, transparent)',
                  fontWeight: activePage === link.key ? 700 : 500,
                }}
              >
                {link.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onOpenLookup();
              }}
              className="block w-full text-left py-2.5 text-xs uppercase tracking-[0.16em] opacity-80"
            >
              Find My Booking / Voucher
            </button>
          </div>
        )}
      </header>
    </>
  );
}

export function MobileFloatingBookBar({ lowestRate, onBook }) {
  return (
    <div
      className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t px-4 py-3 flex items-center justify-between gap-3 backdrop-blur-lg shadow-2xl"
      style={{
        backgroundColor: 'color-mix(in srgb, var(--site-bg) 96%, transparent)',
        borderColor: 'color-mix(in srgb, var(--site-primary) 16%, transparent)',
      }}
    >
      <div className="min-w-0">
        <div className="text-[10px] uppercase tracking-[0.16em] opacity-65">Direct Best Rate</div>
        <div className="text-sm sm:text-base font-semibold truncate">
          {lowestRate > 0 ? `From ${formatCurrencyINR(lowestRate)} / night` : 'Instant Room Availability'}
        </div>
      </div>
      <button
        type="button"
        onClick={onBook}
        className="px-4 py-2.5 text-[11px] uppercase tracking-[0.15em] font-semibold flex items-center gap-1.5 shrink-0"
        style={{ backgroundColor: 'var(--site-primary)', color: 'var(--site-bg)' }}
      >
        Book Stay <ArrowRight size={13} />
      </button>
    </div>
  );
}

export function PublicFooter({ site, onNavigate, onOpenLookup }) {
  const brand = site?.brand || {};
  const contact = site?.contact || {};
  const hotel = site?.hostel || {};
  const hotelName = brand.displayName || hotel.name || 'Boutique Hotel';
  const addressLine = [contact.address || hotel.address, contact.city || hotel.city, contact.pincode || hotel.pincode]
    .filter(Boolean)
    .join(', ');

  return (
    <footer
      className="pt-14 sm:pt-16 pb-24 lg:pb-10 border-t"
      style={{
        backgroundColor: 'var(--site-primary)',
        color: 'var(--site-bg)',
        borderColor: 'color-mix(in srgb, var(--site-bg) 12%, transparent)',
      }}
    >
      <div className={CONTAINER}>
        <div className="grid grid-cols-1 md:grid-cols-12 gap-10 pb-12 border-b border-white/10">
          <div className="md:col-span-5 space-y-4">
            <div className="text-[11px] uppercase tracking-[0.22em]" style={{ color: 'var(--site-accent)' }}>
              {brand.badgeText || 'Direct Hotel Sanctuary'}
            </div>
            <h3
              className="text-2xl sm:text-3xl font-normal tracking-tight"
              style={{ fontFamily: 'var(--site-heading-font)' }}
            >
              {hotelName}
            </h3>
            <p className="text-sm leading-relaxed opacity-75 max-w-md">
              {site?.hero?.subtitle || brand.tagline || 'Thoughtful hospitality, restful suites, and genuine local warmth.'}
            </p>
            {(contact.instagramUrl || contact.facebookUrl) && (
              <div className="flex flex-wrap items-center gap-3 pt-1">
                {/^https?:\/\//i.test(contact.instagramUrl || '') && (
                  <a
                    href={contact.instagramUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3.5 py-1.5 border border-white/15 hover:border-white/40 transition text-[11px] uppercase tracking-[0.16em]"
                  >
                    Instagram
                  </a>
                )}
                {/^https?:\/\//i.test(contact.facebookUrl || '') && (
                  <a
                    href={contact.facebookUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3.5 py-1.5 border border-white/15 hover:border-white/40 transition text-[11px] uppercase tracking-[0.16em]"
                  >
                    Facebook
                  </a>
                )}
              </div>
            )}
          </div>

          <div className="md:col-span-3 space-y-3">
            <div className="text-[11px] uppercase tracking-[0.2em] opacity-60">Explore</div>
            <ul className="space-y-2.5 text-sm">
              <li>
                <button type="button" onClick={() => onNavigate('')} className="opacity-80 hover:opacity-100 transition">
                  Overview
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('rooms')} className="opacity-80 hover:opacity-100 transition">
                  Rooms &amp; Suites
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('amenities')} className="opacity-80 hover:opacity-100 transition">
                  Dining &amp; Experiences
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('gallery')} className="opacity-80 hover:opacity-100 transition">
                  Visual Gallery
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate('about')} className="opacity-80 hover:opacity-100 transition">
                  Policies &amp; Contact
                </button>
              </li>
              <li>
                <button type="button" onClick={onOpenLookup} className="opacity-80 hover:opacity-100 transition">
                  Retrieve Booking Voucher
                </button>
              </li>
            </ul>
          </div>

          <div className="md:col-span-4 space-y-3">
            <div className="text-[11px] uppercase tracking-[0.2em] opacity-60">Reservations Desk</div>
            <div className="space-y-2.5 text-sm opacity-85">
              {addressLine && (
                <div className="flex items-start gap-2.5">
                  <MapPin size={15} className="shrink-0 mt-1 opacity-70" />
                  <span>{addressLine}</span>
                </div>
              )}
              {(contact.phone || hotel.contactNumber) && (
                <a
                  href={`tel:${contact.phone || hotel.contactNumber}`}
                  className="flex items-center gap-2.5 hover:opacity-100"
                >
                  <Phone size={15} className="shrink-0 opacity-70" />
                  <span>{contact.phone || hotel.contactNumber}</span>
                </a>
              )}
              {(contact.email || hotel.email) && (
                <a
                  href={`mailto:${contact.email || hotel.email}`}
                  className="flex items-center gap-2.5 hover:opacity-100 break-all"
                >
                  <Mail size={15} className="shrink-0 opacity-70" />
                  <span>{contact.email || hotel.email}</span>
                </a>
              )}
            </div>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => onNavigate('book')}
                className="px-5 py-2.5 text-[11px] uppercase tracking-[0.16em] font-semibold transition inline-flex items-center gap-2 hover:opacity-90"
                style={{ backgroundColor: 'var(--site-accent)', color: '#FFFFFF' }}
              >
                Check Direct Rates
                <ArrowRight size={13} />
              </button>
            </div>
          </div>
        </div>

        <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
          <div className="opacity-65 text-center sm:text-left">
            &copy; {new Date().getFullYear()} {hotelName}. All Rights Reserved.
          </div>
          <div className="flex items-center gap-2 opacity-85">
            <ShieldCheck size={14} style={{ color: 'var(--site-accent)' }} />
            <span>
              Powered by{' '}
              <a
                href="https://nexisparkx.com"
                target="_blank"
                rel="noreferrer"
                className="font-semibold tracking-wide underline decoration-white/30 hover:decoration-white"
                style={{ color: 'var(--site-accent)' }}
              >
                NexisparkX
              </a>
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}

export function BookingLookupModal({ open, onClose, onLookup }) {
  const [resNumber, setResNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [errMsg, setErrMsg] = useState('');

  if (!open) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    const cleanPhone = phone.replace(/\D/g, '').slice(-10);
    if (!resNumber.trim()) return;
    if (cleanPhone.length < 10) {
      setErrMsg('Please enter the 10-digit registered mobile number.');
      return;
    }
    setErrMsg('');
    onLookup(resNumber.trim().toUpperCase(), cleanPhone);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div
        className="w-full max-w-md border p-6 sm:p-8 shadow-2xl relative"
        style={{
          backgroundColor: 'var(--site-bg)',
          color: 'var(--site-primary)',
          borderColor: 'color-mix(in srgb, var(--site-primary) 16%, transparent)',
        }}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 opacity-60 hover:opacity-100"
          aria-label="Close"
        >
          <X size={18} />
        </button>

        <div className="text-[11px] uppercase tracking-[0.2em]" style={{ color: 'var(--site-accent)' }}>
          Guest Self-Service
        </div>
        <h3 className="text-2xl font-normal mt-1" style={{ fontFamily: 'var(--site-heading-font)' }}>
          Find Your Booking Voucher
        </h3>
        <p className="text-sm opacity-75 mt-1.5">
          Enter your Reservation ID (e.g. WEB-...) to view confirmation details or download your PDF voucher.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="block text-[11px] uppercase tracking-[0.14em] font-semibold mb-1.5 opacity-75">
              Reservation Reference *
            </label>
            <input
              type="text"
              required
              placeholder="e.g. WEB-20261220-AB12"
              value={resNumber}
              onChange={(e) => setResNumber(e.target.value)}
              className="w-full h-11 px-3.5 border bg-white text-sm uppercase font-mono outline-none"
              style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 20%, transparent)' }}
            />
          </div>
          <div>
            <label className="block text-[11px] uppercase tracking-[0.14em] font-semibold mb-1.5 opacity-75">
              Registered Mobile Number *
            </label>
            <input
              type="tel"
              required
              placeholder="10-digit mobile number"
              value={phone}
              onChange={(e) => {
                setErrMsg('');
                setPhone(e.target.value);
              }}
              className="w-full h-11 px-3.5 border bg-white text-sm outline-none"
              style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 20%, transparent)' }}
            />
          </div>
          {errMsg && <div className="text-xs text-rose-700 font-medium">{errMsg}</div>}
          <button
            type="submit"
            className="w-full h-11 text-xs uppercase tracking-[0.16em] font-semibold transition hover:opacity-90"
            style={{ backgroundColor: 'var(--site-primary)', color: 'var(--site-bg)' }}
          >
            Retrieve Voucher
          </button>
        </form>
      </div>
    </div>
  );
}

export function RoomDetailModal({ room, roomIndex = 0, onClose, onReserve }) {
  const [activePhoto, setActivePhoto] = useState(0);
  useEffect(() => {
    setActivePhoto(0);
  }, [room]);
  if (!room) return null;

  const photos = (room.images?.length > 0 ? room.images : [getRoomDefaultImage(roomIndex)])
    .map((url) => resolveMedia(url, getRoomDefaultImage(roomIndex)));

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div
        className="w-full max-w-4xl border overflow-hidden shadow-2xl my-auto"
        style={{
          backgroundColor: 'var(--site-bg)',
          color: 'var(--site-primary)',
          borderColor: 'color-mix(in srgb, var(--site-primary) 16%, transparent)',
        }}
      >
        <div className={`grid grid-cols-1 ${photos.length > 0 ? 'md:grid-cols-12' : ''}`}>
          {photos.length > 0 && (
          <div className="md:col-span-7 relative bg-black/10 h-64 sm:h-80 md:h-[440px]">
            <img
              src={photos[activePhoto] || photos[0]}
              alt={room.displayName || room.roomType}
              className="w-full h-full object-cover"
            />
            {photos.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setActivePhoto((p) => (p - 1 + photos.length) % photos.length)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 p-2 bg-black/50 text-white hover:bg-black/75 transition"
                  aria-label="Previous Photo"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => setActivePhoto((p) => (p + 1) % photos.length)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-2 bg-black/50 text-white hover:bg-black/75 transition"
                  aria-label="Next Photo"
                >
                  <ChevronRight size={16} />
                </button>
                <div className="absolute bottom-3 left-3 right-3 flex gap-2 overflow-x-auto">
                  {photos.map((src, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setActivePhoto(idx)}
                      className={`w-16 h-12 overflow-hidden border-2 shrink-0 ${
                        idx === activePhoto ? 'border-white' : 'border-white/40 opacity-75'
                      }`}
                    >
                      <img src={src} alt="" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
          )}

          <div className={`${photos.length > 0 ? 'md:col-span-5' : ''} p-6 sm:p-8 flex flex-col justify-between relative`}>
            <button
              type="button"
              onClick={onClose}
              className="absolute top-4 right-4 p-1.5 opacity-60 hover:opacity-100"
              aria-label="Close"
            >
              <X size={18} />
            </button>

            <div>
              <div className="text-[11px] uppercase tracking-[0.2em]" style={{ color: 'var(--site-accent)' }}>
                {room.categoryTag || room.roomType}
              </div>
              <h3 className="text-2xl sm:text-3xl font-normal mt-1 pr-6" style={{ fontFamily: 'var(--site-heading-font)' }}>
                {room.displayName || room.roomType}
              </h3>

              <div className="flex flex-wrap gap-3 text-xs opacity-75 mt-4 pb-4 border-b border-black/10">
                {room.sizeSqFt && (
                  <span className="inline-flex items-center gap-1.5">
                    <Maximize2 size={13} /> {formatRoomSize(room.sizeSqFt)}
                  </span>
                )}
                {room.bedType && (
                  <span className="inline-flex items-center gap-1.5">
                    <BedDouble size={13} /> {room.bedType}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <Users size={13} /> Up to {room.maxGuests || 2} Guests
                </span>
              </div>

              {room.description && (
                <p className="text-sm leading-relaxed opacity-85 mt-4">{room.description}</p>
              )}

              {room.amenities?.length > 0 && (
                <div className="mt-5">
                  <div className="text-[11px] uppercase tracking-[0.16em] font-semibold opacity-65 mb-2">
                    In-Room Privileges
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {room.amenities.map((am, idx) => (
                      <span
                        key={idx}
                        className="text-xs px-2.5 py-1 border"
                        style={{
                          backgroundColor: 'var(--site-surface)',
                          borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)',
                        }}
                      >
                        {am}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="mt-6 pt-5 border-t border-black/10 flex items-end justify-between gap-4">
              <div>
                <div className="text-[10px] uppercase tracking-[0.16em] opacity-60">Direct Nightly Rate</div>
                <div className="text-2xl font-semibold" style={{ fontFamily: 'var(--site-heading-font)' }}>
                  {formatCurrencyINR(room.nightlyRate)}
                  <span className="text-xs font-sans font-normal opacity-65"> / night</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onReserve(room)}
                className="px-5 py-3 text-xs uppercase tracking-[0.15em] font-semibold transition hover:opacity-90 shrink-0"
                style={{ backgroundColor: 'var(--site-primary)', color: 'var(--site-bg)' }}
              >
                Reserve Suite
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function EditorialRoomCard({ room, idx, onSelectRoom, onStartBooking }) {
  const photos = (room.images?.length > 0 ? room.images : [getRoomDefaultImage(idx)])
    .map((u) => resolveMedia(u, getRoomDefaultImage(idx)));
  const [photoIdx, setPhotoIdx] = useState(0);

  return (
    <article
      className="border flex flex-col justify-between h-full group transition-all"
      style={{
        backgroundColor: 'var(--site-bg)',
        borderColor: 'color-mix(in srgb, var(--site-primary) 14%, transparent)',
      }}
    >
      <div>
        <div className="aspect-[16/10] overflow-hidden relative bg-black/5">
          <img
            src={photos[photoIdx] || photos[0]}
            alt={room.displayName || room.roomType}
            className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
          />
          <div className="absolute top-3 left-3 px-2.5 py-1 text-[10px] uppercase tracking-[0.16em] font-semibold bg-white/95 text-slate-900">
            {room.categoryTag || room.roomType}
          </div>
          {room.availableCount > 0 && (
            <div className="absolute top-3 right-3 px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] font-semibold bg-emerald-950/90 text-emerald-100">
              {room.availableCount} Open
            </div>
          )}

          {photos.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setPhotoIdx((p) => (p - 1 + photos.length) % photos.length);
                }}
                className="absolute left-2 top-1/2 -translate-y-1/2 p-1.5 bg-black/50 text-white opacity-0 group-hover:opacity-100 transition"
                aria-label="Previous photo"
              >
                <ChevronLeft size={14} />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setPhotoIdx((p) => (p + 1) % photos.length);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 bg-black/50 text-white opacity-0 group-hover:opacity-100 transition"
                aria-label="Next photo"
              >
                <ChevronRight size={14} />
              </button>
            </>
          )}
        </div>

        <div className="p-5 sm:p-6 space-y-2.5">
          <h3
            className="text-xl sm:text-2xl font-normal leading-snug"
            style={{ fontFamily: 'var(--site-heading-font)' }}
          >
            {room.displayName || room.roomType}
          </h3>

          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs opacity-65">
            {room.sizeSqFt && <span>{formatRoomSize(room.sizeSqFt)}</span>}
            {room.bedType && <span>• {room.bedType}</span>}
            <span>• {room.maxGuests || 2} Guests</span>
          </div>

          {room.description && (
            <p className="text-sm opacity-75 line-clamp-2 leading-relaxed pt-0.5">{room.description}</p>
          )}
        </div>
      </div>

      <div
        className="px-5 sm:px-6 py-4 border-t flex items-center justify-between gap-3"
        style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 10%, transparent)' }}
      >
        <div>
          <div className="text-[10px] uppercase tracking-[0.14em] opacity-55">Direct Rate</div>
          {Number(room.nightlyRate) > 0 ? (
            <div className="text-lg font-semibold leading-tight">
              {formatCurrencyINR(room.nightlyRate)}
              <span className="text-xs font-normal opacity-60"> / night</span>
            </div>
          ) : (
            <div className="text-xs font-semibold opacity-75 pt-0.5">Tariff on Request</div>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onSelectRoom(room, idx)}
            className="px-3 py-2 text-[11px] uppercase tracking-[0.14em] font-semibold border transition hover:opacity-75"
            style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 22%, transparent)' }}
          >
            Details
          </button>
          <button
            type="button"
            onClick={() => onStartBooking({ roomType: room.roomType })}
            className="px-4 py-2 text-[11px] uppercase tracking-[0.14em] font-semibold transition hover:opacity-90"
            style={{ backgroundColor: 'var(--site-primary)', color: 'var(--site-bg)' }}
          >
            Reserve
          </button>
        </div>
      </div>
    </article>
  );
}

export function PublicHomeView({
  site,
  roomCatalog = [],
  onNavigate,
  onStartBooking,
  onSelectRoom,
}) {
  const today = toDateInputValue(new Date());
  const tomorrow = addDaysISO(today, 1);

  const [checkInDate, setCheckInDate] = useState(today);
  const [checkOutDate, setCheckOutDate] = useState(tomorrow);
  const [adults, setAdults] = useState(2);

  const brand = site?.brand || {};
  const hotel = site?.hostel || {};
  const contact = site?.contact || {};
  const hero = site?.hero || {};
  const about = site?.about || {};
  const amenities = site?.amenities?.length ? site.amenities : [];
  const gallery = site?.gallery?.length ? site.gallery : [];
  const testimonials = site?.testimonials || [];
  const perks = site?.policies?.directBookingPerks?.length ? site.policies.directBookingPerks : [];

  const hotelName = brand.displayName || hotel.name || 'Hotel';
  const heroBg = resolveMedia(hero.heroImageUrl, DEFAULT_HOSPITALITY_IMAGES.hero);
  const aboutImg = resolveMedia(about.imageUrl, DEFAULT_HOSPITALITY_IMAGES.about);
  const expImg = resolveMedia(site?.experiencesImageUrl, DEFAULT_HOSPITALITY_IMAGES.experiences);

  const hasAboutContent = Boolean(about.imageUrl || about.story || (about.highlights && about.highlights.length > 0));
  const hasExperiencesSection = Boolean(amenities.length > 0 || site?.experiencesImageUrl || site?.experiencesTitle || site?.experiencesSubtitle);
  const heroLocationLine = [contact.city || hotel.city, brand.establishedYear ? `Est. ${brand.establishedYear}` : '']
    .filter(Boolean)
    .join(' • ');

  const handleHeroSearch = (e) => {
    e.preventDefault();
    onStartBooking({ checkInDate, checkOutDate, adults });
  };

  return (
    <div>
      {/* 1. BALANCED HERO & HORIZONTAL BOOKING BAR */}
      <section className="relative min-h-[480px] sm:min-h-[540px] lg:min-h-[560px] lg:max-h-[700px] flex flex-col justify-end pb-10 sm:pb-14 pt-16 overflow-hidden">
        <img
          src={heroBg}
          alt={hotelName}
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(20,22,20,0.34) 0%, rgba(20,22,20,0.52) 55%, rgba(20,22,20,0.86) 100%)',
          }}
        />

        <div className={`relative z-10 ${CONTAINER} space-y-8`}>
          <div className="max-w-2xl text-white space-y-4">
            {(heroLocationLine || brand.badgeText) && (
              <div className="inline-flex items-center gap-2.5 text-[11px] uppercase tracking-[0.24em] text-white/90">
                <span className="w-7 h-[1px]" style={{ backgroundColor: 'var(--site-accent)' }} />
                {brand.badgeText || heroLocationLine}
              </div>
            )}
            <h1
              className="text-3xl sm:text-5xl lg:text-[54px] font-normal leading-[1.08] tracking-tight"
              style={{ fontFamily: 'var(--site-heading-font)' }}
            >
              {hero.headline || hotelName}
            </h1>
            {(hero.subtitle || hotel.description || contact.address || hotel.address) && (
              <p className="text-sm sm:text-base text-white/85 max-w-xl leading-relaxed font-light">
                {hero.subtitle ||
                  hotel.description ||
                  [contact.address || hotel.address, contact.city || hotel.city].filter(Boolean).join(', ')}
              </p>
            )}
            <div className="pt-1 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('rooms')}
                className="px-5 py-3 text-[11px] uppercase tracking-[0.16em] font-semibold bg-white text-slate-900 hover:bg-stone-100 transition inline-flex items-center gap-2"
              >
                {hero.ctaLabel || 'Explore Rooms & Rates'}
                <ArrowRight size={13} />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('about')}
                className="px-5 py-3 text-[11px] uppercase tracking-[0.16em] font-semibold border border-white/45 text-white hover:bg-white/10 transition"
              >
                Contact &amp; Directions
              </button>
            </div>
          </div>

          <form
            onSubmit={handleHeroSearch}
            className="p-4 sm:p-5 border border-white/25 backdrop-blur-xl shadow-2xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end"
            style={{ backgroundColor: 'color-mix(in srgb, var(--site-bg) 95%, transparent)' }}
          >
            <div>
              <label className="block text-[10px] uppercase tracking-[0.18em] font-semibold opacity-65 mb-1.5">
                Check-In
              </label>
              <div className="flex items-center gap-2 h-11 px-3 border bg-white/80" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 16%, transparent)' }}>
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
                Check-Out
              </label>
              <div className="flex items-center gap-2 h-11 px-3 border bg-white/80" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 16%, transparent)' }}>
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
                Guests
              </label>
              <div className="flex items-center gap-2 h-11 px-3 border bg-white/80" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 16%, transparent)' }}>
                <Users size={14} className="opacity-60 shrink-0" />
                <select
                  value={adults}
                  onChange={(e) => setAdults(Number(e.target.value))}
                  className="w-full bg-transparent text-sm font-medium outline-none"
                >
                  {[1, 2, 3, 4, 5, 6, 8, 10].map((num) => (
                    <option key={num} value={num}>
                      {num} {num === 1 ? 'Adult' : 'Adults'}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <button
                type="submit"
                className="w-full h-11 px-5 text-xs uppercase tracking-[0.16em] font-semibold transition hover:opacity-90 flex items-center justify-center gap-2"
                style={{ backgroundColor: 'var(--site-primary)', color: 'var(--site-bg)' }}
              >
                Check Availability
                <ArrowRight size={14} />
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* 2. HOTEL STORY SECTION (Only rendered when hotel has real about/story content) */}
      {hasAboutContent && (
      <section className={`py-14 sm:py-20 lg:py-24 ${CONTAINER}`}>
        <div className={`grid grid-cols-1 ${aboutImg ? 'lg:grid-cols-12' : ''} gap-8 lg:gap-14 items-center`}>
          {aboutImg && (
          <div className="lg:col-span-6">
            <div
              className="h-[260px] sm:h-[360px] lg:h-[430px] overflow-hidden border"
              style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 14%, transparent)' }}
            >
              <img
                src={aboutImg}
                alt={about.title || hotelName}
                className="w-full h-full object-cover"
              />
            </div>
          </div>
          )}

          <div className={`${aboutImg ? 'lg:col-span-6' : 'max-w-3xl'} space-y-5`}>
            {about.eyebrow && (
              <div className="text-[11px] uppercase tracking-[0.22em]" style={{ color: 'var(--site-accent)' }}>
                {about.eyebrow}
              </div>
            )}
            <h2
              className="text-3xl sm:text-4xl lg:text-[42px] font-normal leading-[1.15] tracking-tight"
              style={{ fontFamily: 'var(--site-heading-font)' }}
            >
              {about.title || `About ${hotelName}`}
            </h2>
            {about.story && (
              <p className="text-sm sm:text-base leading-relaxed opacity-80 whitespace-pre-line">
                {about.story}
              </p>
            )}

            {about.highlights?.length > 0 && (
              <div
                className="grid grid-cols-3 gap-4 sm:gap-6 pt-5 border-t"
                style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)' }}
              >
                {about.highlights.slice(0, 3).map((item, idx) => (
                  <div key={idx}>
                    <div
                      className="text-xl sm:text-3xl font-normal"
                      style={{ fontFamily: 'var(--site-heading-font)', color: 'var(--site-primary)' }}
                    >
                      {item.value}
                    </div>
                    <div className="text-[10px] sm:text-[11px] uppercase tracking-[0.14em] opacity-65 mt-1">{item.label}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-1">
              <button
                type="button"
                onClick={() => onNavigate('about')}
                className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.18em] font-semibold border-b pb-1.5 transition hover:opacity-75"
                style={{ borderColor: 'var(--site-accent)' }}
              >
                Directions &amp; Policies <ChevronRight size={14} />
              </button>
            </div>
          </div>
        </div>
      </section>
      )}

      {/* 3. SIGNATURE ACCOMMODATIONS GRID */}
      <section
        className="py-14 sm:py-20 lg:py-24 border-y"
        style={{
          backgroundColor: 'var(--site-surface)',
          borderColor: 'color-mix(in srgb, var(--site-primary) 10%, transparent)',
        }}
      >
        <div className={CONTAINER}>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
            <div className="space-y-2 max-w-2xl">
              <div className="text-[11px] uppercase tracking-[0.22em]" style={{ color: 'var(--site-accent)' }}>
                Accommodations
              </div>
              <h2
                className="text-3xl sm:text-4xl lg:text-[42px] font-normal tracking-tight"
                style={{ fontFamily: 'var(--site-heading-font)' }}
              >
                Signature Rooms &amp; Suites
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('rooms')}
              className="self-start sm:self-auto px-5 py-2.5 text-[11px] uppercase tracking-[0.16em] font-semibold border transition hover:opacity-80 inline-flex items-center gap-2 shrink-0"
              style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 25%, transparent)' }}
            >
              View All Categories
              <ArrowRight size={13} />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[...roomCatalog]
              .sort((a, b) => (Number(b.nightlyRate) > 0 ? 1 : 0) - (Number(a.nightlyRate) > 0 ? 1 : 0))
              .slice(0, 6)
              .map((room, idx) => (
              <EditorialRoomCard
                key={room.roomType}
                room={room}
                idx={idx}
                onSelectRoom={onSelectRoom}
                onStartBooking={onStartBooking}
              />
            ))}
          </div>
        </div>
      </section>

      {/* 4. CONFIGURED AMENITIES & EXPERIENCES */}
      {hasExperiencesSection && (
      <section className={`py-14 sm:py-20 lg:py-24 ${CONTAINER}`}>
        <div className={`grid grid-cols-1 ${expImg ? 'lg:grid-cols-12' : ''} gap-8 lg:gap-14 items-center`}>
          <div className={`${expImg ? 'lg:col-span-6 order-2 lg:order-1' : 'max-w-3xl'} space-y-5`}>
            {site?.experiencesEyebrow && (
              <div className="text-[11px] uppercase tracking-[0.22em]" style={{ color: 'var(--site-accent)' }}>
                {site.experiencesEyebrow}
              </div>
            )}
            <h2
              className="text-3xl sm:text-4xl lg:text-[42px] font-normal leading-[1.15] tracking-tight"
              style={{ fontFamily: 'var(--site-heading-font)' }}
            >
              {site?.experiencesTitle || 'Facilities & Amenities'}
            </h2>
            {site?.experiencesSubtitle && (
              <p className="text-sm sm:text-base opacity-80 leading-relaxed">
                {site.experiencesSubtitle}
              </p>
            )}

            {amenities.length > 0 && (
            <div className="divide-y pt-1" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)' }}>
              {amenities.slice(0, 6).map((item, idx) => {
                  const IconComp = getAmenityIcon(item.title);
                  return (
                    <div key={idx} className="py-3.5 flex items-start gap-3.5">
                      <span
                        className="p-2 border shrink-0 mt-0.5"
                        style={{
                          borderColor: 'color-mix(in srgb, var(--site-primary) 14%, transparent)',
                          color: 'var(--site-accent)',
                        }}
                      >
                        <IconComp size={15} />
                      </span>
                      <div>
                        <div className="text-sm sm:text-base font-semibold">{item.title}</div>
                        {item.subtitle && <div className="text-xs sm:text-sm opacity-70 mt-0.5">{item.subtitle}</div>}
                      </div>
                    </div>
                  );
                })}
            </div>
            )}

            <div className="pt-1">
              <button
                type="button"
                onClick={() => onNavigate('amenities')}
                className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.18em] font-semibold border-b pb-1.5 transition hover:opacity-75"
                style={{ borderColor: 'var(--site-accent)' }}
              >
                Explore All Experiences <ChevronRight size={14} />
              </button>
            </div>
          </div>

          {expImg && (
          <div className="lg:col-span-6 order-1 lg:order-2">
            <div
              className="h-[260px] sm:h-[360px] lg:h-[430px] overflow-hidden border"
              style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 14%, transparent)' }}
            >
              <img
                src={expImg}
                alt={site?.experiencesTitle || hotelName}
                className="w-full h-full object-cover"
              />
            </div>
          </div>
          )}
        </div>
      </section>
      )}

      {/* 5. REAL PROPERTY GALLERY + CONFIGURED PERKS */}
      {(gallery.length > 0 || perks.length > 0) && (
      <section
        className="py-14 sm:py-20 border-t"
        style={{
          backgroundColor: 'var(--site-surface)',
          borderColor: 'color-mix(in srgb, var(--site-primary) 10%, transparent)',
        }}
      >
        <div className={`${CONTAINER} space-y-10`}>
          {gallery.length > 0 && (
          <>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <div className="text-[11px] uppercase tracking-[0.22em]" style={{ color: 'var(--site-accent)' }}>
                Photo Gallery
              </div>
              <h2 className="text-3xl sm:text-4xl font-normal mt-1.5" style={{ fontFamily: 'var(--site-heading-font)' }}>
                Inside {hotelName}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('gallery')}
              className="self-start sm:self-auto text-xs uppercase tracking-[0.16em] font-semibold inline-flex items-center gap-2 border-b pb-1"
              style={{ borderColor: 'var(--site-accent)' }}
            >
              Open Full Gallery <ArrowRight size={13} />
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {gallery[0] && (
              <button
                type="button"
                onClick={() => onNavigate('gallery')}
                className={`${gallery.length > 1 ? 'lg:col-span-6' : 'lg:col-span-12'} group relative overflow-hidden border text-left h-[240px] sm:h-[340px] lg:h-[420px]`}
                style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)' }}
              >
                <img
                  src={resolveMedia(gallery[0].url)}
                  alt={gallery[0].caption || hotelName}
                  className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                />
                {gallery[0].caption && (
                  <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-black/75 to-transparent text-white text-xs sm:text-sm">
                    {gallery[0].caption}
                  </div>
                )}
              </button>
            )}

            {gallery.length > 1 && (
            <div className="lg:col-span-6 grid grid-cols-2 gap-4">
              {gallery.slice(1, 5).map((g, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onNavigate('gallery')}
                  className="group relative overflow-hidden border text-left h-[140px] sm:h-[164px] lg:h-[202px]"
                  style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)' }}
                >
                  <img
                    src={resolveMedia(g.url)}
                    alt={g.caption || hotelName}
                    className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                  />
                  {g.caption && (
                    <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/75 to-transparent text-white text-[11px] truncate">
                      {g.caption}
                    </div>
                  )}
                </button>
              ))}
            </div>
            )}
          </div>
          </>
          )}

          {perks.length > 0 && (
          <div
            className="p-6 sm:p-8 lg:p-10 border grid grid-cols-1 lg:grid-cols-12 gap-6 items-center"
            style={{
              backgroundColor: 'var(--site-bg)',
              borderColor: 'color-mix(in srgb, var(--site-primary) 14%, transparent)',
            }}
          >
            <div className="lg:col-span-4 space-y-1.5">
              <div className="text-[11px] uppercase tracking-[0.2em]" style={{ color: 'var(--site-accent)' }}>
                Direct Booking Benefits
              </div>
              <h3 className="text-2xl font-normal" style={{ fontFamily: 'var(--site-heading-font)' }}>
                Why Reserve Direct
              </h3>
            </div>
            <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {perks.slice(0, 4).map((perk, idx) => (
                <div key={idx} className="flex items-start gap-2 text-xs sm:text-sm">
                  <CheckCircle2 size={15} className="shrink-0 mt-0.5" style={{ color: 'var(--site-accent)' }} />
                  <span>{perk}</span>
                </div>
              ))}
            </div>
            <div className="lg:col-span-3 lg:text-right">
              <button
                type="button"
                onClick={() => onStartBooking({ checkInDate, checkOutDate, adults })}
                className="w-full lg:w-auto px-6 py-3.5 text-xs uppercase tracking-[0.16em] font-semibold transition hover:opacity-90"
                style={{ backgroundColor: 'var(--site-primary)', color: 'var(--site-bg)' }}
              >
                Book Direct
              </button>
            </div>
          </div>
          )}
        </div>
      </section>
      )}

      {/* 6. GUEST IMPRESSIONS */}
      {testimonials.length > 0 && (
        <section className={`py-14 sm:py-20 ${CONTAINER}`}>
          <div className="text-center max-w-2xl mx-auto mb-10 space-y-2">
            <div className="text-[11px] uppercase tracking-[0.22em]" style={{ color: 'var(--site-accent)' }}>
              Guest Impressions
            </div>
            <h2 className="text-3xl sm:text-4xl font-normal" style={{ fontFamily: 'var(--site-heading-font)' }}>
              Kind Words From Our Patrons
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {testimonials.slice(0, 3).map((rev, idx) => (
              <div
                key={idx}
                className="p-6 sm:p-7 border flex flex-col justify-between space-y-5 h-full"
                style={{
                  backgroundColor: 'var(--site-surface)',
                  borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)',
                }}
              >
                <div className="space-y-3.5">
                  <div className="flex gap-1" style={{ color: 'var(--site-accent)' }}>
                    {Array.from({ length: Number(rev.rating) || 5 }).map((_, i) => (
                      <Star key={i} size={14} fill="currentColor" />
                    ))}
                  </div>
                  <p className="text-sm leading-relaxed italic opacity-90">&ldquo;{rev.quote}&rdquo;</p>
                </div>
                <div className="pt-4 border-t border-black/10 text-xs uppercase tracking-[0.15em]">
                  <span className="font-semibold">{rev.guestName}</span>
                  {rev.location && <span className="opacity-60"> • {rev.location}</span>}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
