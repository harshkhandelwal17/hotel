import React, { useState, useEffect } from 'react';
import axios from 'axios';
import {
  MapPin, Phone, Mail, Calendar, Users, ArrowRight, CheckCircle2,
  ShieldCheck, Clock, ChevronDown, Maximize2, BedDouble, X,
  ChevronLeft, ChevronRight, Printer, MessageCircle, Search, Sparkles, CalendarPlus
} from 'lucide-react';
import { printReservationVoucher } from '../../utils/reservationVoucher';
import {
  DEFAULT_HOSPITALITY_IMAGES,
  resolveMedia,
  getRoomDefaultImage,
  formatCurrencyINR,
  formatRoomSize,
  toDateInputValue,
  addDaysISO,
} from './siteTheme';

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';

const CONTAINER = 'max-w-[1480px] mx-auto px-4 sm:px-6 lg:px-10 xl:px-12 w-full';

export function PublicRoomsPage({
  slug,
  site,
  roomCatalog = [],
  onStartBooking,
  onSelectRoom,
}) {
  const today = toDateInputValue(new Date());
  const tomorrow = addDaysISO(today, 1);

  const [checkInDate, setCheckInDate] = useState(today);
  const [checkOutDate, setCheckOutDate] = useState(tomorrow);
  const [liveCatalog, setLiveCatalog] = useState(roomCatalog);
  const [nights, setNights] = useState(1);
  const [checkingDates, setCheckingDates] = useState(false);

  const [selectedTag, setSelectedTag] = useState('All');

  useEffect(() => {
    setLiveCatalog(roomCatalog);
  }, [roomCatalog]);

  useEffect(() => {
    let active = true;
    const syncAvailability = async () => {
      if (!slug || !checkInDate || !checkOutDate || checkOutDate <= checkInDate) return;
      setCheckingDates(true);
      try {
        const res = await axios.get(`${API}/api/public/site/${slug}/availability`, {
          params: {
            checkInDate: `${checkInDate}T12:00:00`,
            checkOutDate: `${checkOutDate}T11:00:00`,
          },
        });
        if (!active) return;
        const payload = res.data?.data || {};
        if (Array.isArray(payload.roomCatalog)) setLiveCatalog(payload.roomCatalog);
        if (payload.nights) setNights(Number(payload.nights));
      } catch (_) {
        // Keep current catalog if transient network error
      } finally {
        if (active) setCheckingDates(false);
      }
    };
    syncAvailability();
    return () => {
      active = false;
    };
  }, [slug, checkInDate, checkOutDate]);

  const tags = ['All', ...Array.from(new Set(liveCatalog.map((r) => r.categoryTag || r.roomType)))];
  const baseList = selectedTag === 'All'
    ? liveCatalog
    : liveCatalog.filter((r) => (r.categoryTag || r.roomType) === selectedTag);
  const filtered = [...baseList].sort((a, b) => (Number(b.nightlyRate) > 0 ? 1 : 0) - (Number(a.nightlyRate) > 0 ? 1 : 0));

  return (
    <div className={`${CONTAINER} py-12 sm:py-16 lg:py-20 space-y-10`}>
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 border-b pb-8" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)' }}>
        <div className="space-y-3 max-w-2xl">
          <div className="text-[11px] uppercase tracking-[0.22em]" style={{ color: 'var(--site-accent)' }}>
            Suites &amp; Accommodations
          </div>
          <h1 className="text-4xl sm:text-5xl font-normal tracking-tight" style={{ fontFamily: 'var(--site-heading-font)' }}>
            Thoughtfully Appointed Rooms
          </h1>
          <p className="text-sm sm:text-base opacity-75">
            Live room inventory synchronized directly with our front desk. Pick your dates to inspect exact availability.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onStartBooking({ checkInDate, checkOutDate })}
          className="self-start px-6 py-3.5 text-xs uppercase tracking-[0.16em] font-semibold transition hover:opacity-90 inline-flex items-center gap-2"
          style={{ backgroundColor: 'var(--site-primary)', color: 'var(--site-bg)' }}
        >
          Proceed to Direct Booking
          <ArrowRight size={14} />
        </button>
      </div>

      {/* Live Date Availability Strip */}
      <div
        className="p-4 sm:p-5 border grid grid-cols-1 sm:grid-cols-3 gap-4 items-end"
        style={{
          backgroundColor: 'var(--site-surface)',
          borderColor: 'color-mix(in srgb, var(--site-primary) 14%, transparent)',
        }}
      >
        <div>
          <label className="block text-[10px] uppercase tracking-[0.18em] font-semibold opacity-65 mb-1.5">
            Check-In Date
          </label>
          <input
            type="date"
            min={today}
            value={checkInDate}
            onChange={(e) => {
              const nextIn = e.target.value;
              setCheckInDate(nextIn);
              if (nextIn >= checkOutDate) setCheckOutDate(addDaysISO(nextIn, 1));
            }}
            className="w-full px-3 py-2.5 bg-white border text-sm outline-none"
            style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 15%, transparent)' }}
          />
        </div>
        <div>
          <label className="block text-[10px] uppercase tracking-[0.18em] font-semibold opacity-65 mb-1.5">
            Check-Out Date ({nights} {nights === 1 ? 'Night' : 'Nights'})
          </label>
          <input
            type="date"
            min={addDaysISO(checkInDate, 1)}
            value={checkOutDate}
            onChange={(e) => setCheckOutDate(e.target.value)}
            className="w-full px-3 py-2.5 bg-white border text-sm outline-none"
            style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 15%, transparent)' }}
          />
        </div>
        <div className="text-xs opacity-75 pb-2.5 flex items-center gap-2">
          <ShieldCheck size={15} style={{ color: 'var(--site-accent)' }} />
          {checkingDates ? 'Refreshing live room status...' : 'Live PMS availability shown below'}
        </div>
      </div>

      {/* Category Filter Pills */}
      {tags.length > 2 && (
        <div className="flex flex-wrap gap-2">
          {tags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => setSelectedTag(tag)}
              className="px-4 py-2 text-xs uppercase tracking-[0.14em] border transition"
              style={{
                backgroundColor: selectedTag === tag ? 'var(--site-primary)' : 'transparent',
                color: selectedTag === tag ? 'var(--site-bg)' : 'var(--site-primary)',
                borderColor: 'color-mix(in srgb, var(--site-primary) 20%, transparent)',
              }}
            >
              {tag}
            </button>
          ))}
        </div>
      )}

      {/* Room Editorial Rows */}
      <div className="space-y-8">
        {filtered.map((room, idx) => {
          const photo = resolveMedia(room.images?.[0], getRoomDefaultImage(idx));
          return (
            <div
              key={room.roomType}
              className="border grid grid-cols-1 lg:grid-cols-12 overflow-hidden"
              style={{
                backgroundColor: 'var(--site-surface)',
                borderColor: 'color-mix(in srgb, var(--site-primary) 14%, transparent)',
              }}
            >
              <div className="lg:col-span-5 relative h-52 sm:h-64 lg:h-auto lg:min-h-[260px] lg:max-h-[320px]">
                <img
                  src={photo}
                  alt={room.displayName || room.roomType}
                  className="w-full h-full object-cover"
                />
                {room.featured && (
                  <div className="absolute top-3 left-3 px-3 py-1 text-[10px] uppercase tracking-[0.16em] font-semibold bg-amber-900 text-amber-50">
                    Featured
                  </div>
                )}
              </div>

              <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between space-y-6" style={{ backgroundColor: 'var(--site-bg)' }}>
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] uppercase tracking-[0.2em]" style={{ color: 'var(--site-accent)' }}>
                      {room.categoryTag || room.roomType}
                    </span>
                    <span className={`text-xs px-2.5 py-1 border font-medium ${
                      room.availableCount > 0
                        ? 'bg-emerald-950/5 text-emerald-900 border-emerald-900/20'
                        : 'bg-rose-50 text-rose-800 border-rose-200'
                    }`}>
                      {room.availableCount > 0
                        ? `${room.availableCount} of ${room.totalRooms} suites open for your dates`
                        : 'Sold out for selected dates'}
                    </span>
                  </div>

                  <h2 className="text-3xl font-normal" style={{ fontFamily: 'var(--site-heading-font)' }}>
                    {room.displayName || room.roomType}
                  </h2>

                  <div className="flex flex-wrap gap-4 text-xs opacity-75">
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
                      <Users size={13} /> Max {room.maxGuests || 2} Guests
                    </span>
                  </div>

                  {room.description && (
                    <p className="text-sm leading-relaxed opacity-80">{room.description}</p>
                  )}

                  {room.amenities?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {room.amenities.map((am, i) => (
                        <span
                          key={i}
                          className="text-xs px-2.5 py-1 border"
                          style={{
                            backgroundColor: 'var(--site-surface)',
                            borderColor: 'color-mix(in srgb, var(--site-primary) 10%, transparent)',
                          }}
                        >
                          {am}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-5 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-4" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 10%, transparent)' }}>
                  <div>
                    <div className="text-[10px] uppercase tracking-[0.16em] opacity-60">Best Direct Rate</div>
                    {Number(room.nightlyRate) > 0 ? (
                      <div className="text-2xl font-semibold" style={{ fontFamily: 'var(--site-heading-font)' }}>
                        {formatCurrencyINR(room.nightlyRate)}
                        <span className="text-xs font-sans font-normal opacity-65"> / night</span>
                      </div>
                    ) : (
                      <div className="text-sm font-semibold opacity-75">Tariff on Request</div>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => onSelectRoom(room, idx)}
                      className="px-4 py-3 text-xs uppercase tracking-[0.15em] font-semibold border transition hover:opacity-75"
                      style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 22%, transparent)' }}
                    >
                      View Photos
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartBooking({ roomType: room.roomType, checkInDate, checkOutDate })}
                      className="px-6 py-3 text-xs uppercase tracking-[0.15em] font-semibold transition hover:opacity-90 inline-flex items-center gap-2"
                      style={{ backgroundColor: 'var(--site-primary)', color: 'var(--site-bg)' }}
                    >
                      Reserve Suite <ArrowRight size={14} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PublicAmenitiesPage({ site, onStartBooking }) {
  const amenities = site?.amenities?.length ? site.amenities : [];
  const perks = site?.policies?.directBookingPerks?.length ? site.policies.directBookingPerks : [];
  const hotel = site?.hostel || {};
  const hotelName = site?.brand?.displayName || hotel.name || 'Hotel';
  const expImg = resolveMedia(site?.experiencesImageUrl, DEFAULT_HOSPITALITY_IMAGES.experiences);

  return (
    <div className={`${CONTAINER} py-12 sm:py-16 lg:py-20 space-y-16`}>
      <div className={`grid grid-cols-1 ${expImg ? 'lg:grid-cols-12' : ''} gap-8 lg:gap-12 items-center`}>
        <div className={`${expImg ? 'lg:col-span-6' : 'max-w-3xl'} space-y-5`}>
          <div className="text-[11px] uppercase tracking-[0.22em]" style={{ color: 'var(--site-accent)' }}>
            {site?.experiencesEyebrow || hotelName}
          </div>
          <h1 className="text-4xl sm:text-5xl font-normal leading-tight" style={{ fontFamily: 'var(--site-heading-font)' }}>
            {site?.experiencesTitle || 'Facilities & Amenities'}
          </h1>
          {site?.experiencesSubtitle && (
            <p className="text-base opacity-80 leading-relaxed">{site.experiencesSubtitle}</p>
          )}
          <button
            type="button"
            onClick={() => onStartBooking({})}
            className="px-6 py-3.5 text-xs uppercase tracking-[0.16em] font-semibold transition hover:opacity-90 inline-flex items-center gap-2"
            style={{ backgroundColor: 'var(--site-primary)', color: 'var(--site-bg)' }}
          >
            Reserve Your Stay <ArrowRight size={14} />
          </button>
        </div>

        {expImg && (
        <div className="lg:col-span-6">
          <div className="h-[260px] sm:h-[340px] lg:h-[400px] overflow-hidden border" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 14%, transparent)' }}>
            <img src={expImg} alt={site?.experiencesTitle || hotelName} className="w-full h-full object-cover" />
          </div>
        </div>
        )}
      </div>

      {/* Amenities Grid */}
      {amenities.length > 0 ? (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {amenities.map((item, idx) => (
          <div
            key={idx}
            className="p-7 border space-y-4"
            style={{
              backgroundColor: 'var(--site-surface)',
              borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)',
            }}
          >
            {item.imageUrl && (
              <div className="aspect-[16/10] overflow-hidden mb-3">
                <img src={resolveMedia(item.imageUrl)} alt={item.title} className="w-full h-full object-cover" />
              </div>
            )}
            <div className="text-xs font-mono" style={{ color: 'var(--site-accent)' }}>
              0{idx + 1}
            </div>
            <h3 className="text-2xl font-normal" style={{ fontFamily: 'var(--site-heading-font)' }}>
              {item.title}
            </h3>
            {item.subtitle && <p className="text-sm opacity-75 leading-relaxed">{item.subtitle}</p>}
          </div>
        ))}
      </div>
      ) : (
        <div className="p-8 border text-center space-y-2 text-sm opacity-75" style={{ backgroundColor: 'var(--site-surface)', borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)' }}>
          Facility details are currently being updated by {hotelName}. Please contact our front desk for any specific service inquiries.
        </div>
      )}

      {/* Direct Booking Privileges (only when configured) */}
      {perks.length > 0 && (
      <div
        className="p-8 sm:p-12 border space-y-6"
        style={{
          backgroundColor: 'var(--site-primary)',
          color: 'var(--site-bg)',
          borderColor: 'color-mix(in srgb, var(--site-bg) 14%, transparent)',
        }}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="text-[11px] uppercase tracking-[0.22em]" style={{ color: 'var(--site-accent)' }}>
              Included When Booking Direct
            </div>
            <h2 className="text-3xl font-normal" style={{ fontFamily: 'var(--site-heading-font)' }}>
              Direct Website Guest Privileges
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onStartBooking({})}
            className="self-start px-6 py-3.5 text-xs uppercase tracking-[0.16em] font-semibold"
            style={{ backgroundColor: 'var(--site-accent)', color: '#FFFFFF' }}
          >
            Book Direct Now
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-4 border-t border-white/15">
          {perks.map((perk, idx) => (
            <div key={idx} className="flex items-start gap-2.5 text-sm opacity-90">
              <CheckCircle2 size={16} className="shrink-0 mt-0.5" style={{ color: 'var(--site-accent)' }} />
              <span>{perk}</span>
            </div>
          ))}
        </div>
      </div>
      )}
    </div>
  );
}

export function PublicGalleryPage({ site }) {
  const rawGallery = (site?.gallery || []).filter((g) => Boolean(resolveMedia(g?.url)));
  const categories = ['All', ...Array.from(new Set(rawGallery.map((g) => g.category || 'Architecture')))];
  const [activeCat, setActiveCat] = useState('All');
  const [lightboxIdx, setLightboxIdx] = useState(null);

  const items = activeCat === 'All'
    ? rawGallery
    : rawGallery.filter((g) => (g.category || 'Architecture') === activeCat);

  useEffect(() => {
    if (lightboxIdx === null) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setLightboxIdx(null);
      if (e.key === 'ArrowRight') setLightboxIdx((prev) => (prev + 1) % items.length);
      if (e.key === 'ArrowLeft') setLightboxIdx((prev) => (prev - 1 + items.length) % items.length);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxIdx, items.length]);

  return (
    <div className={`${CONTAINER} py-12 sm:py-16 lg:py-20 space-y-10`}>
      <div className="space-y-3 border-b pb-8" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)' }}>
        <div className="text-[11px] uppercase tracking-[0.22em]" style={{ color: 'var(--site-accent)' }}>
          Visual Archive
        </div>
        <h1 className="text-4xl sm:text-5xl font-normal" style={{ fontFamily: 'var(--site-heading-font)' }}>
          Gallery &amp; Spaces
        </h1>
      </div>

      {rawGallery.length === 0 ? (
        <div className="p-12 border text-center space-y-2 text-sm opacity-75" style={{ backgroundColor: 'var(--site-surface)', borderColor: 'color-mix(in srgb, var(--site-primary) 14%, transparent)' }}>
          Property photos have not been uploaded yet.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setActiveCat(cat);
                  setLightboxIdx(null);
                }}
                className="px-4 py-2 text-xs uppercase tracking-[0.14em] border transition"
                style={{
                  backgroundColor: activeCat === cat ? 'var(--site-primary)' : 'transparent',
                  color: activeCat === cat ? 'var(--site-bg)' : 'var(--site-primary)',
                  borderColor: 'color-mix(in srgb, var(--site-primary) 20%, transparent)',
                }}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {items.map((g, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setLightboxIdx(idx)}
                className="group relative aspect-[4/3] overflow-hidden border text-left"
                style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 14%, transparent)' }}
              >
                <img
                  src={resolveMedia(g.url)}
                  alt={g.caption || 'Gallery photo'}
                  className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                />
                <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-black/80 via-black/30 to-transparent text-white">
                  <div className="text-[10px] uppercase tracking-[0.16em] text-white/75">{g.category || 'Hotel'}</div>
                  {g.caption && <div className="text-sm mt-0.5">{g.caption}</div>}
                </div>
              </button>
            ))}
          </div>
        </>
      )}

      {lightboxIdx !== null && items[lightboxIdx] && (
        <div className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4">
          <button
            type="button"
            onClick={() => setLightboxIdx(null)}
            className="absolute top-5 right-5 text-white/80 hover:text-white p-2"
            aria-label="Close Lightbox"
          >
            <X size={24} />
          </button>
          <button
            type="button"
            onClick={() => setLightboxIdx((prev) => (prev - 1 + items.length) % items.length)}
            className="absolute left-4 text-white/80 hover:text-white p-3"
            aria-label="Previous Image"
          >
            <ChevronLeft size={28} />
          </button>
          <div className="max-w-4xl w-full text-center space-y-3">
            <img
              src={resolveMedia(items[lightboxIdx].url)}
              alt={items[lightboxIdx].caption || ''}
              className="max-h-[80vh] mx-auto object-contain"
            />
            {items[lightboxIdx].caption && (
              <div className="text-white/85 text-sm">{items[lightboxIdx].caption}</div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setLightboxIdx((prev) => (prev + 1) % items.length)}
            className="absolute right-4 text-white/80 hover:text-white p-3"
            aria-label="Next Image"
          >
            <ChevronRight size={28} />
          </button>
        </div>
      )}
    </div>
  );
}

