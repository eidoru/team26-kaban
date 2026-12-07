import type { Group } from "@prisma/client";
import { canTransition } from "../domain/lifecycle.js";
import { debtBreakdown } from "../domain/debt.js";
import { buildSchedule } from "../domain/schedule.js";
import {
  earliestStartDate,
  frequencyLabel,
  launchBlockers,
  settingChanges,
  setupErrors,
  toSettings,
  type SetupErrors,
  type SetupInput,
} from "../domain/setup.js";
import { STANDARD_TERMS } from "../domain/terms.js";
import { audit } from "../lib/audit.js";
import { AppError, conflict } from "../lib/errors.js";
import { prisma } from "../lib/prisma.js";
import { fromCalendarDate, todayInManila, toCalendarDate } from "../lib/today.js";
import { notifyUsers } from "./notifications.js";
import { aheadView, openPeriodView, visibleSubmissions } from "./submissions.js";
import { visibleDisputes } from "./disputes.js";
import { visibleSwaps } from "./swaps.js";
import { handoversOf, leavingView } from "./withdrawals.js";
import { ratingsView } from "./ratings.js";
import { proofViewUrls } from "../lib/storage.js";
import { assertNoDebts } from "./debts.js";
import { assertState, memberUserIds, resetOrder, settingsOf, slotName, withGroupLock, type Db } from "./common.js";

/** A 400 that carries per-field messages, shown under each form field. */
export class SetupValidationError extends AppError {
  constructor(fields: SetupErrors) {
    super(400, Object.values(fields)[0] ?? "Check the form", "INVALID_SETUP", fields);
  }
}

/** R-SET-01, R-DEC-15: case-insensitive, among the organizer's paluwagans that aren't cancelled. */
async function assertNameAvailable(db: Db, organizerId: string, name: string, exceptGroupId?: string) {
  const clash = await db.group.findFirst({
    where: {
      organizerId,
      state: { not: "CANCELLED" },
      name: { equals: name.trim(), mode: "insensitive" },
      ...(exceptGroupId ? { id: { not: exceptGroupId } } : {}),
    },
    select: { id: true },
  });
  if (clash) throw new SetupValidationError({ name: "You already have a paluwagan with this name." });
}

function settingsData(input: SetupInput) {
  const settings = toSettings(input);
  return {
    settings,
    data: {
      name: settings.name,
      slotCount: settings.slotCount,
      amountMode: settings.amountMode,
      contribution: BigInt(settings.contribution),
      pot: BigInt(settings.pot),
      enteredPot: settings.enteredPot == null ? null : BigInt(settings.enteredPot),
      frequency: settings.frequency,
      intervalDays: settings.intervalDays,
      startDate: fromCalendarDate(settings.startDate),
      interestRate: settings.interestRate,
    },
  };
}

/** §4: the group starts in LOBBY with the organizer in one slot. */
export async function createGroup(userId: string, input: SetupInput) {
  const errors = setupErrors(input, todayInManila());
  if (Object.keys(errors).length > 0) throw new SetupValidationError(errors);
  const { data } = settingsData(input);

  return prisma.$transaction(async (tx) => {
    await assertNoDebts(tx, userId, "create");
    await assertNameAvailable(tx, userId, input.name);
    const group = await tx.group.create({
      // R-DEC-38: the standard terms for now; the group keeps this copy.
      data: {
        ...data,
        terms: STANDARD_TERMS,
        organizerId: userId,
        slots: { create: { userId, isOrganizer: true } },
      },
    });
    await audit(tx, {
      groupId: group.id,
      actorUserId: userId,
      action: "group.created",
      after: { ...toSettings(input) },
    });
    return group;
  });
}

