import { useEffect, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";

import WorkflowDialog from "../../features/workflows/components/WorkflowDialog.jsx";
import "../../features/workflows/dashboard.css";
import { useAuth } from "../../features/auth/useAuth.js";
import * as workflowService from "../../services/workflowService.js";

function DashboardPage() {
  const location = useLocation();
  const { user } = useAuth();
  const [workflows, setWorkflows] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [dialogWorkflow, setDialogWorkflow] = useState(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [deletingWorkflowId, setDeletingWorkflowId] = useState("");
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState(
    location.state?.unverifiedReminder
      ? "Your account is unverified. Open Account to verify your email."
      : "",
  );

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
          <p className="dashboard-nav__label">Workspace</p>
          <NavLink
            className={({ isActive }) =>
              `dashboard-nav__link${isActive ? " dashboard-nav__link--active" : ""}`
            }
            end
            to="/dashboard"
          >
            <span aria-hidden="true" className="dashboard-nav__glyph">
              <DashboardGlyph />
            </span>
            Dashboard
          </NavLink>
          <a className="dashboard-nav__link" href="#workflows">
            <span aria-hidden="true" className="dashboard-nav__glyph">
              <WorkflowGlyph />
            </span>
            Workflows
          </a>
        </nav>

        <div className="dashboard-sidebar__bottom">
          <Link className="dashboard-user" to="/account">
            <span aria-hidden="true" className="dashboard-user__avatar">
              {initials}
            </span>
            <span className="dashboard-user__details">
              <span className="dashboard-user__name">
                {user?.name || "Account"}
              </span>
            </span>
          </Link>
        </div>
      </aside>

      <main className="dashboard-main">
        <header className="dashboard-topbar">
          <span className="dashboard-breadcrumb">Workspace / Dashboard</span>
          <div className="dashboard-topbar__account">
            <Link className="dashboard-topbar__user" to="/account">
              Account
            </Link>
          </div>
        </header>
        <section
          aria-labelledby="dashboard-title"
          className="dashboard-welcome"
        >
          <div>
            <p className="dashboard-eyebrow">Overview</p>
            <h1 id="dashboard-title">Your workflows</h1>
            <p className="dashboard-welcome__subtitle">
              Create and organize workflows, then reopen a graph to keep editing.
            </p>
          </div>
          <button
            className="dashboard-button dashboard-button--primary"
            onClick={openCreateDialog}
            type="button"
          >
            <span aria-hidden="true" className="dashboard-button__plus">
              <PlusGlyph />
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
                <WorkflowGlyph />
              </span>
              <h3>No workflows yet</h3>
              <p>Create a workflow to start building a graph.</p>
              <button
                className="dashboard-button dashboard-button--primary"
                onClick={openCreateDialog}
                type="button"
              >
                <span aria-hidden="true" className="dashboard-button__plus">
                  <PlusGlyph />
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
                      <WorkflowGlyph />
                    </span>
                    <div className="dashboard-workflow__details">
                      <div className="dashboard-workflow__title-row">
                        <h3 className="dashboard-workflow__title">
                          {workflow.name}
                        </h3>
                        <span
                          aria-label={workflow.active ? "Active" : "Draft"}
                          className={`dashboard-workflow__badge${workflow.active ? " dashboard-workflow__badge--active" : ""}`}
                        >
                          <span
                            aria-hidden="true"
                            className="dashboard-workflow__status-dot"
                          />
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

function DashboardGlyph() {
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
      <rect height="6" rx="1" width="6" x="4" y="4" />
      <rect height="6" rx="1" width="6" x="14" y="4" />
      <rect height="6" rx="1" width="6" x="4" y="14" />
      <rect height="6" rx="1" width="6" x="14" y="14" />
    </svg>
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

function PlusGlyph() {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      height="16"
      stroke="currentColor"
      strokeLinecap="round"
      strokeWidth="1.5"
      viewBox="0 0 24 24"
      width="16"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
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
