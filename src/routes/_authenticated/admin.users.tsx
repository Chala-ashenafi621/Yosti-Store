import { useCallback, useEffect, useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  Ban,
  CheckCircle2,
  Copy,
  EyeOff,
  KeyRound,
  Link2,
  Loader2,
  MessageSquareOff,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/context/AuthContext";
import { adminCreateUserResetLink, adminResetUserPassword } from "@/lib/accountRecovery.functions";
import {
  fetchAdminModerationOverview,
  performAdminModerationAction,
} from "@/services/messagingService";
import type { ModerationActionItem, ModerationReportItem } from "@/types/messaging";
import { passwordSchema } from "@/services/authRules";
import type { UserAccountStatus, UserRole } from "@/types/user";
import { PageTitle, StatusPill } from "@/components/dashboard/DashboardShell";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/I18nProvider";
import { formatDate } from "@/utils/format";

export const Route = createFileRoute("/_authenticated/admin/users")({ component: AdminUsers });

type Row = {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  role: UserRole;
  accountStatus: UserAccountStatus;
  suspendedUntil: string | null;
  banReason: string | null;
  chatRestricted: boolean;
};
const ROLES: UserRole[] = ["customer", "merchant", "admin"];

function AdminUsers() {
  const { user: me } = useAuth();
  const { t, tx } = useI18n();
  const navigate = useNavigate();

  const [tab, setTab] = useState<"users" | "reports" | "audit">("users");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [reports, setReports] = useState<ModerationReportItem[]>([]);
  const [actions, setActions] = useState<ModerationActionItem[]>([]);
  const [q, setQ] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [pendingRole, setPendingRole] = useState<Record<string, UserRole>>({});

  const [resetTarget, setResetTarget] = useState<Row | null>(null);
  const [editEmail, setEditEmail] = useState("");
  const [pw, setPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [pwErr, setPwErr] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [resetLink, setResetLink] = useState<string | null>(null);

  const [modTarget, setModTarget] = useState<{
    id: string;
    name: string;
    email: string;
    accountStatus: UserAccountStatus;
    chatRestricted: boolean;
  } | null>(null);
  const [modAction, setModAction] = useState<
    "suspend_user" | "ban_user" | "restrict_chat" | "lift_restriction"
  >("suspend_user");
  const [modReason, setModReason] = useState("");
  const [modHours, setModHours] = useState("24");
  const [modBusy, setModBusy] = useState(false);
  const [reportBusyId, setReportBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [profiles, roles, modRes] = await Promise.all([
      supabase
        .from("profiles")
        .select("id,display_name,email,created_at")
        .order("created_at", { ascending: false }),
      supabase.from("user_roles").select("user_id,role"),
      fetchAdminModerationOverview(),
    ]);
    if (profiles.error || roles.error) {
      toast.error("Could not load users.");
      setRows([]);
      return;
    }
    const modByUser = new Map(modRes.ok ? modRes.data.users.map((u) => [u.id, u]) : []);
    if (modRes.ok) {
      setReports(modRes.data.reports);
      setActions(modRes.data.actions);
    }

    const byUser = new Map<string, UserRole[]>();
    for (const r of roles.data ?? [])
      byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r.role]);

    setRows(
      (profiles.data ?? []).map((p) => {
        const rs = byUser.get(p.id) ?? [];
        const mod = modByUser.get(p.id);
        return {
          id: p.id,
          name: p.display_name,
          email: p.email,
          createdAt: p.created_at,
          role: rs.includes("admin") ? "admin" : rs.includes("merchant") ? "merchant" : "customer",
          accountStatus: mod?.accountStatus ?? "active",
          suspendedUntil: mod?.suspendedUntil ?? null,
          banReason: mod?.banReason ?? null,
          chatRestricted: mod?.chatRestricted ?? false,
        };
      }),
    );
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const changeRole = async (row: Row, role: UserRole) => {
    const { error } = await supabase.rpc("manage_user_role", {
      target_user: row.id,
      new_role: role,
    });
    if (error)
      return toast.error(
        /approved merchant/i.test(error.message)
          ? "Only people with an approved store can be merchants."
          : error.message,
      );
    toast.success(
      `${row.name || row.email} is now ${role === "admin" ? "an administrator" : `a ${role}`}`,
    );
    setPendingRole((p) => {
      const n = { ...p };
      delete n[row.id];
      return n;
    });
    await load();
  };

  const openReset = (row: Row) => {
    setResetTarget(row);
    setEditEmail(row.email);
    setPw("");
    setConfirmPw("");
    setPwErr("");
    setResetLink(null);
  };

  const submitReset = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    const trimmedEmail = editEmail.trim().toLowerCase();
    const emailChanged = trimmedEmail && trimmedEmail !== resetTarget.email.toLowerCase();
    if (emailChanged && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      return setPwErr("Enter a valid email address.");
    }
    if (pw) {
      const parsed = passwordSchema.safeParse(pw);
      if (!parsed.success) {
        return setPwErr(parsed.error.issues[0]?.message ?? "Choose a stronger password.");
      }
      if (pw !== confirmPw) return setPwErr("Passwords must match.");
    } else if (!emailChanged) {
      return setPwErr("Update the email address or enter a new password.");
    }
    setPwErr("");
    setPwBusy(true);
    try {
      const res = await adminResetUserPassword({
        data: {
          userId: resetTarget.id,
          email: emailChanged ? trimmedEmail : undefined,
          newPassword: pw || undefined,
          confirmPassword: pw ? confirmPw : undefined,
        },
      });
      if (!res.ok) {
        setPwErr(res.error);
        return;
      }
      toast.success(`Credentials updated for ${emailChanged ? trimmedEmail : resetTarget.email}`);
      setResetTarget(null);
      await load();
    } catch {
      setPwErr("Could not update credentials.");
    } finally {
      setPwBusy(false);
    }
  };

  const generateLink = async () => {
    if (!resetTarget) return;
    setPwBusy(true);
    setPwErr("");
    try {
      const res = await adminCreateUserResetLink({ data: { email: resetTarget.email } });
      if (!res.ok) {
        setPwErr(res.error);
        return;
      }
      if (res.resetPath) {
        const full = res.resetPath.startsWith("http")
          ? res.resetPath
          : `${window.location.origin}${res.resetPath}`;
        setResetLink(full);
        toast.success("One-time 15-minute reset link generated.");
      }
    } catch {
      setPwErr("Could not generate reset link.");
    } finally {
      setPwBusy(false);
    }
  };

  const submitModeration = async (e: FormEvent) => {
    e.preventDefault();
    if (!modTarget) return;
    const hours = Number(modHours);
    setModBusy(true);
    const res = await performAdminModerationAction({
      actionType: modAction,
      targetUserId: modTarget.id,
      reason: modReason.trim(),
      durationHours:
        modAction === "suspend_user" && Number.isFinite(hours) && hours > 0 ? hours : undefined,
    });
    setModBusy(false);
    if (!res.ok) {
      toast.error(tx(res.error));
      return;
    }
    toast.success(t("messaging.moderationSaved"));
    setModTarget(null);
    setModReason("");
    await load();
  };

  const runReportAction = async (
    report: ModerationReportItem,
    actionType: "hide_message" | "resolve_report" | "dismiss_report",
  ) => {
    setReportBusyId(report.id);
    const res = await performAdminModerationAction({
      actionType,
      reportId: report.id,
      messageId: actionType === "hide_message" ? (report.messageId ?? undefined) : undefined,
      reason: report.reason,
    });
    setReportBusyId(null);
    if (!res.ok) {
      toast.error(tx(res.error));
      return;
    }
    toast.success(t("messaging.moderationSaved"));
    await load();
  };

  if (!rows)
    return (
      <div className="flex items-center gap-2 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        {t("common.loading")}
      </div>
    );
  const list = rows.filter(
    (r) =>
      (r.name + r.email).toLowerCase().includes(q.toLowerCase()) &&
      (!roleFilter || r.role === roleFilter),
  );
  const pendingReportsCount = reports.filter((r) => r.status === "pending").length;

  return (
    <>
      <PageTitle
        title={t("account.nav_users")}
        sub={`${rows.length} accounts · ${rows.filter((r) => r.role === "customer").length} customers · ${rows.filter((r) => r.role === "merchant").length} merchants`}
      />

      <div className="mb-5 flex flex-wrap gap-2">
        <Button
          size="sm"
          variant={tab === "users" ? "default" : "outline"}
          onClick={() => setTab("users")}
        >
          {t("account.nav_users")} ({rows.length})
        </Button>
        <Button
          size="sm"
          variant={tab === "reports" ? "default" : "outline"}
          onClick={() => setTab("reports")}
        >
          {t("messaging.reportsQueue")}
          {pendingReportsCount > 0 && (
            <span className="tabular-nums ml-2 rounded-full bg-destructive px-1.5 py-0.5 text-[10px] font-bold text-white">
              {pendingReportsCount}
            </span>
          )}
        </Button>
        <Button
          size="sm"
          variant={tab === "audit" ? "default" : "outline"}
          onClick={() => setTab("audit")}
        >
          {t("messaging.moderationAuditLog")} ({actions.length})
        </Button>
      </div>

      {tab === "users" && (
        <>
          <div className="mb-4 flex flex-wrap gap-3">
            <Input
              aria-label="Search users"
              placeholder="Search name or email…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="max-w-xs"
            />
            <select
              aria-label="Filter by role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm capitalize"
            >
              <option value="">All roles</option>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <div className="overflow-x-auto rounded-2xl border bg-card">
            <table className="w-full text-sm">
              <thead className="bg-secondary text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="p-3">Name</th>
                  <th className="p-3">Email</th>
                  <th className="p-3">Joined</th>
                  <th className="p-3">Role</th>
                  <th className="p-3">{t("dashboard.colStatus")}</th>
                  <th className="p-3">Change role</th>
                  <th className="p-3 text-right">{t("dashboard.colActions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {list.map((r) => {
                  const next = pendingRole[r.id] ?? r.role;
                  const self = r.id === me?.id;
                  return (
                    <tr key={r.id}>
                      <td className="p-3 font-medium">
                        {r.name || "—"}
                        {self && <span className="ml-2 text-xs text-muted-foreground">(you)</span>}
                      </td>
                      <td className="p-3">{r.email}</td>
                      <td className="p-3 text-muted-foreground">{formatDate(r.createdAt)}</td>
                      <td className="p-3">
                        <StatusPill
                          status={
                            r.role === "admin"
                              ? "active"
                              : r.role === "merchant"
                                ? "processing"
                                : "draft"
                          }
                          label={r.role}
                        />
                      </td>
                      <td className="p-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusPill status={r.accountStatus} />
                          {r.chatRestricted && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-destructive/15 px-2 py-0.5 text-[11px] font-semibold text-destructive">
                              <MessageSquareOff className="h-3 w-3" />
                              {t("messaging.chatRestrictedBadge")}
                            </span>
                          )}
                        </div>
                        {r.suspendedUntil && r.accountStatus === "suspended" && (
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {t("messaging.untilDate", { date: formatDate(r.suspendedUntil) })}
                          </p>
                        )}
                      </td>
                      <td className="p-3">
                        {self ? (
                          <span className="text-xs text-muted-foreground">
                            You can't change your own role
                          </span>
                        ) : (
                          <div className="flex items-center gap-2">
                            <select
                              aria-label={`New role for ${r.email}`}
                              value={next}
                              onChange={(e) =>
                                setPendingRole({
                                  ...pendingRole,
                                  [r.id]: e.target.value as UserRole,
                                })
                              }
                              className="h-8 rounded-md border border-input bg-background px-2 capitalize"
                            >
                              {ROLES.map((x) => (
                                <option key={x} value={x}>
                                  {x}
                                </option>
                              ))}
                            </select>
                            {next !== r.role && (
                              <ConfirmDialog
                                trigger={<Button size="sm">Save</Button>}
                                title={`Make ${r.name || r.email} ${next === "admin" ? "an administrator" : `a ${next}`}?`}
                                description={
                                  next === "admin"
                                    ? "Administrators have full control over Yosti Store."
                                    : "Their access changes immediately."
                                }
                                confirmLabel="Change role"
                                onConfirm={() => void changeRole(r, next)}
                              />
                            )}
                          </div>
                        )}
                      </td>
                      <td className="p-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button size="sm" variant="outline" onClick={() => openReset(r)}>
                            <KeyRound className="h-3.5 w-3.5" />
                            Reset
                          </Button>
                          {!self && r.role !== "admin" && (
                            <Button
                              size="sm"
                              variant={
                                r.accountStatus !== "active" || r.chatRestricted
                                  ? "default"
                                  : "outline"
                              }
                              onClick={() => {
                                setModTarget({
                                  id: r.id,
                                  name: r.name,
                                  email: r.email,
                                  accountStatus: r.accountStatus,
                                  chatRestricted: r.chatRestricted,
                                });
                                setModAction(
                                  r.accountStatus !== "active" || r.chatRestricted
                                    ? "lift_restriction"
                                    : "suspend_user",
                                );
                                setModReason("");
                              }}
                            >
                              <ShieldAlert className="h-3.5 w-3.5" />
                              {t("messaging.moderateButton")}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {list.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-muted-foreground">
                      No users match.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === "reports" && (
        <div className="space-y-3">
          {reports.length === 0 ? (
            <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">
              {t("messaging.noReports")}
            </p>
          ) : (
            reports.map((rep) => (
              <div key={rep.id} className="rounded-2xl border bg-card p-5 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill
                        status={rep.status === "reviewed" ? "approved" : rep.status}
                        label={rep.status}
                      />
                      <span className="font-semibold">{rep.reason}</span>
                      <span className="text-xs text-muted-foreground">
                        {formatDate(rep.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t("messaging.reportedBy")}:{" "}
                      <strong className="text-foreground">{rep.reporterName}</strong> (
                      {rep.reporterRole})
                      {rep.targetName && (
                        <>
                          {" · "}
                          {t("messaging.targetUser")}:{" "}
                          <strong className="text-foreground">{rep.targetName}</strong> (
                          {rep.targetRole})
                        </>
                      )}
                    </p>
                    {rep.conversationTitle && (
                      <p className="text-xs text-muted-foreground">
                        {t("messaging.conversationLabel")}: {rep.conversationTitle}
                      </p>
                    )}
                    {rep.messageBody && (
                      <blockquote className="mt-2 rounded-xl border bg-background px-3 py-2 text-xs italic text-foreground">
                        "{rep.messageBody}"
                      </blockquote>
                    )}
                    {rep.details && (
                      <p className="mt-1 text-xs text-muted-foreground">{rep.details}</p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {rep.conversationId && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          void navigate({
                            to: "/messages",
                            search: { conversation: rep.conversationId } as never,
                          })
                        }
                      >
                        {t("messaging.openThread")}
                      </Button>
                    )}
                    {rep.messageId && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={reportBusyId === rep.id}
                        onClick={() => void runReportAction(rep, "hide_message")}
                      >
                        <EyeOff className="mr-1 h-3.5 w-3.5" />
                        {t("messaging.hideMessage")}
                      </Button>
                    )}
                    {rep.targetUserId && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setModTarget({
                            id: rep.targetUserId!,
                            name: rep.targetName ?? "User",
                            email: "",
                            accountStatus: rep.targetAccountStatus ?? "active",
                            chatRestricted: rep.targetChatRestricted,
                          });
                          setModAction("suspend_user");
                          setModReason(rep.reason);
                        }}
                      >
                        <ShieldAlert className="mr-1 h-3.5 w-3.5" />
                        {t("messaging.moderateButton")}
                      </Button>
                    )}
                    {rep.status === "pending" && (
                      <>
                        <Button
                          size="sm"
                          disabled={reportBusyId === rep.id}
                          onClick={() => void runReportAction(rep, "resolve_report")}
                        >
                          <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                          {t("messaging.resolveReport")}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={reportBusyId === rep.id}
                          onClick={() => void runReportAction(rep, "dismiss_report")}
                        >
                          {t("messaging.dismissReport")}
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === "audit" && (
        <div className="overflow-x-auto rounded-2xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-secondary text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="p-3">{t("messaging.actionLabel")}</th>
                <th className="p-3">{t("messaging.targetUser")}</th>
                <th className="p-3">{t("messaging.reasonLabel")}</th>
                <th className="p-3">{t("messaging.actorAdmin")}</th>
                <th className="p-3">{t("messaging.dateLabel")}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {actions.map((a) => (
                <tr key={a.id}>
                  <td className="p-3 font-medium">{a.actionType}</td>
                  <td className="p-3">{a.targetName ?? "—"}</td>
                  <td className="p-3 text-xs text-muted-foreground">
                    {a.reason || "—"}
                    {a.durationHours ? ` (${a.durationHours}h)` : ""}
                  </td>
                  <td className="p-3 text-xs">{a.actorAdminName ?? a.actorAdminId}</td>
                  <td className="p-3 text-xs text-muted-foreground">{formatDate(a.createdAt)}</td>
                </tr>
              ))}
              {actions.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-muted-foreground">
                    {t("messaging.noAuditActions")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Credential reset dialog */}
      <Dialog open={!!resetTarget} onOpenChange={(open) => !open && setResetTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Update credentials</DialogTitle>
            <DialogDescription>
              Update login email and/or password for {resetTarget?.email} without changing their
              role, store, or records.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitReset} noValidate className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="admin-reset-email">Login email</Label>
              <Input
                id="admin-reset-email"
                type="email"
                autoComplete="email"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="admin-reset-pw">New password (optional if only changing email)</Label>
              <Input
                id="admin-reset-pw"
                type="password"
                autoComplete="new-password"
                value={pw}
                onChange={(e) => setPw(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                At least 8 characters, with an uppercase letter, a lowercase letter and a number.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="admin-reset-confirm">Confirm new password</Label>
              <Input
                id="admin-reset-confirm"
                type="password"
                autoComplete="new-password"
                value={confirmPw}
                onChange={(e) => setConfirmPw(e.target.value)}
              />
            </div>
            {pwErr && (
              <p role="alert" className="text-xs text-destructive">
                {pwErr}
              </p>
            )}
            {resetLink && (
              <div className="space-y-1.5 rounded-lg border bg-muted/50 p-3 text-xs">
                <p className="font-medium">One-time reset link (expires in 15 minutes):</p>
                <div className="flex items-center gap-2">
                  <Input readOnly value={resetLink} className="h-8 text-xs" />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void navigator.clipboard.writeText(resetLink);
                      toast.success("Reset link copied");
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            )}
            <DialogFooter className="gap-2 sm:justify-between">
              <Button type="button" variant="outline" disabled={pwBusy} onClick={generateLink}>
                <Link2 className="h-4 w-4" />
                Generate reset link
              </Button>
              <Button type="submit" disabled={pwBusy}>
                {pwBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                Save password
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Moderation dialog */}
      <Dialog open={!!modTarget} onOpenChange={(open) => !open && setModTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("messaging.moderateUserTitle")}</DialogTitle>
            <DialogDescription>
              {modTarget?.name} {modTarget?.email ? `(${modTarget.email})` : ""}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitModeration} className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["suspend_user", t("messaging.suspendUser"), ShieldAlert],
                  ["ban_user", t("messaging.banUser"), Ban],
                  ["restrict_chat", t("messaging.restrictChat"), MessageSquareOff],
                  ["lift_restriction", t("messaging.liftRestriction"), ShieldCheck],
                ] as const
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setModAction(key)}
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-medium transition ${
                    modAction === key
                      ? "border-primary bg-primary/10 text-primary"
                      : "hover:bg-muted"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
            {modAction === "suspend_user" && (
              <div className="space-y-1.5">
                <Label htmlFor="mod-hours">{t("messaging.durationHoursLabel")}</Label>
                <Input
                  id="mod-hours"
                  type="number"
                  min="1"
                  max="8760"
                  value={modHours}
                  onChange={(e) => setModHours(e.target.value)}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="mod-reason">{t("messaging.reasonLabel")}</Label>
              <Textarea
                id="mod-reason"
                rows={3}
                maxLength={500}
                placeholder={t("messaging.reasonPlaceholder")}
                value={modReason}
                onChange={(e) => setModReason(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setModTarget(null)}>
                {t("common.cancel")}
              </Button>
              <Button
                type="submit"
                variant={modAction === "lift_restriction" ? "default" : "destructive"}
                disabled={modBusy}
              >
                {modBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                {t("common.confirm")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
