// Each member registers their finished page here with ONE line.
// Until a page is registered, the route shows a placeholder.
//
// Keys are page IDs from routes.js (P01 to P26).

import LoginPage from "../features/auth/LoginPage";

export const PAGES = {
  P01: LoginPage,
};
