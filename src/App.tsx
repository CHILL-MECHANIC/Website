import React from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { CartProvider } from "@/contexts/CartContext";
import { AuthProvider } from "@/contexts/AuthContext";
import { LocationProvider } from "@/contexts/LocationContext";
import Index from "./pages/Index";
import { ServiceCityOrItem, ServiceTypeRedirect } from "./pages/ServiceRoute";
import Cart from "./pages/Cart";
// Admin pages load on demand, so public visitors never download them.
const AdminDashboard = React.lazy(() => import("./pages/admin/AdminDashboard"));
const AdminBookings = React.lazy(() => import("./pages/admin/AdminBookings"));
const AdminBookingEdit = React.lazy(() => import("./pages/admin/AdminBookingEdit"));
const AdminServices = React.lazy(() => import("./pages/admin/AdminServices"));
const AdminTechnicians = React.lazy(() => import("./pages/admin/AdminTechnicians"));
const AdminRatings = React.lazy(() => import("./pages/admin/AdminRatings"));
const AdminAnalytics = React.lazy(() => import("./pages/admin/AdminAnalytics"));
const AdminSettings = React.lazy(() => import("./pages/admin/AdminSettings"));
import Payment from "./pages/Payment";
import BookingSuccess from "./pages/BookingSuccess";
import Auth from "./pages/Auth";
import About from "./pages/About";
import Contact from "./pages/Contact";
import Privacy from "./pages/Privacy";
import NotFound from "./pages/NotFound";
import UserProfile from "./components/UserProfile";
import SMS from "./pages/SMS";
import BlogPage from "./pages/BlogPage";
import BlogArticle from "./pages/BlogArticle";
import GalleryPage from "./pages/GalleryPage";
import PaymentHistory from "./pages/PaymentHistory";
import { ScrollToTop } from "./components/ScrollToTop";
import { FestiveTheme } from "./components/Festive";
import AppDownloadSection from "./components/AppDownloadSection";
import LaunchSplash from "./components/LaunchSplash";

const queryClient = new QueryClient();

const App = () => (
  <>
    <TooltipProvider>
      <AuthProvider>
        <CartProvider>
          <LocationProvider>
          <Toaster />
          <Sonner />
          <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <ScrollToTop />
            <FestiveTheme />
            <AppDownloadSection />
            <LaunchSplash />
            <React.Suspense fallback={<div className="min-h-screen" aria-busy="true" />}>
            <Routes>
              <Route path="/" element={<Index />} />
              <Route path="/services/:serviceType" element={<ServiceTypeRedirect />} />
              <Route path="/services/:serviceType/:serviceId" element={<ServiceCityOrItem />} />
              <Route path="/cart" element={<Cart />} />
              <Route path="/payment" element={<Payment />} />
              <Route path="/booking-success" element={<BookingSuccess />} />
              <Route path="/auth" element={<Auth />} />
              <Route path="/profile" element={<UserProfile />} />
              <Route path="/payment-history" element={<PaymentHistory />} />
              <Route path="/about" element={<About />} />
              <Route path="/contact" element={<Contact />} />
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/sms" element={<SMS />} />
              <Route path="/blog" element={<BlogPage />} />
              <Route path="/blog/:id" element={<BlogArticle />} />
              <Route path="/gallery" element={<GalleryPage />} />
              
              {/* Admin Routes */}              <Route path="/admin" element={<AdminDashboard />} />
              <Route path="/admin/bookings" element={<AdminBookings />} />
              <Route path="/admin/bookings/:bookingId" element={<AdminBookingEdit />} />
              <Route path="/admin/services" element={<AdminServices />} />
              <Route path="/admin/technicians" element={<AdminTechnicians />} />
              <Route path="/admin/ratings" element={<AdminRatings />} />
              <Route path="/admin/analytics" element={<AdminAnalytics />} />
              <Route path="/admin/settings" element={<AdminSettings />} />
              
              {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
              <Route path="*" element={<NotFound />} />
            </Routes>
            </React.Suspense>
          </BrowserRouter>
          </LocationProvider>
        </CartProvider>
      </AuthProvider>
    </TooltipProvider>
  </>
);

export default App;
