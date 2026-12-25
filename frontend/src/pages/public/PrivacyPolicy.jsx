import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, Lock, Camera, Image as ImageIcon, Database, Trash2, Mail, ArrowLeft, Printer } from 'lucide-react';

const SECTIONS = [
  {
    id: 'overview',
    icon: ShieldCheck,
    title: '1. Overview & Scope',
    body: [
      'NXHotel PMS ("NXHotel", "we", "our", or "us"), operated by NexisParkX, provides a cloud-hosted Property Management System (Web Portal & Mobile Applications on Android and iOS) designed for hotels, lodges, resorts, and guest houses.',
      'This Privacy Policy explains how information is collected, processed, stored, and safeguarded when hotel owners, property managers, receptionists, and authorized staff use the NXHotel Mobile App (package: com.nexisparkx.nxhotel) or web portal at https://nxhotel.nexisparkx.com.',
    ],
  },
  {
    id: 'data-collected',
    icon: Database,
    title: '2. Information Processed Through NXHotel',
    body: [
      'Staff & Account Information: Name, email address, phone number, role (Admin or Receptionist), and encrypted login credentials used strictly for authentication and property access control.',
      'Property & Operations Data: Room inventory, tariffs, reservations, check-in/check-out records, folios, payment receipts (Cash, UPI, Card, Bank Transfer, Khata), restaurant POS orders, daily cash registers, and GST/Non-GST billing invoices.',
      'Guest KYC & Verification Records: Guest names, contact numbers, addresses, check-in/out timestamps, company GSTIN details (when provided), and government Photo ID images/numbers entered or scanned by authorized hotel front-desk staff under local hospitality regulations (including FRRO / Form-C fields for foreign nationals where applicable). The respective hotel/property acts as the Data Controller for its guest records.',
    ],
  },
  {
    id: 'permissions',
    icon: Camera,
    title: '3. Mobile App Permissions & Usage',
    body: [
      'Camera Permission (android.permission.CAMERA / iOS Camera): Accessed strictly when front-desk staff explicitly taps to capture a guest Photo ID card (e.g., Aadhaar, Passport, Driving License) for check-in KYC or AI ID text extraction. NXHotel never captures photos or video in the background.',
      'Photo Library / Media Access (READ_MEDIA_IMAGES / iOS Photo Library): Accessed only when staff chooses an existing ID proof image or property photo from the device gallery to attach to a guest check-in record.',
      'Microphone / Audio Recording: Explicitly disabled and not requested by NXHotel Mobile App.',
    ],
  },
  {
    id: 'third-party',
    icon: ImageIcon,
    title: '4. Infrastructure, AI OCR & Integrations',
    body: [
      'NXHotel does not sell, rent, or share personal or guest data with third-party advertisers, data brokers, or marketing networks.',
      'Where a property enables optional modules (such as AI ID Card OCR, connected WhatsApp invoice/media sync, or Razorpay online booking payments on the hotel booking website), data is transmitted strictly to execute the requested property workflow.',
    ],
  },
  {
    id: 'security',
    icon: Lock,
    title: '5. Data Security & Isolation',
    body: [
      'All communication between the NXHotel Mobile App, web dashboard, and API servers is encrypted in transit using HTTPS/TLS.',
      'Access is protected by signed JWT authentication tokens stored securely on-device (Android Keystore / iOS Keychain via Expo SecureStore) and enforced with strict property-level access boundaries on our servers.',
    ],
  },
  {
    id: 'retention',
    icon: Trash2,
    title: '6. Data Retention & Deletion Requests',
    body: [
      'Property operational and guest stay records are retained as long as the hotel maintains an active workspace or as required for statutory tax (GST) and hospitality compliance.',
      'Account & Data Deletion: Authorized hotel administrators or staff users may request deletion of their account or property data at any time by emailing support@nexisparkx.com from their registered email address. Verified deletion requests are processed within 7–15 business days, subject to mandatory legal/tax retention requirements.',
    ],
  },
  {
    id: 'contact',
    icon: Mail,
    title: '7. Contact Us',
    body: [
      'For privacy questions, security inquiries, or data deletion requests regarding NXHotel PMS or the Android/iOS mobile application:',
      'NexisParkX / NXHotel Support • Website: https://nxhotel.nexisparkx.com • Email: support@nexisparkx.com',
    ],
  },
];

export default function PrivacyPolicy() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center font-black text-sm tracking-tight">
              NX
            </div>
            <div>
              <p className="text-sm font-black text-slate-900 leading-tight">NXHotel PMS</p>
              <p className="text-[11px] font-semibold text-slate-500">Privacy Policy &amp; Data Safety</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <Printer size={14} /> Print
            </button>
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold hover:bg-slate-800"
            >
              <ArrowLeft size={14} /> Staff Portal
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Banner */}
      <div className="bg-slate-900 text-white">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 sm:py-12">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-xs font-bold mb-4">
            <ShieldCheck size={14} /> Google Play &amp; App Store Compliant Policy
          </span>
          <h1 className="text-2xl sm:text-4xl font-black tracking-tight">
            Privacy Policy — NXHotel PMS
          </h1>
          <p className="mt-3 text-sm sm:text-base text-slate-300 max-w-2xl leading-relaxed">
            How NXHotel Web &amp; Mobile App (<code className="text-emerald-300 font-semibold">com.nexisparkx.nxhotel</code>) operated by NexisParkX collects, safeguards, and processes property management and hospitality records.
          </p>
          <p className="mt-4 text-xs font-semibold text-slate-400">
            Effective Date: December 25, 2026 • Last Updated: December 25, 2026
          </p>
        </div>
      </div>

      {/* Main Content */}
      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-5">
        {SECTIONS.map((sec) => {
          const Icon = sec.icon;
          return (
            <section
              key={sec.id}
              id={sec.id}
              className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-7 shadow-2xs"
            >
              <div className="flex items-center gap-3 mb-3">
                <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                  <Icon size={18} />
                </div>
                <h2 className="text-base sm:text-lg font-extrabold text-slate-900">{sec.title}</h2>
              </div>
              <div className="space-y-2.5 text-sm text-slate-600 leading-relaxed">
                {sec.body.map((para, idx) => (
                  <p key={idx}>{para}</p>
                ))}
              </div>
            </section>
          );
        })}

        <footer className="pt-4 pb-10 text-center text-xs text-slate-400 font-medium">
          © {new Date().getFullYear()} NXHotel PMS • Powered by NexisParkX. All rights reserved.
        </footer>
      </main>
    </div>
  );
}
