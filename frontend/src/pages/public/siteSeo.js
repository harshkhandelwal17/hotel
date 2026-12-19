import { resolveMedia, DEFAULT_HOSPITALITY_IMAGES, formatCurrencyINR } from './siteTheme';

function upsertMeta(attrName, attrValue, content) {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`meta[${attrName}="${attrValue}"]`);
  if (!content) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertLink(rel, href) {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`link[rel="${rel}"][data-nxhotel-seo="1"]`) ||
    (rel === 'canonical' ? document.head.querySelector('link[rel="canonical"]') : null);
  if (!href) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    el.setAttribute('data-nxhotel-seo', '1');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

function computeCanonicalUrl({ site, slug, activePage, isCustomDomainMode }) {
  if (typeof window === 'undefined') return '';
  const origin = site?.customDomain && site?.domainStatus === 'verified'
    ? `https://${site.customDomain}`
    : window.location.origin;

  const prefix = isCustomDomainMode || (site?.customDomain && site?.domainStatus === 'verified')
    ? ''
    : `/site/${slug}`;

  const pageSuffix = (() => {
    if (activePage === 'rooms') return '/rooms';
    if (activePage === 'amenities') return '/amenities';
    if (activePage === 'gallery') return '/gallery';
    if (activePage === 'about') return '/about';
    if (activePage === 'book') return '/book';
    return '';
  })();

  return `${origin}${prefix}${pageSuffix}` || origin;
}

