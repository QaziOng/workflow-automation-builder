import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";

import { useConfirmDialog } from "../../components/common/ConfirmDialog.jsx";
import { useAuth } from "../../features/auth/useAuth.js";
import * as adminService from "../../services/adminService.js";

const buttonClass =
  "inline-flex min-h-9 items-center justify-center rounded-lg border px-3 text-sm font-medium disabled:cursor-wait disabled:opacity-60";

function PaginationControls({ pagination, onPageChange, label, disabled }) {
  if (!pagination || pagination.totalPages <= 1) return null;

  return (
    <nav
      aria-label={`${label} pages`}
      className="mt-4 flex items-center justify-between gap-3"
    >
      <button
        className={`${buttonClass} border-[#d4d4d8] bg-white text-[#17283f]`}
        disabled={disabled || pagination.page <= 1}
        onClick={() => onPageChange(pagination.page - 1)}
        type="button"
      >
        Previous
      </button>
      <span className="text-xs text-[#68788d]">
        Page {pagination.page} of {pagination.totalPages} · {pagination.total}{" "}
        {label}
      </span>
      <button
        className={`${buttonClass} border-[#d4d4d8] bg-white text-[#17283f]`}
        disabled={disabled || pagination.page >= pagination.totalPages}
        onClick={() => onPageChange(pagination.page + 1)}
        type="button"
      >
        Next
      </button>
    </nav>
  );
}

