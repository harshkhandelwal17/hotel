import React, { useContext } from 'react';
import { BrowserRouter, HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, AuthContext } from './context/AuthContext';
import ProtectedRoute from './routes/ProtectedRoute';

// Automatically choose HashRouter for local Electron file:// and BrowserRouter for Web/Cloud
const Router = typeof window !== 'undefined' && window.location.protocol === 'file:' ? HashRouter : BrowserRouter;

// Pages - Lazy Loaded for Extreme Performance
import { Suspense } from 'react';
import AppLayout from './components/layout/AppLayout';
import RouteErrorBoundary from './components/common/RouteErrorBoundary';
import { lazyWithRetry } from './utils/lazyWithRetry';

const Login = lazyWithRetry(() => import('./pages/auth/Login'));
const ReceptionistDashboard = lazyWithRetry(() => import('./pages/receptionist/Dashboard'));
const CheckIn = lazyWithRetry(() => import('./pages/receptionist/CheckIn'));
const CheckoutList = lazyWithRetry(() => import('./pages/receptionist/CheckoutList'));
const RoomsView = lazyWithRetry(() => import('./pages/receptionist/RoomsView'));
const Reservations = lazyWithRetry(() => import('./pages/receptionist/Reservations'));
const GuestProfile = lazyWithRetry(() => import('./pages/receptionist/GuestProfile'));
const ManageHostels = lazyWithRetry(() => import('./pages/admin/ManageHostels'));
const ManageRooms = lazyWithRetry(() => import('./pages/admin/ManageRooms'));
const Reports = lazyWithRetry(() => import('./pages/admin/Reports'));
const ManageStaff = lazyWithRetry(() => import('./pages/admin/ManageStaff'));
const PaymentsList = lazyWithRetry(() => import('./pages/receptionist/PaymentsList'));
const GuestDirectory = lazyWithRetry(() => import('./pages/receptionist/GuestDirectory'));
const Laundry = lazyWithRetry(() => import('./pages/receptionist/Laundry'));
const DailyRegister = lazyWithRetry(() => import('./pages/receptionist/DailyRegister'));
const RestaurantPos = lazyWithRetry(() => import('./pages/receptionist/RestaurantPos'));
const OtaSyncPage = lazyWithRetry(() => import('./pages/admin/OtaSyncPage'));
const BanquetHalls = lazyWithRetry(() => import('./pages/receptionist/BanquetHalls'));
const WebsiteBuilder = lazyWithRetry(() => import('./pages/admin/WebsiteBuilder'));
const HotelWebsite = lazyWithRetry(() => import('./pages/public/HotelWebsite'));
const PrivacyPolicy = lazyWithRetry(() => import('./pages/public/PrivacyPolicy'));
const SuperAdminDashboard = lazyWithRetry(() => import('./pages/admin/SuperAdminDashboard'));
const PoliceDashboard = lazyWithRetry(() => import('./pages/police/PoliceDashboard'));
const SalesDashboard = lazyWithRetry(() => import('./pages/sales/SalesDashboard'));

import { ToastProvider } from './components/ui/Toast';
import { LanguageProvider } from './context/LanguageContext';
import { isCustomDomainHost } from './utils/customDomain';

// Role-aware root redirect component
const RootRedirect = () => {
  const { user, loading } = useContext(AuthContext);
  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-black"></div>
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'superadmin') return <Navigate to="/superadmin" replace />;
  if (user.role === 'sales') return <Navigate to="/sales" replace />;
  if (user.role === 'police') return <Navigate to="/police" replace />;
  return <Navigate to="/dashboard" replace />;
};

