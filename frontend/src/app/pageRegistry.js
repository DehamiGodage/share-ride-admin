// Each member registers their finished page here.
// Until a page is registered, the route shows a placeholder.
//
// Keys are page IDs from routes.js.

// Sign-in pages (P01, P02)
import LoginPage from "../features/auth/LoginPage.jsx";
import ForgotPasswordPage from "../features/auth/ForgotPasswordPage.jsx";
import ResetPasswordPage from "../features/auth/ResetPasswordPage.jsx";

// Member 2: People (P04-P09)
import UsersPage from "../pages/users/UsersPage.jsx";

export const PAGES = {
  P01: LoginPage,
  P02: ForgotPasswordPage,
  P02_RESET: ResetPasswordPage,

  P04: UsersPage, // Users list (Member 2)
};