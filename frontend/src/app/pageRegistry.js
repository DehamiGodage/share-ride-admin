// Each member registers their finished page here.
// Until a page is registered, the route shows a placeholder.
//
// Keys are page IDs from routes.js.

// Sign-in pages (P01, P02)
import LoginPage from "../features/auth/LoginPage.jsx";
import ForgotPasswordPage from "../features/auth/ForgotPasswordPage.jsx";
import ResetPasswordPage from "../features/auth/ResetPasswordPage.jsx";
// Dashboard slot, used for now by a teammate's component check page
import KitCheck from '../features/dev/KitCheck';

// Member 2: People (P04-P09)
import UsersPage from "../features/users/UsersPage.jsx";
import UserDetailPage from "../features/users/UserDetailPage.jsx";

// My account (P25)
import AccountPage from "../features/account/AccountPage.jsx";

export const PAGES = {
  P01: LoginPage,
  P02: ForgotPasswordPage,
  P02_RESET: ResetPasswordPage,

  P03: KitCheck, // teammate's page (from develop)

  P04: UsersPage, // Users list (Member 2)
  P05: UserDetailPage, // User detail (Member 2)

  
  'system-health': SystemHealthPage,P25: AccountPage, // My account (Member 1)
};