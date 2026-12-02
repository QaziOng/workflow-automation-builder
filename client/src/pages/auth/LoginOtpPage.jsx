import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";

import { useAuth } from "../../features/auth/useAuth.js";
import * as authService from "../../services/authService.js";
import "../../features/auth/auth.css";

function LoginOtpPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { verifyLoginOtp } = useAuth();
  const challengeId = location.state?.challengeId;
  const [otp, setOtp] = useState("");
  const [cooldown, setCooldown] = useState(
    location.state?.resendAvailableInSeconds || 0,
  );
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = window.setTimeout(
      () => setCooldown((remaining) => remaining - 1),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  if (!challengeId) {
    return <Navigate to="/login" replace />;
  }

  async function submitOtp(event) {
    event.preventDefault();
    setError("");
    if (!/^\d{6}$/.test(otp)) {
      setError("Enter the six-digit sign-in code.");
      return;
    }

    setIsBusy(true);
    try {
      await verifyLoginOtp(challengeId, otp);
      navigate("/dashboard", { replace: true });
    } catch (verificationError) {
      setError(verificationError.message || "Unable to verify this code.");
    } finally {
      setIsBusy(false);
    }
  }

  async function resendOtp() {
    setIsBusy(true);
    setError("");
    try {
      const result = await authService.resendLoginOtp(challengeId);
      setCooldown(result.resendAvailableInSeconds || 60);
    } catch (resendError) {
      setError(resendError.message || "Unable to resend the sign-in code.");
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <header className="auth-topbar">
        <Link
          className="auth-brand"
          to="/login"
          aria-label="Workflow Builder"
        >
          <span className="auth-brand__mark" aria-hidden="true">
            W
          </span>
          <span>Workflow Builder</span>
        </Link>
        <span className="auth-topbar__label">AUTOMATION WORKSPACE</span>
      </header>

      <section className="auth-main" aria-labelledby="auth-title">
        <div className="auth-card">
          <div className="auth-card__intro">
            <p className="auth-eyebrow">SIGN-IN VERIFICATION</p>
            <h1 id="auth-title">Check your email</h1>
            <p className="auth-subtitle">
              A six-digit sign-in code was sent to the email address on your
              account.
            </p>
          </div>

          <form className="auth-form" onSubmit={submitOtp} aria-busy={isBusy}>
            <div className="auth-field">
              <label className="auth-field__label" htmlFor="login-otp">
                Sign-in code
              </label>
              <input
                autoComplete="one-time-code"
                autoFocus
                disabled={isBusy}
                id="login-otp"
                inputMode="numeric"
                maxLength={6}
                onChange={(event) =>
                  setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))
                }
                pattern="[0-9]{6}"
                required
                value={otp}
              />
            </div>

            {error && (
              <p className="auth-alert" role="alert">
                {error}
              </p>
            )}

            <button className="auth-submit" type="submit" disabled={isBusy}>
              {isBusy && <span className="auth-spinner" aria-hidden="true" />}
              {isBusy ? "Verifying..." : "Verify and sign in"}
            </button>
            <button
              className="auth-login-resend"
              disabled={isBusy || cooldown > 0}
              onClick={resendOtp}
              type="button"
            >
              {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
            </button>
          </form>

          <p className="auth-switch">
            <Link to="/login" replace>
              Back to sign in
            </Link>
          </p>
        </div>
      </section>

      <footer className="auth-footer">
        <span>Workflow Builder</span>
        <span>Build clear processes. Automate the repeatable.</span>
      </footer>
    </main>
  );
}

export default LoginOtpPage;
