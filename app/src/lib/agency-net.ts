// Client for the agency network on our server (server/api/agency.mjs and agency-admin.mjs, docs/AJANS_HIYERARSI.md):
// top and sub agencies, streamers, the commission ledger, performance tiers, payouts, transfers and the centre's
// management. Every rule and every amount is decided by the server; the screens only show what it returns.
//
// A build without a server address shows a labelled example dataset (data/agency-net-demo) with actions disabled.
// A live build never does: when its server cannot be reached the panels say so and offer a retry.
import { useCallback, useEffect, useRef, useState } from 'react';

import { publicIdOf } from '@/data/profile';
import { AGENCY_LEDGER_LABEL } from '@/lib/admin-format';
import { ApiError, apiEnabled, apiRequest, discover, ensureSignedIn, followingList, lookup, newRef } from '@/lib/api';
import { showAlert } from '@/lib/alert';
import { trDate, trDateTime } from '@/lib/tr';
import { refusalTitle } from '@/lib/contact-filter';
import { decimalTr } from '@/lib/fast-tr-core';
import { parseInviteInput, pickByPublicId } from '@/lib/invite-target';
import { liveRules } from '@/lib/live/catalog-live';

// --- Types (mirroring the server's responses) ---------------------------------------------------------------
export type AgencyStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'suspended' | 'closed';
export type Viewer = 'owner' | 'staff' | 'parent' | 'center' | 'bd';
export type Named = { id: string; name: string };

export type AgencyCard = {
  id: string;
  code: string;
  name: string;
  level: number;
  status: AgencyStatus;
  parentId: string | null;
  tier: string | null;
  tierName: string | null;
  country: string | null;
  region: string | null;
  createdAt: string;
  approvedAt: string | null;
  /** Aday ajans / aktif ajans as last worked out (an older server sends none). */
  activity?: 'candidate' | 'active';
};
export type MyAgency = AgencyCard & { viewer: Viewer | null; perms: string[] };

export type Upcoming = { effectiveFrom: string; rate: number; tier: string | null; source: string; reason: string | null };
/** Commission rates of an agency now: its own rate, the parent's difference share, the total and the pool cap. */
export type RateView = { rate: number; parentShare: number; total: number; poolCap: number; upcoming: Upcoming | null };
export type Balances = { earned: number; paid: number; in_payout: number; available: number; calculating: number; direct: number; difference: number; transition: number; pending: number; /** Agency assistants' shares (negative). */ assistant?: number };

export type NextTier = { key: string; name: string; subRate: number; needScore: number; needActive: number; needOvertake: boolean; periodsInRow: number };
export type TierChange = 'up' | 'down' | 'same' | 'held' | 'waiting';
export type Perf = {
  runId: number;
  asOf: string;
  score: number;
  rank: number | null;
  parentScore: number | null;
  overtakes: boolean;
  change: TierChange;
  streak: number;
  flags: string[];
  metrics: Record<string, number>;
  normalized: Record<string, number>;
  qualifiedTier: string | null;
  next: NextTier | null;
};
export type Tier = { key: string; name: string; min_score: number; sub_rate: number; min_active: number; overtake: boolean };

export type TransferKind = 'streamer_move' | 'streamer_leave' | 'independence' | 'change_parent' | 'sub_close';
export type TransferStatus = 'pending' | 'completed' | 'rejected' | 'cancelled';
export type Transfer = {
  id: number;
  kind: TransferKind;
  status: TransferStatus;
  streamer: Named | null;
  agency: Named | null;
  from: Named | null;
  to: Named | null;
  needs: string[];
  approvals: Record<string, { by: string; at: string; approve?: boolean; mode?: string }>;
  mode: 'free' | 'paid' | null;
  fee: number;
  feeRule: { base: number; rate: number; threshold: number; fee: number; payer: string; account: string; rule: string } | null;
  transition: { rate: number; endsAt: string; scope: string } | null;
  reason: string | null;
  createdAt: string;
  decidedAt: string | null;
  decisionNote: string | null;
  myParty?: string[];
};

export type Notice = { id: number; kind: string; title: string; body: string; createdAt: string };

export type Overview = {
  agency: AgencyCard;
  /** The agency's BD, by name only (owners, 26 Nov 2026); an older server sends none. */
  bd?: { name: string } | null;
  /** Aday ajans / aktif ajans with its progress (ended 24 Nov 2026: null); raw, read with lib/agency-activity parseAgencyActivity. */
  activity?: unknown;
  /** Haftalık seviye (server/api/agency-levels.mjs); raw, read with lib/agency-level parseAgencyLevel. An older server sends none. */
  level?: unknown;
  owner: Named | null;
  viewer: Viewer;
  perms: string[];
  /** Sub-agencies by name only for me (server subsHidden, 22 Nov 2026); an older server sends none. */
  subsHidden?: boolean;
  counts: { streamers: number; active: number; subs: number; active_subs: number; pending_subs: number; sub_streamers: number; pending_requests: number; /** Leave requests still to answer, counted in pending_requests too; absent from an older server (agency-leave-view waitingLeaves). */ pending_leaves?: number; pending_transfers: number };
  rate: RateView;
  earnings: {
    today: number;
    week: number;
    month: number;
    prev_month: number;
    direct30: number;
    difference30: number;
    transition30: number;
    /** What agency assistants got out of the agency's own commission in 30 days (negative; older servers send none). */
    assistant30?: number;
    balances: Balances;
    usd: { month: number; available: number };
  } | null;
  performance: Perf | null;
  parent: { id: string; name: string; score: number | null } | null;
  request: Transfer | null;
  notices: Notice[];
  tiers: Tier[];
  poolCap: number;
};

