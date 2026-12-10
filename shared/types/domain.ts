export type DepartmentId =
  | 'executive'
  | 'engineering'
  | 'security'
  | 'marketing'
  | 'docs_ops';

export type CoreAgentRole =
  | 'ai_ceo'
  | 'product_manager'
  | 'tech_lead'
  | 'developer'
  | 'code_reviewer'
  | 'qa_engineer'
  | 'security_auditor'
  | 'content_strategist'
  | 'designer'
  | 'copywriter'
  | 'doc_engineer'
  | 'release_manager';

/** Supports the 12 core roles plus dynamically hired LEGO agents. */
export type AgentRole = CoreAgentRole | (string & {});

/**
 * Priority order (highest to lowest):
 * meeting (5) > a2a (4) > desk (3) > review (2) > idle (1)
 */
export type AgentActivityState = 'meeting' | 'a2a' | 'desk' | 'review' | 'idle';

export type AgentAnimation =
  | 'idle'
  | 'walk'
  | 'sit_type'
  | 'talk'
  | 'celebrate'
  | 'error';

export type RunnerStatus =
  | 'idle'
  | 'working'
  | 'waiting_approval'
  | 'done'
  | 'error';

export type RunnerProvider =
  | 'simulation'
  | 'cursor'
  | 'antigravity'
  | 'both'
  | 'ollama'
  | 'freellmapi';

export type BridgeMode = 'simulation' | 'real';

export type FloorLevel = 0 | 1;

export type ZoneId =
  | 'reception'
  | 'dept_engineering'
  | 'dept_security'
  | 'dept_marketing'
  | 'dept_docs_ops'
  | 'cafeteria'
  | 'lounge'
  | 'ceo_office'
  | 'meeting_room_a'
  | 'meeting_room_b'
  | 'stairs';

export type KanbanColumnId =
  | 'TODO'
  | 'IN_PROGRESS'
  | 'SECURITY_REVIEW'
  | 'QA'
  | 'DOCS'
  | 'DONE';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface DepartmentConfig {
  id: DepartmentId;
  name: string;
  description: string;
  floor: FloorLevel;
  zoneId: ZoneId;
  legoColorHex: string;
  accentColorHex: string;
}

export interface AgentProfile {
  id: AgentRole;
  displayName: string;
  title: string;
  departmentId: DepartmentId;
  floor: FloorLevel;
  homeZoneId: ZoneId;
  deskPosition: Vec3;
  canEnterCeoOffice: boolean;
  isCustomHired?: boolean;
  supportedProviders: RunnerProvider[];
  legoColors: {
    head: string;
    torso: string;
    legs: string;
    accent: string;
  };
  soulMarkdown: string;
}

export interface AgentRuntimeState {
  agentId: AgentRole;
  activityState: AgentActivityState;
  animation: AgentAnimation;
  runnerStatus: RunnerStatus;
  provider: RunnerProvider;
  currentZoneId: ZoneId;
  targetZoneId: ZoneId;
  position: Vec3;
  targetPosition: Vec3;
  isMoving: boolean;
  isSeated: boolean;
  facingYaw: number;
  monitorActive: boolean;
  consumesTokens: boolean;
  currentTaskId: string | null;
  talkingToAgentId: AgentRole | null;
  meetingId: string | null;
  statusMessage: string;
  isPaused: boolean;
  updatedAt: number;
}

