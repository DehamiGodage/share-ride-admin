// Each member registers their finished page here.
// Until a page is registered, the route shows a placeholder.
//
// Keys are page IDs from routes.js.

// Sign-in pages (P01, P02)
import LoginPage from "../features/auth/LoginPage.jsx";
import ForgotPasswordPage from "../features/auth/ForgotPasswordPage.jsx";
import ResetPasswordPage from "../features/auth/ResetPasswordPage.jsx";
// Dashboard slot, used for now by a teammate's component check page
import DashboardPage from '../features/dashboard/DashboardPage.jsx';

// Member 2: People (P04-P09)
import UsersPage from "../features/users/UsersPage.jsx";
import UserDetailPage from "../features/users/UserDetailPage.jsx";

// Member 3: Rides & Insights (P10-P13, P21)
import RidesPage from "../features/rides/RidesPage.jsx";
import RideDetailPage from "../features/rides/RideDetailPage.jsx";
import BookingsPage from "../features/bookings/BookingsPage.jsx";
import LiveMonitoringPage from "../features/live/LiveMonitoringPage.jsx";
import AnalyticsPage from "../features/analytics/AnalyticsPage.jsx";

// My account (P25)
import AccountPage from "../features/account/AccountPage.jsx";

import SystemHealthPage from "../features/system/SystemHealthPage.jsx";

import  AuditLogPage  from "../features/audit/AuditLogPage.jsx";
import MaintenancePage from "../features/systemPages/MaintenancePage.jsx";

import AdminAccountsPage from "../features/admins/AdminAccountsPage.jsx";
import AcceptInvitePage from "../features/admins/AcceptInvitePage.jsx";

import SettingsPage from "../features/settings/settingPage.jsx";
import ContentPage from "../features/content/contentPage.jsx";

export const PAGES = {
  P01: LoginPage,
  P02: ForgotPasswordPage,
  P02_RESET: ResetPasswordPage,

  P03: DashboardPage, // teammate's page (from develop)

  P04: UsersPage, // Users list (Member 2)
  P05: UserDetailPage, // User detail (Member 2)

  P10: RidesPage, // Rides list (Member 3)
  P11: RideDetailPage, // Ride detail (Member 3)
  P12: BookingsPage, // Bookings list (Member 3)
  P13: LiveMonitoringPage, // Live monitoring (Member 3)
  P21: AnalyticsPage, // Analytics (Member 3)

  P25: AccountPage, // My account (Member 1)
   
  P23 : SystemHealthPage,// member 5

  P22 : AuditLogPage, // Audit log (Member 1)

  P24 : AdminAccountsPage, // Admin accounts (Member 1)
  P24_INVITE: AcceptInvitePage,

  P22 : AuditLogPage, // Audit log (Member 2)

  
  P26_MAINTENANCE: MaintenancePage, // Maintenance (Member 1)

  P19 : SettingsPage,//pricing and rules(member5)
  P20:ContentPage,//content and location(member5)
};