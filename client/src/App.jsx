import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { PublicLayout, CustomerLayout, AdminLayout } from './components/Layout';
import { ProtectedRoute, RoleGuard } from './components/guards';
import Home from './pages/Home';
import Facilities from './pages/Facilities';
import FacilityDetail from './pages/FacilityDetail';
import PayResult from './pages/PayResult';
import { CompetitionsList, CompetitionDetail } from './pages/Competitions';
import { Login, Register, ForgotPassword, ResetPassword } from './pages/Auth';
import { About, Contact, Policies, Faq, NotFound } from './pages/Static';
import { Dashboard, MyBookings, Receipt, MyRegistrations, MyTeams, Notifications, Profile, Support } from './pages/Customer';
import { AdminOverview, AdminBookings, AdminVenues, AdminFacilities, AdminCompetitions, AdminUsers, AdminPayments, AdminReviews, AdminAnnouncements, AdminSupport, AdminReports, AdminAuditLogs } from './pages/Admin';
export default function App() {
    return <Routes>
  <Route element={<PublicLayout />}>
   <Route index element={<Home />}/>
   <Route path="grounds" element={<Navigate to="/facilities" replace/>}/>
   <Route path="facilities" element={<Facilities />}/>
   <Route path="facilities/:id" element={<FacilityDetail />}/>
   <Route path="competitions" element={<CompetitionsList />}/>
   <Route path="competitions/:id" element={<CompetitionDetail />}/>
   <Route path="about" element={<About />}/>
   <Route path="contact" element={<Contact />}/>
   <Route path="policies" element={<Policies />}/>
   <Route path="faq" element={<Faq />}/>
   <Route path="help" element={<Navigate to="/faq" replace/>}/>
   <Route path="login" element={<Login />}/>
   <Route path="register" element={<Register />}/>
   <Route path="forgot-password" element={<ForgotPassword />}/>
   <Route path="reset-password" element={<ResetPassword />}/>
   <Route path="pay/result/:paymentId" element={<ProtectedRoute><PayResult /></ProtectedRoute>}/>
   <Route path="pay/result" element={<ProtectedRoute><PayResult /></ProtectedRoute>}/>
   <Route path="payment-result" element={<ProtectedRoute><PayResult /></ProtectedRoute>}/>
   <Route element={<ProtectedRoute><CustomerLayout /></ProtectedRoute>}>
    <Route path="dashboard" element={<Dashboard />}/>
    <Route path="my-bookings" element={<MyBookings />}/>
    <Route path="my-bookings/:id/receipt" element={<Receipt />}/>
    <Route path="my-bookings/:id" element={<Receipt />}/>
    <Route path="my-registrations" element={<MyRegistrations />}/>
    <Route path="my-teams" element={<MyTeams />}/>
    <Route path="notifications" element={<Notifications />}/>
    <Route path="profile" element={<Profile />}/>
    <Route path="support" element={<Support />}/>
   </Route>
   <Route element={<ProtectedRoute><RoleGuard roles={['admin']}><AdminLayout /></RoleGuard></ProtectedRoute>}>
    <Route path="admin" element={<AdminOverview />}/>
    <Route path="admin/bookings" element={<AdminBookings />}/>
    <Route path="admin/venues" element={<AdminVenues />}/>
    <Route path="admin/facilities" element={<AdminFacilities />}/>
    <Route path="admin/competitions" element={<AdminCompetitions />}/>
    <Route path="admin/users" element={<AdminUsers />}/>
    <Route path="admin/payments" element={<AdminPayments />}/>
    <Route path="admin/reviews" element={<AdminReviews />}/>
    <Route path="admin/announcements" element={<AdminAnnouncements />}/>
    <Route path="admin/support" element={<AdminSupport />}/>
    <Route path="admin/reports" element={<AdminReports />}/>
    <Route path="admin/audit-logs" element={<AdminAuditLogs />}/>
   </Route>
   <Route path="*" element={<NotFound />}/>
  </Route>
 </Routes>;
}