export type Streamer = {
  id: string;
  name: string;
  username: string | null;
  /** The 8-digit ID (none from an older server). */
  no?: string | null;
  /** A deleted account (none from an older server): in the earnings lists, never offered for the team. */
  deleted?: boolean;
  avatarUrl: string | null;
  agencyId: string;
  joinedAt: string;
  method: string;
  contract: string | null;
  verified: boolean;
  diamonds30: number;
  usd30: number;
  /** Diamonds this week and this month (Turkey's calendar, since joining this agency). */
  week: number;
  month: number;
  onlineHours30: number;
  active: boolean;
  agencyName: string;
  /** Her gender check is missing (unchecked: lib/earn-verify); null or none: nothing to do. */
  verify?: unknown;
};

export type Periods = { day: number; week: number; month: number };

export type SubAgency = AgencyCard & {
  owner: string | null;
  pendingWith: string | null;
  streamers: number;
  active: number;
  volume30: number;
  earned30: number | null;
  mine30: number;
  /** Today, this week and this month: the gifts its streamers received, and the commission that passed to me. */
  gifts: Periods;
  mine: Periods;
  rate: number | null;
  parentShare: number | null;
  upcoming: Upcoming | null;
  payoutStatus: string | null;
  score: number | null;
  overallRank: number | null;
  overtakes: boolean;
  next: NextTier | null;
  rank: number | null;
};

export type LedgerKind = 'direct' | 'difference' | 'transition' | 'transfer_fee' | 'leave_fee' | 'adjustment' | 'reversal' | 'bd' | 'assistant' | 'level';
export type LedgerRow = {
  id: number;
  kind: LedgerKind;
  amount: number;
  rate: number;
  period: string;
  status: string;
  statusLabel: string;
  createdAt: string;
  note: string | null;
  txn: string | null;
  streamer: Named | null;
  sourceAgency: Named | null;
  base: number | null;
  incomeType: string | null;
  totalRate: number | null;
  subRate: number | null;
  parentRate: number | null;
  subAmount: number | null;
  parentAmount: number | null;
  transitionAmount: number | null;
  poolCap: number | null;
  ruleVersion: string | null;
  occurredAt: string | null;
  calculatedAt: string | null;
};
export type LedgerTotals = { direct: number; difference: number; transition: number; fees: number; adjustments: number; assistant?: number };

export type PerfHistory = { runId: number; asOf: string; score: number; rank: number | null; tier: string | null; tierName: string | null; change: TierChange; overtakes: boolean; volume: number; orgVolume: number; active: number };
export type TierHistory = { from: string | null; fromName: string | null; to: string; toName: string | null; fromRate: number | null; toRate: number; effectiveFrom: string; source: string; reason: string | null; at: string };
export type RateHistory = { rate: number; parentFloor: number | null; tier: string | null; source: string; effectiveFrom: string; reason: string | null };
export type SubScore = { id: string; name: string; score: number; overallRank: number | null; rank: number; overtakes: boolean; tier: string | null; tierName: string | null; change: TierChange; active: number; volume: number };
export type Performance = {
  latest: Perf | null;
  history: PerfHistory[];
  tierHistory: TierHistory[];
  rateHistory: RateHistory[];
  subagencies: SubScore[];
  weights: Record<string, number>;
  tiers: Tier[];
};

export type Report = {
  volume: { bucket: string; direct: number; org: number }[];
  joins: { bucket: string; count: number }[];
  earnings: { bucket: string; direct: number; difference: number; transition: number; total: number }[];
};

/** Someone "Yayıncı davet et" can invite; `agency`: 'this' or 'other' when they already belong to one. */
export type Invitee = { id: string; name: string; username: string | null; avatarUrl: string | null; agency: 'this' | 'other' | null };
export type JoinRequest = { id: number; kind: 'invite' | 'join'; method: string; status: string; user: { id: string; name: string; username: string | null }; note: string | null; createdAt: string; decidedAt: string | null };
export type StaffRole = { id: number; name: string; permissions: string[] };
export type StaffMember = { user: Named; roleId: number | null; role: string | null; extra: string[]; denied: string[]; perms: string[]; since: string };
/**
 * Where an agency payout is sent (server agency.mjs payouts/request, 21 Dec 2026): as a withdrawal's, kept in plain
 * Latin letters and an IBAN without spaces. Shown only to the owner and whoever typed it; absent from an older server.
 */
export type PayTo = { method: 'iban' | 'other'; holder: string; account: string };
export type Payout = {
  id: number;
  payTo?: PayTo | null;
  amount: number;
  usd: number;
  currency: string;
  status: string;
  statusLabel: string;
  requestedAt: string;
  approvedAt: string | null;
  paidAt: string | null;
  paymentRef: string | null;
  note: string | null;
  history?: { from: string | null; to: string; note: string | null; at: string }[];
  /** Sent to a Coins Bank (payouts/bank, Dec 2026); absent from an older server. */
  bank?: { id: string; name: string | null } | null;
  /** What the Coins Bank pays the agency, TL (a Coins Bank payout only). */
  valueTl?: number | null;
};
/** `bankSale`: whether I may send to a Coins Bank (Dec 2026); unchecked, read with lib/agency-bank-sale bankSaleOf. */
export type Payouts = { balances: Balances; policy: { min_diamonds: number; currencies: string[]; two_person: boolean }; payouts: Payout[]; bankSale?: unknown; selfTransfer?: unknown; lastPayTo?: PayTo | null };

