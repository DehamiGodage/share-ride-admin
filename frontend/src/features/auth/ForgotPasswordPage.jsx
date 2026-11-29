
import { useRef, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import {
  Mail,
  ArrowLeft,
  LoaderCircle,
  CheckCircle2,
} from "lucide-react";

import { api } from "../../shared/api/client.js";
import { useAuth } from "../../app/AuthContext.jsx";
import AuthLayout from "./AuthLayout.jsx";

const CONFIRMATION_MESSAGE =
  "If an account exists, we have sent a reset link.";

export default function ForgotPasswordPage() {
  const { isAuthenticated, isLoading } = useAuth();

  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const requestPending = useRef(false);

  async function handleSubmit(e) {
    e.preventDefault();

    if (requestPending.current) return;

    setError("");

    const normalizedEmail = email.trim().toLowerCase();

    if (!normalizedEmail) {
      setError("Please enter your email address.");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError("Please enter a valid email address.");
      return;
    }

    requestPending.current = true;
    setBusy(true);

    try {
      await api.post(
        "/auth/forgot-password",
        { email: normalizedEmail },
        { auth: false }
      );

      setSubmitted(true);
    } catch (err) {
      if (err.status === 429) {
        setError(
          "Too many requests. Please try again later."
        );
      } else {
        setError(
          "Unable to process your request. Please try again."
        );
      }
    } finally {
      requestPending.current = false;
      setBusy(false);
    }
  }

  function handleDifferentEmail() {
    setEmail("");
    setError("");
    setSubmitted(false);
  }

  if (isLoading) {
    return (
      <AuthLayout titleId="forgot-title">
        <h1 id="forgot-title" className="login__title">
          Loading...
        </h1>
      </AuthLayout>
    );
  }

  if (isAuthenticated) {
  return <Navigate to="/" replace />;
}

  return (
    <AuthLayout titleId="forgot-title">
      {submitted ? (
        <>
          <div className="recovery__icon recovery__icon--success">
            <CheckCircle2 size={30} />
          </div>

          <h1 id="forgot-title" className="login__title">
            Check your email
          </h1>

          <p className="login__info" role="status">
            {CONFIRMATION_MESSAGE}
          </p>

          <p className="login__hint">
            The reset link is valid for 30 minutes and
            can only be used once. Check your spam folder
            if you cannot find the email.
          </p>

          <div className="login__links">
            <button
              type="button"
              className="login__link"
              onClick={handleDifferentEmail}
            >
              Use a different email
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="recovery__icon">
            <Mail size={28} />
          </div>

          <h1 id="forgot-title" className="login__title">
            Forgot your password?
          </h1>

          <p className="login__hint">
            Enter your admin email address to request
            a password reset link.
          </p>

          <form
            className="login__form"
            onSubmit={handleSubmit}
            noValidate
          >
            {error && (
              <p className="login__error" role="alert">
                {error}
              </p>
            )}

            <label htmlFor="forgot-email">
              Email address
            </label>

            <div className="login__field">
              <Mail size={18} aria-hidden="true" />

              <input
                id="forgot-email"
                name="email"
                type="email"
                autoComplete="username"
                placeholder="Enter your admin email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setError("");
                }}
                disabled={busy}
                autoFocus
                required
              />
            </div>

            <button
              type="submit"
              className="login__submit"
              disabled={busy || !email.trim()}
            >
              {busy && (
                <LoaderCircle
                  size={18}
                  className="login__spinner"
                  aria-hidden="true"
                />
              )}

              {busy ? "Sending..." : "Send reset link"}
            </button>
          </form>
        </>
      )}

      <div className="login__links">
        <Link to="/login" className="login__link">
          <ArrowLeft size={16} />
          Back to sign in
        </Link>
      </div>
    </AuthLayout>
  );
}
