"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Brief } from "@/lib/growth/domain";
import type {
  GrowthRequest,
  GrowthResponse,
  GrowthWorkspace,
} from "@/lib/growth/service";
import { BriefForm, ProfileForm, emptyProfile } from "./Forms";
import { CampaignReview } from "./CampaignReview";
import { Notice, message, request, useSession } from "./shared";
export function Workspace({ onboarding = false }: { onboarding?: boolean }) {
  const session = useSession(),
    [workspace, setWorkspace] = useState<GrowthWorkspace | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [success, setSuccess] = useState(""),
    [selected, setSelected] = useState(""),
    [editing, setEditing] = useState(onboarding),
    [revision, setRevision] = useState(false);
  const lock = useRef(false),
    pending = useRef<{ signature: string; key: string } | null>(null);
  const load = useCallback(async (refreshBilling = false) => {
    setError("");
    try {
      let data = await request<GrowthWorkspace>("/api/growth");
      setWorkspace(data);
      if (refreshBilling || data.billing.reconciliationRequired) {
        await request("/api/billing/refresh", {});
        data = await request<GrowthWorkspace>("/api/growth");
        setWorkspace(data);
      }
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (session.loading) return;
    if (!session.user) return;
    const frame = requestAnimationFrame(() => {
      const returnedFromBilling =
        new URLSearchParams(window.location.search).get("billing") === "return";
      void load(returnedFromBilling);
    });
    return () => cancelAnimationFrame(frame);
  }, [session.loading, session.user, load]);
  async function command(input: GrowthRequest) {
    if (lock.current) throw new Error("Please wait for the current action.");
    lock.current = true;
    setBusy(true);
    setError("");
    setSuccess("");
    const generating = input.action === "create" || input.action === "revise";
    try {
      if (
        (generating || input.action === "edit") &&
        workspace?.billing.active
      ) {
        await request("/api/billing/refresh", {});
      }
      const data = await request<GrowthResponse>("/api/growth", input);
      setWorkspace(data.workspace);
      if (data.campaign) setSelected(data.campaign.id);
      if (generating && data.campaign?.status !== "draft") return;
      setSuccess(
        input.action === "profile"
          ? "Business profile saved."
          : input.action === "approve"
            ? "Exact campaign version approved."
            : input.action === "outcome"
              ? "Manual outcome saved."
              : "Campaign updated.",
      );
    } catch (e) {
      setError(message(e));
      throw e;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function generate(brief: Brief) {
    if (!workspace?.profile) return;
    const base =
      revision && campaign
        ? {
            action: "revise" as const,
            id: campaign.id,
            version: campaign.version,
            profileVersion: workspace.profile.version,
            brief,
          }
        : {
            action: "create" as const,
            profileVersion: workspace.profile.version,
            brief,
          };
    const signature = JSON.stringify(base);
    if (!pending.current || pending.current.signature !== signature)
      pending.current = { signature, key: crypto.randomUUID() };
    try {
      sessionStorage.setItem(
        "nexora-growth-pending",
        JSON.stringify(pending.current),
      );
    } catch {
      /* In-memory key still prevents duplicate submission within this view. */
    }
    try {
      await command({ ...base, idempotencyKey: pending.current.key });
    } catch (e) {
      await load();
      setError(message(e));
      throw e;
    }
    pending.current = null;
    try {
      sessionStorage.removeItem("nexora-growth-pending");
    } catch {
      /* Nothing to clear. */
    }
    setRevision(false);
  }
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem("nexora-growth-pending");
      if (saved) pending.current = JSON.parse(saved);
    } catch {
      /* A new explicit command will create its own key. */
    }
  }, []);
  const campaign =
    workspace?.campaigns.find((c) => c.id === selected) ||
    workspace?.campaigns.at(-1);
  const generationInProgress = workspace?.campaigns.some(
    (entry) => entry.status === "running",
  );
  if (session.loading || (session.user && loading))
    return (
      <div className="page" role="status">
        Opening your workspace…
      </div>
    );
  if (session.error)
    return (
      <div className="page narrow">
        <Notice error>{session.error}</Notice>
        <button
          className="button secondary"
          onClick={() => window.location.reload()}
        >
          Reload account access
        </button>
      </div>
    );
  if (!session.user)
    return (
      <div className="page narrow">
        <section className="card gate-card anim-enter">
          <p className="eyebrow">Your Growth workspace</p>
          <h1>
            A calm home for <em>the next campaign.</em>
          </h1>
          <p className="page-lead">
            Log in to save your business profile, review channel copy and static
            designs, and record what actually happened. Creating an account does
            not start a subscription.
          </p>
          <div className="actions">
            <Link className="button" href="/login">
              <span>Log in</span>
              <span className="btn-arrow" aria-hidden="true">
                ↗
              </span>
            </Link>
            <Link className="button secondary" href="/register">
              Create free account
            </Link>
            <Link className="text-link" href="/sample">
              Try the free sample
            </Link>
          </div>
        </section>
      </div>
    );
  return (
    <div className="page">
      <div className="page-title">
        <div>
          <p className="eyebrow">Growth Operator · Your workspace</p>
          <h1>
            {onboarding ? "Set up your business." : "A clearer next move."}
          </h1>
          <p>{session.user.email}</p>
        </div>
        <button
          className="button secondary small"
          onClick={() => void load()}
          disabled={busy}
        >
          Refresh status
        </button>
      </div>
      <nav className="workspace-nav" aria-label="Workspace navigation">
        <Link href="/workspace">Campaigns</Link>
        <button className="text-button" onClick={() => setEditing(!editing)}>
          {editing ? "Close profile" : "Business profile"}
        </button>
        <Link href="/account#billing">Plan & billing</Link>
      </nav>
      {error && (
        <Notice error>
          {error} Refresh status before repeating a request.
        </Notice>
      )}
      {success && <Notice>{success}</Notice>}
      {workspace ? (
        <>
          <div className="stat-grid">
            <div className="stat">
              <span>Confirmed access</span>
              <strong>
                {workspace.billing.active
                  ? "Paid period active"
                  : "No active paid period"}
              </strong>
              <small className="stat-sub">
                {workspace.billing.active
                  ? "Monthly allowance unlocked"
                  : "Profile & saved reviews stay accessible"}
              </small>
            </div>
            <div className="stat">
              <span>Campaign slots reserved</span>
              <strong className="mono">
                {workspace.quota.campaignsUsed} /{" "}
                {workspace.quota.campaignsLimit}
              </strong>
              <div className="quota-bar" aria-hidden="true">
                <div
                  style={{
                    width: `${Math.min(100, Math.round((workspace.quota.campaignsUsed / Math.max(1, workspace.quota.campaignsLimit)) * 100))}%`,
                  }}
                />
              </div>
            </div>
            <div className="stat">
              <span>Design slots reserved</span>
              <strong className="mono">
                {workspace.quota.designsUsed} / {workspace.quota.designsLimit}
              </strong>
              <div className="quota-bar" aria-hidden="true">
                <div
                  style={{
                    width: `${Math.min(100, Math.round((workspace.quota.designsUsed / Math.max(1, workspace.quota.designsLimit)) * 100))}%`,
                  }}
                />
              </div>
            </div>
          </div>
          {!workspace.billing.active && (
            <Notice>
              You can save your profile and read existing work. New campaigns
              and revisions need confirmed paid access.{" "}
              <Link href="/account#billing">Check plan availability</Link>.
            </Notice>
          )}
          {!workspace.runtime.available && (
            <Notice>
              Campaign generation is currently unavailable. Your profile, saved
              reviews, and eligible approved downloads remain accessible.
            </Notice>
          )}
          {(editing || !workspace.profile) && (
            <section className="card" id="profile" style={{ marginBottom: 24 }}>
              <div className="panel-heading">
                <h2>Business profile</h2>
                {workspace.profile && (
                  <span className="badge">
                    Version {workspace.profile.version}
                  </span>
                )}
              </div>
              <ProfileForm
                key={workspace.profile?.version || 0}
                initial={workspace.profile?.data || emptyProfile}
                photoId={workspace.profile?.photoId}
                busy={busy}
                onSave={async (profile, photoId) => {
                  await command({
                    action: "profile",
                    profile,
                    photoId,
                    version: workspace.profile?.version || 0,
                  });
                  setEditing(false);
                }}
              />
            </section>
          )}
          {workspace.profile && (
            <div className="two-grid">
              <div className="stack">
                <section className="card">
                  <p className="eyebrow">
                    {revision ? "A new version" : "Your campaign brief"}
                  </p>
                  <h2 style={{ fontSize: 28 }}>
                    {revision
                      ? "Revise the current campaign"
                      : "Build the next offer"}
                  </h2>
                  {revision && (
                    <>
                      <Notice>
                        A revision clears approval and the active outcome, uses
                        more design slots, and uses your current profile. Prior
                        confirmed outcomes are retained as history.
                      </Notice>
                      <button
                        className="text-button"
                        onClick={() => setRevision(false)}
                      >
                        Back to a new campaign
                      </button>
                    </>
                  )}
                  <BriefForm
                    key={
                      revision
                        ? `revise-${campaign?.id}-${campaign?.version}`
                        : "create"
                    }
                    initial={revision ? campaign?.brief : undefined}
                    busy={busy}
                    disabled={
                      generationInProgress ||
                      !workspace.billing.active ||
                      !workspace.runtime.available ||
                      workspace.quota.designsUsed >=
                        workspace.quota.designsLimit ||
                      (!revision &&
                        workspace.quota.campaignsUsed >=
                          workspace.quota.campaignsLimit)
                    }
                    label={
                      revision ? "Generate revised version" : "Create campaign"
                    }
                    onSubmit={generate}
                  />
                </section>
                <details className="card">
                  <summary>Usage & generation status</summary>
                  <p>
                    Reserved usage includes failed or interrupted attempts.
                    Revisions use additional design slots. No automatic overage
                    charges.
                  </p>
                  <p className="micro">
                    Attempts this period: {workspace.runtime.attemptsUsed}/
                    {workspace.runtime.attemptsLimit}. Runtime:{" "}
                    {workspace.runtime.available ? "configured" : "unavailable"}
                    . Estimates and reservations below are operator-side
                    budgets—not your subscription charges or provider invoices.
                  </p>
                  <p className="micro">
                    Conservative estimate:{" "}
                    {workspace.runtime.estimateKrw == null
                      ? "Unknown"
                      : `${workspace.runtime.estimateKrw} KRW`}
                    . Reserved: {workspace.runtime.reservedKrw} KRW. Provider
                    invoice amount:{" "}
                    {workspace.runtime.billedKrw == null
                      ? "not available"
                      : `${workspace.runtime.billedKrw} KRW`}
                    .
                  </p>
                </details>
              </div>
              <div>
                <div className="panel-heading">
                  <h2>Review & learn</h2>
                </div>
                {workspace.campaigns.length ? (
                  <>
                    <div className="campaign-tabs" aria-label="Saved campaigns">
                      {workspace.campaigns.map((c, i) => (
                        <button
                          key={c.id}
                          aria-pressed={campaign?.id === c.id}
                          onClick={() => {
                            setSelected(c.id);
                            setRevision(false);
                          }}
                        >
                          Campaign {i + 1}
                          <br />
                          <small>
                            v{c.version} · {c.status}
                          </small>
                        </button>
                      ))}
                    </div>
                    {campaign && (
                      <>
                        <CampaignReview
                          key={`${campaign.id}-${campaign.version}-${campaign.status}`}
                          campaign={campaign}
                          currentProfileVersion={workspace.profile.version}
                          canEditInPaidPeriod={
                            workspace.billing.active &&
                            workspace.billing.periodStart ===
                              campaign.periodStart &&
                            workspace.billing.periodEnd === campaign.periodEnd
                          }
                          busy={busy}
                          command={command}
                        />
                        {campaign.status !== "running" && (
                          <div className="actions">
                            <button
                              className="button secondary"
                              disabled={
                                busy ||
                                generationInProgress ||
                                !workspace.billing.active ||
                                !workspace.runtime.available
                              }
                              onClick={() => {
                                setRevision(true);
                                setSuccess(
                                  "Revision brief opened. Review the inputs before generating.",
                                );
                                window.scrollTo({ top: 0, behavior: "smooth" });
                              }}
                            >
                              Revise campaign brief
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </>
                ) : (
                  <div className="empty">
                    <h2>No campaigns yet.</h2>
                    <p>
                      Save your business context, check paid access, then create
                      a brief. All drafts need your approval before download.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      ) : (
        !error && (
          <Notice>
            No workspace data is available yet. Refresh status to retry.
          </Notice>
        )
      )}
    </div>
  );
}