export function PublicAboutContactPage({ site, onStartBooking }) {
  const [openFaq, setOpenFaq] = useState(0);
  const about = site?.about || {};
  const contact = site?.contact || {};
  const hotel = site?.hostel || {};
  const policies = site?.policies || {};
  const faqs = policies.faqs || [];

  const phone = contact.phone || hotel.contactNumber;
  const whatsapp = contact.whatsapp || phone;
  const email = contact.email || hotel.email;
  const addressLine = [contact.address || hotel.address, contact.city || hotel.city, contact.pincode || hotel.pincode]
    .filter(Boolean)
    .join(', ');

  return (
    <div className={`${CONTAINER} py-12 sm:py-16 lg:py-20 space-y-16`}>
      {/* Story & Directions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
        <div className="lg:col-span-6 space-y-5">
          <div className="text-[11px] uppercase tracking-[0.22em]" style={{ color: 'var(--site-accent)' }}>
            {about.eyebrow || contact.city || hotel.city || 'Property Overview'}
          </div>
          <h1 className="text-4xl sm:text-5xl font-normal leading-tight" style={{ fontFamily: 'var(--site-heading-font)' }}>
            {about.title || site?.brand?.displayName || hotel.name}
          </h1>
          {(about.story || hotel.description) && (
            <p className="text-base leading-relaxed opacity-80 whitespace-pre-line">
              {about.story || hotel.description}
            </p>
          )}

          {contact.directionsText && (
            <div className="p-5 border space-y-2" style={{ backgroundColor: 'var(--site-surface)', borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)' }}>
              <div className="text-[11px] uppercase tracking-[0.16em] font-semibold">Arrival Directions</div>
              <p className="text-sm opacity-80">{contact.directionsText}</p>
            </div>
          )}

          {contact.landmarks?.length > 0 && (
            <div className="pt-2 space-y-2">
              <div className="text-[11px] uppercase tracking-[0.16em] font-semibold opacity-65">Nearby Landmarks</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {contact.landmarks.map((lm, i) => (
                  <div key={i} className="flex items-center justify-between px-3.5 py-2.5 border text-sm" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)' }}>
                    <span>{lm.title}</span>
                    <span className="text-xs font-semibold opacity-65">{lm.distance}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Reservations & Concierge Card */}
        <div className="lg:col-span-6 space-y-6">
          <div
            className="p-8 border space-y-6"
            style={{
              backgroundColor: 'var(--site-surface)',
              borderColor: 'color-mix(in srgb, var(--site-primary) 14%, transparent)',
            }}
          >
            <div>
              <div className="text-[11px] uppercase tracking-[0.2em]" style={{ color: 'var(--site-accent)' }}>
                24/7 Front Desk &amp; Concierge
              </div>
              <h2 className="text-2xl font-normal mt-1" style={{ fontFamily: 'var(--site-heading-font)' }}>
                Reach Us Directly
              </h2>
            </div>

            <div className="space-y-4 text-sm">
              {addressLine && (
                <div className="flex items-start gap-3">
                  <MapPin size={17} className="shrink-0 mt-0.5" style={{ color: 'var(--site-accent)' }} />
                  <div>
                    <div className="font-semibold">Address</div>
                    <div className="opacity-80">{addressLine}</div>
                  </div>
                </div>
              )}
              {phone && (
                <div className="flex items-start gap-3">
                  <Phone size={17} className="shrink-0 mt-0.5" style={{ color: 'var(--site-accent)' }} />
                  <div>
                    <div className="font-semibold">Reservations Line</div>
                    <a href={`tel:${phone}`} className="opacity-80 hover:underline">{phone}</a>
                  </div>
                </div>
              )}
              {email && (
                <div className="flex items-start gap-3">
                  <Mail size={17} className="shrink-0 mt-0.5" style={{ color: 'var(--site-accent)' }} />
                  <div>
                    <div className="font-semibold">Email Concierge</div>
                    <a href={`mailto:${email}`} className="opacity-80 hover:underline">{email}</a>
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              {whatsapp && (
                <a
                  href={`https://wa.me/${String(whatsapp).replace(/\D/g, '')}`}
                  target="_blank"
                  rel="noreferrer"
                  className="px-5 py-3 text-xs uppercase tracking-[0.15em] font-semibold bg-emerald-800 text-white hover:bg-emerald-900 transition inline-flex items-center gap-2"
                >
                  <MessageCircle size={14} /> WhatsApp Desk
                </a>
              )}
              <button
                type="button"
                onClick={() => onStartBooking({})}
                className="px-5 py-3 text-xs uppercase tracking-[0.15em] font-semibold transition hover:opacity-90 inline-flex items-center gap-2"
                style={{ backgroundColor: 'var(--site-primary)', color: 'var(--site-bg)' }}
              >
                Book Stay Online <ArrowRight size={14} />
              </button>
            </div>
          </div>

          {/^https:\/\//i.test(contact.mapEmbedUrl || '') && (
            <div className="aspect-[16/9] border overflow-hidden" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 14%, transparent)' }}>
              <iframe
                src={contact.mapEmbedUrl}
                title="Property Map"
                className="w-full h-full border-0"
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
            </div>
          )}
        </div>
      </div>

      {/* House Policies */}
      <div className="border-t pt-14 space-y-8" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)' }}>
        <div>
          <div className="text-[11px] uppercase tracking-[0.22em]" style={{ color: 'var(--site-accent)' }}>
            Stay Guidelines
          </div>
          <h2 className="text-3xl font-normal mt-1" style={{ fontFamily: 'var(--site-heading-font)' }}>
            House Policies &amp; Check-In Protocol
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          <div className="p-6 border space-y-2" style={{ backgroundColor: 'var(--site-surface)', borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)' }}>
            <div className="text-[11px] uppercase tracking-[0.15em] opacity-65">Check-In &amp; Check-Out</div>
            <div className="text-sm font-semibold">
              Check-In: {policies.checkInTime || hotel.checkInTime || '12:00 PM'}
            </div>
            <div className="text-sm font-semibold">
              Check-Out: {policies.checkOutTime || hotel.checkOutTime || '11:00 AM'}
            </div>
          </div>

          {policies.cancellationPolicy && (
          <div className="p-6 border space-y-2" style={{ backgroundColor: 'var(--site-surface)', borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)' }}>
            <div className="text-[11px] uppercase tracking-[0.15em] opacity-65">Cancellation Policy</div>
            <p className="text-sm opacity-85 leading-relaxed">{policies.cancellationPolicy}</p>
          </div>
          )}

          {policies.childPolicy && (
          <div className="p-6 border space-y-2" style={{ backgroundColor: 'var(--site-surface)', borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)' }}>
            <div className="text-[11px] uppercase tracking-[0.15em] opacity-65">Child &amp; Extra Guest</div>
            <p className="text-sm opacity-85 leading-relaxed">{policies.childPolicy}</p>
          </div>
          )}

          {(policies.idRequirement || hotel.billTerms) && (
          <div className="p-6 border space-y-2" style={{ backgroundColor: 'var(--site-surface)', borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)' }}>
            <div className="text-[11px] uppercase tracking-[0.15em] opacity-65">ID &amp; House Terms</div>
            <p className="text-sm opacity-85 leading-relaxed whitespace-pre-line">{policies.idRequirement || hotel.billTerms}</p>
          </div>
          )}
        </div>
      </div>

      {/* Interactive FAQs */}
      {faqs.length > 0 && (
        <div className="border-t pt-14 space-y-6" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)' }}>
          <div className="max-w-3xl space-y-6">
            <h2 className="text-3xl font-normal" style={{ fontFamily: 'var(--site-heading-font)' }}>
              Frequently Asked Questions
            </h2>
            <div className="divide-y border-y" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 14%, transparent)' }}>
              {faqs.map((faq, idx) => (
                <div key={idx} className="py-4">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(openFaq === idx ? -1 : idx)}
                    className="w-full flex items-center justify-between text-left gap-4 font-semibold text-base py-1"
                  >
                    <span>{faq.question}</span>
                    <ChevronDown
                      size={16}
                      className={`shrink-0 transition-transform ${openFaq === idx ? 'rotate-180' : ''}`}
                    />
                  </button>
                  {openFaq === idx && (
                    <p className="text-sm opacity-80 leading-relaxed pt-2 pr-8">{faq.answer}</p>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function PublicBookingVoucherPage({
  site,
  booking,
  loading,
  error,
  initialRef = '',
  onLookupSubmit,
  onStartBooking,
}) {
  const [resInput, setResInput] = useState(initialRef);
  const [phoneInput, setPhoneInput] = useState('');
  const [lookupWarn, setLookupWarn] = useState('');

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto px-5 py-24 text-center space-y-3">
        <div className="w-10 h-10 border-2 border-current border-t-transparent rounded-full animate-spin mx-auto opacity-60" />
        <p className="text-sm uppercase tracking-[0.18em] opacity-70">Retrieving Reservation Voucher...</p>
      </div>
    );
  }

  if (error || !booking) {
    return (
      <div className="max-w-xl mx-auto px-5 py-20 space-y-6">
        <div className="border p-8 space-y-5" style={{ backgroundColor: 'var(--site-surface)', borderColor: 'color-mix(in srgb, var(--site-primary) 14%, transparent)' }}>
          <div className="text-[11px] uppercase tracking-[0.2em]" style={{ color: 'var(--site-accent)' }}>
            Booking Lookup
          </div>
          <h1 className="text-3xl font-normal" style={{ fontFamily: 'var(--site-heading-font)' }}>
            Retrieve Confirmation Voucher
          </h1>
          {error && (
            <div className="p-3 border border-rose-300 bg-rose-50 text-rose-800 text-sm">
              {error}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const cleanPhone = phoneInput.replace(/\D/g, '').slice(-10);
              if (!resInput.trim()) return;
              if (cleanPhone.length < 10) {
                setLookupWarn('Please enter your 10-digit registered mobile number.');
                return;
              }
              setLookupWarn('');
              onLookupSubmit(resInput.trim().toUpperCase(), cleanPhone);
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-[11px] uppercase tracking-[0.14em] font-semibold mb-1.5 opacity-75">
                Reservation Reference *
              </label>
              <input
                type="text"
                required
                placeholder="WEB-20261220-XXXX"
                value={resInput}
                onChange={(e) => setResInput(e.target.value)}
                className="w-full px-3.5 py-2.5 border bg-white text-sm font-mono uppercase"
              />
            </div>
            <div>
              <label className="block text-[11px] uppercase tracking-[0.14em] font-semibold mb-1.5 opacity-75">
                Registered Mobile Number *
              </label>
              <input
                type="tel"
                required
                placeholder="10-digit registered number"
                value={phoneInput}
                onChange={(e) => {
                  setLookupWarn('');
                  setPhoneInput(e.target.value);
                }}
                className="w-full px-3.5 py-2.5 border bg-white text-sm"
              />
            </div>
            {lookupWarn && <div className="text-xs text-rose-700 font-medium">{lookupWarn}</div>}
            <button
              type="submit"
              className="w-full py-3.5 text-xs uppercase tracking-[0.16em] font-semibold"
              style={{ backgroundColor: 'var(--site-primary)', color: 'var(--site-bg)' }}
            >
              Find My Booking
            </button>
          </form>
        </div>
      </div>
    );
  }

  const rooms = booking.rooms?.length ? booking.rooms : (booking.room ? [booking.room] : []);
  const hotelPhone = site?.contact?.whatsapp || site?.contact?.phone || booking.hostel?.contactNumber;
  const hotelName = site?.brand?.displayName || booking.hostel?.name || 'Hotel Direct';
  const checkInFmt = new Date(booking.checkInDate).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const checkOutFmt = new Date(booking.checkOutDate).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const isPaidOnline = booking.onlinePayment?.paymentStatus?.toLowerCase() === 'paid';
  const totalAmt = Number(booking.totalAmount) || 0;
  const advanceAmt = Number(booking.advancePaid) || 0;
  const balanceDue = Math.max(0, booking.balanceAmount !== undefined ? Number(booking.balanceAmount) : totalAmt - advanceAmt);

  const handleDownloadCalendar = () => {
    const toIcsDate = (d) =>
      new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const summary = `Stay at ${hotelName} (${booking.reservationNumber})`;
    const locationStr = [site?.contact?.address || booking.hostel?.address, site?.contact?.city || booking.hostel?.city]
      .filter(Boolean)
      .join(', ');
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//NexisparkX//NXHotel Booking//EN',
      'BEGIN:VEVENT',
      `UID:${booking.reservationNumber}@nexisparkx.com`,
      `DTSTAMP:${toIcsDate(new Date())}`,
      `DTSTART:${toIcsDate(booking.checkInDate)}`,
      `DTEND:${toIcsDate(booking.checkOutDate)}`,
      `SUMMARY:${summary}`,
      `LOCATION:${locationStr}`,
      `DESCRIPTION:Ref ${booking.reservationNumber} • Rooms: ${rooms.map((r) => r.roomNumber).join(', ')}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${booking.reservationNumber}.ics`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-4xl mx-auto px-5 sm:px-8 py-14 sm:py-20 space-y-8">
      {/* Confirmation Banner */}
      <div
        className="border p-7 sm:p-10 space-y-6"
        style={{
          backgroundColor: 'var(--site-surface)',
          borderColor: 'color-mix(in srgb, var(--site-primary) 16%, transparent)',
        }}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-6" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)' }}>
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-emerald-800 font-semibold">
              <CheckCircle2 size={16} /> Reservation {booking.status || 'Confirmed'}
            </div>
            <h1 className="text-3xl sm:text-4xl font-normal" style={{ fontFamily: 'var(--site-heading-font)' }}>
              We Look Forward to Welcoming You
            </h1>
            <p className="text-sm opacity-75">
              Reference: <span className="font-mono font-bold text-slate-900">{booking.reservationNumber}</span>
              {isPaidOnline && booking.onlinePayment?.paymentId && (
                <span> • Razorpay TXN: <span className="font-mono">{booking.onlinePayment.paymentId}</span></span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => printReservationVoucher(booking, true)}
              className="px-5 py-3 text-xs uppercase tracking-[0.15em] font-semibold inline-flex items-center gap-2 transition hover:opacity-90"
              style={{ backgroundColor: 'var(--site-primary)', color: 'var(--site-bg)' }}
            >
              <Printer size={14} /> Print / PDF Voucher
            </button>
            <button
              type="button"
              onClick={handleDownloadCalendar}
              className="px-4 py-3 text-xs uppercase tracking-[0.15em] font-semibold border inline-flex items-center gap-2 transition hover:opacity-80"
              style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 24%, transparent)' }}
            >
              <CalendarPlus size={14} /> Add to Calendar
            </button>
            {hotelPhone && (
              <a
                href={`https://wa.me/${String(hotelPhone).replace(/\D/g, '')}?text=${encodeURIComponent(
                  `Hello! Regarding my direct booking ${booking.reservationNumber} (${booking.guestName}).`
                )}`}
                target="_blank"
                rel="noreferrer"
                className="px-4 py-3 text-xs uppercase tracking-[0.15em] font-semibold bg-emerald-800 text-white hover:bg-emerald-900 transition inline-flex items-center gap-2"
              >
                <MessageCircle size={14} /> Concierge
              </a>
            )}
          </div>
        </div>

        {/* Summary Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 text-sm">
          <div>
            <div className="text-[10px] uppercase tracking-[0.16em] opacity-60">Primary Guest</div>
            <div className="font-semibold text-base mt-1">{booking.guestName}</div>
            <div className="opacity-75">{booking.guestPhone}</div>
            {booking.guestEmail && <div className="opacity-75 text-xs">{booking.guestEmail}</div>}
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-[0.16em] opacity-60">Stay Schedule ({booking.nights} {booking.nights === 1 ? 'Night' : 'Nights'})</div>
            <div className="font-semibold mt-1">{checkInFmt} → {checkOutFmt}</div>
            <div className="opacity-75 text-xs mt-0.5">
              {booking.adults || 1} Adults{booking.children ? `, ${booking.children} Children` : ''} • Plan: {booking.mealPlan || 'EP'}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-[0.16em] opacity-60">Reserved Room(s)</div>
            <div className="font-semibold mt-1">
              {rooms.map((r) => `Room ${r.roomNumber} (${r.roomType})`).join(', ')}
            </div>
            {booking.isGroupBooking && (
              <div className="text-xs font-semibold mt-0.5" style={{ color: 'var(--site-accent)' }}>
                Group Booking • {rooms.length} Suites
              </div>
            )}
          </div>
        </div>

        {/* Financial Breakdown */}
        <div className="border-t pt-6 grid grid-cols-1 sm:grid-cols-2 gap-6 items-end" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)' }}>
          <div className="text-xs space-y-1.5 opacity-80">
            <div>Payment Method: <span className="font-semibold">{isPaidOnline ? 'Razorpay Online Verified' : 'Pay at Hotel'}</span></div>
            {booking.specialRequests && (
              <div>Requests Noted: <span className="italic">{booking.specialRequests}</span></div>
            )}
          </div>

          <div className="p-5 border space-y-2 text-sm" style={{ backgroundColor: 'var(--site-bg)', borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)' }}>
            <div className="flex justify-between">
              <span className="opacity-75">Total Booking Amount</span>
              <span className="font-semibold">{formatCurrencyINR(totalAmt)}</span>
            </div>
            <div className="flex justify-between text-emerald-800">
              <span>Advance Paid</span>
              <span className="font-semibold">- {formatCurrencyINR(advanceAmt)}</span>
            </div>
            <div className="flex justify-between pt-2 border-t text-base font-bold" style={{ borderColor: 'color-mix(in srgb, var(--site-primary) 12%, transparent)' }}>
              <span>{balanceDue <= 0 ? 'Fully Prepaid' : 'Balance Due at Check-In'}</span>
              <span>{formatCurrencyINR(balanceDue)}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="text-center">
        <button
          type="button"
          onClick={() => onStartBooking({})}
          className="text-xs uppercase tracking-[0.16em] font-semibold underline opacity-75 hover:opacity-100"
        >
          Make Another Reservation
        </button>
      </div>
    </div>
  );
}