export type Me = {
  /** `commission`: the agency's rate this week (Dec 2026, only with ?commission=1; absent from an older server: read with host-center agencyCommissionOf). */
  membership: { agency: { id: string; name: string; code: string; level: number; parentName: string | null }; joinedAt: string; method: string; commission?: unknown } | null;
  requests: { id: number; kind: 'invite' | 'join'; method: string; agency: { id: string; name: string; code: string }; note: string | null; createdAt: string }[];
  transfer: Transfer | null;
  agencies: MyAgency[];
  platform: string[];
  /** The streamer rules for this account (server agency-ops.mjs streamerState); older servers send none. */
  streamer?: { eligible: boolean; gender: string | null; held: boolean; pickUntil: string | null; pickDays: number; canLeave: boolean; womenOnly: boolean; /** Another account on this phone is its streamer (owners, 26 Nov 2026). */ deviceTaken?: boolean; /** Yayıncı transferi açık mı (owners, 10 Dec 2026; none from an older server = open). */ transferEnabled?: boolean; /** Ajanstan ayrılma talebi açık mı (none from an older server = no such flow). */ leaveEnabled?: boolean; /** Days the agency has to answer a leave request (leave_policy.decision_days). */ leaveDecisionDays?: number };
  /** My agency assistant card (server agency-assistants.mjs); null when I never was one, absent on older servers. */
  assistant?: MyAssistant | null;
  /** My closed agencies with money left to pay (server agency.mjs closedOwned); absent on older servers. Read with
   *  lib/agency-payout-pick parseClosedAgencies. */
  closedAgencies?: unknown;
};

// --- Ajanstan ayrılma (server/api/agency-leave.mjs, owners 10 Dec 2026) -------------------------------------------
export type LeaveStatus = 'pending' | 'awaiting_payment' | 'completed' | 'withdrawn' | 'cancelled';
export type Leave = {
  id: string;
  status: LeaveStatus;
  /** How a completed one ended: free, paid, timeout or admin_free. */
  outcome: string | null;
  /** Whole diamonds once the agency named a fee. */
  fee: number | null;
  note: string | null;
  createdAt: string;
  decidedAt: string | null;
  paidAt: string | null;
  agency: { name: string; code: string };
};
export type LeaveState = { leave: Leave | null; /** Usable (unlocked) diamonds. */ withdrawable: number; /** When a new request is allowed; null = now. */ nextAt: string | null };
/** An open request of my agency's streamers; the streamer by name and 12-digit ID only. */
export type AgencyLeave = Leave & { streamer: { name: string; publicNo: string | null } };

// --- Agency assistants (server/api/agency-assistants.mjs, docs/AJANS_ASISTANI.md) -------------------------------
/** One assistant as the owner sees them (and the assistant on their own card). Shares are whole percents of the
 *  agency's own commission from the streamers the assistant brought; amounts are diamonds. */
export type Assistant = {
  id: number;
  agency: Named;
  user: { id: string; name: string; avatarUrl: string | null };
  code: string;
  assignedAt: string;
  endedAt: string | null;
  active: boolean;
  /** Offered, not yet accepted by the person (owners, 26 Nov 2026); none from an older server. */
  pending?: boolean;
  /** Still counts: one of the agency's own (a streamer of it or on its team) or named from outside it; someone who left gets no share. */
  member: boolean;
  /** Streamer of the agency, on its team, or from outside it (15 Dec 2026); none from an older server. */
  relation?: AssistantRelation;
  /** Named from outside the agency (by ID); none from an older server. */
  outside?: boolean;
  share: { pct: number; since: string };
  /** A change waiting for next Monday 00:00 (Türkiye). */
  upcoming: { pct: number; from: string } | null;
  /** The share may be changed this week (once a calendar week). */
  canChange: boolean;
  nextChangeFrom: string;
  invited: { total: number; now: number };
  week: { streamerIncome: number; share: number };
  month: { share: number };
  total: { share: number; wallet: number };
  /** An open request to end it (owners, 25 Nov 2026); none from an older server. */
  removal?: AssistantRemoval | null;
};
/** Asistanlıktan çıkarma isteği: the owner asks, the assistant answers, a dispute goes to management. */
export type AssistantRemoval = {
  id: number;
  assistantId: number;
  agency: Named;
  assistant: { name: string; no: string | null };
  owner: { name: string; no: string | null };
  status: 'pending' | 'accepted' | 'rejected' | 'disputed' | 'removed' | 'kept' | 'closed';
  disputedBy: 'owner' | 'assistant' | null;
  disputeNote: string | null;
  askedAt: string;
};
export type AssistantList = { max: number; open: number; canAdd: boolean; weekStart: string; nextWeek: string; assistants: Assistant[] };
/** Who an assistant is to the agency: its streamer, on its team, or from outside it (owners, 15 Dec 2026). */
export type AssistantRelation = 'streamer' | 'staff' | 'outside';
export type AssistantCandidate = {
  id: string;
  name: string;
  avatarUrl: string | null;
  role: AssistantRelation;
  /** 8-digit ID (none from an older server). */
  no?: string | null;
  /** Why this account can't be named (by-ID search only); null when it can. */
  why?: string | null;
};
export type AssistantRow = { id: number; amount: number; wallet: number; pct: number; basis: number; reversal: boolean; streamer: string | null; at: string };
/** Asistan merkezi's list (owners, 26 Nov 2026): the streamers I brought; none from an older server. */
export type BroughtStreamer = { name: string; no: string | null; joinedAt: string; endedAt: string | null; week: number; total: number };
export type MyAssistant = Assistant & { rows: AssistantRow[]; streamers?: BroughtStreamer[] };

