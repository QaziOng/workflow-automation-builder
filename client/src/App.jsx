import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";

import { useAuth } from "./features/auth/useAuth.js";
import DashboardPage from "./pages/dashboard/DashboardPage.jsx";
import LoginPage from "./pages/auth/LoginPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";
import RegisterPage from "./pages/auth/RegisterPage.jsx";
import LoginOtpPage from "./pages/auth/LoginOtpPage.jsx";
import MagicLinkPage from "./pages/auth/MagicLinkPage.jsx";
import PasswordResetPage from "./pages/auth/PasswordResetPage.jsx";
import ProtectedRoute from "./features/auth/components/ProtectedRoute.jsx";
import AccountPage from "./pages/dashboard/AccountPage.jsx";
import CompanyApplicationPage from "./pages/company/CompanyApplicationPage.jsx";
import CompanyInvitationPage from "./pages/company/CompanyInvitationPage.jsx";
import CompanyMemberInvitationPage from "./pages/company/CompanyMemberInvitationPage.jsx";
import CompanyWorkspacePage from "./pages/company/CompanyWorkspacePage.jsx";
import SuperAdminPage from "./pages/admin/SuperAdminPage.jsx";

const WorkflowEditorPage = lazy(
  () => import("./pages/workflows/WorkflowEditorPage.jsx"),
);

function HomeRoute() {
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

  return <Navigate to={user ? "/dashboard" : "/login"} replace />;
}

function App() {
  return (
    <div className="min-h-screen min-w-[320px] [font-family:Inter,Segoe_UI,Roboto,sans-serif] antialiased">
      <Routes>
        <Route path="/" element={<HomeRoute />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route
          path="/register-company"
          element={<CompanyApplicationPage />}
        />
        <Route
          path="/company-invitation"
          element={<CompanyInvitationPage />}
        />
        <Route
          path="/company-member-invitation"
          element={<CompanyMemberInvitationPage />}
        />
        <Route path="/verify-login" element={<LoginOtpPage />} />
        <Route path="/magic-login" element={<MagicLinkPage />} />
        <Route
          path="/forgot-password"
          element={<PasswordResetPage mode="request" />}
        />
        <Route
          path="/reset-password"
          element={<PasswordResetPage mode="reset" />}
        />
        <Route element={<ProtectedRoute />}>
          <Route path="/admin" element={<SuperAdminPage />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/company" element={<CompanyWorkspacePage />} />
          <Route
            path="/company/:companyId"
            element={<CompanyWorkspacePage />}
          />
          <Route
            path="/workflows"
            element={<DashboardPage showAllWorkflows />}
          />
          <Route path="/account" element={<AccountPage />} />
          <Route
            path="/workflows/:id"
            element={
              <Suspense
                fallback={
                  <main
                    className="grid min-h-screen place-items-center bg-[#f7f9fc] text-sm text-[#68788d]"
                    role="status"
                  >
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
    </div>
  );
}

export default App;
