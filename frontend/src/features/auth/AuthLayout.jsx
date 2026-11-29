
import { ShieldCheck, LockKeyhole } from "lucide-react";
import "./login.css";

export default function AuthLayout({ titleId, children }) {
  return (
    <main className="login">
      <section
        className="login__card"
        aria-labelledby={titleId}
      >
        <div className="login__brand">
          <div className="login__logo">
            <ShieldCheck size={30} aria-hidden="true" />
          </div>

          <div>
            <h1>Share-Ride</h1>
            <p>Admin Console</p>
          </div>

          <span className="login__env">
            {import.meta.env.VITE_APP_ENV ||
              import.meta.env.MODE}
          </span>
        </div>

        {children}

        <footer className="login__footer">
          <LockKeyhole size={13} aria-hidden="true" />
          Authorized administrators only
        </footer>
      </section>
    </main>
  );
}