// --- Centre (platform) types ----------------------------------------------------------------------------------
export type TreeNode = {
  id: string;
  parentId: string | null;
  name: string;
  code: string;
  level: number;
  status: AgencyStatus;
  owner: string | null;
  tier: string | null;
  tierName: string | null;
  /** Aday ajans / aktif ajans (an older server sends none). */
  activity?: 'candidate' | 'active';
  streamers: number;
  volume30: number;
  orgVolume30: number;
  earned30: number;
  rate: number | null;
  parentShare: number | null;
  upcoming: Upcoming | null;
  score: number | null;
  rank: number | null;
  overtakes: boolean;
  flags: string[];
  bd: string | null;
};
export type AdminOverview = {
  tops: number;
  subs: number;
  suspended: number;
  pending: number;
  streamers: number;
  base30: number;
  commission30: number;
  bd30: number;
  payouts_open: number;
  payouts_open_count: number;
  transfers_waiting: number;
  appeals_open: number;
  calc_pending: number;
  usd: { base30: number; commission30: number };
  poolCap: number;
};
export type AdminAgency = {
  id: string;
  code: string;
  name: string;
  level: number;
  status: AgencyStatus;
  pendingWith: string | null;
  parent: Named | null;
  owner: Named | null;
  country: string | null;
  region: string | null;
  contact: { name: string | null; phone: string | null; email: string | null } | null;
  expectedStreamers: number | null;
  description: string | null;
  tier: string | null;
  tierName: string | null;
  createdAt: string;
};
export type SettingRecord = { id: number; key: string; value: unknown; reason: string; created_at: string; set_by: string | null };
export type AdminSettings = { values: Record<string, unknown>; defaults: Record<string, unknown>; criteria: string[]; incomeTypes: string[]; history: SettingRecord[] };
export type PerfRun = { id: number; asOf: string; windowFrom: string; effectiveFrom: string; dryRun: boolean; cadenceKey: string; runBy: string | null; note: string | null };
export type AdminScore = {
  agencyId: string;
  name: string;
  level: number;
  parent: Named | null;
  score: number;
  rank: number | null;
  parentScore: number | null;
  overtakes: boolean;
  qualified: string | null;
  current: string | null;
  assigned: string | null;
  assignedName: string | null;
  change: TierChange;
  streak: number;
  flags: string[];
  metrics: Record<string, number>;
  normalized: Record<string, number>;
};
/** `holderMatchesId`: the holder against the owner's verified ID (null: no ID or no details); `idName`: the ID's name when it doesn't match. */
export type AdminPayout = Payout & { agency: { id: string; name: string; code: string; status: AgencyStatus }; requestedBy: string | null; approvedBy: string | null; holderMatchesId?: boolean | null; idName?: string | null };
export type AuditRow = { id: number; actor: Named | null; action: string; targetType: string; targetId: string; before: unknown; after: unknown; result: string; reason: string | null; at: string };
export type Simulation = { base: number; poolCap: number; totalRate: number; pool: number; shares: { agency: string; kind: string; rate: number; amount: number }[]; platformKeeps: number; usd: { base: number; pool: number } };

// --- Client ---------------------------------------------------------------------------------------------------
const qs = (p: Record<string, string | number | undefined | null>) => {
  const e = Object.entries(p).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return e.length ? `?${e.map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&')}` : '';
};
const get = <T>(path: string, p: Record<string, string | number | undefined | null> = {}) => apiRequest<T>('GET', `${path}${qs(p)}`);
const post = <T = { ok: boolean }>(path: string, body: object) => apiRequest<T>('POST', path, body);

