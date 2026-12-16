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
    const timer = window.setTimeout(
      () => setCooldown((value) => value - 1),
      1000,
    );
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
      setError(
        resendError.message || "Unable to resend the verification code.",
      );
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
    <main className="min-h-screen bg-[#f5f7fb] px-[clamp(22px,5vw,64px)] py-8 text-[#171717]">
      <header className="mb-7 flex items-center gap-[18px]">
        <Link
          className="text-xs font-semibold text-[#285dc4] no-underline hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
          to="/dashboard"
        >
          ← Dashboard
        </Link>
        <h1 className="m-0 text-2xl font-medium">Account</h1>
      </header>

      {notice && (
        <p
          className="mx-auto mb-4 w-full max-w-[720px] rounded-[7px] border border-[#ccebd8] bg-[#eaf7ef] px-3 py-[10px] text-[11px] text-[#27754d]"
          role="status"
        >
          {notice}
        </p>
      )}
      {error && !isModalOpen && (
        <p
          className="mx-auto mb-4 w-full max-w-[720px] text-xs text-[#b42332]"
          role="alert"
        >
          {error}
        </p>
      )}

      <section className="mx-auto w-full max-w-[720px] rounded-xl border border-[#e5e5e7] bg-white p-7">
        <div className="flex items-center gap-[14px] border-b border-[#e5e5e7] pb-6">
          <span className="grid size-[58px] place-items-center rounded-full bg-[#eaf1ff] text-lg font-bold text-[#315fc2]">
            {initialsFor(user.name)}
          </span>
          <div>
            <h2 className="mb-[6px] text-lg font-medium">{user.name}</h2>
            <div className="flex items-center gap-2 text-xs text-[#737373]">
              <span>{user.email}</span>
              {isEmailVerified && (
                <span className="rounded-[20px] bg-[#e8f7ef] px-[7px] py-1 text-[9px] font-bold text-[#27754d]">
                  Verified
                </span>
              )}
            </div>
          </div>
        </div>

        <dl className="my-6 grid grid-cols-2 gap-4 max-[560px]:grid-cols-1">
          <div className="rounded-lg bg-[#f8fafd] p-[14px]">
            <dt className="mb-[5px] text-[10px] font-bold uppercase text-[#737373]">
              Full name
            </dt>
            <dd className="m-0 text-xs">{user.name}</dd>
          </div>
          <div className="rounded-lg bg-[#f8fafd] p-[14px]">
            <dt className="mb-[5px] text-[10px] font-bold uppercase text-[#737373]">
              Email status
            </dt>
            <dd className="m-0 text-xs">
              {isEmailVerified ? "Verified" : "Unverified"}
            </dd>
          </div>
        </dl>

        {!isEmailVerified && (
          <div
            className="mb-[18px] flex items-center justify-between gap-4 rounded-[9px] border border-[#d7e3fb] bg-[#edf3ff] px-4 py-[14px] max-[560px]:items-stretch max-[560px]:flex-col"
            role="status"
          >
            <div>
              <strong className="mb-1 block text-[13px] text-[#34445a]">
                Verify your email address
              </strong>
              <p className="m-0 text-[11px] leading-[1.45] text-[#737373]">
                An OTP will be sent to your email address. Use it to verify your
                account.
              </p>
            </div>
            <button
              className=" min-h-10 shrink-0 rounded-lg border border-[#356fe0] bg-[#356fe0] px-[14px] text-xs font-semibold text-white hover:bg-[#285dc4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] disabled:cursor-wait disabled:opacity-60"
              onClick={openModal}
              type="button"
            >
              Verify Account
            </button>
          </div>
        )}

        <div className="flex gap-[9px] max-[560px]:grid max-[560px]:grid-cols-1">
          {isEmailVerified && (
            <button
              className="cursor-pointer min-h-10 rounded-lg border border-[#dce4ee] bg-white px-[14px] text-xs font-semibold text-[#52647a] hover:bg-[#f8fafd] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
              onClick={openModal}
              type="button"
            >
              Change email
            </button>
          )}
          <button
            className="cursor-pointer ml-auto min-h-10 rounded-lg border border-[#f0d2d5] bg-white px-[14px] text-xs font-semibold text-[#b42332] hover:bg-[#fff5f5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b42332] disabled:cursor-wait disabled:opacity-60 max-[560px]:ml-0"
            disabled={isLoggingOut}
            onClick={handleLogout}
            type="button"
          >
            {isLoggingOut ? "Signing out…" : "Log out"}
          </button>
        </div>
      </section>

      {isModalOpen && (
        <div
          className="fixed inset-0 z-30 grid place-items-center bg-[rgba(18,32,52,0.4)] p-5"
          role="presentation"
          onMouseDown={closeModal}
        >
          <section
            aria-labelledby="verification-title"
            aria-modal="true"
            className="relative w-full max-w-[440px] rounded-[14px] bg-white p-[26px] shadow-[0_24px_70px_rgba(16,34,58,0.2)]"
            role="dialog"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button
              aria-label="Close"
              className="absolute right-3 top-3 grid size-8 place-items-center border-0 bg-transparent text-[22px] text-[#718198] hover:text-[#171717] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
              disabled={isBusy}
              onClick={closeModal}
              type="button"
            >
              ×
            </button>
            <p className="mb-2 text-[10px] font-bold tracking-[0.13em] text-[#929fb0]">
              EMAIL VERIFICATION
            </p>
            <h2
              className="mb-5 text-[21px] font-medium"
              id="verification-title"
            >
              {step === "email" ? "Verify your account" : "Enter your code"}
            </h2>

            {step === "email" ? (
              <form className="grid gap-[10px]" onSubmit={requestCode}>
                <label
                  className="text-xs font-semibold"
                  htmlFor="verification-email"
                >
                  Email address
                </label>
                <input
                  id="verification-email"
                  inputMode="email"
                  required
                  type="email"
                  className="min-h-[42px] w-full rounded-[7px] border border-[#d5dfeb] px-3 py-[10px] text-sm outline-none focus:border-[#356fe0] focus:ring-2 focus:ring-[#356fe0]/20"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
                {error && (
                  <p className="m-0 text-[11px] text-[#b42332]" role="alert">
                    {error}
                  </p>
                )}
                <button
                  className="cursor-pointer min-h-10 rounded-lg border border-[#356fe0] bg-[#356fe0] px-[14px] text-xs font-semibold text-white hover:bg-[#285dc4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] disabled:cursor-wait disabled:opacity-60"
                  disabled={isBusy}
                  type="submit"
                >
                  {isBusy ? "Sending…" : "Continue"}
                </button>
              </form>
            ) : (
              <form className="grid gap-[10px]" onSubmit={submitCode}>
                <p>
                  Enter the six-digit code sent to <strong>{email}</strong>.
                </p>
                <label
                  className="text-xs font-semibold"
                  htmlFor="verification-code"
                >
                  Verification code
                </label>
                <input
                  autoComplete="one-time-code"
                  id="verification-code"
                  inputMode="numeric"
                  maxLength={6}
                  pattern="[0-9]{6}"
                  className="min-h-[42px] w-full rounded-[7px] border border-[#d5dfeb] px-3 py-[10px] text-sm outline-none focus:border-[#356fe0] focus:ring-2 focus:ring-[#356fe0]/20"
                  required
                  value={code}
                  onChange={(event) =>
                    setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                />
                {error && (
                  <p className="m-0 text-[11px] text-[#b42332]" role="alert">
                    {error}
                  </p>
                )}
                <button
                  className="min-h-10 rounded-lg border border-[#356fe0] bg-[#356fe0] px-[14px] text-xs font-semibold text-white hover:bg-[#285dc4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] disabled:cursor-wait disabled:opacity-60"
                  disabled={isBusy}
                  type="submit"
                >
                  {isBusy ? "Verifying…" : "Verify"}
                </button>
                <button
                  className="mt-[2px] min-h-10 w-fit justify-self-start border-0 bg-white px-[14px] text-xs font-semibold text-[#52647a] hover:bg-[#f8fafd] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] disabled:cursor-wait disabled:opacity-60"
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
