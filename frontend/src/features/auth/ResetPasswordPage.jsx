
import { useRef, useState } from "react";
import {
  Link,
  useNavigate,
  useSearchParams,
} from "react-router-dom";

import {
  KeyRound,
  ArrowLeft,
  LoaderCircle,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";

import { api } from "../../shared/api/client.js";
import { useAuth } from "../../app/AuthContext.jsx";
import { clearTrustedDevice } from "../../shared/api/session.js";

import AuthLayout from "./AuthLayout.jsx";
import PasswordField from "./PasswordField.jsx";

import {
  passwordStrength,
  getPasswordBytes,
  MIN_LENGTH,
  MAX_BYTES,
} from "./passwordStrength.js";

export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { signOut, isAuthenticated, isLoading } = useAuth();

  const token = params.get("token") || "";

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [invalidToken, setInvalidToken] = useState(false);

  const requestPending = useRef(false);

  const strength = passwordStrength(password);
  const bytes = getPasswordBytes(password);

  const mismatch =
    confirmPassword.length > 0 &&
    password !== confirmPassword;

  const canSubmit =
    Boolean(token) &&
    !invalidToken &&
    strength.ok &&
    password === confirmPassword &&
    !busy &&
    !isLoading;

  async function handleSubmit(e) {
    e.preventDefault();

    if (!canSubmit || requestPending.current) return;

    setError("");
    setBusy(true);
    requestPending.current = true;

    try {
      await api.post(
        "/auth/reset-password",
        {
          token,
          newPassword: password,
        },
        { auth: false }
      );
    } catch (err) {
      if (
        err.status === 400 &&
        /reset link is invalid or has expired/i.test(
          err.message
        )
      ) {
        setInvalidToken(true);
        setPassword("");
        setConfirmPassword("");
      } else if (err.status === 429) {
        setError(
          "Too many requests. Please try again later."
        );
      } else {
        setError(
          err.message || "Unable to reset your password."
        );
      }

      requestPending.current = false;
      setBusy(false);
      return;
    }

    setPassword("");
    setConfirmPassword("");

    clearTrustedDevice();

    try {
      if (isAuthenticated) {
        await signOut();
      }
    } finally {
      navigate("/login", {
        replace: true,
        state: {
          notice:
            "Your password was changed successfully. Sign in with your new password.",
        },
      });
    }
  }

  if (!token || invalidToken) {
    return (
      <AuthLayout titleId="reset-title">
        <div className="recovery__icon recovery__icon--error">
          <AlertCircle size={30} />
        </div>

        <h1 id="reset-title" className="login__title">
          Invalid reset link
        </h1>

        <p className="login__error" role="alert">
          {!token
            ? "The password reset link is missing or incomplete."
            : "This reset link is invalid or has expired."}
        </p>

        <p className="login__hint">
          Please request a new password reset link.
        </p>

        <Link
          to="/forgot-password"
          className="login__submit"
        >
          Request a new link
        </Link>

        <div className="login__links">
          <Link to="/login" className="login__link">
            <ArrowLeft size={16} />
            Back to sign in
          </Link>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout titleId="reset-title">
      <div className="recovery__icon">
        <KeyRound size={28} />
      </div>

      <h1 id="reset-title" className="login__title">
        Set a new password
      </h1>

      <p className="login__hint">
        Choose a strong password to secure your admin
        account.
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

        <PasswordField
          id="reset-password"
          label="New password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            setError("");
          }}
          placeholder="Enter new password"
          autoFocus
          disabled={busy}
          invalid={Boolean(password) && !strength.ok}
          describedBy="reset-strength"
        />

        <div
          id="reset-strength"
          className={`strength strength--${strength.score}`}
          aria-live="polite"
        >
          <div
            className="strength__bars"
            aria-hidden="true"
          >
            {[1, 2, 3, 4].map((bar) => (
              <span
                key={bar}
                className="strength__bar"
              />
            ))}
          </div>

          <div className="strength__summary">
            <span className="strength__label">
              {strength.label
                ? `Strength: ${strength.label}`
                : "Password strength"}
            </span>

            <span className="strength__label">
              {bytes}/{MAX_BYTES} bytes
            </span>
          </div>

          {strength.note && (
            <p className="strength__note">
              {strength.note}
            </p>
          )}
        </div>

        <div className="password__requirements">
          <div
            className={
              password.length >= MIN_LENGTH
                ? "requirement requirement--met"
                : "requirement"
            }
          >
            <CheckCircle2 size={15} />
            At least {MIN_LENGTH} characters
          </div>

          <div
            className={
              password.length > 0 && bytes <= MAX_BYTES
                ? "requirement requirement--met"
                : "requirement"
            }
          >
            <CheckCircle2 size={15} />
            Maximum {MAX_BYTES} UTF-8 bytes
          </div>
        </div>

        <PasswordField
          id="reset-confirm"
          label="Confirm password"
          value={confirmPassword}
          onChange={(value) => {
            setConfirmPassword(value);
            setError("");
          }}
          placeholder="Confirm new password"
          disabled={busy}
          invalid={mismatch}
          describedBy="reset-match"
        />

        <div id="reset-match" aria-live="polite">
          {mismatch && (
            <p className="password__mismatch">
              Passwords do not match.
            </p>
          )}

          {confirmPassword &&
            password === confirmPassword && (
              <p className="password__match">
                Passwords match.
              </p>
            )}
        </div>

        <p className="login__hint">
          Resetting your password will sign you out
          of all existing sessions.
        </p>

        <button
          type="submit"
          className="login__submit"
          disabled={!canSubmit}
        >
          {busy && (
            <LoaderCircle
              size={18}
              className="login__spinner"
              aria-hidden="true"
            />
          )}

          {busy ? "Resetting..." : "Reset password"}
        </button>
      </form>

      <div className="login__links">
        <Link to="/login" className="login__link">
          <ArrowLeft size={16} />
          Back to sign in
        </Link>
      </div>
    </AuthLayout>
  );
}
