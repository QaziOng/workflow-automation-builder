import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { useAuth } from "../../features/auth/useAuth.js";
import * as companyService from "../../services/companyService.js";

function CompanyInvitationPage() {
  const [searchParams] = useSearchParams();
  const { user, updateUser } = useAuth();
  const token = searchParams.get("token") || "";
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [company, setCompany] = useState(null);

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setErrorCode("");

    if (!user && password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await companyService.acceptCompanyInvitation(
        user ? { token } : { token, name, password },
      );
      if (result.user) {
        updateUser(result.user);
      }
      setCompany(result.company);
    } catch (requestError) {
      setError(requestError.message || "Unable to accept this invitation.");
      setErrorCode(requestError.code || "");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-[#f7f9fc] px-4 py-10 text-[#17283f]">
      <section
        aria-labelledby="company-invitation-title"
        className="w-full max-w-[480px] rounded-2xl border border-[#e5ebf2] bg-white p-8 shadow-[0_20px_50px_rgba(31,55,89,0.08)]"
      >
        {company ? (
          <div role="status" aria-live="polite">
            <h1
              className="m-0 text-2xl font-semibold tracking-[-0.03em]"
              id="company-invitation-title"
            >
              Company setup complete
            </h1>
            <p className="mt-3 text-sm leading-6 text-[#68788d]">
              {company.name} is registered and your account is its Company
              Admin. Company workspace tools will be available as the next
              implementation stage is completed.
            </p>
            <Link
              className="mt-4 inline-flex min-h-11 items-center justify-center rounded-lg bg-[#285dc4] px-4 text-sm font-semibold text-white no-underline hover:bg-[#214eaa]"
              to="/dashboard"
            >
              Continue to dashboard
            </Link>
          </div>
        ) : !token ? (
          <div role="alert">
            <h1 className="m-0 text-2xl font-semibold">Invalid invitation</h1>
            <p className="mt-3 text-sm leading-6 text-[#68788d]">
              This link is missing its invitation token. Open the complete link
              from your approval email.
            </p>
          </div>
        ) : (
          <>
            <p className="text-xs font-semibold tracking-[0.12em] text-[#356fe0]">
              COMPANY INVITATION
            </p>
            <h1
              className="m-0 text-2xl font-semibold tracking-[-0.03em]"
              id="company-invitation-title"
            >
              Complete company setup
            </h1>
            <p className="mt-3 text-sm leading-6 text-[#68788d]">
              {user
                ? `Accept this invitation while signed in as ${user.email}.`
                : "Create an account using the email address that received this invitation."}
            </p>
            {user ? (
              <form className="mt-6 grid gap-4" onSubmit={handleSubmit}>
                {error && (
                  <p className="m-0 text-sm text-[#b42332]" role="alert">
                    {error}
                  </p>
                )}
                {errorCode === "INVITATION_EMAIL_MISMATCH" && (
                  <Link
                    className="text-sm font-semibold text-[#285dc4] underline-offset-4 hover:underline"
                    to="/account"
                  >
                    Switch accounts
                  </Link>
                )}
                <button
                  className="min-h-11 rounded-lg border-0 bg-[#285dc4] px-4 text-sm font-semibold text-white hover:bg-[#214eaa] disabled:cursor-wait disabled:opacity-60"
                  disabled={isSubmitting}
                  type="submit"
                >
                  {isSubmitting ? "Accepting..." : "Accept invitation"}
                </button>
              </form>
            ) : (
              <>
                <form className="mt-6 grid gap-4" onSubmit={handleSubmit}>
                  <label className="grid gap-1.5 text-sm font-medium">
                    Your name
                    <input
                      autoComplete="name"
                      className="min-h-11 rounded-lg border border-[#d4d4d8] px-3 text-sm"
                      maxLength={100}
                      onChange={(event) => setName(event.target.value)}
                      required
                      value={name}
                    />
                  </label>
                  <label className="grid gap-1.5 text-sm font-medium">
                    Password
                    <input
                      autoComplete="new-password"
                      className="min-h-11 rounded-lg border border-[#d4d4d8] px-3 text-sm"
                      onChange={(event) => setPassword(event.target.value)}
                      required
                      type="password"
                      value={password}
                    />
                  </label>
                  <label className="grid gap-1.5 text-sm font-medium">
                    Confirm password
                    <input
                      autoComplete="new-password"
                      className="min-h-11 rounded-lg border border-[#d4d4d8] px-3 text-sm"
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      required
                      type="password"
                      value={confirmPassword}
                    />
                  </label>
                  {error && (
                    <p className="m-0 text-sm text-[#b42332]" role="alert">
                      {error}
                    </p>
                  )}
                  <button
                    className="min-h-11 rounded-lg border-0 bg-[#285dc4] px-4 text-sm font-semibold text-white hover:bg-[#214eaa] disabled:cursor-wait disabled:opacity-60"
                    disabled={isSubmitting}
                    type="submit"
                  >
                    {isSubmitting ? "Creating account..." : "Create account"}
                  </button>
                </form>
                <p className="mt-5 text-sm text-[#68788d]">
                  Already have an account?{" "}
                  <Link
                    className="font-semibold text-[#285dc4] underline-offset-4 hover:underline"
                    to="/login"
                  >
                    Sign in
                  </Link>
                  , then reopen the invitation link.
                </p>
              </>
            )}
          </>
        )}
      </section>
    </main>
  );
}

export default CompanyInvitationPage;
