import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";

import { useAuth } from "./features/auth/useAuth.js";
import DashboardPage from "./pages/dashboard/DashboardPage.jsx";
import LoginPage from "./pages/auth/LoginPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";
import RegisterPage from "./pages/auth/RegisterPage.jsx";
import LoginOtpPage from "./pages/auth/LoginOtpPage.jsx";
import ProtectedRoute from "./features/auth/components/ProtectedRoute.jsx";
import AccountPage from "./pages/dashboard/AccountPage.jsx";

const WorkflowEditorPage = lazy(
  () => import("./pages/workflows/WorkflowEditorPage.jsx"),
);

function HomeRoute() {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <main className="auth-loading" role="status" aria-live="polite">
        Checking your session...
      </main>
    );
  }

  return <Navigate to={user ? "/dashboard" : "/login"} replace />;
}

function App() {
  return (
    <Routes>
      <Route path="/" element={<HomeRoute />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/verify-login" element={<LoginOtpPage />} />
      <Route element={<ProtectedRoute />}>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/account" element={<AccountPage />} />
        <Route
          path="/workflows/:id"
          element={
            <Suspense
              fallback={
                <main className="auth-loading" role="status">
                  Loading editor…
                </main>
              }
            >
              <WorkflowEditorPage />
            </Suspense>
          }
        />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

export default App;
