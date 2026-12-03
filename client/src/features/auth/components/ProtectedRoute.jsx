import { Navigate, Outlet } from "react-router-dom";

import { useAuth } from "../useAuth.js";

function ProtectedRoute() {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <main
        className="grid min-h-screen place-items-center bg-[#f7f9fc] text-sm text-[#68788d]"
        role="status"
        aria-live="polite"
      >
        Checking your session...
      </main>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <Outlet />;
}

export default ProtectedRoute;