/** R-LOB-09 / R-LOB-10 / R-LOB-11: edit any setting in the lobby; everyone hears what changed. */
export async function editGroup(groupId: string, actorUserId: string, input: SetupInput) {
  return withGroupLock(groupId, async (tx, group) => {
    assertState(group, ["LOBBY"], "Settings are locked once the paluwagan launches.");
    const occupied = await tx.slot.count({ where: { groupId } });
    const errors = setupErrors(input, todayInManila(), occupied);
    if (Object.keys(errors).length > 0) throw new SetupValidationError(errors);
    await assertNameAvailable(tx, actorUserId, input.name, groupId);

    const before = settingsOf(group);
    const { settings: after, data } = settingsData(input);
    const changes = settingChanges(before, after);
    if (changes.length === 0) return { group, changes };

    const updated = await tx.group.update({ where: { id: groupId }, data });
    if (after.slotCount !== before.slotCount) await resetOrder(tx, group, actorUserId, "Slot count changed");

    await audit(tx, {
      groupId,
      actorUserId,
      action: "group.edited",
      before: Object.fromEntries(changes.map((c) => [c.field, c.before])),
      after: Object.fromEntries(changes.map((c) => [c.field, c.after])),
    });
    const others = (await memberUserIds(tx, groupId)).filter((id) => id !== actorUserId);
    await notifyUsers(tx, others, {
      groupId,
      kind: "group.edited",
      title: "Details changed",
      body: changes.map((c) => `${c.label}: ${c.before} → ${c.after}`).join("\n"),
      data: { changes },
    });
    return { group: updated, changes };
  });
}

/** R-LOB-06, R-DEC-03: only from LOBBY. */
export async function cancelGroup(groupId: string, actorUserId: string) {
  return withGroupLock(groupId, async (tx, group) => {
    if (!canTransition(group.state, "CANCELLED")) {
      throw conflict("A paluwagan can only be cancelled before it launches.", "WRONG_STATE");
    }
    const updated = await tx.group.update({
      where: { id: groupId },
      data: { state: "CANCELLED", cancelledAt: new Date() },
    });
    await audit(tx, { groupId, actorUserId, action: "group.cancelled" });
    const others = (await memberUserIds(tx, groupId)).filter((id) => id !== actorUserId);
    await notifyUsers(tx, others, {
      groupId,
      kind: "group.cancelled",
      title: `${group.name} was cancelled`,
      body: "The organizer cancelled this paluwagan before it launched.",
    });
    return updated;
  });
}


function summary(group: Group) {
  const settings = settingsOf(group);
  return {
    id: group.id,
    name: group.name,
    state: group.state,
    slotCount: group.slotCount,
    amountMode: group.amountMode,
    contribution: settings.contribution,
    pot: settings.pot,
    enteredPot: settings.enteredPot,
    potAdjustedFrom: settings.potAdjustedFrom,
    frequency: group.frequency,
    intervalDays: group.intervalDays,
    frequencyLabel: frequencyLabel(group.frequency, group.intervalDays),
    startDate: settings.startDate,
    interestRate: group.interestRate,
    createdAt: group.createdAt.toISOString(),
    launchedAt: group.launchedAt?.toISOString() ?? null,
    activatedAt: group.activatedAt?.toISOString() ?? null,
    completedAt: group.completedAt?.toISOString() ?? null,
    cancelledAt: group.cancelledAt?.toISOString() ?? null,
  };
}

/** The public face of a group, for invite landing pages (R-INV-01). The id links the organizer's profile (R-DEC-43). */
export function publicSummary(group: Group & { organizer: { displayName: string } }, occupied: number) {
  return { ...summary(group), organizerName: group.organizer.displayName, organizerId: group.organizerId, occupied };
}

/**
 * R-DEC-49: the organizer's side of the shared ledger, for every member (R-DEC-06): the rounds the
 * organizer didn't fully pay in and covered themselves (never debt, R-DEC-11), and every refund they
 * owe a member from an approved correction (R-DSP-03). Amounts only: a problem report's reason and
 * proof stay with its slot and the organizer (R-DEC-17).
 */
async function organizerOwesView(groupId: string) {
  const [results, refunds] = await Promise.all([
    prisma.roundSlotResult.findMany({
      where: { round: { groupId }, slot: { isOrganizer: true }, coveredByOrganizer: { gt: 0 } },
      select: { coveredByOrganizer: true, round: { select: { number: true } } },
    }),
    prisma.refund.findMany({
      where: { groupId },
      orderBy: { createdAt: "asc" },
      include: { dispute: { include: { submission: { include: { round: { select: { number: true } } } } } } },
    }),
  ]);
  return {
    shortfalls: results
      .map((r) => ({ round: r.round.number, amount: Number(r.coveredByOrganizer) }))
      .sort((a, b) => a.round - b.round),
    refunds: refunds.map((r) => ({
      id: r.id,
      slotId: r.slotId,
      round: r.dispute.submission.round?.number ?? null,
      previousAmount: Number(r.dispute.previousAmount),
      proposedAmount: Number(r.dispute.proposedAmount),
      amount: Number(r.amount),
      at: r.createdAt.toISOString(),
    })),
  };
}

