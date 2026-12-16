import { useState } from "react";
import { Link } from "react-router-dom";

import * as companyService from "../../services/companyService.js";

function CompanyApplicationPage() {
  const [values, setValues] = useState({
    companyName: "",
    contactName: "",
    email: "",
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [isSubmitted, setIsSubmitted] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setIsSubmitting(true);

    try {
      await companyService.submitCompanyApplication(values);
      setIsSubmitted(true);
    } catch (requestError) {
      setError(requestError.message || "Unable to submit the request.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleChange(event) {
    const { name, value } = event.target;
    setValues((current) => ({ ...current, [name]: value }));
  }

  return (
    <main className="grid min-h-screen place-items-center bg-[#f7f9fc] px-4 py-10 text-[#17283f]">
      <section
        aria-labelledby="company-application-title"
        className="w-full max-w-[480px] rounded-2xl border border-[#e5ebf2] bg-white p-8 shadow-[0_20px_50px_rgba(31,55,89,0.08)]"
      >
        <Link
          className="text-sm font-medium text-[#285dc4] underline-offset-4 hover:underline"
          to="/register"
        >
          Back to personal registration
        </Link>
        {isSubmitted ? (
          <div className="mt-8" role="status" aria-live="polite">
            <h1
              className="m-0 text-2xl font-semibold tracking-[-0.03em]"
              id="company-application-title"
            >
              Request received
            </h1>
            <p className="mt-3 text-sm leading-6 text-[#68788d]">
              A Super Admin will review your company request. If it is approved,
              setup instructions will be sent to {values.email.trim()}.
            </p>
            <Link
              className="mt-4 inline-flex min-h-11 items-center justify-center rounded-lg bg-[#285dc4] px-4 text-sm font-semibold text-white no-underline hover:bg-[#214eaa]"
              to="/login"
            >
              Return to sign in
            </Link>
          </div>
        ) : (
          <>
            <p className="mt-8 text-xs font-semibold tracking-[0.12em] text-[#356fe0]">
              COMPANY ACCESS
            </p>
            <h1
              className="m-0 text-2xl font-semibold tracking-[-0.03em]"
              id="company-application-title"
            >
              Register a company
            </h1>
            <p className="mt-3 text-sm leading-6 text-[#68788d]">
              Submit your company and contact details for review. Approval
              instructions will be emailed to the contact address.
            </p>
            <form className="mt-6 grid gap-4" onSubmit={handleSubmit}>
              <label className="grid gap-1.5 text-sm font-medium">
                Company name
                <input
                  autoComplete="organization"
                  className="min-h-11 rounded-lg border border-[#d4d4d8] px-3 text-sm"
                  maxLength={120}
                  name="companyName"
                  onChange={handleChange}
                  required
                  value={values.companyName}
                />
              </label>
              <label className="grid gap-1.5 text-sm font-medium">
                Contact name
                <input
                  autoComplete="name"
                  className="min-h-11 rounded-lg border border-[#d4d4d8] px-3 text-sm"
                  maxLength={100}
                  name="contactName"
                  onChange={handleChange}
                  required
                  value={values.contactName}
                />
              </label>
              <label className="grid gap-1.5 text-sm font-medium">
                Business email
                <input
                  autoComplete="email"
                  className="min-h-11 rounded-lg border border-[#d4d4d8] px-3 text-sm"
                  maxLength={254}
                  name="email"
                  onChange={handleChange}
                  required
                  type="email"
                  value={values.email}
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
                {isSubmitting ? "Submitting..." : "Submit company request"}
              </button>
            </form>
          </>
        )}
      </section>
    </main>
  );
}

export default CompanyApplicationPage;
