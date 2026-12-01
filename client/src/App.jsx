import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'

import DashboardPage from './pages/dashboard/DashboardPage.jsx'
import LoginPage from './pages/auth/LoginPage.jsx'
import NotFoundPage from './pages/NotFoundPage.jsx'
import RegisterPage from './pages/auth/RegisterPage.jsx'
import ProtectedRoute from './features/auth/components/ProtectedRoute.jsx'

const WorkflowEditorPage = lazy(
  () => import('./pages/workflows/WorkflowEditorPage.jsx'),
)

function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route element={<ProtectedRoute />}>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route
          path="/workflows/:id"
          element={
            <Suspense fallback={<main className="auth-loading" role="status">Loading editor…</main>}>
              <WorkflowEditorPage />
            </Suspense>
          }
        />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}

export default App
