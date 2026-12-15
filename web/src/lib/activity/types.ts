import type { DocumentKind, InformeArchetype, RegistroCategory, RequestKind, RequestSeverity, Role } from "@prisma/client";

export const ACTIVITY_KINDS = [
  "registro",
  "solicitud",
  "documento",
  "informe",
  "firma",
  "estructura",
] as const;

export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export type ActivityEventType =
  | "registro.created"
  | "registro.reply"
  | "registro.correction"
  | "request.opened"
  | "alert.opened"
  | "request.integrated"
  | "request.rejected"
  | "document.uploaded"
  | "informe.generated"
  | "signature.signed"
  | "partida.created"
  | "partida.completed"
  | "segment.created"
  | "segment.closed";

export const ACTIVITY_WINDOWS = [7, 14, 30] as const;
export type ActivityWindowDays = (typeof ACTIVITY_WINDOWS)[number];
export const DEFAULT_ACTIVITY_WINDOW: ActivityWindowDays = 14;

export const ACTIVITY_SHEET_KINDS = [
  "unread",
  "registro",
  "solicitud",
  "documento",
  "firma",
] as const;

export type ActivitySheetKind = (typeof ACTIVITY_SHEET_KINDS)[number];

export type AccessibleProjectRef = {
  id: string;
  name: string;
  coverImageKey: string | null;
};

export type ActorInfo = {
  id: string;
  name: string;
  role: Role;
};

export type ActivityMovementLocation = {
  segmentId: string | null;
  segmentName: string | null;
  partidaId: string | null;
  partidaName: string | null;
};

export type ActivityMovementLinks = {
  segmentIds: string[];
  partidaIds: string[];
  segments?: { id: string; name: string }[];
  partidas?: {
    id: string;
    name: string;
    segmentId: string | null;
    segmentName: string | null;
  }[];
};

export type ActivityTreeNodeKind =
  | "obra"
  | "bloque"
  | "partida"
  | "planos"
  | "solicitudes"
  | "sin-bloque"
  | "quiet-group";

export type ActivityTreeNode = {
  id: string;
  kind: ActivityTreeNodeKind;
  name: string;
  href: string;
  projectId: string;
  total: number;
  unread: number;
  lastAt: Date | null;
  lastActorName: string | null;
  children: ActivityTreeNode[];
  hiddenChildren: number;
  hiddenUnreadChildren: number;
};

export type RawActivityMovement = {
  id: string;
  kind: ActivityKind;
  eventType: ActivityEventType;
  projectId: string;
  actorId: string | null;
  /** Optional fallback name when actor has a snapshot (e.g. Signature.signerName). */
  actorNameFallback?: string | null;
  actorRoleFallback?: Role | null;
  occurredAt: Date;
  /** Primary title or text snippet for the movement. */
  title: string;
  /** Secondary context (e.g. partida name, request code, document filename). */
  subtitle?: string | null;
  /** Deep link inside /app. */
  href: string;
  /** Structural location within the obra (bloque / partida). */
  location?: ActivityMovementLocation;
  /** Linked bloques / partidas for solicitudes (change requests & alerts). */
  links?: ActivityMovementLinks;
  /** Structured metadata for badges/labels (never raw enum strings on screen). */
  meta?: {
    category?: RegistroCategory | null;
    attachmentCount?: number;
    requestCode?: string;
    requestKind?: RequestKind;
    severity?: RequestSeverity;
    documentKind?: DocumentKind;
    informeArchetype?: InformeArchetype | null;
  };
};

export type ActivityMovement = RawActivityMovement & {
  projectName: string;
  actorName: string | null;
  actorRole: Role | null;
  unread: boolean;
};

export type KindCountMap = Record<ActivityKind, number>;

export type ActivityTruncatedFlags = {
  any: boolean;
  byKind: Record<ActivityKind, boolean>;
};

export type ActivitySummaryCounts = {
  total: number;
  unread: number;
  byKind: KindCountMap;
  unreadByKind: KindCountMap;
};

export type SiteActivitySummary = {
  projectId: string;
  projectName: string;
  coverImageKey: string | null;
  seenAt: Date | null;
  totalCount: number;
  unreadCount: number;
  byKind: KindCountMap;
  lastMovement: ActivityMovement | null;
};

export type ParticipantActivitySummary = {
  actorId: string;
  name: string;
  role: Role | null;
  totalCount: number;
  unreadCount: number;
  siteCount: number;
  byKind: KindCountMap;
  lastActivityAt: Date;
};

export type ActivityDayGroup = {
  dayKey: string;
  movements: ActivityMovement[];
};

export type ActivityTimelineSingle = {
  type: "single";
  id: string;
  occurredAt: Date;
  movement: ActivityMovement;
};

export type ActivityTimelineGroup = {
  type: "group";
  id: string;
  kind: ActivityKind;
  eventType: ActivityEventType;
  projectId: string;
  projectName: string;
  actorId: string | null;
  actorName: string | null;
  actorRole: Role | null;
  /** Timestamp of the newest movement in the collapsed run. */
  occurredAt: Date;
  /** Timestamp of the oldest movement in the collapsed run. */
  startedAt: Date;
  unread: boolean;
  /** Number of collapsed movements (>= 2). */
  count: number;
  /** Primary destination link for the collapsed group. */
  href: string;
  /** Underlying movements in newest-first order. */
  items: ActivityMovement[];
};

export type ActivityTimelineEntry = ActivityTimelineSingle | ActivityTimelineGroup;

export type ActivityTimelineDayGroup = {
  dayKey: string;
  entries: ActivityTimelineEntry[];
};

export type ActivityFilters = {
  nodeId?: string;
  projectId?: string;
  actorId?: string;
  kind?: ActivityKind;
  onlyUnread?: boolean;
};

export type ActivityDashboardData = {
  windowDays: ActivityWindowDays;
  since: Date;
  now: Date;
  totalSites: number;
  summary: ActivitySummaryCounts;
  truncated: ActivityTruncatedFlags;
  sites: SiteActivitySummary[];
  participants: ParticipantActivitySummary[];
  tree: ActivityTreeNode[];
  activeNodeId: string | null;
  movements: ActivityMovement[];
  timeline: ActivityMovement[];
  filteredTotal: number;
  accessibleProjects: { id: string; name: string }[];
  actors: { id: string; name: string; role: Role | null }[];
};
