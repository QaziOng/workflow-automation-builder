import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import AuthField from "../../features/auth/components/AuthField.jsx";
import {
  confirmPasswordReset,
  requestPasswordReset,
} from "../../services/authService.js";

function PasswordResetPage({ mode }) {
  const isReset = mode === "reset";
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") || "";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [requestStatus, setRequestStatus] = useState("");

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");

    if (isReset) {
      if (password.length < 8) {
        setError("Password must be at least 8 characters.");
        return;
      }
      if (new TextEncoder().encode(password).length > 72) {
        setError("Password must be no more than 72 bytes.");
        return;
      }
      if (password !== confirmPassword) {
        setError("Passwords do not match.");
        return;
      }
      if (!token) {
        setError("This reset link is invalid. Request a new one.");
        return;
      }
    } else if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      email.trim().length > 254
    ) {
      setError("Enter a valid email address.");
      return;
    }

    setIsSubmitting(true);
    try {
      if (isReset) {
        await confirmPasswordReset(token, password);
        navigate("/login", { replace: true });
      } else {
        await requestPasswordReset(email.trim());
        setRequestStatus("sent");
      }
    } catch (requestError) {
      if (!isReset && requestError.code === "USER_NOT_FOUND") {
        setRequestStatus("not-found");
      } else {
        setError(requestError.message || "Unable to complete the request.");
      }
    } finally {
      setIsSubmitting(false);
    }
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

  return (
    <main className="flex min-h-screen flex-col bg-[#f7f9fc] px-[clamp(20px,5vw,72px)] pb-[18px] pt-[26px] text-left text-[#17283f] max-[560px]:px-4 max-[560px]:pb-[14px] max-[560px]:pt-[18px]">
      <header className="mx-auto flex w-full max-w-[1120px] items-center justify-between">
        <Link
          className="mx-2 mb-8 flex items-center gap-2 text-base font-semibold text-[#171717] no-underline max-[760px]:mx-0 max-[760px]:mb-3"
          to="/login"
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
        aria-labelledby="password-reset-title"
      >
        <div className="w-full max-w-[448px] rounded-2xl border border-[rgba(220,229,239,0.9)] bg-white p-[clamp(28px,5vw,44px)] shadow-[0_24px_60px_rgba(31,55,89,0.08),0_3px_10px_rgba(31,55,89,0.03)] max-[560px]:rounded-[13px] max-[560px]:px-[22px] max-[560px]:py-[26px]">
          <div className="mb-7">
            <p className="mb-3 text-xs font-semibold text-[#356fe0]">
              Password reset
            </p>
            <h1
              className="m-0 text-[clamp(27px,4vw,32px)] font-semibold leading-[1.2] tracking-[-0.045em] text-[#17283f]"
              id="password-reset-title"
            >
              {isReset ? "Choose a new password" : "Forgot your password?"}
            </h1>
            <p className="mt-[10px] text-sm leading-[1.55] text-[#68788d]">
              {isReset
                ? "Enter and confirm your new password to regain access."
                : "Enter your account email and we’ll send you a reset link."}
            </p>
          </div>

          {requestStatus === "sent" ? (
            <p
              className="rounded-lg border border-[#e5ebf2] bg-[#f4f7fb] px-4 py-4 text-sm leading-6 text-[#34445a]"
              role="status"
            >
              An email containing a password reset link has been sent to{" "}
              <strong>{email.trim()}</strong>.
            </p>
          ) : requestStatus === "not-found" ? (
            <div
              className="grid gap-4 rounded-lg border border-[#e5ebf2] bg-[#f4f7fb] p-4"
              role="status"
            >
              <p className="m-0 text-sm leading-6 text-[#34445a]">
                No account exists for <strong>{email.trim()}</strong>. Create an
                account or try a different email address.
              </p>
              <Link
                className="inline-flex min-h-[47px] items-center justify-center rounded-lg bg-[#356fe0] px-4 py-3 text-sm font-semibold text-white no-underline transition-colors hover:bg-[#285dc4] focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-[3px] focus-visible:outline-[rgba(53,111,224,0.35)]"
                to="/register"
              >
                Create an account
              </Link>
              <button
                className="justify-self-center border-0 bg-transparent p-1 text-[13px] font-semibold text-[#285dc4] underline-offset-[3px] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                onClick={() => setRequestStatus("")}
                type="button"
              >
                Try another email
              </button>
            </div>
          ) : (
            <form
              className="grid gap-[18px]"
              onSubmit={handleSubmit}
              noValidate
              aria-busy={isSubmitting}
            >
              {isReset ? (
                <>
                  <AuthField
                    autoComplete="new-password"
                    disabled={isSubmitting}
                    id="password"
                    label="New password"
                    name="password"
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="At least 8 characters"
                    type="password"
                    value={password}
                  />
                  <AuthField
                    autoComplete="new-password"
                    disabled={isSubmitting}
                    id="confirmPassword"
                    label="Confirm new password"
                    name="confirmPassword"
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    placeholder="Re-enter your new password"
                    type="password"
                    value={confirmPassword}
                  />
                </>
              ) : (
                <AuthField
                  autoComplete="email"
                  disabled={isSubmitting}
                  id="email"
                  label="Email address"
                  name="email"
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@example.com"
                  type="email"
                  value={email}
                />
              )}

              {error && (
                <p
                  className="m-0 rounded-[7px] border border-[#f4c9cc] bg-[#fff2f2] px-3 py-[11px] text-xs leading-[1.45] text-[#b42332]"
                  role="alert"
                >
                  {error}
                </p>
              )}

              <button
                className="mt-[3px] inline-flex min-h-[47px] items-center justify-center rounded-lg border-0 bg-[#356fe0] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#285dc4] focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-[3px] focus-visible:outline-[rgba(53,111,224,0.35)] disabled:cursor-wait disabled:opacity-[0.76]"
                type="submit"
                disabled={isSubmitting}
              >
                {isSubmitting
                  ? "Please wait..."
                  : isReset
                    ? "Update password"
                    : "Send reset link"}
              </button>
            </form>
          )}

          <p className="mt-6 text-center text-[13px] text-[#68788d]">
            <Link
              className="font-semibold text-[#285dc4] underline-offset-[3px] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
              to="/login"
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

export default PasswordResetPage;