function App() {
  const customDomainHost = typeof window !== 'undefined' && isCustomDomainHost(window.location.hostname)
    ? window.location.hostname
    : '';

  if (customDomainHost) {
    return (
      <AuthProvider>
        <LanguageProvider>
          <ToastProvider>
            <Router>
              <RouteErrorBoundary>
                <Suspense fallback={<div className="flex items-center justify-center h-screen w-screen bg-[#FAF8F5]"><div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#1F2421]"></div></div>}>
                  <Routes>
                    <Route path="/privacy-policy" element={<PrivacyPolicy />} />
                    <Route path="/privacy" element={<PrivacyPolicy />} />
                    <Route path="/site/:slug/*" element={<HotelWebsite />} />
                    <Route path="/*" element={<HotelWebsite customDomainHost={customDomainHost} />} />
                  </Routes>
                </Suspense>
              </RouteErrorBoundary>
            </Router>
          </ToastProvider>
        </LanguageProvider>
      </AuthProvider>
    );
  }

  return (
    <AuthProvider>
      <LanguageProvider>
        <ToastProvider>
        <Router>
        <RouteErrorBoundary>
        <Suspense fallback={<div className="flex items-center justify-center h-screen w-screen bg-[#F9FAFB]"><div className="animate-spin rounded-full h-10 w-10 border-b-2 border-black"></div></div>}>
          <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/privacy-policy" element={<PrivacyPolicy />} />
          <Route path="/privacy" element={<PrivacyPolicy />} />
          <Route path="/site/:slug/*" element={<HotelWebsite />} />

          {/* Shared staff routes (Only for receptionists and hotel admins) */}
          <Route element={<ProtectedRoute allowedRoles={['receptionist', 'admin']} />}>
            <Route element={<AppLayout />}>
              <Route path="/dashboard" element={<ReceptionistDashboard />} />
              <Route path="/checkin" element={<CheckIn />} />
              <Route path="/checkouts" element={<CheckoutList />} />
              <Route path="/rooms" element={<RoomsView />} />
              <Route path="/reservations" element={<Reservations />} />
              <Route path="/calendar" element={<Reservations initialView="calendar" />} />
              <Route path="/payments" element={<PaymentsList />} />
              <Route path="/laundry" element={<Laundry />} />
              <Route path="/guests/:id" element={<GuestProfile />} />
              <Route path="/guests" element={<GuestDirectory />} />
              <Route path="/register" element={<DailyRegister />} />
              <Route path="/daybook" element={<DailyRegister />} />
              <Route path="/pos" element={<RestaurantPos />} />
              <Route path="/restaurant" element={<RestaurantPos />} />
              <Route path="/ota-sync" element={<OtaSyncPage />} />
              <Route path="/ota" element={<OtaSyncPage />} />
              <Route path="/banquet" element={<BanquetHalls />} />
            </Route>
          </Route>

          {/* Hotel Admin and Superadmin */}
          <Route element={<ProtectedRoute allowedRoles={['admin', 'superadmin']} />}>
            <Route element={<AppLayout />}>
              <Route path="/admin/hostels" element={<ManageHostels />} />
              <Route path="/admin/rooms" element={<ManageRooms />} />
              <Route path="/admin/reports" element={<Reports />} />
              <Route path="/admin/staff" element={<ManageStaff />} />
              <Route path="/admin/website" element={<WebsiteBuilder />} />
            </Route>
          </Route>

          {/* Superadmin Headquarters only */}
          <Route element={<ProtectedRoute allowedRoles={['superadmin']} />}>
            <Route path="/superadmin" element={<SuperAdminDashboard />} />
          </Route>

          {/* Sales Executive Portal */}
          <Route element={<ProtectedRoute allowedRoles={['sales', 'superadmin']} />}>
            <Route path="/sales" element={<SalesDashboard />} />
          </Route>

          {/* Police Department Command Portal */}
          <Route element={<ProtectedRoute allowedRoles={['police', 'superadmin']} />}>
            <Route path="/police" element={<PoliceDashboard />} />
          </Route>

          {/* Smart Root & Fallback Redirects */}
          <Route path="/" element={<RootRedirect />} />
          <Route path="*" element={<RootRedirect />} />
        </Routes>
        </Suspense>
        </RouteErrorBoundary>
      </Router>
      </ToastProvider>
      </LanguageProvider>
    </AuthProvider>
  );
}

export default App;
