import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { useAuth } from "../../features/auth/useAuth.js";
import * as authService from "../../services/authService.js";

function initialsFor(name) {
  return String(name || "Account")
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function AccountPage() {
  const navigate = useNavigate();
  const { user, updateUser, logout } = useAuth();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState("email");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = window.setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  function openModal() {
    setEmail(user?.email || "");
    setCode("");
    setStep("email");
    setError("");
    setNotice("");
    setIsModalOpen(true);
  }

  function closeModal() {
    if (!isBusy) setIsModalOpen(false);
  }

  async function requestCode(event) {
    event.preventDefault();
    setIsBusy(true);
    setError("");
    try {
      await authService.requestEmailVerification(email);
      setStep("code");
      setCooldown(60);
    } catch (requestError) {
      setError(requestError.message || "Unable to send the verification code.");
    } finally {
      setIsBusy(false);
    }
  }

  async function submitCode(event) {
    event.preventDefault();
    setIsBusy(true);
    setError("");
    try {
      const updatedUser = await authService.confirmEmailVerification(code);
      updateUser(updatedUser);
      setIsModalOpen(false);
      setNotice("Email address verified successfully.");
    } catch (confirmError) {
      setError(confirmError.message || "Unable to verify this code.");
    } finally {
      setIsBusy(false);
    }
  }

  async function resendCode() {
    if (cooldown > 0) return;
    setIsBusy(true);
    setError("");
    try {
      await authService.resendEmailVerification();
      setCooldown(60);
    } catch (resendError) {
      setError(resendError.message || "Unable to resend the verification code.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleLogout() {
    setIsLoggingOut(true);
    setError("");
    try {
      await logout();
      navigate("/login", { replace: true });
    } catch (logoutError) {
      setError(logoutError.message || "Unable to log out.");
      setIsLoggingOut(false);
    }
  }

  if (!user) return null;

  const isEmailVerified = user.isEmailVerified === true;

  return (
    <main className="account-page">
      <header className="account-header">
        <Link className="account-back" to="/dashboard">← Dashboard</Link>
        <h1>Account</h1>
      </header>

      {notice && <p className="account-notice" role="status">{notice}</p>}
      {error && !isModalOpen && <p className="account-error" role="alert">{error}</p>}

      <section className="account-card">
        <div className="account-profile">
          <span className="account-avatar">{initialsFor(user.name)}</span>
          <div>
            <h2>{user.name}</h2>
            <div className="account-email-row">
              <span>{user.email}</span>
              {isEmailVerified && <span className="account-verified">Verified</span>}
            </div>
          </div>
        </div>

        <dl className="account-details">
          <div>
            <dt>Full name</dt>
            <dd>{user.name}</dd>
          </div>
          <div>
            <dt>Email status</dt>
            <dd>{isEmailVerified ? "Verified" : "Unverified"}</dd>
          </div>
        </dl>

        {!isEmailVerified && (
          <div className="account-verification-callout" role="status">
            <div>
              <strong>Verify your email address</strong>
              <p>Receive a six-digit code, then enter it here to verify your account.</p>
            </div>
            <button
              className="account-primary"
              onClick={openModal}
              type="button"
            >
              Verify Account
            </button>
          </div>
        )}

        <div className="account-actions">
          {isEmailVerified && (
            <button className="account-secondary" onClick={openModal} type="button">
              Change email
            </button>
          )}
          <button
            className="account-danger"
            disabled={isLoggingOut}
            onClick={handleLogout}
            type="button"
          >
            {isLoggingOut ? "Signing out…" : "Log out"}
          </button>
        </div>
      </section>

      {isModalOpen && (
        <div className="account-modal-backdrop" role="presentation" onMouseDown={closeModal}>
          <section
            aria-labelledby="verification-title"
            aria-modal="true"
            className="account-modal"
            role="dialog"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button
              aria-label="Close"
              className="account-modal__close"
              disabled={isBusy}
              onClick={closeModal}
              type="button"
            >
              ×
            </button>
            <p className="account-eyebrow">EMAIL VERIFICATION</p>
            <h2 id="verification-title">
              {step === "email" ? "Verify your account" : "Enter your code"}
            </h2>

            {step === "email" ? (
              <form onSubmit={requestCode}>
                <label htmlFor="verification-email">Email address</label>
                <input
                  id="verification-email"
                  inputMode="email"
                  required
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
                {error && <p className="account-modal__error" role="alert">{error}</p>}
                <button className="account-primary" disabled={isBusy} type="submit">
                  {isBusy ? "Sending…" : "Continue"}
                </button>
              </form>
            ) : (
              <form onSubmit={submitCode}>
                <p>Enter the six-digit code sent to <strong>{email}</strong>.</p>
                <label htmlFor="verification-code">Verification code</label>
                <input
                  autoComplete="one-time-code"
                  id="verification-code"
                  inputMode="numeric"
                  maxLength={6}
                  pattern="[0-9]{6}"
                  required
                  value={code}
                  onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                />
                {error && <p className="account-modal__error" role="alert">{error}</p>}
                <button className="account-primary" disabled={isBusy} type="submit">
                  {isBusy ? "Verifying…" : "Verify"}
                </button>
                <button
                  className="account-modal__resend"
                  disabled={isBusy || cooldown > 0}
                  onClick={resendCode}
                  type="button"
                >
                  {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
                </button>
              </form>
            )}
          </section>
        </div>
      )}
    </main>
  );
}

export default AccountPage;