export interface KanbanTask {
  id: string;
  title: string;
  description: string;
  column: KanbanColumnId;
  assigneeId: AgentRole;
  reviewerId: AgentRole | null;
  priority: 'low' | 'medium' | 'high' | 'critical';
  requiresApproval: boolean;
  approvedByCeo: boolean;
  codeReviewed?: boolean;
  securityApproved: boolean;
  qaPassed: boolean;
  docsUpdated: boolean;
  reworkCount?: number;
  lastRejectionReason?: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface A2AMessage {
  id: string;
  fromAgentId: AgentRole;
  toAgentId: AgentRole;
  text: string;
  taskId: string | null;
  timestamp: number;
  ttlMs: number;
}

export interface MeetingTurn {
  speakerId: AgentRole;
  text: string;
  timestamp: number;
}

export interface MeetingMinutes {
  decisions: string[];
  actionItems: Array<{ ownerId: AgentRole; description: string }>;
  risks: string[];
  generatedAt: number;
}

export interface MeetingSession {
  id: string;
  topic: string;
  roomId: 'meeting_room_a' | 'meeting_room_b';
  participantIds: AgentRole[];
  status: 'gathering' | 'in_progress' | 'completed';
  currentTurnIndex: number;
  turns: MeetingTurn[];
  minutes: MeetingMinutes | null;
  startedAt: number;
  endedAt: number | null;
}

export interface AgentLogEntry {
  id: string;
  agentId: AgentRole;
  level: 'info' | 'warn' | 'error' | 'success';
  source: RunnerProvider | 'system';
  message: string;
  timestamp: number;
}

export interface BridgeStatus {
  mode: BridgeMode;
  connected: boolean;
  wsUrl: string;
  httpUrl: string;
  tick: number;
  running: boolean;
  autoSprintEnabled?: boolean;
  speed: number;
  activeWatchers: string[];
  updatedAt: number;
}

export type DirectiveStepStage =
  | 'plan'
  | 'build'
  | 'review_gate'
  | 'docs'
  | 'ceo_approval';

export interface CeoDirectiveStep {
  order: number;
  title: string;
  ownerId: AgentRole;
  handoffToId: AgentRole | null;
  kanbanColumn: KanbanColumnId;
  status: 'pending' | 'in_progress' | 'handoff' | 'rework' | 'completed';
  taskId: string;
  phase?: number;
  stage?: DirectiveStepStage;
  reworkTargetOwnerId?: AgentRole | null;
  reviewVerdict?: 'pending' | 'approved' | 'rejected';
  reworkCount?: number;
  reviewNotes?: string | null;
}

export interface CeoIdeaEvaluation {
  impact: number;
  urgency: number;
  complexity: number;
  risk: number;
  score: number;
  verdict: 'GO' | 'LATER' | 'NO-GO';
}

export interface CeoActionPayload {
  ceo_action:
    | 'SCHEDULE'
    | 'EVALUATE_IDEA'
    | 'DELEGATE'
    | 'UNBLOCK'
    | 'APPROVE_RELEASE'
    | 'ESCALATE_TO_FOUNDER';
  priority: 'P0_CRITICAL' | 'P1_HIGH' | 'P2_NORMAL';
  decision_summary: string;
  assignments: Array<{
    department: string;
    agent_role: string;
    task_title: string;
    deadline_block: string;
    success_criteria: string;
  }>;
  requires_founder_approval: boolean;
}

export interface CeoDirective {
  id: string;
  idea: string;
  projectPath?: string;
  evaluation?: CeoIdeaEvaluation;
  executiveAction?: CeoActionPayload;
  createdAt: number;
  status: 'planning' | 'executing' | 'completed';
  executionMode?: 'parallel' | 'sequential';
  currentStepIndex: number;
  currentPhase?: number;
  steps: CeoDirectiveStep[];
}

export interface OwnerEscalation {
  id: string;
  agentId: AgentRole;
  severity: 'critical';
  title: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: number;
  resolvedAt: number | null;
}

export interface CeoReportWorkItem {
  taskId: string;
  title: string;
  status: KanbanColumnId;
  ownerName: string;
  departmentName: string;
  workDone: string;
  errorFixed: string;
  howFixed: string;
  areasPassed: string[];
  isBugFix: boolean;
}

export interface CeoReport {
  id: string;
  generatedAt: number;
  headline: string;
  projectSummary: string;
  kpis: {
    totalAgents: number;
    activeAgents: number;
    tasksDone: number;
    tasksInProgress: number;
    pendingEscalations: number;
  };
  workItems: CeoReportWorkItem[];
  departmentBreakdown: Array<{
    departmentId: DepartmentId;
    name: string;
    headcount: number;
    activeCount: number;
  }>;
  nextActions: string[];
  markdown: string;
}

export interface OfficeSnapshot {
  tick: number;
  seed: number;
  bridgeStatus: BridgeStatus;
  profiles: Record<string, AgentProfile>;
  agents: Record<string, AgentRuntimeState>;
  tasks: KanbanTask[];
  activeA2AMessages: A2AMessage[];
  meetings: MeetingSession[];
  activeDirective: CeoDirective | null;
  escalations: OwnerEscalation[];
  latestReport: CeoReport | null;
  recentLogs: AgentLogEntry[];
}
