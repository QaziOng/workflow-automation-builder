import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { useConfirmDialog } from "../../components/common/ConfirmDialog.jsx";
import * as companyService from "../../services/companyService.js";

const fieldClass =
  "min-h-11 rounded-lg border border-[#d4d4d8] px-3 text-sm text-[#17283f]";
const buttonClass =
  "inline-flex min-h-10 items-center justify-center rounded-lg border-0 bg-[#285dc4] px-4 text-sm font-semibold text-white hover:bg-[#214eaa] disabled:cursor-wait disabled:opacity-60";

function CompanyWorkspacePage() {
  const { companyId } = useParams();
  const navigate = useNavigate();
  const { confirm, dialog: confirmationDialog } = useConfirmDialog();
  const [companies, setCompanies] = useState([]);
  const [workspace, setWorkspace] = useState(null);
  const [workflows, setWorkflows] = useState([]);
  const [workflowName, setWorkflowName] = useState("");
  const [workflowTeamId, setWorkflowTeamId] = useState("");
  const [teamName, setTeamName] = useState("");
  const [invite, setInvite] = useState({
    email: "",
    role: "worker",
    teamId: "",
  });
  const [memberChanges, setMemberChanges] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let isCurrent = true;

    async function load() {
      setIsLoading(true);
      setError("");
      try {
        if (companyId) {
          const [result, companyWorkflows] = await Promise.all([
            companyService.getCompanyWorkspace(companyId),
            companyService.listCompanyWorkflows(companyId),
          ]);
          if (isCurrent) {
            setWorkspace(result);
            setWorkflows(Array.isArray(companyWorkflows) ? companyWorkflows : []);
          }
        } else {
          const result = await companyService.listMyCompanies();
          if (isCurrent) setCompanies(Array.isArray(result) ? result : []);
        }
      } catch (requestError) {
        if (isCurrent) {
          setError(requestError.message || "Unable to load company workspace.");
        }
      } finally {
        if (isCurrent) setIsLoading(false);
      }
    }

    load();
    return () => {
      isCurrent = false;
    };
  }, [companyId]);

  async function handleCreateTeam(event) {
    event.preventDefault();
    setIsSaving(true);
    setError("");
    setNotice("");
    try {
      const team = await companyService.createCompanyTeam(companyId, {
        name: teamName,
      });
      setWorkspace((current) => ({
        ...current,
        teams: [...current.teams, team].sort((a, b) =>
          a.name.localeCompare(b.name),
        ),
      }));
      setTeamName("");
      setNotice("Team created.");
    } catch (requestError) {
      setError(requestError.message || "Unable to create team.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleInvite(event) {
    event.preventDefault();
    setIsSaving(true);
    setError("");
    setNotice("");
    try {
      await companyService.inviteCompanyMember(companyId, {
        email: invite.email,
        role: invite.role,
        ...(invite.role === "company_admin" ? {} : { teamId: invite.teamId }),
      });
      setInvite({ email: "", role: "worker", teamId: "" });
      setNotice("Invitation email sent.");
    } catch (requestError) {
      setError(requestError.message || "Unable to send invitation.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleUpdateMember(event, member) {
    event.preventDefault();
    const changes = memberChanges[member.id] || {
      role: member.role,
      teamId: member.team?.id || "",
      reason: "",
    };
    setIsSaving(true);
    setError("");
    setNotice("");
    try {
      const updated = await companyService.updateCompanyMember(
        companyId,
        member.id,
        {
          role: changes.role,
          teamId: changes.role === "company_admin" ? null : changes.teamId,
          reason: changes.reason,
        },
      );
      setWorkspace((current) => ({
        ...current,
        members: current.members.map((item) =>
          item.id === updated.id ? updated : item,
        ),
      }));
      setMemberChanges((current) => {
        const next = { ...current };
        delete next[member.id];
        return next;
      });
      setNotice(`Updated access for ${member.email}.`);
    } catch (requestError) {
      setError(requestError.message || "Unable to update company member.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleRemoveMember(member) {
    const confirmed = await confirm({
      title: "Remove company member?",
      message: `This removes ${member.email} from this company, but keeps their account and personal workflows.`,
      confirmLabel: "Remove member",
      destructive: true,
    });
    if (!confirmed) return;

    const changes = memberChanges[member.id];
    setIsSaving(true);
    setError("");
    setNotice("");
    try {
      await companyService.removeCompanyMember(companyId, member.id, {
        reason: changes?.reason || "",
      });
      setWorkspace((current) => ({
        ...current,
        members: current.members.filter((item) => item.id !== member.id),
      }));
      setMemberChanges((current) => {
        const next = { ...current };
        delete next[member.id];
        return next;
      });
      setNotice(`Removed ${member.email} from the company.`);
    } catch (requestError) {
      setError(requestError.message || "Unable to remove company member.");
    } finally {
      setIsSaving(false);
    }
  }

  function updateMemberChange(member, field, value) {
    setMemberChanges((current) => {
      const existing = current[member.id] || {
        role: member.role,
        teamId: member.team?.id || "",
        reason: "",
      };
      return {
        ...current,
        [member.id]: {
          ...existing,
          [field]: value,
          ...(field === "role"
            ? {
                teamId:
                  value === "company_admin"
                    ? ""
                    : existing.teamId || workspace.teams[0]?.id || "",
              }
            : {}),
        },
      };
    });
  }

  async function handleCreateWorkflow(event) {
    event.preventDefault();
    setIsSaving(true);
    setError("");
    setNotice("");
    try {
      const workflow = await companyService.createCompanyWorkflow(companyId, {
        name: workflowName,
        description: "",
        ...((workspace.membership.role === "team_lead"
          ? workspace.membership.teamId
          : workflowTeamId)
          ? {
              teamId:
                workspace.membership.role === "team_lead"
                  ? workspace.membership.teamId
                  : workflowTeamId,
            }
          : {}),
      });
      navigate(`/workflows/${encodeURIComponent(workflow._id)}`);
    } catch (requestError) {
      setError(requestError.message || "Unable to create workflow.");
    } finally {
      setIsSaving(false);
    }
  }

  function updateInvite(field, value) {
    setInvite((current) => ({
      ...current,
      [field]: value,
      ...(field === "role" && value === "company_admin" ? { teamId: "" } : {}),
    }));
  }

  return (
    <>
    {confirmationDialog}
    <main className="min-h-screen bg-[#f7f9fc] px-4 py-8 text-[#17283f] sm:px-8">
      <div className="mx-auto max-w-5xl">
        <header className="mb-8">
          <Link
            className="text-sm font-medium text-[#285dc4] underline-offset-4 hover:underline"
            to={companyId ? "/company" : "/dashboard"}
          >
            {companyId ? "All company workspaces" : "Back to dashboard"}
          </Link>
          <h1 className="mb-0 mt-3 text-3xl font-semibold tracking-[-0.04em]">
            {companyId ? workspace?.company?.name || "Company workspace" : "Company workspaces"}
          </h1>
        </header>

        {error && (
          <p
            className="mb-5 rounded-lg border border-[#f4c9cc] bg-white p-3 text-sm text-[#b42332]"
            role="alert"
          >
            {error}
          </p>
        )}
        {notice && (
          <p
            className="mb-5 rounded-lg border border-[#bbebcf] bg-white p-3 text-sm text-[#24784e]"
            role="status"
          >
            {notice}
          </p>
        )}
        {isLoading ? (
          <p role="status">Loading company workspace...</p>
        ) : !companyId ? (
          companies.length ? (
            <div className="grid gap-3">
              {companies.map(({ company, role, team }) => (
                <Link
                  className="rounded-xl border border-[#e5ebf2] bg-white p-5 text-inherit no-underline hover:border-[#b8c8df]"
                  key={company.id}
                  to={`/company/${company.id}`}
                >
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">{company.name}</span>
                    <span className="text-xs capitalize text-[#68788d]">
                      {role.replaceAll("_", " ")}
                      {team ? ` · ${team.name}` : ""}
                    </span>
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <p className="rounded-xl border border-[#e5ebf2] bg-white p-6 text-sm text-[#68788d]">
              You do not belong to a company workspace yet. Company access is
              granted through an invitation.
            </p>
          )
        ) : workspace ? (
          <>
            <p className="mb-5 text-sm text-[#68788d]">
              {workspace.membership.role.replaceAll("_", " ")}
              {workspace.company.status === "suspended" &&
                " · This company is suspended; changes are disabled."}
            </p>
            {workspace.membership.role === "company_admin" &&
              workspace.company.status === "active" && (
                <div className="mb-6 grid gap-5 lg:grid-cols-2">
                  <form
                    className="grid content-start gap-3 rounded-xl border border-[#e5ebf2] bg-white p-5"
                    onSubmit={handleCreateTeam}
                  >
                    <h2 className="m-0 text-lg font-semibold">Create a team</h2>
                    <label className="grid gap-1.5 text-sm font-medium">
                      Team name
                      <input
                        className={fieldClass}
                        maxLength={80}
                        onChange={(event) => setTeamName(event.target.value)}
                        required
                        value={teamName}
                      />
                    </label>
                    <button className={buttonClass} disabled={isSaving}>
                      Create team
                    </button>
                  </form>

                  <form
                    className="grid content-start gap-3 rounded-xl border border-[#e5ebf2] bg-white p-5"
                    onSubmit={handleInvite}
                  >
                    <h2 className="m-0 text-lg font-semibold">Invite a member</h2>
                    <label className="grid gap-1.5 text-sm font-medium">
                      Email
                      <input
                        autoComplete="email"
                        className={fieldClass}
                        maxLength={254}
                        onChange={(event) => updateInvite("email", event.target.value)}
                        required
                        type="email"
                        value={invite.email}
                      />
                    </label>
                    <label className="grid gap-1.5 text-sm font-medium">
                      Role
                      <select
                        className={fieldClass}
                        onChange={(event) => updateInvite("role", event.target.value)}
                        value={invite.role}
                      >
                        <option value="worker">Worker</option>
                        <option value="team_lead">Team Lead</option>
                        <option value="company_admin">Company Admin</option>
                      </select>
                    </label>
                    {invite.role !== "company_admin" && (
                      <label className="grid gap-1.5 text-sm font-medium">
                        Team
                        <select
                          className={fieldClass}
                          onChange={(event) => updateInvite("teamId", event.target.value)}
                          required
                          value={invite.teamId}
                        >
                          <option value="">Select a team</option>
                          {workspace.teams.map((team) => (
                            <option key={team.id} value={team.id}>
                              {team.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <button
                      className={buttonClass}
                      disabled={isSaving || (invite.role !== "company_admin" && !workspace.teams.length)}
                    >
                      Send invitation
                    </button>
                  </form>
                </div>
              )}

            <section
              aria-labelledby="company-teams-title"
              className="mb-6 rounded-xl border border-[#e5ebf2] bg-white p-5"
            >
              <h2 className="m-0 text-lg font-semibold" id="company-teams-title">
                Teams
              </h2>
              {workspace.teams.length ? (
                <ul className="mb-0 mt-3 grid gap-2 pl-5 text-sm">
                  {workspace.teams.map((team) => (
                    <li key={team.id}>{team.name}</li>
                  ))}
                </ul>
              ) : (
                <p className="mb-0 mt-3 text-sm text-[#68788d]">No teams have been created.</p>
              )}
            </section>

            <section
              aria-labelledby="company-workflows-title"
              className="mb-6 rounded-xl border border-[#e5ebf2] bg-white p-5"
            >
              <h2 className="m-0 text-lg font-semibold" id="company-workflows-title">
                Company workflows
              </h2>
              {(workspace.membership.role === "company_admin" ||
                workspace.membership.role === "team_lead") &&
                workspace.company.status === "active" && (
                  <form
                    className="mt-4 grid gap-3 rounded-lg bg-[#f7f9fc] p-4 sm:grid-cols-[minmax(0,1fr)_minmax(180px,0.7fr)_auto]"
                    onSubmit={handleCreateWorkflow}
                  >
                    <label className="grid gap-1.5 text-sm font-medium">
                      Workflow name
                      <input
                        className={fieldClass}
                        maxLength={120}
                        onChange={(event) => setWorkflowName(event.target.value)}
                        required
                        value={workflowName}
                      />
                    </label>
                    <label className="grid gap-1.5 text-sm font-medium">
                      Team
                      <select
                        className={fieldClass}
                        onChange={(event) => setWorkflowTeamId(event.target.value)}
                        required={workspace.membership.role === "team_lead"}
                        value={
                          workspace.membership.role === "team_lead"
                            ? workspace.membership.teamId || ""
                            : workflowTeamId
                        }
                      >
                        {workspace.membership.role === "company_admin" && (
                          <option value="">Company-wide</option>
                        )}
                        {workspace.teams.map((team) => (
                          <option key={team.id} value={team.id}>
                            {team.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button className={`${buttonClass} self-end`} disabled={isSaving}>
                      Create workflow
                    </button>
                  </form>
                )}
              {workflows.length ? (
                <ul className="mb-0 mt-4 grid gap-2 p-0">
                  {workflows.map((workflow) => (
                    <li className="list-none" key={workflow._id}>
                      <Link
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#eef1f5] p-3 text-inherit no-underline hover:border-[#b8c8df]"
                        to={`/workflows/${encodeURIComponent(workflow._id)}`}
                      >
                        <span className="font-medium">{workflow.name}</span>
                        <span className="text-xs text-[#68788d]">
                          {workflow.teamId
                            ? workspace.teams.find(
                                (team) => team.id === workflow.teamId,
                              )?.name || "Team workflow"
                            : "Company-wide"}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mb-0 mt-3 text-sm text-[#68788d]">
                  No company workflows are available to you yet.
                </p>
              )}
            </section>

            <section
              aria-labelledby="company-members-title"
              className="rounded-xl border border-[#e5ebf2] bg-white p-5"
            >
              <h2 className="m-0 text-lg font-semibold" id="company-members-title">
                {workspace.membership.role === "company_admin" ? "Members" : "Team members"}
              </h2>
              <ul className="mb-0 mt-4 grid gap-3 p-0">
                {workspace.members.map((member) => {
                  const changes = memberChanges[member.id] || {
                    role: member.role,
                    teamId: member.team?.id || "",
                    reason: "",
                  };
                  const isLastCompanyAdmin =
                    member.role === "company_admin" &&
                    workspace.members.filter(
                      (item) => item.role === "company_admin",
                    ).length === 1;
                  return (
                    <li
                      className="border-b border-[#eef1f5] pb-3 last:border-0 last:pb-0"
                      key={member.id}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          <span className="block text-sm font-medium">{member.name}</span>
                          <span className="text-xs text-[#68788d]">{member.email}</span>
                        </span>
                        <span className="text-xs capitalize text-[#68788d]">
                          {member.role.replaceAll("_", " ")}
                          {member.team ? ` · ${member.team.name}` : ""}
                        </span>
                      </div>
                      {workspace.membership.role === "company_admin" &&
                        workspace.company.status === "active" && (
                          <form
                            className="mt-3 grid gap-3 rounded-lg bg-[#f7f9fc] p-3 sm:grid-cols-2"
                            onSubmit={(event) => handleUpdateMember(event, member)}
                          >
                            <label className="grid gap-1.5 text-xs font-medium">
                              Role
                              <select
                                className={fieldClass}
                                onChange={(event) =>
                                  updateMemberChange(member, "role", event.target.value)
                                }
                                value={changes.role}
                              >
                                <option value="worker">Worker</option>
                                <option value="team_lead">Team Lead</option>
                                <option value="company_admin">Company Admin</option>
                              </select>
                            </label>
                            {changes.role !== "company_admin" && (
                              <label className="grid gap-1.5 text-xs font-medium">
                                Team
                                <select
                                  className={fieldClass}
                                  onChange={(event) =>
                                    updateMemberChange(member, "teamId", event.target.value)
                                  }
                                  required
                                  value={changes.teamId}
                                >
                                  <option value="">Select a team</option>
                                  {workspace.teams.map((team) => (
                                    <option key={team.id} value={team.id}>
                                      {team.name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            )}
                            <label className="grid gap-1.5 text-xs font-medium sm:col-span-2">
                              Reason (optional; recorded in the audit log)
                              <input
                                className={fieldClass}
                                maxLength={1000}
                                onChange={(event) =>
                                  updateMemberChange(member, "reason", event.target.value)
                                }
                                value={changes.reason}
                              />
                            </label>
                            <div className="flex flex-wrap gap-2 sm:col-span-2">
                              <button
                                className={buttonClass}
                                disabled={
                                  isSaving ||
                                  (changes.role !== "company_admin" &&
                                    !changes.teamId) ||
                                  (isLastCompanyAdmin &&
                                    changes.role !== "company_admin")
                                }
                              >
                                Save access
                              </button>
                              <button
                                className="inline-flex min-h-10 items-center justify-center rounded-lg border border-[#f0d2d5] bg-white px-4 text-sm font-semibold text-[#b42332] hover:bg-[#fff5f5] disabled:cursor-wait disabled:opacity-60"
                                disabled={isSaving || isLastCompanyAdmin}
                                onClick={() => handleRemoveMember(member)}
                                type="button"
                              >
                                Remove from company
                              </button>
                              {isLastCompanyAdmin && (
                                <span className="self-center text-xs text-[#68788d]">
                                  A company must keep at least one Company Admin.
                                </span>
                              )}
                            </div>
                          </form>
                        )}
                    </li>
                  );
                })}
              </ul>
            </section>
          </>
        ) : null}
      </div>
    </main>
    </>
  );
}

export default CompanyWorkspacePage;
