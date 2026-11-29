import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import {
  Mail,
  LockKeyhole,
  Eye,
  EyeOff,
  ShieldCheck,
  ArrowLeft,
  LoaderCircle,
} from "lucide-react";

import { api } from "../../shared/api/client";
import { getDeviceToken } from "../../shared/api/session";
import { useAuth } from "../../app/AuthContext";

import OtpInput from "./OtpInput";
import "./login.css";

export default function LoginPage() {
  const { signIn, isAuthenticated } = useAuth();
  const location = useLocation();

  const [step, setStep] = useState("credentials");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [challengeToken, setChallengeToken] = useState("");
  const [otp, setOtp] = useState("");
  const [otpKey, setOtpKey] = useState(0);

  const [useBackup, setUseBackup] = useState(false);
  const [backupCode, setBackupCode] = useState("");
  const [trustDevice, setTrustDevice] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [info, setInfo] = useState(() => {
  const notice = location.state?.notice;

  if (typeof notice === "string" && notice) {
    return notice;
  }

  try {
    return sessionStorage.getItem("sr_expired") || "";
  } catch {
    return "";
  }
});

  const [seconds, setSeconds] = useState(0);

  const requestPending = useRef(false);

  useEffect(() => {
  try {
    sessionStorage.removeItem("sr_expired");
  } catch {
    // Storage may be unavailable.
  }
}, []);

  const from = location.state?.from;

  const destination =
    typeof from === "string" &&
    from.startsWith("/") &&
    !from.startsWith("//") &&
    !from.includes("\\") &&
    !from.startsWith("/login")
      ? from
      : "/";

  useEffect(() => {
    if (seconds <= 0) return;

    const timer = setTimeout(() => {
      setSeconds((previous) => previous - 1);
    }, 1000);

    return () => clearTimeout(timer);
  }, [seconds]);

  function startRequest() {
    if (requestPending.current) return false;

    requestPending.current = true;
    setBusy(true);
    setError("");
    setInfo("");

    return true;
  }

  function finishRequest() {
    requestPending.current = false;
    setBusy(false);
  }

  function backToCredentials() {
    setStep("credentials");
    setChallengeToken("");
    setPassword("");
    setOtp("");
    setOtpKey((previous) => previous + 1);
    setBackupCode("");
    setUseBackup(false);
    setTrustDevice(false);
    setError("");
    setInfo("");
    setSeconds(0);
  }

  async function handleLogin(event) {
    event.preventDefault();

    if (!email.trim() || !password) {
      setError("Please enter your email and password.");
      return;
    }

    if (!startRequest()) return;

    try {
      const deviceToken = getDeviceToken();

      const response = await api.post(
        "/auth/login",
        {
          email: email.trim(),
          password,
          ...(deviceToken ? { deviceToken } : {}),
        },
        { auth: false }
      );

      const data = response.data;

      setPassword("");

      if (data.twoFactorRequired) {
        setChallengeToken(data.challengeToken);
        setStep("verification");
        setSeconds(30);
      } else {
        await signIn(data);
      }
    } catch (err) {
      setError(err.message || "Unable to sign in.");
    } finally {
      finishRequest();
    }
  }

  async function verifyCode(code, isBackup = false) {
    if (!code || !challengeToken) return;
    if (!startRequest()) return;

    try {
      const response = await api.post(
        "/auth/2fa/verify",
        {
          challengeToken,
          ...(isBackup
            ? { backupCode: code.trim() }
            : { code }),
          trustDevice,
        },
        { auth: false }
      );

      await signIn(response.data);
    } catch (err) {
      if (
        err.status === 401 &&
        /sign-in step expired|start again/i.test(err.message || "")
      ) {
        backToCredentials();
        setError("Verification expired. Please sign in again.");
      } else {
        setError(err.message || "Verification failed.");
        setOtp("");
        setOtpKey((previous) => previous + 1);
        setBackupCode("");
      }
    } finally {
      finishRequest();
    }
  }

  function handleVerification(event) {
    event.preventDefault();

    if (useBackup) {
      if (!backupCode.trim()) {
        setError("Please enter your backup code.");
        return;
      }

      verifyCode(backupCode, true);
    } else {
      if (otp.length !== 6) {
        setError("Please enter the six-digit code.");
        return;
      }

      verifyCode(otp);
    }
  }

  function handleOtpComplete(code) {
    setOtp(code);
    verifyCode(code);
  }

  async function handleResend() {
    if (seconds > 0) return;
    if (!startRequest()) return;

    try {
      const response = await api.post(
        "/auth/2fa/resend",
        {},
        { auth: false }
      );

      setInfo(
        response.data?.message ||
          "Open your authenticator app for the current code."
      );

      setSeconds(30);
    } catch (err) {
      setError(err.message || "Unable to get verification help.");
    } finally {
      finishRequest();
    }
  }

  function toggleBackupMode() {
    setUseBackup((previous) => !previous);
    setBackupCode("");
    setOtp("");
    setOtpKey((previous) => previous + 1);
    setError("");
    setInfo("");
  }

  if (isAuthenticated) {
    return <Navigate to={destination} replace />;
  }

  return (
    <main className="login">
      <section className="login__card">

        {/* Brand */}

        <div className="login__brand">
          <div className="login__logo">
            <ShieldCheck size={30} />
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

        {/* Feedback messages */}

        {error && (
          <div className="login__error" role="alert">
            {error}
          </div>
        )}

        {info && (
          <div className="login__info" role="status">
            {info}
          </div>
        )}

        {/* Stage 1: Credentials */}

        {step === "credentials" && (
          <>
            <h2 className="login__title">
              Welcome back
            </h2>

            <p className="login__hint">
              Sign in to manage the Share-Ride platform.
            </p>

            <form
              className="login__form"
              onSubmit={handleLogin}
            >
              <label htmlFor="email">
                Email address
              </label>

              <div className="login__field">
                <Mail size={18} />

                <input
                  id="email"
                  type="email"
                  placeholder="admin@example.com"
                  autoComplete="username"
                  value={email}
                  disabled={busy}
                  required
                  onChange={(event) =>
                    setEmail(event.target.value)
                  }
                />
              </div>

              <label htmlFor="password">
                Password
              </label>

              <div className="login__field">
                <LockKeyhole size={18} />

                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  value={password}
                  disabled={busy}
                  required
                  onChange={(event) =>
                    setPassword(event.target.value)
                  }
                />

                <button
                  type="button"
                  className="login__eye"
                  disabled={busy}
                  aria-label={
                    showPassword
                      ? "Hide password"
                      : "Show password"
                  }
                  onClick={() =>
                    setShowPassword((previous) => !previous)
                  }
                >
                  {showPassword ? (
                    <EyeOff size={18} />
                  ) : (
                    <Eye size={18} />
                  )}
                </button>
              </div>

              <div className="login__forgot">
                <Link to="/forgot-password">
                  Forgot password?
                </Link>
              </div>

              <button
                type="submit"
                className="login__submit"
                disabled={busy}
              >
                {busy ? (
                  <>
                    <LoaderCircle
                      size={18}
                      className="login__spinner"
                    />
                    Signing in...
                  </>
                ) : (
                  "Sign in"
                )}
              </button>
            </form>
          </>
        )}

        {/* Stage 2: Two-factor verification */}

        {step === "verification" && (
          <>
            <h2 className="login__title">
              Two-step verification
            </h2>

            <p className="login__hint">
              {useBackup
                ? "Enter one of your unused backup codes."
                : "Enter the six-digit code from your authenticator app."}
            </p>

            <form
              className="login__form"
              onSubmit={handleVerification}
            >
              <label className="login__check">
                <input
                  type="checkbox"
                  checked={trustDevice}
                  disabled={busy}
                  onChange={(event) =>
                    setTrustDevice(event.target.checked)
                  }
                />

                Trust this device for 30 days
              </label>

              {useBackup ? (
                <div className="login__field">
                  <LockKeyhole size={18} />

                  <input
                    type="text"
                    aria-label="Backup code"
                    placeholder="Enter backup code"
                    value={backupCode}
                    autoComplete="off"
                    disabled={busy}
                    required
                    onChange={(event) =>
                      setBackupCode(event.target.value)
                    }
                  />
                </div>
              ) : (
                <OtpInput
                  key={otpKey}
                  disabled={busy}
                  onComplete={handleOtpComplete}
                />
              )}

              <button
                type="submit"
                className="login__submit"
                disabled={busy}
              >
                {busy ? (
                  <>
                    <LoaderCircle
                      size={18}
                      className="login__spinner"
                    />
                    Verifying...
                  </>
                ) : (
                  "Verify & sign in"
                )}
              </button>

              {!useBackup && (
                <button
                  type="button"
                  className="login__link"
                  disabled={busy || seconds > 0}
                  onClick={handleResend}
                >
                  {seconds > 0
                    ? `Need help? (${seconds}s)`
                    : "Need help with your code?"}
                </button>
              )}

              <button
                type="button"
                className="login__link"
                disabled={busy}
                onClick={toggleBackupMode}
              >
                {useBackup
                  ? "Use authenticator code instead"
                  : "Use a backup code instead"}
              </button>

              <button
                type="button"
                className="login__back"
                disabled={busy}
                onClick={backToCredentials}
              >
                <ArrowLeft size={16} />
                Back to sign in
              </button>
            </form>
          </>
        )}

        <footer className="login__footer">
          <LockKeyhole size={13} />
          Authorized administrators only
        </footer>
      </section>
    </main>
  );
}