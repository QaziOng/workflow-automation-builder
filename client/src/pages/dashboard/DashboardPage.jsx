import { useEffect, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";

import WorkflowDialog from "../../features/workflows/components/WorkflowDialog.jsx";
import "../../features/workflows/dashboard.css";
import { useAuth } from "../../features/auth/useAuth.js";
import * as workflowService from "../../services/workflowService.js";

function DashboardPage() {
  const navigate = useNavigate();
  const { logout, user } = useAuth();
  const [workflows, setWorkflows] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [dialogWorkflow, setDialogWorkflow] = useState(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [deletingWorkflowId, setDeletingWorkflowId] = useState("");
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [logoutError, setLogoutError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let isMounted = true;

    async function fetchWorkflows() {
      try {
        const result = await workflowService.listWorkflows();
        if (isMounted) {
          setWorkflows(result);
        }
      } catch (error) {
        if (isMounted) {
          setLoadError(error.message || "Unable to load workflows.");
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    fetchWorkflows();

    return () => {
      isMounted = false;
    };
  }, []);

  async function loadWorkflows() {
    setIsLoading(true);
    setLoadError("");

    try {
      const result = await workflowService.listWorkflows();
      setWorkflows(result);
    } catch (error) {
      setLoadError(error.message || "Unable to load workflows.");
    } finally {
      setIsLoading(false);
    }
  }

  async function handleLogout() {
    setIsLoggingOut(true);
    setLogoutError("");

    try {
      await logout();
      navigate("/login", { replace: true });
    } catch (error) {
      setLogoutError(error.message || "Unable to log out. Please try again.");
    } finally {
      setIsLoggingOut(false);
    }
  }

  function openCreateDialog() {
    setDialogWorkflow(null);
    setActionError("");
    setIsDialogOpen(true);
  }

  function openEditDialog(workflow) {
    setDialogWorkflow(workflow);
    setActionError("");
    setIsDialogOpen(true);
  }

  function closeDialog() {
    if (!isSaving) {
      setIsDialogOpen(false);
      setActionError("");
    }
  }

  async function handleSaveWorkflow(details) {
    setIsSaving(true);
    setActionError("");
    setNotice("");

    try {
      if (dialogWorkflow) {
        const updatedWorkflow = await workflowService.updateWorkflow(
          dialogWorkflow._id,
          details,
        );
        setWorkflows((currentWorkflows) => [
          updatedWorkflow,
          ...currentWorkflows.filter(
            (workflow) => workflow._id !== updatedWorkflow._id,
          ),
        ]);
        setNotice("Workflow details updated.");
      } else {
        const createdWorkflow = await workflowService.createWorkflow(details);
        setWorkflows((currentWorkflows) => [
          createdWorkflow,
          ...currentWorkflows,
        ]);
        setNotice("Workflow created.");
      }

      setIsDialogOpen(false);
    } catch (error) {
      setActionError(error.message || "Unable to save workflow.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDeleteWorkflow(workflow) {
    const confirmed = window.confirm(
      `Delete "${workflow.name}"? This action cannot be undone.`,
    );
    if (!confirmed) {
      return;
    }

    setActionError("");
    setNotice("");
    setDeletingWorkflowId(workflow._id);

    try {
      await workflowService.deleteWorkflow(workflow._id);
      setWorkflows((currentWorkflows) =>
        currentWorkflows.filter((item) => item._id !== workflow._id),
      );
      setNotice(`"${workflow.name}" was deleted.`);
    } catch (error) {
      setActionError(error.message || "Unable to delete workflow.");
    } finally {
      setDeletingWorkflowId("");
    }
  }

  const displayName = user?.name || user?.email || "there";
  const initials = displayName
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="dashboard-shell">
      <aside className="dashboard-sidebar">
        <Link className="dashboard-brand" to="/dashboard">
          <span aria-hidden="true" className="dashboard-brand__mark">
            W
          </span>
          <span>Workflow Builder</span>
        </Link>

        <nav aria-label="Main navigation" className="dashboard-nav">
          <p className="dashboard-nav__label">WORKSPACE</p>
          <NavLink
            className={({ isActive }) =>
              `dashboard-nav__link${isActive ? " dashboard-nav__link--active" : ""}`
            }
            end
            to="/dashboard"
          >
            <span aria-hidden="true" className="dashboard-nav__glyph">
              ⌂
            </span>
            Dashboard
          </NavLink>
          <a className="dashboard-nav__link" href="#workflows">
            <span aria-hidden="true" className="dashboard-nav__glyph">
              ▤
            </span>
            Workflows
          </a>
        </nav>

        <div className="dashboard-sidebar__bottom">
          <div className="dashboard-user">
            <span aria-hidden="true" className="dashboard-user__avatar">
              {initials}
            </span>
            <span className="dashboard-user__details">
              <span className="dashboard-user__name">
                {user?.name || "Account"}
              </span>
              <span className="dashboard-user__email">{user?.email}</span>
            </span>
          </div>
          {logoutError && (
            <p className="dashboard-sidebar__error" role="alert">
              {logoutError}
            </p>
          )}
          <button
            className="dashboard-logout"
            disabled={isLoggingOut}
            onClick={handleLogout}
            type="button"
          >
            {isLoggingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </aside>

      <main className="dashboard-main">
        <header className="dashboard-topbar">
          <span className="dashboard-breadcrumb">Workspace / Dashboard</span>
          <div className="dashboard-topbar__account">
            <span className="dashboard-topbar__user">{user?.email}</span>
            <button
              className="dashboard-mobile-logout"
              disabled={isLoggingOut}
              onClick={handleLogout}
              type="button"
            >
              {isLoggingOut ? "Signing out…" : "Sign out"}
            </button>
          </div>
        </header>

        {logoutError && (
          <p
            className="dashboard-error dashboard-mobile-logout-error"
            role="alert"
          >
            {logoutError}
          </p>
        )}
        <section
          aria-labelledby="dashboard-title"
          className="dashboard-welcome"
        >
          <div>
            <p className="dashboard-eyebrow">OVERVIEW</p>
            <h1 id="dashboard-title">Welcome back, {displayName}</h1>
            <p className="dashboard-welcome__subtitle">
              Manage your workflows and keep your work moving.
            </p>
          </div>
          <button
            className="dashboard-button dashboard-button--primary"
            onClick={openCreateDialog}
            type="button"
          >
            <span aria-hidden="true" className="dashboard-button__plus">
              +
            </span>
            Create workflow
          </button>
        </section>

        {notice && (
          <p aria-live="polite" className="dashboard-notice" role="status">
            {notice}
          </p>
        )}
        {actionError && !isDialogOpen && (
          <p className="dashboard-error" role="alert">
            {actionError}
          </p>
        )}

        <section aria-label="Workflow summary" className="dashboard-stat">
          <div>
            <p className="dashboard-stat__label">Total workflows</p>
            <p className="dashboard-stat__value">
              {isLoading ? "—" : workflows.length}
            </p>
          </div>
          <span aria-hidden="true" className="dashboard-stat__icon">
            ▤
          </span>
        </section>

        <section
          aria-labelledby="workflows-title"
          className="dashboard-workflows"
          id="workflows"
        >
          <div className="dashboard-workflows__heading">
            <div>
              <h2 id="workflows-title">Recent workflows</h2>
              <p>Your workflows, most recently updated first.</p>
            </div>
          </div>

          {isLoading ? (
            <div className="dashboard-loading" role="status">
              Loading workflows…
            </div>
          ) : loadError ? (
            <div className="dashboard-load-error">
              <p role="alert">{loadError}</p>
              <button
                className="dashboard-button dashboard-button--secondary"
                onClick={loadWorkflows}
                type="button"
              >
                Try again
              </button>
            </div>
          ) : workflows.length === 0 ? (
            <div className="dashboard-empty">
              <span aria-hidden="true" className="dashboard-empty__icon">
                ▤
              </span>
              <h3>No workflows yet</h3>
              <p>Create your first workflow to get started.</p>
              <button
                className="dashboard-button dashboard-button--primary"
                onClick={openCreateDialog}
                type="button"
              >
                <span aria-hidden="true" className="dashboard-button__plus">
                  +
                </span>
                Create workflow
              </button>
            </div>
          ) : (
            <div className="dashboard-workflow-list">
              {workflows.map((workflow) => (
                <article className="dashboard-workflow" key={workflow._id}>
                  <div className="dashboard-workflow__summary">
                    <span
                      aria-hidden="true"
                      className="dashboard-workflow__icon"
                    >
                      ◇
                    </span>
                    <div className="dashboard-workflow__details">
                      <div className="dashboard-workflow__title-row">
                        <h3 className="dashboard-workflow__title">
                          {workflow.name}
                        </h3>
                        <span
                          className={`dashboard-workflow__badge${workflow.active ? " dashboard-workflow__badge--active" : ""}`}
                        >
                          {workflow.active ? "Active" : "Draft"}
                        </span>
                      </div>
                      {workflow.description && (
                        <p className="dashboard-workflow__description">
                          {workflow.description}
                        </p>
                      )}
                      <p className="dashboard-workflow__meta">
                        Updated {formatUpdatedAt(workflow.updatedAt)} ·{" "}
                        {workflow.nodes?.length || 0} nodes
                      </p>
                    </div>
                  </div>
                  <div className="dashboard-workflow__actions">
                    <Link
                      className="dashboard-workflow__link"
                      to={`/workflows/${encodeURIComponent(workflow._id)}`}
                    >
                      Open
                    </Link>
                    <button
                      className="dashboard-button dashboard-button--secondary"
                      onClick={() => openEditDialog(workflow)}
                      type="button"
                    >
                      Edit
                    </button>
                    <button
                      className="dashboard-button dashboard-button--danger"
                      disabled={deletingWorkflowId === workflow._id}
                      onClick={() => handleDeleteWorkflow(workflow)}
                      type="button"
                    >
                      {deletingWorkflowId === workflow._id
                        ? "Deleting…"
                        : "Delete"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>

      {isDialogOpen && (
        <WorkflowDialog
          errorMessage={actionError}
          isSaving={isSaving}
          onChange={() => setActionError("")}
          onClose={closeDialog}
          onSubmit={handleSaveWorkflow}
          workflow={dialogWorkflow}
        />
      )}
    </div>
  );
}

function formatUpdatedAt(value) {
  if (!value) {
    return "recently";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "recently";
  }

  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

export default DashboardPage;