/**
 * Everything one paluwagan page needs, for this viewer. Links (invite, claim) and placeholder
 * contacts are organizer-only; everything else is visible to every member (R-DEC-06).
 */
export async function groupDetail(groupId: string, viewerUserId: string, appOrigin: string) {
  const group = await prisma.group.findUniqueOrThrow({
    where: { id: groupId },
    include: {
      organizer: { select: { displayName: true } },
      slots: {
        include: {
          user: { select: { displayName: true } },
          claimLinks: { where: { revokedAt: null, claimedAt: null }, orderBy: { createdAt: "desc" }, take: 1 },
        },
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      },
      inviteLinks: { where: { revokedAt: null }, orderBy: { createdAt: "desc" }, take: 1 },
      rounds: { orderBy: { number: "asc" } },
    },
  });
  const viewer = group.slots.find((s) => s.userId === viewerUserId)!;
  const isOrganizer = viewer.isOrganizer;
  const settings = settingsOf(group);
  const today = todayInManila();

  // Every debt change, so each slot's debt can show what each round added (only after launch),
  // fetched alongside the open period and what's been paid ahead (R-DEC-31).
  const [debtEntries, period, ahead] = await Promise.all([
    group.rounds.length > 0
      ? prisma.debtEntry.findMany({
          where: { groupId },
          orderBy: { createdAt: "asc" },
          select: { slotId: true, kind: true, principalDelta: true, interestDelta: true, round: { select: { number: true } } },
        })
      : [],
    openPeriodView(prisma, groupId, settings.contribution),
    group.state === "ACTIVE" ? aheadView(prisma, groupId) : [],
  ]);
  const breakdownOf = (slotId: string) =>
    debtBreakdown(
      debtEntries
        .filter((e) => e.slotId === slotId)
        .map((e) => ({
          kind: e.kind,
          round: e.round?.number ?? null,
          principalDelta: Number(e.principalDelta),
          interestDelta: Number(e.interestDelta),
        })),
    );

  // R-WDR-12: when each slot's current holder took it over from someone, if they did.
  const handovers = new Map((group.rounds.length > 0 ? await handoversOf(prisma, groupId) : []).map((h) => [h.slotId, h]));
  const tookOver = (slotId: string) => {
    const h = handovers.get(slotId);
    return h ? { at: h.until.toISOString(), from: h.name } : null;
  };
  const slots = group.slots.map((slot) => ({
    id: slot.id,
    kind: slot.userId ? ("MEMBER" as const) : ("PLACEHOLDER" as const),
    /** For the member's profile link (R-DEC-43); null for a placeholder. */
    userId: slot.userId,
    name: slotName(slot),
    isOrganizer: slot.isOrganizer,
    isViewer: slot.id === viewer.id,
    position: slot.position,
    claimedAt: slot.claimedAt?.toISOString() ?? null,
    /** The latest hand-over to this slot's holder (R-WDR-09), with who had it before. */
    tookOver: tookOver(slot.id),
    /** What this slot owes the organizer (§8). Everyone sees everyone's (R-DEC-06). */
    debt: { principal: Number(slot.debtPrincipal), interest: Number(slot.debtInterest), ...breakdownOf(slot.id) },
    contact: isOrganizer && !slot.userId ? slot.placeholderContact : null,
    claimLink:
      isOrganizer && !slot.userId && slot.claimLinks[0]
        ? { url: `${appOrigin}/claim/${slot.claimLinks[0].token}`, createdAt: slot.claimLinks[0].createdAt.toISOString() }
        : null,
  }));

  // Before launch the schedule is a preview from the settings; afterwards it's the stored rounds.
  const bySlotPosition = new Map(group.slots.filter((s) => s.position != null).map((s) => [s.position!, s.id]));
  const schedule =
    group.rounds.length > 0
      ? group.rounds.map((r) => ({
          number: r.number,
          periodStart: toCalendarDate(r.periodStart),
          payoutDate: toCalendarDate(r.payoutDate),
          recipientSlotId: r.recipientSlotId,
          status: r.status,
        }))
      : buildSchedule(settings.startDate, settings.frequency, settings.slotCount, settings.intervalDays ?? undefined).map(
          (r) => ({ ...r, recipientSlotId: bySlotPosition.get(r.number) ?? null, status: "UPCOMING" as const }),
        );

  const viewerScope = { userId: viewerUserId, slotId: viewer.id, isOrganizer };
  const started = !(group.state === "LOBBY" || group.state === "LAUNCHED" || group.state === "CANCELLED");
  const submissions = !started
    ? []
    : await visibleSubmissions(prisma, groupId, period?.roundId ?? null, {
          userId: viewerUserId,
          slotId: viewer.id,
          isOrganizer,
        });
  const payouts = await payoutsView(groupId, viewer.id, isOrganizer);
  const disputes = started ? await visibleDisputes(prisma, groupId, viewerScope) : [];
  const organizerOwes = started ? await organizerOwesView(groupId) : { shortfalls: [], refunds: [] };
  const swaps = started ? await visibleSwaps(prisma, groupId, viewerScope) : [];
  const { withdrawals, leaving } =
    group.state === "LOBBY" || group.state === "CANCELLED"
      ? { withdrawals: [], leaving: null }
      : await leavingView(prisma, group, viewer, appOrigin);
  const ratings = await ratingsView(prisma, group, viewer);

  return {
    // Terms stay out of summary(): guests see the public summary but not the terms (R-INV-08).
    group: { ...summary(group), organizerName: group.organizer.displayName, terms: group.terms },
    viewer: { slotId: viewer.id, isOrganizer },
    slots,
    openSlots: group.slotCount - group.slots.length,
    inviteLink:
      isOrganizer && group.state === "LOBBY" && group.inviteLinks[0]
        ? { url: `${appOrigin}/invite/${group.inviteLinks[0].token}`, createdAt: group.inviteLinks[0].createdAt.toISOString() }
        : null,
    schedule,
    /** The open contribution period and each slot's standing in it (R-SUB-07); null outside ACTIVE. */
    period,
    /** R-DEC-31: per slot and upcoming round, what's been paid ahead (only rounds with something in them). */
    ahead,
    submissions,
    /** Disputes the viewer may see (§6.2), oldest first, with any refund they created. */
    disputes,
    /** R-DEC-49: what the organizer owes or didn't pay in, for every member to see. */
    organizerOwes,
    /** Turn swaps the viewer may see (§9): all for the organizer, their own for a member. Newest first. */
    swaps,
    /** §9.1: leaving requests the viewer may see, newest first (all for the organizer, their own for a member). */
    withdrawals,
    /** R-WDR-02/03: whether the viewer can leave now and what's left to do; null for the organizer or outside LAUNCHED/ACTIVE. */
    leaving,
    /** R-DEC-43: the viewer's ratings in this paluwagan; null before completion. */
    ratings,
    payouts,
    launch:
      group.state === "LOBBY"
        ? {
            blockers: launchBlockers({
              slotCount: group.slotCount,
              occupied: group.slots.length,
              ordered: group.slots.every((s) => s.position != null),
              startDate: settings.startDate,
              today,
            }),
            earliestStartDate: earliestStartDate(today),
          }
        : null,
  };
}