export function buildHotelPageSeoMeta({ site, roomCatalog = [], activePage, slug, isCustomDomainMode }) {
  const brand = site?.brand || {};
  const hotel = site?.hostel || {};
  const contact = site?.contact || {};
  const seo = site?.seo || {};

  const hotelName = brand.displayName || hotel.name || 'Boutique Hotel';
  const city = contact.city || hotel.city || '';
  const locationLabel = city ? ` in ${city}` : '';
  const pricedRates = roomCatalog.map((r) => Number(r.nightlyRate) || 0).filter((n) => n > 0);
  const lowestRate = pricedRates.length > 0 ? Math.min(...pricedRates) : 0;
  const highestRate = pricedRates.length > 0 ? Math.max(...pricedRates) : 0;

  const baseDesc =
    seo.metaDescription ||
    site?.hero?.subtitle ||
    hotel.description ||
    `Book rooms directly at ${hotelName}${locationLabel}${lowestRate > 0 ? ` starting from ${formatCurrencyINR(lowestRate)}/night` : ''} with instant confirmation.`;

  const pageMetaMap = {
    home: {
      title: seo.metaTitle || `${hotelName}${city ? ` — ${city}` : ''} | Official Direct Website`,
      description: baseDesc,
      noIndex: Boolean(seo.noIndex),
      crumb: 'Home',
    },
    rooms: {
      title: `Rooms & Suites | ${hotelName}${city ? `, ${city}` : ''}`,
      description: `Explore all room categories at ${hotelName}${locationLabel}${lowestRate > 0 ? ` from ${formatCurrencyINR(lowestRate)}/night` : ''}. Real-time availability & instant direct booking.`,
      noIndex: Boolean(seo.noIndex),
      crumb: 'Rooms & Suites',
    },
    amenities: {
      title: `Experiences & Facilities | ${hotelName}${city ? `, ${city}` : ''}`,
      description: site?.experiencesSubtitle || `Discover dining, concierge services, and guest facilities at ${hotelName}${locationLabel}.`,
      noIndex: Boolean(seo.noIndex),
      crumb: 'Experiences',
    },
    gallery: {
      title: `Photo Gallery | ${hotelName}${city ? `, ${city}` : ''}`,
      description: `Browse verified photos of rooms, architecture, and spaces at ${hotelName}${locationLabel}.`,
      noIndex: Boolean(seo.noIndex),
      crumb: 'Gallery',
    },
    about: {
      title: `Contact, Location & Policies | ${hotelName}${city ? `, ${city}` : ''}`,
      description: `Directions, check-in policies, contact phone, and FAQs for ${hotelName}${contact.address || hotel.address ? ` at ${contact.address || hotel.address}` : ''}.`,
      noIndex: Boolean(seo.noIndex),
      crumb: 'About & Contact',
    },
    book: {
      title: `Direct Booking & Availability | ${hotelName}`,
      description: baseDesc,
      noIndex: true,
      crumb: 'Book Direct',
    },
    booking: {
      title: `Reservation Confirmation | ${hotelName}`,
      description: baseDesc,
      noIndex: true,
      crumb: 'Booking Voucher',
    },
  };

  const current = pageMetaMap[activePage] || pageMetaMap.home;
  const canonical = computeCanonicalUrl({ site, slug, activePage, isCustomDomainMode });
  const ogImage = resolveMedia(
    seo.ogImageUrl || site?.hero?.heroImageUrl || site?.about?.imageUrl,
    DEFAULT_HOSPITALITY_IMAGES.hero
  );

  // Build Schema.org structured graphs
  const addressLine = contact.address || hotel.address || '';
  const pincode = contact.pincode || hotel.pincode || '';
  const phone = contact.phone || hotel.contactNumber || '';
  const email = contact.email || hotel.email || '';

  const images = [
    ogImage,
    ...(site?.gallery || []).slice(0, 4).map((g) => resolveMedia(g.url)),
  ].filter(Boolean);

  const hotelSchema = {
    '@type': 'Hotel',
    '@id': `${canonical.split('/rooms')[0].split('/amenities')[0].split('/gallery')[0].split('/about')[0]}#hotel`,
    name: hotelName,
    description: baseDesc,
    url: computeCanonicalUrl({ site, slug, activePage: 'home', isCustomDomainMode }),
    ...(images.length > 0 ? { image: images } : {}),
    ...(phone ? { telephone: phone } : {}),
    ...(email ? { email } : {}),
    priceRange:
      seo.priceRange ||
      (lowestRate > 0
        ? highestRate > lowestRate
          ? `${formatCurrencyINR(lowestRate)} - ${formatCurrencyINR(highestRate)}`
          : `${formatCurrencyINR(lowestRate)}+`
        : '₹₹'),
    checkinTime: site?.policies?.checkInTime || hotel.checkInTime || '12:00 PM',
    checkoutTime: site?.policies?.checkOutTime || hotel.checkOutTime || '11:00 AM',
    address: {
      '@type': 'PostalAddress',
      ...(addressLine ? { streetAddress: addressLine } : {}),
      ...(city ? { addressLocality: city } : {}),
      ...(hotel.state ? { addressRegion: hotel.state } : {}),
      ...(pincode ? { postalCode: pincode } : {}),
      addressCountry: 'IN',
    },
    ...(site?.amenities?.length > 0
      ? {
          amenityFeature: site.amenities.map((a) => ({
            '@type': 'LocationFeatureSpecification',
            name: a.title,
            value: true,
          })),
        }
      : {}),
    ...(roomCatalog.filter((r) => Number(r.nightlyRate) > 0).length > 0
      ? {
          makesOffer: roomCatalog
            .filter((r) => Number(r.nightlyRate) > 0)
            .map((r) => ({
              '@type': 'Offer',
              name: r.displayName || r.roomType,
              description: r.description || undefined,
              price: Number(r.nightlyRate),
              priceCurrency: 'INR',
              availability:
                (r.availableCount || 0) > 0
                  ? 'https://schema.org/InStock'
                  : 'https://schema.org/OutOfStock',
            })),
        }
      : {}),
    ...(site?.testimonials?.length > 0
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: (
              site.testimonials.reduce((acc, t) => acc + (Number(t.rating) || 5), 0) /
              site.testimonials.length
            ).toFixed(1),
            reviewCount: site.testimonials.length,
            bestRating: 5,
            worstRating: 1,
          },
        }
      : {}),
    ...([contact.instagramUrl, contact.facebookUrl].filter(Boolean).length > 0
      ? { sameAs: [contact.instagramUrl, contact.facebookUrl].filter(Boolean) }
      : {}),
  };

  const graph = [hotelSchema];

  // BreadcrumbList Schema
  const homeUrl = computeCanonicalUrl({ site, slug, activePage: 'home', isCustomDomainMode });
  const breadcrumbItems = [
    { '@type': 'ListItem', position: 1, name: hotelName, item: homeUrl },
  ];
  if (activePage !== 'home') {
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: 2,
      name: current.crumb,
      item: canonical,
    });
  }
  graph.push({
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbItems,
  });

  // FAQPage Schema (when real FAQs exist)
  if ((activePage === 'about' || activePage === 'home') && site?.policies?.faqs?.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: site.policies.faqs
        .filter((f) => f?.question && f?.answer)
        .map((f) => ({
          '@type': 'Question',
          name: f.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: f.answer,
          },
        })),
    });
  }

  return {
    title: current.title,
    description: current.description,
    keywords: seo.keywords || [hotelName, city ? `hotel in ${city}` : '', city ? `${city} rooms` : '', 'direct hotel booking'].filter(Boolean).join(', '),
    robots: current.noIndex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large',
    canonical,
    ogImage,
    hotelName,
    googleSiteVerification: seo.googleSiteVerification || '',
    favicon: resolveMedia(brand.logoUrl || hotel.logo || ''),
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': graph,
    },
  };
}

export function applyDocumentSeo(meta) {
  if (typeof document === 'undefined' || !meta) return;

  document.title = meta.title;
  upsertMeta('name', 'description', meta.description);
  upsertMeta('name', 'keywords', meta.keywords);
  upsertMeta('name', 'robots', meta.robots);
  upsertMeta('name', 'google-site-verification', meta.googleSiteVerification);

  // OpenGraph
  upsertMeta('property', 'og:type', 'website');
  upsertMeta('property', 'og:locale', 'en_IN');
  upsertMeta('property', 'og:site_name', meta.hotelName);
  upsertMeta('property', 'og:title', meta.title);
  upsertMeta('property', 'og:description', meta.description);
  upsertMeta('property', 'og:url', meta.canonical);
  upsertMeta('property', 'og:image', meta.ogImage);

  // Twitter
  upsertMeta('name', 'twitter:card', 'summary_large_image');
  upsertMeta('name', 'twitter:title', meta.title);
  upsertMeta('name', 'twitter:description', meta.description);
  upsertMeta('name', 'twitter:image', meta.ogImage);

  upsertLink('canonical', meta.canonical);
  if (meta.favicon) {
    upsertLink('icon', meta.favicon);
  }

  let script = document.getElementById('nxhotel-seo-jsonld');
  if (!script) {
    script = document.createElement('script');
    script.id = 'nxhotel-seo-jsonld';
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(meta.jsonLd);
}
