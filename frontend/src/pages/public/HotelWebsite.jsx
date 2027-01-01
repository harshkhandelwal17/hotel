import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { buildThemeStyle } from './siteTheme';
import { buildHotelPageSeoMeta, applyDocumentSeo } from './siteSeo';
import {
  PublicNavbar,
  PublicFooter,
  MobileFloatingBookBar,
  BookingLookupModal,
  RoomDetailModal,
  PublicHomeView,
} from './PublicSiteComponents';
import {
  PublicRoomsPage,
  PublicAmenitiesPage,
  PublicGalleryPage,
  PublicAboutContactPage,
  PublicBookingVoucherPage,
} from './PublicPages';
import PublicBookingEngine from './PublicBookingEngine';

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';

export default function HotelWebsite({ customDomainHost = '' }) {
  const { slug: routeSlug } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const [resolvedSlug, setResolvedSlug] = useState(routeSlug || '');
  const slug = routeSlug || resolvedSlug;
  const isCustomDomainMode = Boolean(customDomainHost && !routeSlug);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [site, setSite] = useState(null);
  const [roomCatalog, setRoomCatalog] = useState([]);

  const [lookupOpen, setLookupOpen] = useState(false);
  const [modalRoom, setModalRoom] = useState({ room: null, index: 0 });
  const [bookingPrefill, setBookingPrefill] = useState({});

  const [voucherBooking, setVoucherBooking] = useState(null);
  const [voucherLoading, setVoucherLoading] = useState(false);
  const [voucherError, setVoucherError] = useState('');

  // Determine sub-route under /site/:slug/... or root /... on custom domains
  const basePrefix = isCustomDomainMode ? '' : `/site/${routeSlug || slug}`;
  const subPath = basePrefix && location.pathname.startsWith(basePrefix)
    ? location.pathname.slice(basePrefix.length).replace(/^\/+|\/+$/g, '')
    : (isCustomDomainMode ? location.pathname.replace(/^\/+|\/+$/g, '') : '');

  const segments = subPath ? subPath.split('/') : [];
  const head = segments[0] || '';
  const reservationNumberParam = head === 'booking' ? (segments[1] || '') : '';

  const activePage = (() => {
    if (!head) return 'home';
    if (head === 'rooms') return 'rooms';
    if (head === 'amenities' || head === 'experiences') return 'amenities';
    if (head === 'gallery') return 'gallery';
    if (head === 'about' || head === 'contact') return 'about';
    if (head === 'book') return 'book';
    if (head === 'booking') return 'booking';
    return 'home';
  })();

  // Load hotel public site data (either by URL :slug or incoming customDomainHost)
  useEffect(() => {
    let mounted = true;
    const loadSite = async () => {
      setLoading(true);
      setLoadError('');
      try {
        const res = customDomainHost && !routeSlug
          ? await axios.get(`${API}/api/public/site/resolve/by-host`, {
              params: { host: customDomainHost },
            })
          : await axios.get(`${API}/api/public/site/${routeSlug}`);
        if (!mounted) return;
        const payload = res.data?.data || {};
        setSite(payload.site || null);
        setRoomCatalog(payload.roomCatalog || []);
        if (payload.slug) setResolvedSlug(payload.slug);
      } catch (err) {
        if (!mounted) return;
        setLoadError(err.response?.data?.message || 'This hotel website is currently unavailable.');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    if (routeSlug || customDomainHost) loadSite();
    return () => {
      mounted = false;
    };
  }, [routeSlug, customDomainHost]);

  // Dynamic per-page SEO, OpenGraph, Canonical & Schema.org JSON-LD
  useEffect(() => {
    if (!site) return;
    const seoMeta = buildHotelPageSeoMeta({
      site,
      roomCatalog,
      activePage,
      slug,
      isCustomDomainMode,
    });
    applyDocumentSeo(seoMeta);
  }, [site, roomCatalog, activePage, slug, isCustomDomainMode]);

  // Sync booking prefill from URL query parameters (?checkIn=...&checkOut=...&adults=...&roomType=...)
  useEffect(() => {
    const checkInDate = searchParams.get('checkIn');
    const checkOutDate = searchParams.get('checkOut');
    const adults = searchParams.get('adults');
    const roomType = searchParams.get('roomType');
    if (checkInDate || checkOutDate || adults || roomType) {
      setBookingPrefill({
        ...(checkInDate ? { checkInDate } : {}),
        ...(checkOutDate ? { checkOutDate } : {}),
        ...(adults ? { adults: Number(adults) } : {}),
        ...(roomType ? { roomType } : {}),
      });
    }
  }, [searchParams]);

  // Fetch reservation voucher when visiting /site/:slug/booking/:reservationNumber
  useEffect(() => {
    if (activePage !== 'booking' || !reservationNumberParam || !slug) {
      return;
    }

    // Reuse state if navigated right after booking creation
    if (location.state?.reservation?.reservationNumber === reservationNumberParam) {
      setVoucherBooking(location.state.reservation);
      setVoucherError('');
      setVoucherLoading(false);
      return;
    }

    let mounted = true;
    const phoneParam = String(searchParams.get('phone') || '').replace(/\D/g, '').slice(-10);
    if (phoneParam.length < 10) {
      setVoucherBooking(null);
      setVoucherError('');
      setVoucherLoading(false);
      return;
    }

    const fetchVoucher = async () => {
      setVoucherLoading(true);
      setVoucherError('');
      try {
        const res = await axios.get(
          `${API}/api/public/site/${slug}/booking/${encodeURIComponent(reservationNumberParam)}`,
          { params: { phone: phoneParam } }
        );
        if (!mounted) return;
        setVoucherBooking(res.data?.data?.reservation || null);
      } catch (err) {
        if (!mounted) return;
        setVoucherBooking(null);
        setVoucherError(err.response?.data?.message || 'Could not locate this reservation reference.');
      } finally {
        if (mounted) setVoucherLoading(false);
      }
    };

    fetchVoucher();
    return () => {
      mounted = false;
    };
  }, [activePage, reservationNumberParam, slug, location.state, searchParams]);

  const navigateSite = useCallback(
    (sub, navState = null) => {
      const cleanSub = sub ? sub.replace(/^\/+/, '') : '';
      const target = isCustomDomainMode
        ? (cleanSub ? `/${cleanSub}` : '/')
        : (cleanSub ? `/site/${slug}/${cleanSub}` : `/site/${slug}`);
      navigate(target, navState ? { state: navState } : undefined);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [slug, isCustomDomainMode, navigate]
  );

  const handleStartBooking = useCallback(
    (params = {}) => {
      setBookingPrefill(params);
      const q = new URLSearchParams();
      if (params.checkInDate) q.set('checkIn', params.checkInDate);
      if (params.checkOutDate) q.set('checkOut', params.checkOutDate);
      if (params.adults) q.set('adults', String(params.adults));
      if (params.roomType) q.set('roomType', params.roomType);
      const qs = q.toString();
      navigateSite(qs ? `book?${qs}` : 'book');
    },
    [navigateSite]
  );

  const handleBookingSuccess = useCallback(
    (reservation) => {
      if (!reservation?.reservationNumber) return;
      setVoucherBooking(reservation);
      const phone = String(reservation.guestPhone || '').replace(/\D/g, '').slice(-10);
      const qs = phone ? `?phone=${encodeURIComponent(phone)}` : '';
      navigateSite(`booking/${reservation.reservationNumber}${qs}`, { reservation });
    },
    [navigateSite]
  );

  const handleLookupSubmit = useCallback(
    (resNumber, phone) => {
      setLookupOpen(false);
      const qs = phone ? `?phone=${encodeURIComponent(phone)}` : '';
      navigateSite(`booking/${encodeURIComponent(resNumber)}${qs}`);
    },
    [navigateSite]
  );

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#FAF8F5] text-[#1F2421] p-6">
        <div className="w-10 h-10 border-2 border-[#1F2421] border-t-transparent rounded-full animate-spin mb-4" />
        <div className="text-xs uppercase tracking-[0.25em] opacity-70">Preparing Your Stay...</div>
      </div>
    );
  }

  if (loadError || !site) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF8F5] text-[#1F2421] p-6">
        <div className="max-w-md w-full border border-stone-300 bg-[#F2EFE9] p-10 text-center space-y-4">
          <div className="text-[11px] uppercase tracking-[0.22em] text-[#9A7B4F]">Hotel Showcase</div>
          <h1 className="text-3xl font-normal" style={{ fontFamily: '"Playfair Display", Georgia, serif' }}>
            Website Unavailable
          </h1>
          <p className="text-sm opacity-75">
            {loadError || 'This property website is either unpublished or could not be found.'}
          </p>
        </div>
      </div>
    );
  }

  const themeStyle = buildThemeStyle(site.theme);

  return (
    <div className="min-h-screen flex flex-col selection:bg-amber-900 selection:text-white" style={themeStyle}>
      <PublicNavbar
        site={site}
        activePage={activePage}
        onNavigate={(p) => navigateSite(p)}
        onOpenLookup={() => setLookupOpen(true)}
      />

      <main className="flex-1">
        {activePage === 'home' && (
          <PublicHomeView
            site={site}
            roomCatalog={roomCatalog}
            onNavigate={(p) => navigateSite(p)}
            onStartBooking={handleStartBooking}
            onSelectRoom={(room, index) => setModalRoom({ room, index })}
          />
        )}

        {activePage === 'rooms' && (
          <PublicRoomsPage
            slug={slug}
            site={site}
            roomCatalog={roomCatalog}
            onStartBooking={handleStartBooking}
            onSelectRoom={(room, index) => setModalRoom({ room, index })}
          />
        )}

        {activePage === 'amenities' && (
          <PublicAmenitiesPage
            site={site}
            onStartBooking={handleStartBooking}
          />
        )}

        {activePage === 'gallery' && <PublicGalleryPage site={site} />}

        {activePage === 'about' && (
          <PublicAboutContactPage
            site={site}
            onStartBooking={handleStartBooking}
          />
        )}

        {activePage === 'book' && (
          <PublicBookingEngine
            slug={slug}
            site={site}
            initialCatalog={roomCatalog}
            prefill={bookingPrefill}
            onBookingSuccess={handleBookingSuccess}
          />
        )}

        {activePage === 'booking' && (
          <PublicBookingVoucherPage
            site={site}
            booking={voucherBooking}
            loading={voucherLoading}
            error={voucherError}
            initialRef={reservationNumberParam}
            onLookupSubmit={handleLookupSubmit}
            onStartBooking={handleStartBooking}
          />
        )}
      </main>

      <PublicFooter
        site={site}
        onNavigate={(p) => navigateSite(p)}
        onOpenLookup={() => setLookupOpen(true)}
      />

      {activePage !== 'book' && activePage !== 'booking' && (
        <MobileFloatingBookBar
          lowestRate={(() => {
            const rates = roomCatalog.map((r) => Number(r.nightlyRate) || 0).filter((n) => n > 0);
            return rates.length > 0 ? Math.min(...rates) : 0;
          })()}
          onBook={() => handleStartBooking({})}
        />
      )}

      <BookingLookupModal
        open={lookupOpen}
        onClose={() => setLookupOpen(false)}
        onLookup={handleLookupSubmit}
      />

      <RoomDetailModal
        room={modalRoom.room}
        roomIndex={modalRoom.index}
        onClose={() => setModalRoom({ room: null, index: 0 })}
        onReserve={(room) => {
          setModalRoom({ room: null, index: 0 });
          handleStartBooking({ roomType: room.roomType });
        }}
      />
    </div>
  );
}
