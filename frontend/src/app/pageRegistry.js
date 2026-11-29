
// Each member registers their finished page here.
// Until a page is registered, the route shows a placeholder.
//
// Keys are page IDs from routes.js.

import LoginPage from "../features/auth/LoginPage.jsx";
import ForgotPasswordPage from "../features/auth/ForgotPasswordPage.jsx";
import ResetPasswordPage from "../features/auth/ResetPasswordPage.jsx";
import KitCheck from '../features/dev/KitCheck';

export const PAGES = {
  P01: LoginPage,
  P02: ForgotPasswordPage,
  P02_RESET: ResetPasswordPage,
  P03: KitCheck,
};