export const agencyNet = {
  // Streamer side
  /** `commission`: also my agency's rate this week (Yayıncı Merkezi only: the server sums the agency's week for it). */
  me: (o?: { commission?: boolean }) => get<Me>(o?.commission ? '/api/agency/me?commission=1' : '/api/agency/me'),
  /** An agency's code or an agency assistant's own code: `via` names the assistant; join with `joinCode`. */
  lookup: (code: string) =>
    get<{ agency: { id: string; name: string; code: string; level: number; parentName: string | null }; assistant?: { name: string } | null }>('/api/agency/lookup', { code }).then((r) => ({
      ...r.agency,
      via: r.assistant?.name ?? null,
      joinCode: code,
    })),
  join: (code: string, method: 'code' | 'link' | 'application', note?: string) => post<{ request?: { id: number; status: string }; membership?: { agency: { id: string; name: string; code: string } }; sameDevice?: boolean; verify?: unknown }>('/api/agency/join', { code, method, note }),
  respond: (requestId: number, accept: boolean) => post('/api/agency/requests/respond', { requestId, accept }),
  cancelRequest: (requestId: number) => post('/api/agency/requests/cancel', { requestId }),
  transfer: (toCode: string | null, reason: string) => post<{ transfer: Transfer }>('/api/agency/transfer', { ...(toCode ? { toCode } : {}), reason, ref: newRef() }),
  // Ajanstan ayrılma: the streamer's side
  leave: (note?: string | null) => post<{ leave: Leave }>('/api/agency/leave', { ...(note ? { note } : {}), ref: newRef() }),
  leaveState: () => get<LeaveState>('/api/agency/leave'),
  withdrawLeave: (id: string) => post<{ leave: Leave }>('/api/agency/leave/withdraw', { id }),
  payLeave: (id: string) => post<{ leave: Leave }>('/api/agency/leave/pay', { id, ref: newRef() }),
  // ... and the agency's (leaves.manage)
  agencyLeaves: (agencyId: string) => get<{ leaves: AgencyLeave[] }>('/api/agency/leaves', { id: agencyId }).then((r) => r.leaves),
  decideLeave: (agencyId: string, leaveId: string, mode: 'free' | 'paid', fee?: number) => post<{ leave: Leave }>('/api/agency/leaves/decide', { id: agencyId, leaveId, mode, ...(mode === 'paid' ? { fee } : {}) }),
  apply: (b: { name: string; parentCode?: string; country?: string; region?: string; contactName?: string; contactPhone?: string; expectedStreamers?: number; description?: string }) => post<{ agency: AgencyCard }>('/api/agency/apply', b),

  // Agency panel
  overview: (id: string) => get<Overview>('/api/agency/overview', { id }),
  streamers: (id: string, scope: 'direct' | 'sub' = 'direct') => get<{ streamers: Streamer[] }>('/api/agency/streamers', { id, scope }).then((r) => r.streamers),
  subagencies: (id: string) => get<{ subagencies: SubAgency[]; nearPromotion: string[]; hidden?: boolean }>('/api/agency/subagencies', { id }),
  commissions: (id: string, f: { from?: string; to?: string; kind?: string; sub?: string; streamer?: string } = {}) => get<{ rows: LedgerRow[]; totals: LedgerTotals }>('/api/agency/commissions', { id, ...f }),
  commissionsCsv: (id: string, f: { from?: string; to?: string } = {}) => get<{ csv: string; rows: number }>('/api/agency/commissions', { id, ...f, format: 'csv' }),
  performance: (id: string) => get<Performance>('/api/agency/performance', { id }),
  report: (id: string, group: 'day' | 'week' | 'month' = 'week') => get<Report>('/api/agency/report', { id, group }),
  requests: (id: string) => get<{ requests: JoinRequest[] }>('/api/agency/requests', { id }).then((r) => r.requests),
  /** The server finds the streamer by account id (`user`) or by username. */
  invite: (id: string, to: { user: string } | { username: string }, note?: string) => post('/api/agency/invite', { id, ...to, note }),
  /** Whom to invite: people found by name or username (at most 20; 2 letters at least). */
  inviteSearch: (id: string, q: string) => get<{ users: Invitee[] }>('/api/agency/invite/search', { id, q }).then((r) => r.users),
  decideRequest: (id: string, requestId: number, approve: boolean, note?: string) => post('/api/agency/requests/decide', { id, requestId, approve, note }),
  staff: (id: string) => get<{ staff: StaffMember[]; roles: StaffRole[]; catalog: Record<string, string> }>('/api/agency/staff', { id }),
  setStaff: (id: string, user: string, roleId: number | null) => post('/api/agency/staff/set', { id, user, roleId }),
  removeStaff: (id: string, user: string) => post('/api/agency/staff/remove', { id, user }),
  payouts: (id: string) => get<Payouts>('/api/agency/payouts', { id }),
  /** `payTo`: where to send it (an older server ignores it); without it the centre sees "Ödeme bilgisi yok". */
  requestPayout: (id: string, currency: string, payTo?: PayTo) =>
    post('/api/agency/payouts/request', { id, currency, ...(payTo && { method: payTo.method, details: { holder: payTo.holder, account: payTo.account } }), ref: newRef() }),
  cancelPayout: (id: string, payoutId: number) => post('/api/agency/payouts/cancel', { id, payoutId }),
  /** The owner moves the agency's payable diamonds into their own diamonds at once (server agency.mjs payouts/self). */
  toMyAccount: (id: string) => post<{ payout: { id: number; amount: number; status: string }; replay: boolean }>('/api/agency/payouts/self', { id, ref: newRef() }),
  /** The owner sends the agency's payable diamonds to a Coins Bank at once (server agency.mjs payouts/bank). */
  sendToBank: (id: string, bank: string, ref: string) =>
    post<{ payout: { id: number; amount: number; valueTl: number | null; bank: { id: string; name: string | null } | null }; replay: boolean }>('/api/agency/payouts/bank', { id, bank, ref }),
  transfers: (id: string) => get<{ transfers: Transfer[] }>('/api/agency/transfers', { id }).then((r) => r.transfers),
  approveTransfer: (id: string, transferId: number, approve: boolean, mode?: 'free' | 'paid', note?: string) => post('/api/agency/transfers/approve', { id, transferId, approve, mode, note }),
  appeal: (id: string, subject: 'tier' | 'commission' | 'transfer' | 'other', body: string) => post('/api/agency/appeal', { id, subject, body }),
  notices: (id: string) => get<{ notices: Notice[] }>('/api/agency/notices', { id }).then((r) => r.notices),

  // Agency assistants (the owner)
  assistants: (id: string) => get<AssistantList>('/api/agency/assistants', { id }),
  assistantCandidates: (id: string, q = '') => get<{ users: AssistantCandidate[] }>('/api/agency/assistants/candidates', { id, q }).then((r) => (Array.isArray(r?.users) ? r.users : [])),
  /** One account by its ID, from outside the agency too. `q` too: an older server searches names with it and finds nobody. */
  assistantByNo: (id: string, no: string) => get<{ users: AssistantCandidate[] }>('/api/agency/assistants/candidates', { id, no, q: no }).then((r) => (Array.isArray(r?.users) ? r.users : [])),
  addAssistant: (id: string, user: string, pct: number) => post<{ assistant: Assistant }>('/api/agency/assistants/add', { id, user, pct }),
  setAssistantShare: (id: string, assistantId: number, pct: number) => post<{ assistant: Assistant; replay: boolean }>('/api/agency/assistants/share', { id, assistantId, pct }),
  /** The owner asks the assistant (`ask`: this app shows the request; an older one is told by a 409). */
  removeAssistant: (id: string, assistantId: number) => post<{ removed: boolean; request: AssistantRemoval | null }>('/api/agency/assistants/remove', { id, assistantId, ask: true }),
  /** The person named answers the assistant offer (accept: it starts with the agreed share). */
  answerOffer: (assistantId: number, answer: 'accept' | 'reject') => post<{ assistant: Assistant }>('/api/agency/assistants/offer/answer', { assistantId, answer }),
  answerRemoval: (requestId: number, answer: 'accept' | 'reject' | 'dispute', note?: string) => post<{ request: AssistantRemoval }>('/api/agency/assistants/removal/answer', { requestId, answer, ...(note && { note }) }),
  disputeRemoval: (requestId: number, note: string) => post<{ request: AssistantRemoval }>('/api/agency/assistants/removal/dispute', { requestId, note }),
};

