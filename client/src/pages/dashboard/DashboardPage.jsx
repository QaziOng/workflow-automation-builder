import { useEffect, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";

import WorkflowDialog from "../../features/workflows/components/WorkflowDialog.jsx";
import { useAuth } from "../../features/auth/useAuth.js";
import * as workflowService from "../../services/workflowService.js";

const buttonBase =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border px-4 text-[13px] font-medium no-underline transition-colors duration-[140ms] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] disabled:cursor-wait disabled:opacity-60 motion-reduce:transition-none";
const primaryButtonClass = `${buttonBase} border-transparent bg-[#285dc4] text-white hover:bg-[#214eaa]`;
const secondaryButtonClass = `${buttonBase} border-[#d4d4d8] bg-white text-[#404040] hover:border-[#a1a1aa] hover:bg-[#f4f4f5]`;
const dangerButtonClass = `${buttonBase} border-[#f0d2d5] bg-white text-[#b42332] hover:bg-[#fff5f5]`;

function DashboardPage({ showAllWorkflows = false }) {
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
    <div className="flex min-h-screen bg-[#fafafa] text-[#171717] max-[760px]:block">
      <aside className="flex w-64 shrink-0 flex-col border-r border-[#e5e5e7] bg-white px-4 pb-4 pt-6 max-[760px]:w-full max-[760px]:border-r-0 max-[760px]:border-b max-[760px]:px-5 max-[760px]:py-4">
        <Link
          className="mx-2 mb-8 flex items-center gap-2 text-base font-semibold text-[#171717] no-underline max-[760px]:mx-0 max-[760px]:mb-3"
          to="/dashboard"
        >
          <span
            aria-hidden="true"
            className="grid size-8 place-items-center rounded-lg bg-[#285dc4] text-white"
          >
            <WorkflowGlyph />
          </span>
          <span>Workflow Builder</span>
        </Link>

        <nav
          aria-label="Main navigation"
          className="grid gap-1 max-[760px]:flex max-[760px]:items-center"
        >
          <p className="m-0 px-2 pb-2 text-xs font-normal text-[#737373] max-[760px]:hidden">
            Workspace
          </p>
          <NavLink
            className={({ isActive }) =>
              `flex min-h-9 items-center gap-2 rounded-lg px-2 text-sm no-underline transition-colors duration-[140ms] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] max-[760px]:px-[10px] motion-reduce:transition-none ${
                isActive
                  ? "bg-[#f4f4f5] text-[#171717] shadow-[inset_2px_0_#285dc4]"
                  : "text-[#525252] hover:bg-[#f4f4f5] hover:text-[#171717]"
              }`
            }
            end
            to="/dashboard"
          >
            <span
              aria-hidden="true"
              className="grid size-5 shrink-0 place-items-center"
            >
              <DashboardGlyph />
            </span>
            Dashboard
          </NavLink>
          <NavLink
            className={({ isActive }) =>
              `flex min-h-9 items-center gap-2 rounded-lg px-2 text-sm no-underline transition-colors duration-[140ms] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] max-[760px]:px-[10px] motion-reduce:transition-none ${
                isActive
                  ? "bg-[#f4f4f5] text-[#171717] shadow-[inset_2px_0_#285dc4]"
                  : "text-[#525252] hover:bg-[#f4f4f5] hover:text-[#171717]"
              }`
            }
            end
            to="/workflows"
          >
            <span
              aria-hidden="true"
              className="grid size-5 shrink-0 place-items-center"
            >
              <WorkflowGlyph />
            </span>
            Workflows
          </NavLink>
        </nav>

        <div className="mt-auto grid gap-2 border-t border-[#e5e5e7] pt-4 max-[760px]:hidden">
          <Link
            className="flex min-w-0 items-center gap-2 px-2 py-1 text-inherit no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
            to="/account"
          >
            <span
              aria-hidden="true"
              className="grid size-8 shrink-0 place-items-center rounded-full bg-[#f0f1f3] text-xs font-medium text-[#285dc4]"
            >
              {initials}
            </span>
            <span className="grid min-w-0 gap-1">
              <span className="truncate text-[13px] font-medium text-[#171717]">
                {user?.name || "Account"}
              </span>
            </span>
          </Link>
        </div>
      </aside>

      <main className="mx-auto w-full max-w-[1440px] min-w-0 px-[clamp(24px,4vw,48px)] pb-12 pt-8 max-[760px]:px-4 max-[760px]:pb-8 max-[760px]:pt-6">
        <header className="mb-8 flex items-center justify-between gap-4 max-[760px]:mb-6">
          <span className="text-[13px] text-[#737373]">
            Workspace / {showAllWorkflows ? "Workflows" : "Dashboard"}
          </span>
          <div className="hidden items-center gap-3 max-[760px]:flex">
            <Link
              className="max-w-[190px] truncate text-[13px] text-[#525252] no-underline hover:underline hover:underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
              to="/account"
            >
              Account
            </Link>
          </div>
        </header>
        <section
          aria-labelledby="dashboard-title"
          className="mb-6 flex items-end justify-between gap-6 max-[560px]:items-start max-[560px]:flex-col max-[560px]:gap-4"
        >
          <div>
            <p className="m-0 text-xs font-normal text-[#737373]">Overview</p>
            <h1
              className="my-2 text-[clamp(28px,3vw,32px)] font-medium leading-[1.125] tracking-[-0.02em] text-[#171717]"
              id="dashboard-title"
            >
              {showAllWorkflows ? "All workflows" : "Your workflows"}
            </h1>
            <p className="m-0 text-[15px] leading-[1.45] text-[#525252]">
              {showAllWorkflows
                ? "Browse and manage all your workflows."
                : "Create and organize workflows, then reopen a graph to keep editing."}
            </p>
          </div>
          <button
            className={`${primaryButtonClass} max-[560px]:w-full`}
            onClick={openCreateDialog}
            type="button"
          >
            <span aria-hidden="true" className="grid size-4 place-items-center">
              <PlusGlyph />
            </span>
            Create workflow
          </button>
        </section>

        {notice && (
          <p
            aria-live="polite"
            className="mb-4 rounded-lg border border-[#dcfce7] bg-[#f0fdf4] px-4 py-3 text-[13px] leading-[1.5] text-[#166534]"
            role="status"
          >
            {notice}
          </p>
        )}
        {actionError && !isDialogOpen && (
          <p
            className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-4 py-3 text-[13px] leading-[1.5] text-[#b42332]"
            role="alert"
          >
            {actionError}
          </p>
        )}

        <section
          aria-label="Workflow summary"
          className="mb-8 flex min-h-[100px] w-full max-w-[320px] items-center justify-between rounded-xl border border-[#e5e5e7] bg-white px-6 py-5 max-[560px]:max-w-none"
        >
          <div>
            <p className="mb-2 text-sm font-normal text-[#525252]">
              Total workflows
            </p>
            <p className="m-0 text-[32px] font-medium tabular-nums text-[#171717]">
              {isLoading ? "—" : workflows.length}
            </p>
          </div>
        </section>

        <section
          aria-labelledby="workflows-title"
          className="overflow-hidden rounded-xl border border-[#e5e5e7] bg-white"
          id="workflows"
        >
          <div className="flex items-center justify-between gap-4 border-b border-[#e5e5e7] px-6 py-5 max-[560px]:px-4">
            <div>
              <h2
                className="m-0 text-base font-medium text-[#171717]"
                id="workflows-title"
              >
                {showAllWorkflows ? "All workflows" : "Recent workflows"}
              </h2>
              <p className="mt-1 text-[13px] text-[#525252]">
                {showAllWorkflows
                  ? "Your workflows, most recently updated first."
                  : "Your 3 most recently updated workflows."}
              </p>
            </div>
            {!showAllWorkflows && workflows.length > 3 && (
              <Link
                className="text-xs font-medium text-[#285dc4] underline-offset-[3px] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                to="/workflows"
              >
                View all
              </Link>
            )}
          </div>

          {isLoading ? (
            <div
              className="grid min-h-[220px] place-items-center px-6 py-6 text-sm text-[#737373]"
              role="status"
            >
              Loading workflows…
            </div>
          ) : loadError ? (
            <div className="grid min-h-[220px] justify-items-center content-center gap-3 px-6 py-6 text-center">
              <p
                className="m-0 text-sm leading-[1.5] text-[#b42332]"
                role="alert"
              >
                {loadError}
              </p>
              <button
                className={secondaryButtonClass}
                onClick={loadWorkflows}
                type="button"
              >
                Try again
              </button>
            </div>
          ) : workflows.length === 0 ? (
            <div className="grid min-h-[220px] justify-items-center content-center gap-3 px-6 py-6 text-center">
              <span
                aria-hidden="true"
                className="grid size-12 place-items-center rounded-xl bg-[#f4f4f5] text-[#525252]"
              >
                <WorkflowGlyph />
              </span>
              <h3 className="m-0 text-base font-medium text-[#171717]">
                No workflows yet
              </h3>
              <p className="m-0 text-sm leading-[1.5] text-[#525252]">
                Create a workflow to start building a graph.
              </p>
              <button
                className={primaryButtonClass}
                onClick={openCreateDialog}
                type="button"
              >
                <span
                  aria-hidden="true"
                  className="grid size-4 place-items-center"
                >
                  <PlusGlyph />
                </span>
                Create workflow
              </button>
            </div>
          ) : (
            <div className="grid">
              {(showAllWorkflows ? workflows : workflows.slice(0, 3)).map((workflow) => (
                <article
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-b border-[#e5e5e7] px-6 py-5 last:border-b-0 max-[560px]:grid-cols-1 max-[560px]:gap-3 max-[560px]:p-4"
                  key={workflow._id}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      aria-hidden="true"
                      className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#f4f4f5] text-[#525252]"
                    >
                      <WorkflowGlyph />
                    </span>
                    <div className="min-w-0">
                      <div className="mb-1 flex min-w-0 items-center gap-2">
                        <h3 className="truncate text-sm font-medium text-[#171717]">
                          {workflow.name}
                        </h3>
                        <span
                          aria-label={workflow.active ? "Active" : "Draft"}
                          className={`inline-flex items-center gap-2 text-xs font-normal ${
                            workflow.active
                              ? "text-[#166534]"
                              : "text-[#525252]"
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`size-2 rounded-full ${
                              workflow.active ? "bg-[#16a34a]" : "bg-[#a1a1aa]"
                            }`}
                          />
                          {workflow.active ? "Active" : "Draft"}
                        </span>
                      </div>
                      {workflow.description && (
                        <p className="truncate text-[13px] leading-[1.5] text-[#525252]">
                          {workflow.description}
                        </p>
                      )}
                      <p className="mt-1 truncate text-xs tabular-nums text-[#737373]">
                        Updated {formatUpdatedAt(workflow.updatedAt)} ·{" "}
                        {workflow.nodes?.length || 0} nodes
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 max-[560px]:justify-start">
                    <Link
                      className="text-xs font-medium text-[#285dc4] underline-offset-[3px] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                      to={`/workflows/${encodeURIComponent(workflow._id)}`}
                    >
                      Open
                    </Link>
                    <button
                      className={`${secondaryButtonClass} min-h-9 px-3 text-xs`}
                      onClick={() => openEditDialog(workflow)}
                      type="button"
                    >
                      Edit
                    </button>
                    <button
                      className={`${dangerButtonClass} min-h-9 px-3 text-xs`}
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