/**
 * Every processed payout (§7), newest first, with its breakdown. Handover proof photos follow the
 * R-DEC-17 rule: the recipient and the organizer only.
 */
async function payoutsView(groupId: string, viewerSlotId: string, isOrganizer: boolean) {
  const rounds = await prisma.round.findMany({
    where: { groupId, payout: { isNot: null } },
    include: { payout: true },
    orderBy: { number: "desc" },
  });
  const visibleProofs = rounds
    .filter((r) => r.payout!.proofPath && (isOrganizer || r.recipientSlotId === viewerSlotId))
    .map((r) => r.payout!.proofPath!);
  const urls = await proofViewUrls(visibleProofs).catch(() => new Map<string, string>());
  return rounds.map((r) => {
    const p = r.payout!;
    return {
      round: r.number,
      payoutDate: toCalendarDate(r.payoutDate),
      recipientSlotId: r.recipientSlotId,
      gross: Number(p.gross),
      ownShortfall: Number(p.ownShortfall),
      interestDeducted: Number(p.interestDeducted),
      principalDeducted: Number(p.principalDeducted),
      net: Number(p.net),
      status: p.status,
      handedOverAt: p.handedOverAt?.toISOString() ?? null,
      confirmedAt: p.confirmedAt?.toISOString() ?? null,
      autoConfirmed: p.autoConfirmed,
      proofAttached: !!p.proofPath,
      proofUrl: p.proofPath ? (urls.get(p.proofPath) ?? null) : null,
    };
  });
}