export const centerNet = {
  tree: () => get<{ nodes: TreeNode[]; poolCap: number; topRate: number }>('/api/admin/agency/tree'),
  overview: () => get<AdminOverview>('/api/admin/agency/overview'),
  list: (f: { status?: string; pendingWith?: string; q?: string } = {}) => get<{ agencies: AdminAgency[] }>('/api/admin/agency/list', f).then((r) => r.agencies),
  decide: (id: string, approve: boolean, note: string) => post('/api/admin/agency/decide', { id, approve, note }),
  /** A new agency, approved at once (agencies.manage): a top agency, or a sub agency under `parentId`. */
  create: (b: { name: string; owner?: string; parentId?: string }) =>
    post<{ agency: { id: string; code: string; name: string; level: number; status: AgencyStatus } }>('/api/admin/agency/create', b),
  /** Links a streamer to an agency (or, without one, ends their membership) with a written reason. */
  assign: (b: { streamer: string; agencyId?: string; reason: string }) => post<{ agencyId: string | null }>('/api/admin/agency/assign', b),
  setStatus: (id: string, status: 'suspended' | 'approved' | 'closed', reason: string) => post('/api/admin/agency/status', { id, status, reason }),
  setRate: (id: string, rate: number, reason: string, effectiveFrom?: string) => post('/api/admin/agency/rate', { id, rate, reason, effectiveFrom }),
  setTier: (id: string, tier: string, reason: string, effectiveFrom?: string) => post('/api/admin/agency/tier', { id, tier, reason, effectiveFrom }),
  settings: () => get<AdminSettings>('/api/admin/agency/settings'),
  saveSetting: (key: string, value: unknown, reason: string) => post('/api/admin/agency/settings', { key, value, reason }),
  runPerformance: (dryRun: boolean, note: string) => post<{ rows: unknown[]; effectiveFrom: string }>('/api/admin/agency/performance/run', { dryRun, note }),
  performance: (runId?: number) => get<{ runs: PerfRun[]; runId: number | null; scores: AdminScore[] }>('/api/admin/agency/performance', { runId }),
  payouts: (status?: string) => get<{ payouts: AdminPayout[] }>('/api/admin/agency/payouts', { status }).then((r) => r.payouts),
  decidePayout: (payoutId: number, action: 'approve' | 'pay' | 'reject' | 'cancel', note: string, paymentRef?: string) => post('/api/admin/agency/payouts/decide', { payoutId, action, note, paymentRef }),
  transfers: (status?: string) => get<{ transfers: Transfer[] }>('/api/admin/agency/transfers', { status }).then((r) => r.transfers),
  decideTransfer: (transferId: number, approve: boolean, note: string) => post('/api/admin/agency/transfers/decide', { transferId, approve, note }),
  audit: (f: { type?: string; target?: string } = {}) => get<{ rows: AuditRow[] }>('/api/admin/agency/audit', f).then((r) => r.rows),
  simulate: (b: { base: number; agencyId?: string; subRate?: number; tier?: string }) => post<Simulation>('/api/admin/agency/simulate', b),
};

// --- Loading with the example-data fallback --------------------------------------------------------------------
/** The server cannot answer at all (vs. a real refusal such as 403, which is shown as it is). */
export function unavailable(e: unknown) {
  if (e instanceof TypeError) return true; // fetch: offline, DNS, CORS
  if (!(e instanceof ApiError)) return false;
  if (e.status === 0 || e.status === 502 || e.status === 503 || e.status === 504) return true;
  // An older server without the agency routes answers its generic 404.
  return e.status === 404 && e.message === 'Bulunamadı';
}
export const errorText = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : 'Beklenmeyen hata');

/** `forbidden`: the server refused with 403 (no right to this screen), so the screen shows one "no access" state. */
export type Loaded<T> = { data: T | null; demo: boolean; error: string | null; forbidden: boolean; loading: boolean; reload: () => void };
const NO_SERVER = 'Sunucuya ulaşılamadı. Bağlantını kontrol edip tekrar dene.';