function SuperAdminPage() {
  const { user, isLoading: isAuthLoading } = useAuth();
  const { confirm, dialog: confirmationDialog } = useConfirmDialog();
  const [applications, setApplications] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [auditLog, setAuditLog] = useState([]);
  const [users, setUsers] = useState([]);
  const [userSearchDraft, setUserSearchDraft] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [userRole, setUserRole] = useState("");
  const [userPage, setUserPage] = useState(1);
  const [userPagination, setUserPagination] = useState(null);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState("");
  const [companySearchDraft, setCompanySearchDraft] = useState("");
  const [companySearch, setCompanySearch] = useState("");
  const [companyStatus, setCompanyStatus] = useState("");
  const [companyPage, setCompanyPage] = useState(1);
  const [companyPagination, setCompanyPagination] = useState(null);
  const [companiesLoading, setCompaniesLoading] = useState(false);
  const [companiesError, setCompaniesError] = useState("");
  const [selectedCompanyId, setSelectedCompanyId] = useState("");
  const [companyDetail, setCompanyDetail] = useState(null);
  const [companyMembers, setCompanyMembers] = useState([]);
  const [companyMembersPage, setCompanyMembersPage] = useState(1);
  const [companyMembersPagination, setCompanyMembersPagination] =
    useState(null);
  const [companyDetailLoading, setCompanyDetailLoading] = useState(false);
  const [companyDetailError, setCompanyDetailError] = useState("");
  const [reasons, setReasons] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [loadingError, setLoadingError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busyApplicationId, setBusyApplicationId] = useState("");
  const [busyCompanyId, setBusyCompanyId] = useState("");

  useEffect(() => {
    let isCurrent = true;

    async function loadApplications() {
      setIsLoading(true);
      setLoadingError("");
      try {
        const [result, auditResult] = await Promise.all([
          adminService.listCompanyApplications(),
          adminService.listAuditLog(),
        ]);
        if (isCurrent) {
          setApplications(Array.isArray(result) ? result : []);
          setAuditLog(Array.isArray(auditResult) ? auditResult : []);
        }
      } catch (error) {
        if (isCurrent) {
          setLoadingError(
            error.message || "Unable to load the Super Admin dashboard.",
          );
        }
      } finally {
        if (isCurrent) {
          setIsLoading(false);
        }
      }
    }

    if (user?.role === "super_admin" && user.isEmailVerified) {
      loadApplications();
    }

    return () => {
      isCurrent = false;
    };
  }, [user]);

  useEffect(() => {
    let isCurrent = true;

    async function loadUsers() {
      setUsersLoading(true);
      setUsersError("");
      try {
        const result = await adminService.listAdminUsers({
          search: userSearch,
          role: userRole,
          page: userPage,
          limit: 10,
        });
        if (isCurrent) {
          setUsers(result.users);
          setUserPagination(result.pagination);
        }
      } catch (error) {
        if (isCurrent) {
          setUsersError(error.message || "Unable to load users.");
        }
      } finally {
        if (isCurrent) setUsersLoading(false);
      }
    }

    if (user?.role === "super_admin" && user.isEmailVerified) loadUsers();
    return () => {
      isCurrent = false;
    };
  }, [user, userSearch, userRole, userPage]);

  useEffect(() => {
    let isCurrent = true;

    async function loadCompanies() {
      setCompaniesLoading(true);
      setCompaniesError("");
      try {
        const result = await adminService.listCompanies({
          search: companySearch,
          status: companyStatus,
          page: companyPage,
          limit: 10,
        });
        if (isCurrent) {
          setCompanies(result.companies);
          setCompanyPagination(result.pagination);
        }
      } catch (error) {
        if (isCurrent) {
          setCompaniesError(error.message || "Unable to load companies.");
        }
      } finally {
        if (isCurrent) setCompaniesLoading(false);
      }
    }

    if (user?.role === "super_admin" && user.isEmailVerified) loadCompanies();
    return () => {
      isCurrent = false;
    };
  }, [user, companySearch, companyStatus, companyPage]);

  useEffect(() => {
    if (!selectedCompanyId) return;
    let isCurrent = true;

    async function loadCompanyDetails() {
      setCompanyDetailLoading(true);
      setCompanyDetailError("");
      try {
        const [details, members] = await Promise.all([
          adminService.getAdminCompanyDetails(selectedCompanyId),
          adminService.listAdminCompanyMembers(selectedCompanyId, {
            page: companyMembersPage,
            limit: 10,
          }),
        ]);
        if (isCurrent) {
          setCompanyDetail(details.company);
          setCompanyMembers(members.members);
          setCompanyMembersPagination(members.pagination);
        }
      } catch (error) {
        if (isCurrent) {
          setCompanyDetailError(
            error.message || "Unable to load company details.",
          );
        }
      } finally {
        if (isCurrent) setCompanyDetailLoading(false);
      }
    }

    loadCompanyDetails();
    return () => {
      isCurrent = false;
    };
  }, [selectedCompanyId, companyMembersPage]);

  if (isAuthLoading) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f7f9fc] text-sm text-[#68788d]">
        Checking your session...
      </main>
    );
  }
  if (!user || user.role !== "super_admin" || !user.isEmailVerified) {
    return <Navigate to="/dashboard" replace />;
  }

  function updateApplication(updated) {
    setApplications((current) =>
      current.map((application) =>
        application.id === updated.id ? updated : application,
      ),
    );
  }

  function searchUsers(event) {
    event.preventDefault();
    setUserSearch(userSearchDraft.trim());
    setUserPage(1);
  }

  function searchCompanies(event) {
    event.preventDefault();
    setCompanySearch(companySearchDraft.trim());
    setCompanyPage(1);
  }

  function showCompanyDetails(company) {
    setSelectedCompanyId(company.id);
    setCompanyMembersPage(1);
    setCompanyDetail(null);
    setCompanyMembers([]);
    setCompanyMembersPagination(null);
  }

  async function refreshAuditLog() {
    try {
      const result = await adminService.listAuditLog();
      setAuditLog(Array.isArray(result) ? result : []);
    } catch (error) {
      setActionError(
        `The action was saved, but the audit log could not be refreshed: ${error.message || "Unknown error"}`,
      );
    }
  }

  async function runAction(application, action) {
    if (action === "deny" || action === "revoke") {
      const confirmed = await confirm({
        title:
          action === "deny" ? "Deny company request?" : "Revoke invitation?",
        message:
          action === "deny"
            ? "The applicant will receive a generic denial email. They may submit a new request later."
            : "This invalidates the invitation link and returns the request to pending review.",
        confirmLabel: action === "deny" ? "Deny request" : "Revoke invitation",
        destructive: true,
      });
      if (!confirmed) return;
    }

    setBusyApplicationId(application.id);
    setActionError("");
    try {
      let updated;
      if (action === "approve") {
        updated = await adminService.approveCompanyApplication(application.id);
      } else if (action === "deny") {
        updated = await adminService.denyCompanyApplication(
          application.id,
          reasons[application.id] || "",
        );
      } else if (action === "notify") {
        updated = await adminService.notifyCompanyApplicationDenied(
          application.id,
        );
      } else {
        updated = await adminService.revokeCompanyInvitation(application.id);
      }
      updateApplication(updated);
      await refreshAuditLog();
    } catch (error) {
      setActionError(error.message || "Unable to update this application.");
      try {
        const result = await adminService.listCompanyApplications();
        setApplications(Array.isArray(result) ? result : []);
      } catch (refreshError) {
        setActionError(
          `${error.message || "Unable to update this application."} ${refreshError.message || "The list could not be refreshed."}`,
        );
      }
    } finally {
      setBusyApplicationId("");
    }
  }

  async function changeCompanyStatus(company, status) {
    const isSuspending = status === "suspended";
    const confirmed = await confirm({
      title: isSuspending ? "Suspend company?" : "Reactivate company?",
      message: isSuspending
        ? "New webhook runs will be blocked and active schedules will be paused. Runs already accepted will finish."
        : "The company can start new runs again. Paused schedules will remain paused until a Company Admin resumes them.",
      confirmLabel: isSuspending ? "Suspend company" : "Reactivate company",
      destructive: isSuspending,
    });
    if (!confirmed) return;

    setBusyCompanyId(company.id);
    setActionError("");
    try {
      const updated = await adminService.setCompanyStatus(company.id, status);
      setCompanies((current) =>
        current.map((item) =>
          item.id === updated.id ? { ...item, ...updated } : item,
        ),
      );
      setCompanyDetail((current) =>
        current?.id === updated.id
          ? { ...current, status: updated.status }
          : current,
      );
      await refreshAuditLog();
    } catch (error) {
      setActionError(error.message || "Unable to update company status.");
      try {
        const result = await adminService.listCompanies({
          search: companySearch,
          status: companyStatus,
          page: companyPage,
          limit: 10,
        });
        setCompanies(result.companies);
        setCompanyPagination(result.pagination);
      } catch (refreshError) {
        setActionError(
          `${error.message || "Unable to update company status."} ${refreshError.message || "The company list could not be refreshed."}`,
        );
      }
    } finally {
      setBusyCompanyId("");
    }
  }

  return (
    <>
      {confirmationDialog}
      <main className="min-h-screen bg-[#f7f9fc] px-4 py-8 text-[#17283f] sm:px-8">
        <div className="mx-auto max-w-5xl">
          <header className="mb-8 flex items-center justify-between gap-4">
            <div>
              <p className="m-0 text-xs font-semibold tracking-[0.12em] text-[#356fe0]">
                SUPER ADMIN
              </p>
              <h1 className="mb-0 mt-2 text-3xl font-semibold tracking-[-0.04em]">
                Super Admin dashboard
              </h1>
            </div>
            <Link
              className="text-sm font-medium text-[#285dc4] underline-offset-4 hover:underline"
              to="/dashboard"
            >
              Back to workspace
            </Link>
          </header>

          {actionError && (
            <p
              className="mb-5 rounded-lg border border-[#f4c9cc] bg-[#fff2f2] p-3 text-sm text-[#b42332]"
              role="alert"
            >
              {actionError}
            </p>
          )}
          <section aria-labelledby="users-title" className="mb-8">
            <h2 className="mb-3 text-xl font-semibold" id="users-title">
              User directory
            </h2>
            <form
              className="mb-4 grid gap-3 rounded-xl border border-[#e5ebf2] bg-white p-4 sm:grid-cols-[minmax(0,1fr)_180px_auto]"
              onSubmit={searchUsers}
            >
              <label className="grid gap-1.5 text-xs font-medium">
                Search by name or email
                <input
                  autoComplete="off"
                  className="min-h-10 rounded-lg border border-[#d4d4d8] px-3 text-sm"
                  maxLength={100}
                  onChange={(event) => setUserSearchDraft(event.target.value)}
                  value={userSearchDraft}
                />
              </label>
              <label className="grid gap-1.5 text-xs font-medium">
                Global role
                <select
                  className="min-h-10 rounded-lg border border-[#d4d4d8] px-3 text-sm"
                  onChange={(event) => {
                    setUserRole(event.target.value);
                    setUserPage(1);
                  }}
                  value={userRole}
                >
                  <option value="">All roles</option>
                  <option value="user">Regular user</option>
                  <option value="super_admin">Super Admin</option>
                </select>
              </label>
              <button
                className={`${buttonClass} self-end border-transparent bg-[#285dc4] text-white hover:bg-[#214eaa]`}
                disabled={usersLoading}
              >
                Search users
              </button>
            </form>
            {usersError ? (
              <p
                className="rounded-lg border border-[#f4c9cc] bg-white p-4 text-sm text-[#b42332]"
                role="alert"
              >
                {usersError}
              </p>
            ) : usersLoading ? (
              <p role="status">Loading users...</p>
            ) : users.length === 0 ? (
              <p className="rounded-xl border border-[#e5ebf2] bg-white p-5 text-sm text-[#68788d]">
                No users match this search.
              </p>
            ) : (
              <div className="grid gap-3">
                {users.map((listedUser) => (
                  <article
                    className="rounded-xl border border-[#e5ebf2] bg-white p-4"
                    key={listedUser.id}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="m-0 text-sm font-semibold">
                          {listedUser.name}
                        </h3>
                        <p className="mb-0 mt-1 text-xs text-[#68788d]">
                          {listedUser.email}
                        </p>
                      </div>
                      <span className="text-xs capitalize text-[#68788d]">
                        {(listedUser.role || "user").replaceAll("_", " ")}
                        {listedUser.isEmailVerified
                          ? " · verified"
                          : " · unverified"}
                      </span>
                    </div>
                    <p className="mb-0 mt-3 text-xs text-[#68788d]">
                      {listedUser.companies.length
                        ? listedUser.companies
                            .map(
                              ({ company, role, team }) =>
                                `${company.name} · ${(role || "unknown role").replaceAll("_", " ")}${team ? ` · ${team.name}` : ""}`,
                            )
                            .join(" | ")
                        : "Standalone account"}
                    </p>
                  </article>
                ))}
              </div>
            )}
            <PaginationControls
              disabled={usersLoading}
              label="users"
              onPageChange={setUserPage}
              pagination={userPagination}
            />
          </section>

          <section aria-labelledby="companies-title" className="mb-8">
            <h2 className="mb-3 text-xl font-semibold" id="companies-title">
              Company directory
            </h2>
            <form
              className="mb-4 grid gap-3 rounded-xl border border-[#e5ebf2] bg-white p-4 sm:grid-cols-[minmax(0,1fr)_180px_auto]"
              onSubmit={searchCompanies}
            >
              <label className="grid gap-1.5 text-xs font-medium">
                Search company name
                <input
                  autoComplete="off"
                  className="min-h-10 rounded-lg border border-[#d4d4d8] px-3 text-sm"
                  maxLength={100}
                  onChange={(event) =>
                    setCompanySearchDraft(event.target.value)
                  }
                  value={companySearchDraft}
                />
              </label>
              <label className="grid gap-1.5 text-xs font-medium">
                Status
                <select
                  className="min-h-10 rounded-lg border border-[#d4d4d8] px-3 text-sm"
                  onChange={(event) => {
                    setCompanyStatus(event.target.value);
                    setCompanyPage(1);
                  }}
                  value={companyStatus}
                >
                  <option value="">All statuses</option>
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                </select>
              </label>
              <button
                className={`${buttonClass} self-end border-transparent bg-[#285dc4] text-white hover:bg-[#214eaa]`}
                disabled={companiesLoading}
              >
                Search companies
              </button>
            </form>
            {companiesError ? (
              <p
                className="rounded-lg border border-[#f4c9cc] bg-white p-4 text-sm text-[#b42332]"
                role="alert"
              >
                {companiesError}
              </p>
            ) : companiesLoading ? (
              <p role="status">Loading companies...</p>
            ) : companies.length === 0 ? (
              <p className="rounded-xl border border-[#e5ebf2] bg-white p-5 text-sm text-[#68788d]">
                No companies match this search.
              </p>
            ) : (
              <div className="grid gap-3">
                {companies.map((company) => (
                  <article
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e5ebf2] bg-white p-4"
                    key={company.id}
                  >
                    <div>
                      <h3 className="m-0 text-sm font-semibold">
                        {company.name}
                      </h3>
                      <p className="mb-0 mt-1 text-xs capitalize text-[#68788d]">
                        {company.status} · created{" "}
                        {new Date(company.createdAt).toLocaleDateString()}
                      </p>
                      <p className="mb-0 mt-1 text-xs text-[#68788d]">
                        {company.counts.members} members ·{" "}
                        {company.counts.admins} admins · {company.counts.teams}{" "}
                        teams · {company.counts.workflows} workflows
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        className={`${buttonClass} border-[#d4d4d8] bg-white text-[#17283f] hover:bg-[#f4f4f5]`}
                        onClick={() => showCompanyDetails(company)}
                        type="button"
                      >
                        View details
                      </button>
                      <button
                        className={`${buttonClass} ${
                          company.status === "active"
                            ? "border-[#f0d2d5] bg-white text-[#b42332] hover:bg-[#fff5f5]"
                            : "border-transparent bg-[#285dc4] text-white hover:bg-[#214eaa]"
                        }`}
                        disabled={busyCompanyId === company.id}
                        onClick={() =>
                          changeCompanyStatus(
                            company,
                            company.status === "active"
                              ? "suspended"
                              : "active",
                          )
                        }
                        type="button"
                      >
                        {busyCompanyId === company.id
                          ? "Working..."
                          : company.status === "active"
                            ? "Suspend"
                            : "Reactivate"}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
            <PaginationControls
              disabled={companiesLoading}
              label="companies"
              onPageChange={setCompanyPage}
              pagination={companyPagination}
            />
          </section>

          {selectedCompanyId && (
            <section aria-labelledby="company-details-title" className="mb-8">
              <h2
                className="mb-3 text-xl font-semibold"
                id="company-details-title"
              >
                Company details
              </h2>
              {companyDetailError ? (
                <p
                  className="rounded-lg border border-[#f4c9cc] bg-white p-4 text-sm text-[#b42332]"
                  role="alert"
                >
                  {companyDetailError}
                </p>
              ) : companyDetailLoading || !companyDetail ? (
                <p role="status">Loading company details...</p>
              ) : (
                <div className="grid gap-4">
                  <article className="rounded-xl border border-[#e5ebf2] bg-white p-5">
                    <h3 className="m-0 text-lg font-semibold">
                      {companyDetail.name}
                    </h3>
                    <p className="mb-0 mt-1 text-sm capitalize text-[#68788d]">
                      {companyDetail.status} · created{" "}
                      {new Date(companyDetail.createdAt).toLocaleDateString()}
                    </p>
                    {companyDetail.application && (
                      <p className="mb-0 mt-2 text-sm text-[#525252]">
                        Applicant: {companyDetail.application.contactName} ·{" "}
                        {companyDetail.application.email}
                      </p>
                    )}
                    <dl className="mb-0 mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                      {Object.entries(companyDetail.counts).map(
                        ([label, count]) => (
                          <div key={label}>
                            <dt className="capitalize text-xs text-[#68788d]">
                              {label.replaceAll(/([A-Z])/g, " $1")}
                            </dt>
                            <dd className="m-0 mt-1 font-semibold">{count}</dd>
                          </div>
                        ),
                      )}
                    </dl>
                  </article>
                  <article className="rounded-xl border border-[#e5ebf2] bg-white p-5">
                    <h3 className="m-0 text-base font-semibold">Teams</h3>
                    {companyDetail.teams.length ? (
                      <ul className="mb-0 mt-3 grid gap-2 pl-5 text-sm">
                        {companyDetail.teams.map((team) => (
                          <li key={team.id}>
                            {team.name} · {team.memberCount} members
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mb-0 mt-2 text-sm text-[#68788d]">
                        No teams have been created.
                      </p>
                    )}
                  </article>
                  <article className="rounded-xl border border-[#e5ebf2] bg-white p-5">
                    <h3 className="m-0 text-base font-semibold">
                      Company members
                    </h3>
                    {companyMembers.length ? (
                      <div className="mt-3 overflow-x-auto">
                        <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                          <thead>
                            <tr className="border-b border-[#e5ebf2] text-xs text-[#68788d]">
                              <th className="py-2 pr-3 font-medium">Name</th>
                              <th className="py-2 pr-3 font-medium">Email</th>
                              <th className="py-2 pr-3 font-medium">
                                Company role
                              </th>
                              <th className="py-2 pr-3 font-medium">Team</th>
                              <th className="py-2 font-medium">Account</th>
                            </tr>
                          </thead>
                          <tbody>
                            {companyMembers.map((member) => (
                              <tr
                                className="border-b border-[#eef1f5] last:border-0"
                                key={member.id}
                              >
                                <td className="py-2 pr-3">
                                  {member.user.name}
                                </td>
                                <td className="py-2 pr-3">
                                  {member.user.email}
                                </td>
                                <td className="py-2 pr-3 capitalize">
                                  {(member.membershipRole || "unknown role").replaceAll("_", " ")}
                                </td>
                                <td className="py-2 pr-3">
                                  {member.team?.name || "—"}
                                </td>
                                <td className="py-2">
                                  {(member.user.role || "user").replaceAll("_", " ")}
                                  {member.user.isEmailVerified
                                    ? " · verified"
                                    : " · unverified"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="mb-0 mt-2 text-sm text-[#68788d]">
                        No members match this page.
                      </p>
                    )}
                    <PaginationControls
                      disabled={companyDetailLoading}
                      label="members"
                      onPageChange={setCompanyMembersPage}
                      pagination={companyMembersPagination}
                    />
                  </article>
                </div>
              )}
            </section>
          )}

          <section aria-labelledby="audit-log-title" className="mb-8">
            <h2 className="mb-3 text-xl font-semibold" id="audit-log-title">
              Recent admin activity
            </h2>
            {loadingError ? null : isLoading ? (
              <p role="status">Loading audit log...</p>
            ) : auditLog.length === 0 ? (
              <p className="rounded-xl border border-[#e5ebf2] bg-white p-5 text-sm text-[#68788d]">
                No privileged actions have been recorded yet.
              </p>
            ) : (
              <ol className="m-0 grid gap-2 p-0">
                {auditLog.map((event) => (
                  <li
                    className="list-none rounded-xl border border-[#e5ebf2] bg-white p-4"
                    key={event.id}
                  >
                    <p className="m-0 text-sm font-medium capitalize">
                      {event.action.replaceAll(".", " ").replaceAll("_", " ")}
                    </p>
                    <p className="mb-0 mt-1 text-xs text-[#68788d]">
                      {event.actor?.email || "Unknown actor"}
                      {event.company ? ` · ${event.company.name}` : ""}
                      {` · ${event.targetType} ${event.targetId}`}
                      {` · ${new Date(event.createdAt).toLocaleString()}`}
                    </p>
                    {event.reason && (
                      <p className="mb-0 mt-2 text-sm text-[#525252]">
                        Reason: {event.reason}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            )}
            <p className="mb-0 mt-2 text-xs text-[#68788d]">
              Showing up to the 100 most recent events.
            </p>
          </section>

          <section aria-labelledby="company-applications-title">
            <h2
              className="mb-3 text-xl font-semibold"
              id="company-applications-title"
            >
              Applications
            </h2>
            {loadingError ? (
              <p
                className="rounded-lg border border-[#f4c9cc] bg-white p-4 text-sm text-[#b42332]"
                role="alert"
              >
                {loadingError}
              </p>
            ) : isLoading ? (
              <p role="status">Loading company applications...</p>
            ) : applications.length === 0 ? (
              <p className="rounded-xl border border-[#e5ebf2] bg-white p-6 text-sm text-[#68788d]">
                No company applications have been submitted.
              </p>
            ) : (
              <div className="grid gap-4">
                {applications.map((application) => {
                  const isBusy = busyApplicationId === application.id;
                  const isReviewable =
                    application.status === "pending" ||
                    application.status === "approved";

                  return (
                    <article
                      className="rounded-xl border border-[#e5ebf2] bg-white p-5 shadow-[0_4px_16px_rgba(31,55,89,0.04)]"
                      key={application.id}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h2 className="m-0 text-lg font-semibold">
                            {application.companyName}
                          </h2>
                          <p className="mb-0 mt-1 text-sm text-[#68788d]">
                            {application.contactName} · {application.email}
                          </p>
                          <p className="mb-0 mt-1 text-xs text-[#8795a7]">
                            Submitted{" "}
                            {new Date(application.createdAt).toLocaleString()}
                          </p>
                        </div>
                        <span className="rounded-full bg-[#f4f4f5] px-3 py-1 text-xs font-medium capitalize text-[#525252]">
                          {application.status}
                        </span>
                      </div>

                      {application.decisionNote && (
                        <p className="mt-4 text-sm text-[#525252]">
                          Internal note: {application.decisionNote}
                        </p>
                      )}
                      {application.status === "approved" && (
                        <p className="mt-3 text-xs text-[#68788d]">
                          {application.invitationSentAt
                            ? `Invitation sent; expires ${new Date(application.invitationExpiresAt).toLocaleString()}.`
                            : "Invitation email was not recorded as sent. Resend it below."}
                        </p>
                      )}
                      {application.status === "denied" &&
                        !application.denialNotifiedAt && (
                          <p className="mt-3 text-xs text-[#b42332]">
                            Denial notification has not been sent successfully.
                          </p>
                        )}

                      {isReviewable && (
                        <div className="mt-4 flex flex-wrap items-end gap-2">
                          <label className="grid min-w-[220px] flex-1 gap-1 text-xs font-medium text-[#525252]">
                            Optional internal denial note
                            <input
                              className="min-h-9 rounded-lg border border-[#d4d4d8] px-3 text-sm"
                              maxLength={1000}
                              onChange={(event) =>
                                setReasons((current) => ({
                                  ...current,
                                  [application.id]: event.target.value,
                                }))
                              }
                              value={reasons[application.id] || ""}
                            />
                          </label>
                          <button
                            className={`${buttonClass} border-transparent bg-[#285dc4] text-white hover:bg-[#214eaa]`}
                            disabled={isBusy}
                            onClick={() => runAction(application, "approve")}
                            type="button"
                          >
                            {isBusy
                              ? "Working..."
                              : application.status === "approved"
                                ? "Resend invitation"
                                : "Approve and invite"}
                          </button>
                          <button
                            className={`${buttonClass} border-[#f0d2d5] bg-white text-[#b42332] hover:bg-[#fff5f5]`}
                            disabled={isBusy}
                            onClick={() => runAction(application, "deny")}
                            type="button"
                          >
                            Deny
                          </button>
                          {application.status === "approved" && (
                            <button
                              className={`${buttonClass} border-[#d4d4d8] bg-white text-[#404040] hover:bg-[#f4f4f5]`}
                              disabled={isBusy}
                              onClick={() => runAction(application, "revoke")}
                              type="button"
                            >
                              Revoke invitation
                            </button>
                          )}
                        </div>
                      )}
                      {application.status === "denied" &&
                        !application.denialNotifiedAt && (
                          <button
                            className={`${buttonClass} mt-4 border-[#d4d4d8] bg-white text-[#404040] hover:bg-[#f4f4f5]`}
                            disabled={isBusy}
                            onClick={() => runAction(application, "notify")}
                            type="button"
                          >
                            Retry denial email
                          </button>
                        )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </main>
    </>
  );
}

export default SuperAdminPage;
