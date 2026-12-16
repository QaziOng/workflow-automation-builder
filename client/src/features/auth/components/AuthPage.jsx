import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { useAuth } from "../useAuth.js";
import AuthForm from "./AuthForm.jsx";

function AuthPage({ mode }) {
  const isRegister = mode === "register";
  const navigate = useNavigate();
  const { login, register, initializationError, requestMagicLink } = useAuth();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPasswordLogin, setIsPasswordLogin] = useState(false);
  const [magicLinkSentTo, setMagicLinkSentTo] = useState("");
  const [magicLinkNotFoundEmail, setMagicLinkNotFoundEmail] = useState("");

  async function handleSubmit(credentials) {
    setIsSubmitting(true);
    try {
      if (isRegister) {
        const authenticatedUser = await register(credentials);
        navigate("/dashboard", {
          replace: true,
          state: { unverifiedReminder: !authenticatedUser.isEmailVerified },
        });
      } else if (!isPasswordLogin) {
        try {
          await requestMagicLink(credentials.email);
        } catch (error) {
          if (error.code !== "USER_NOT_FOUND") throw error;
          setMagicLinkNotFoundEmail(credentials.email);
          return;
        }
        setMagicLinkSentTo(credentials.email);
      } else {
        const result = await login(credentials);
        if (result.otpRequired) {
          navigate("/verify-login", {
            replace: true,
            state: {
              challengeId: result.challengeId,
              resendAvailableInSeconds: result.resendAvailableInSeconds,
            },
          });
          return;
        }
        navigate("/dashboard", {
          replace: true,
          state: { unverifiedReminder: !result.isEmailVerified },
        });
      }
    } finally {
      setIsSubmitting(false);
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
              {isRegister ? "GET STARTED" : "WELCOME BACK"}
            </p>
            <h1
              className="m-0 text-[clamp(27px,4vw,32px)] font-semibold leading-[1.2] tracking-[-0.045em] text-[#17283f]"
              id="auth-title"
            >
              {isRegister ? "Create your account" : "Sign in to your workspace"}
            </h1>
            <p className="mt-[10px] text-sm leading-[1.55] text-[#68788d]">
              {isRegister
                ? "Set up your space to start building workflows."
                : isPasswordLogin
                  ? "Enter your account details to continue to your workspace."
                  : "Enter your email to continue to your workspace."}
            </p>
          </div>

          {magicLinkSentTo ? (
            <div
              className="grid gap-4 rounded-lg border border-[#e5ebf2] bg-[#f4f7fb] p-4 text-sm leading-6 text-[#34445a]"
              role="status"
            >
              <p className="m-0">
                A sign-in link has been sent to <strong>{magicLinkSentTo}</strong>.
                It expires in 15 minutes.
              </p>
              <button
                className="justify-self-start border-0 bg-transparent p-0 text-[13px] font-semibold text-[#285dc4] underline-offset-[3px] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                onClick={() => setMagicLinkSentTo("")}
                type="button"
              >
                Use a different email
              </button>
            </div>
          ) : magicLinkNotFoundEmail ? (
            <div
              className="grid gap-4 rounded-lg border border-[#e5ebf2] bg-[#f4f7fb] p-4"
              role="status"
            >
              <p className="m-0 text-sm leading-6 text-[#34445a]">
                No account exists for{" "}
                <strong>{magicLinkNotFoundEmail}</strong>. Create an account or
                try a different email address.
              </p>
              <Link
                className="inline-flex min-h-[47px] items-center justify-center rounded-lg bg-[#356fe0] px-4 py-3 text-sm font-semibold text-white no-underline transition-colors hover:bg-[#285dc4] focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-[3px] focus-visible:outline-[rgba(53,111,224,0.35)]"
                to="/register"
              >
                Create an account
              </Link>
              <button
                className="justify-self-center border-0 bg-transparent p-1 text-[13px] font-semibold text-[#285dc4] underline-offset-[3px] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                onClick={() => setMagicLinkNotFoundEmail("")}
                type="button"
              >
                Try another email
              </button>
            </div>
          ) : (
            <AuthForm
              errorMessage={initializationError}
              isLoading={isSubmitting}
              mode={mode}
              onSubmit={handleSubmit}
              passwordRequired={!isRegister && isPasswordLogin}
            />
          )}

          {!isRegister && (
            <>
              {!magicLinkSentTo && !magicLinkNotFoundEmail && (
                <p className="mt-4 text-center text-[13px]">
                  <button
                    className="border-0 bg-transparent p-0 font-semibold text-[#285dc4] underline-offset-[3px] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                    onClick={() => setIsPasswordLogin((current) => !current)}
                    type="button"
                  >
                    {isPasswordLogin
                      ? "Sign in with a link"
                      : "Sign in with a password"}
                  </button>
                </p>
              )}
              {isPasswordLogin && (
                <p className="mt-4 text-right text-[13px]">
                  <Link
                    className="font-semibold text-[#285dc4] underline-offset-[3px] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                    to="/forgot-password"
                  >
                    Forgot password?
                  </Link>
                </p>
              )}
            </>
          )}

          <p className="mt-6 text-center text-[13px] text-[#68788d]">
            {isRegister
              ? "Already have an account?"
              : "New to Workflow Builder?"}{" "}
            <Link
              className="font-semibold text-[#285dc4] underline-offset-[3px] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
              to={isRegister ? "/login" : "/register"}
            >
              {isRegister ? "Sign in" : "Create an account"}
            </Link>
          </p>
          <p className="mt-3 text-center text-[13px] text-[#68788d]">
            Registering for a business?{" "}
            <Link
              className="font-semibold text-[#285dc4] underline-offset-[3px] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
              to="/register-company"
            >
              Submit a company request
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

export default AuthPage;
