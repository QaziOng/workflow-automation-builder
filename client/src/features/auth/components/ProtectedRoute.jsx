import { Navigate, Outlet } from "react-router-dom";

import { useAuth } from "../useAuth.js";

function ProtectedRoute() {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <main className="auth-loading" role="status" aria-live="polite">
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
