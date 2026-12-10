import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { useAuth } from "../../features/auth/useAuth.js";

function MagicLinkPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { authenticateWithMagicLink, isLoading } = useAuth();
  const token = searchParams.get("token") || "";
  const attempted = useRef(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (isLoading || attempted.current) return;
    attempted.current = true;

    if (!token) return;

    authenticateWithMagicLink(token)
      .then(() => navigate("/dashboard", { replace: true }))
      .catch((authError) => {
        setError(authError.message || "Unable to sign in with this link.");
        navigate("/magic-login", { replace: true });
      });
  }, [authenticateWithMagicLink, isLoading, navigate, token]);

  const displayedError =
    error || (!token ? "This sign-in link is invalid. Request a new one." : "");

  return (
    <main className="grid min-h-screen place-items-center bg-[#f7f9fc] px-5 text-[#17283f]">
      <section
        className="w-full max-w-[448px] rounded-2xl border border-[#dce5ef] bg-white p-8 text-center shadow-[0_24px_60px_rgba(31,55,89,0.08)]"
        aria-live="polite"
      >
        {displayedError ? (
          <>
            <h1 className="m-0 text-2xl font-semibold">
              Sign-in link unavailable
            </h1>
            <p className="mt-3 text-sm leading-6 text-[#68788d]" role="alert">
              {displayedError}
            </p>
            <Link
              className="mt-4 inline-flex min-h-[47px] items-center justify-center rounded-lg bg-[#356fe0] px-4 py-3 text-sm font-semibold text-white no-underline hover:bg-[#285dc4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
              to="/login"
            >
              Request another link
            </Link>
          </>
        ) : (
          <>
            <h1 className="m-0 text-2xl font-semibold">Signing you in</h1>
            <p className="mt-3 text-sm leading-6 text-[#68788d]" role="status">
              Please wait while we verify your sign-in link.
            </p>
          </>
        )}
      </section>
    </main>
  );
}

export default MagicLinkPage;