/**
 * Loads `load()` from the server as the signed-in user. Without a server address `demo()` is shown with demo = true
 * (the screen labels it and disables actions); in a live build an unreachable server is an error with a retry, never
 * example data. `deps` reloads when they change.
 */
export function useNet<T>(name: string, load: () => Promise<T>, demo: () => T, deps: unknown[] = []): Loaded<T> {
  const [tick, setTick] = useState(0);
  const key = JSON.stringify([name, tick, ...deps]);
  const [res, setRes] = useState<{ key: string; data: T | null; demo: boolean; error: string | null; forbidden: boolean } | null>(null);
  const fns = useRef({ load, demo });
  useEffect(() => {
    fns.current = { load, demo };
  });
  useEffect(() => {
    let live = true;
    (async () => {
      const { load: l, demo: d } = fns.current;
      if (!apiEnabled()) return { data: d(), demo: true, error: null, forbidden: false };
      try {
        await ensureSignedIn(name);
        return { data: await l(), demo: false, error: null, forbidden: false };
      } catch (e) {
        if (unavailable(e)) return { data: null, demo: false, error: NO_SERVER, forbidden: false };
        return { data: null, demo: false, error: errorText(e), forbidden: e instanceof ApiError && e.status === 403 };
      }
    })().then((r) => live && setRes({ key, ...r }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const loading = !res || res.key !== key;
  // While reloading, the previous data stays on screen (no flash); a previous error does not.
  return { data: res?.data ?? null, demo: res?.demo ?? false, error: loading ? null : (res?.error ?? null), forbidden: !loading && !!res?.forbidden, loading, reload };
}

/**
 * "Yayıncı davet et": `raw` is what the owner typed: the profile ID the app shows ("ID:…"), an account id or a
 * username. The invite takes account ids and usernames, so a profile ID is first looked up on the server
 * (GET /api/lookup); an older server can't, and then it is looked up among the people this phone can list (followed
 * accounts and Keşfet) and, when no one matches, tried as a username. "Kullanıcı bulunamadı" comes back only after
 * every way found no one.
 */
export async function inviteStreamer(agencyId: string, raw: string, note?: string) {
  const t = parseInviteInput(raw);
  if (!t) throw new ApiError(400, 'Profil ID’sini ya da kullanıcı adını yaz.');
  if (t.kind === 'user') return agencyNet.invite(agencyId, { user: t.id }, note);
  if (t.kind === 'public') {
    const who = await personByNumber(t.publicId);
    if (who) return agencyNet.invite(agencyId, { user: who.id }, note);
    const [following, nearby] = await Promise.all([followingList().catch(() => []), discover().catch(() => [])]);
    const hits = pickByPublicId(t.publicId, [...following, ...nearby], (u) => publicIdOf(u));
    if (hits.length === 1) return agencyNet.invite(agencyId, { user: hits[0].id }, note);
  }
  try {
    return await agencyNet.invite(agencyId, { username: t.username }, note);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404 && t.kind === 'public')
      throw new ApiError(404, 'Kullanıcı bulunamadı. Bu profil ID’si takip ettiklerin ve Keşfet’tekiler arasında yok; yayıncıyı takip edip tekrar dene ya da kullanıcı adını yaz.');
    throw e;
  }
}

/** Someone by their own number (GET /api/lookup); null when nobody has it, or the server is older and can't tell. */
async function personByNumber(no: string): Promise<{ id: string; name: string; avatarUrl: string | null } | null> {
  try {
    return (await lookup(no))?.user ?? null;
  } catch {
    return null;
  }
}

/**
 * Live "Yayıncı davet et" search over what the owner typed. A name (as the app shows it) or a username is looked up
 * on the server, and so is a profile ID number (everyone's own, server/api/public-no.mjs). An older server can't look
 * a number up: then it is matched among the people this phone can list (followed accounts and Keşfet), else searched
 * as text.
 */
export async function findInvitees(agencyId: string, raw: string): Promise<Invitee[]> {
  const t = parseInviteInput(raw);
  if (!t || t.kind === 'user') return [];
  if (t.kind === 'public') {
    const who = await personByNumber(t.publicId);
    if (who) return [{ id: who.id, name: who.name, username: null, avatarUrl: who.avatarUrl ?? null, agency: null }];
    const [following, nearby] = await Promise.all([followingList().catch(() => []), discover().catch(() => [])]);
    const hits = pickByPublicId(t.publicId, [...following, ...nearby], (u) => publicIdOf(u));
    if (hits.length) return hits.map((u) => ({ id: u.id, name: u.name, username: null, avatarUrl: u.avatarUrl ?? null, agency: null }));
  }
  return agencyNet.inviteSearch(agencyId, t.username);
}

/**
 * Runs a server action with feedback: the server's message on refusal, `done` on success, then `after`.
 * In example mode nothing is sent.
 */
export async function runAction(demo: boolean, fn: () => Promise<unknown>, done?: string, after?: () => void) {
  if (demo) {
    showAlert('Örnek veri', 'Sunucuya bağlanılamadığı için bu ekran örnek veri gösteriyor; işlem yapılamaz.');
    return false;
  }
  try {
    await fn();
    if (done) showAlert('Tamam', done);
    after?.();
    return true;
  } catch (e) {
    // A contact refusal (code contact_blocked) reads as the friendly note, under its own title.
    showAlert(unavailable(e) ? 'Sunucuya ulaşılamadı' : refusalTitle(e, 'İşlem yapılmadı'), unavailable(e) ? 'Bağlantını kontrol edip tekrar dene.' : errorText(e));
    return false;
  }
}

// --- Labels and formatting ------------------------------------------------------------------------------------
/** Turkish decimals in plain code (lib/fast-tr-core): the system's own costs about 1 ms a number on the phones, and the
 *  streamer list writes three a row on every tap. The same text; what it can't write goes to the system. */
const dec = (v: number, max: number, min = 0) => decimalTr(v, max, min) ?? v.toLocaleString('tr-TR', { minimumFractionDigits: min, maximumFractionDigits: max });
export const fmtD = (v: number | null | undefined) => (v === null || v === undefined ? '—' : dec(Number(v), Math.abs(Number(v)) < 100 ? 2 : 0));
export const fmtUsd = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `$${dec(Number(v), 2, 2)}`);
/** USD at the server's diamond value (Canlı ayarlar › diamonds_per_usd; owners, 24 Nov 2026: 1.000), the value it
 *  records a payout at (agency-lib usdOf); the app's own in the demo and before the catalog is known. */
export const usdOf = (diamonds: number, perUsd = liveRules().diamondsPerUsd) => diamonds / perUsd;
export const fmtPct = (r: number | null | undefined) => (r === null || r === undefined ? '—' : `%${dec(r * 100, 2)}`);
/** Dates in Türkiye's time (lib/tr): "pazartesi 00:00'dan geçerli" is Monday on a phone abroad too. */
export const fmtDate = (iso: string | null | undefined) => (iso && Number.isFinite(Date.parse(iso)) ? trDate(Date.parse(iso)) : '—');
export const fmtDateTime = (iso: string | null | undefined) => (iso && Number.isFinite(Date.parse(iso)) ? trDateTime(Date.parse(iso)) : '—');
export const fmtScore = (v: number | null | undefined) => (v === null || v === undefined ? '—' : dec(v, 1));

export const STATUS_TEXT: Record<AgencyStatus, string> = { draft: 'Taslak', pending: 'Onay bekliyor', approved: 'Aktif', rejected: 'Reddedildi', suspended: 'Askıda', closed: 'Kapatıldı' };
export const VIEWER_TEXT: Record<Viewer, string> = { owner: 'Sahip', staff: 'Ekip', parent: 'Referans veren ajans görünümü', center: 'Merkez görünümü', bd: 'BD görünümü' };
export const LEVEL_TEXT = (level: number) => (level <= 1 ? 'Ajans' : 'Referans ajans');
/** Commission ledger kinds as the server writes them (agency_ledger.kind); the words live in lib/admin-format. */
export const KIND_TEXT: Record<string, string> = AGENCY_LEDGER_LABEL;
export const TRANSFER_TEXT: Record<TransferKind, string> = { streamer_move: 'Yayıncı transferi', streamer_leave: 'Ajanstan ayrılma', independence: 'Bağımsızlık', change_parent: 'Referans ajans değişikliği', sub_close: 'Referans ajansı kapatma' };
export const TRANSFER_STATUS: Record<TransferStatus, string> = { pending: 'Onay bekliyor', completed: 'Tamamlandı', rejected: 'Reddedildi', cancelled: 'İptal edildi' };
export const PARTY_TEXT: Record<string, string> = { from: 'Mevcut ajans', to: 'Yeni ajans', streamer: 'Yayıncı', center: 'Merkez' };
export const CHANGE_TEXT: Record<TierChange, string> = { up: 'Seviye yükseldi', down: 'Seviye düştü', same: 'Seviye korundu', held: 'Merkez sabitledi', waiting: 'Kesinleşmesi bekleniyor' };
export const FLAG_TEXT: Record<string, string> = { decline: 'Puanı hızlı düştü', low_active: 'Aktif yayıncı az', review: 'İnceleme önerilir', spike: 'Ani hacim artışı (inceleniyor)' };
export const CRITERIA_TEXT: Record<string, string> = {
  volume: 'Hacim',
  active: 'Aktif yayıncı',
  average: 'Yayıncı başı ortalama',
  growth: 'Büyüme',
  retention: 'Yayıncı tutma',
  acquisition: 'Yeni yayıncı',
  operations: 'Operasyon',
  reliability: 'Güvenilirlik',
};
export const SOURCE_TEXT: Record<string, string> = { engine: 'Performans motoru', center: 'Merkez kararı', initial: 'Başlangıç', default: 'Varsayılan', manual: 'Merkez kararı' };
export const INCOME_TEXT: Record<string, string> = { gift: 'Hediye', campaign: 'Kampanya', bonus: 'Bonus', task_reward: 'Görev ödülü', refund: 'İade', other: 'Diğer' };
/** An income type as the agency screens write it: an older kind the app no longer lists (a gift of another sort) is a gift. */
export const incomeText = (t: string) => INCOME_TEXT[t] ?? (t.endsWith('_gift') ? 'Hediye' : 'Diğer');
export const PERM_TEXT: Record<string, string> = {
  'streamers.view': 'Yayıncıları görme',
  'streamers.invite': 'Yayıncı davet etme',
  'streamers.approve': 'Katılım onaylama',
  'subagencies.view': 'Referans ajansları görme',
  'reports.performance': 'Performans raporları',
  'reports.commission': 'Komisyon raporları',
  'reports.export': 'Rapor dışa aktarma',
  'payouts.request': 'Ödeme talebi',
  'transfers.manage': 'Transfer işlemleri',
  'leaves.manage': 'Ayrılma talepleri',
  'staff.manage': 'Ekip yönetimi',
};
