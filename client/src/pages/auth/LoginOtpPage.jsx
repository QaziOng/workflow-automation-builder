import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";

import { useAuth } from "../../features/auth/useAuth.js";
import * as authService from "../../services/authService.js";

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
    <main className="flex min-h-screen flex-col bg-[radial-gradient(ellipse_at_50%_35%,rgba(223,236,255,0.7),transparent_55%),#f7f9fc] px-[clamp(20px,5vw,72px)] pb-[18px] pt-[26px] text-left text-[#17283f] max-[560px]:px-4 max-[560px]:pb-[14px] max-[560px]:pt-[18px]">
      <header className="mx-auto flex w-full max-w-[1120px] items-center justify-between">
        <Link
          className="mx-2 mb-8 flex items-center gap-2 text-base font-semibold text-[#171717] no-underline max-[760px]:mx-0 max-[760px]:mb-3"
          to="/dashboard"
        >
          <span
            aria-hidden="true"
            className="grid size-8 place-items-center rounded-lg bg-[#285dc4] text-white"
          >
            <WorkflowGlyph />
          </span>
          <span>Workflow Builder</span>
        </Link>
        <span className="text-[10px] font-bold tracking-[0.16em] text-[#8694a7] max-[560px]:text-[8px] max-[560px]:tracking-[0.1em]">
          AUTOMATION WORKSPACE
        </span>
      </header>

      <section
        className="grid flex-1 place-items-center py-11 max-[560px]:py-7"
        aria-labelledby="auth-title"
      >
        <div className="w-full max-w-[448px] rounded-2xl border border-[rgba(220,229,239,0.9)] bg-white p-[clamp(28px,5vw,44px)] shadow-[0_24px_60px_rgba(31,55,89,0.08),0_3px_10px_rgba(31,55,89,0.03)] max-[560px]:rounded-[13px] max-[560px]:px-[22px] max-[560px]:py-[26px]">
          <div className="mb-7">
            <p className="mb-[11px] text-[11px] font-bold tracking-[0.14em] text-[#356fe0]">
              SIGN-IN VERIFICATION
            </p>
            <h1
              className="m-0 text-[clamp(27px,4vw,32px)] font-semibold leading-[1.2] tracking-[-0.045em] text-[#17283f]"
              id="auth-title"
            >
              Check your email
            </h1>
            <p className="mt-[10px] text-sm leading-[1.55] text-[#68788d]">
              A six-digit sign-in code was sent to the email address on your
              account.
            </p>
          </div>

          <form
            className="grid gap-[18px]"
            onSubmit={submitOtp}
            aria-busy={isBusy}
          >
            <div className="grid gap-[7px]">
              <label
                className="text-[13px] font-semibold text-[#34445a]"
                htmlFor="login-otp"
              >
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
                className="min-h-[46px] w-full rounded-lg border border-[#d5dfeb] bg-white px-[13px] py-[11px] text-sm text-[#17283f] outline-none transition-[border-color,box-shadow] duration-[120ms] placeholder:text-[#9aa8b8] hover:border-[#b7c6d8] focus:border-[#356fe0] focus:shadow-[0_0_0_3px_rgba(53,111,224,0.13)] disabled:cursor-not-allowed disabled:bg-[#f4f7fa] disabled:text-[#78889a] motion-reduce:transition-none"
                value={otp}
              />
            </div>

            {error && (
              <p
                className="m-0 rounded-[7px] border border-[#f4c9cc] bg-[#fff2f2] px-3 py-[11px] text-xs leading-[1.45] text-[#b42332]"
                role="alert"
              >
                {error}
              </p>
            )}

            <button
              className="mt-[3px] inline-flex min-h-[47px] items-center justify-center gap-[9px] rounded-lg border-0 bg-[#356fe0] px-4 py-3 text-sm font-semibold text-white shadow-[0_5px_12px_rgba(53,111,224,0.18)] transition-[background-color,box-shadow] duration-[120ms] hover:bg-[#285dc4] hover:shadow-[0_7px_16px_rgba(53,111,224,0.23)] focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-[3px] focus-visible:outline-[rgba(53,111,224,0.35)] disabled:cursor-wait disabled:opacity-[0.76] motion-reduce:transition-none"
              type="submit"
              disabled={isBusy}
            >
              {isBusy && (
                <span
                  className="size-[15px] animate-[spin_700ms_linear_infinite] rounded-full border-2 border-[rgba(255,255,255,0.45)] border-t-white motion-reduce:animate-none"
                  aria-hidden="true"
                />
              )}
              {isBusy ? "Verifying..." : "Verify and sign in"}
            </button>
            <button
              className="w-fit border-0 bg-transparent p-0 text-[13px] text-[#285dc4] disabled:cursor-wait disabled:text-[#68788d] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
              disabled={isBusy || cooldown > 0}
              onClick={resendOtp}
              type="button"
            >
              {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
            </button>
          </form>

          <p className="mt-6 text-center text-[13px] text-[#68788d]">
            <Link
              className="font-semibold text-[#285dc4] underline-offset-[3px] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
              to="/login"
              replace
            >
              Back to sign in
            </Link>
          </p>
        </div>
      </section>

      <footer className="mx-auto flex w-full max-w-[1120px] items-center justify-between gap-4 border-t border-[#e5ebf2] pt-[17px] text-[11px] text-[#8795a7] max-[560px]:items-start max-[560px]:flex-col max-[560px]:gap-1">
        <span>Workflow Builder</span>
        <span>Build clear processes. Automate the repeatable.</span>
      </footer>
    </main>
  );
}

function WorkflowGlyph() {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      height="18"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.5"
      viewBox="0 0 24 24"
      width="18"
    >
      <path d="m7.5 7.5 9 3.5m-9 5.5 9-3.5" />
      <circle cx="5" cy="6.5" r="2.5" />
      <circle cx="5" cy="17.5" r="2.5" />
      <circle cx="19" cy="12" r="2.5" />
    </svg>
  );
}

export default LoginOtpPage;
