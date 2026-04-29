export type CreativeType = 'Static' | 'Reel' | 'Carousel' | 'Story' | 'Adapt' | 'Motion Graphics' | 'Video Editing' | 'AI Video' | 'AI Storyboarding' | 'Reel Video' | 'Production Video' | 'Animation Video';
export type TaskStatus = 'Not Started' | 'Started' | 'Break' | 'Continue Later' | 'Completed' | 'Dropped' | 'Pending Approval' | 'Cancelled' | 'Resolved';
export type NewChange = 'New' | 'Change';
export enum UserRole {
  ADMIN = 'Admin',
  TEAM_LEADER = 'Team Leader',
  DESIGNER = 'Designer'
}

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  teamId?: string;
  pendingTeamId?: string;
  pendingRole?: UserRole;
  status: 'active' | 'suspended';
  isTagMode?: boolean;
  isLoggedIn?: boolean;
  lastActive?: number;
  createdAt: number;
}

export interface Team {
  id: string;
  name: string;
  leaderId?: string;
  memberIds: string[];
  clientIds: string[];
}

export interface Client {
  id: string;
  name: string;
}

export interface TimeLog {
  startTime: number;
  endTime?: number;
  type: 'work' | 'break';
}

export interface TimeEntry {
  id: string;
  taskId: string;
  userId: string;
  type: 'work' | 'break';
  startTime: number;
  endTime?: number;
  durationSeconds?: number;
}

export interface Transfer {
  id: string;
  taskId: string;
  fromUserId: string;
  toUserId: string;
  changedById: string;
  reason?: string;
  timestamp: number;
}

export interface Notification {
  id: string;
  type: 'team_change_request' | 'feedback_given' | 'feedback_accepted' | 'feedback_resolved' | 'team_switched' | 'long_task_duration' | 'role_request' | 'tag_mode_activated' | 'collaboration_request' | 'collaboration_accepted';
  fromUserId: string;
  fromUserName: string;
  toUserId?: string;
  taskId?: string;
  taskName?: string;
  oldTeamId?: string;
  newTeamId?: string;
  requestedRole?: UserRole;
  status: 'pending' | 'approved' | 'rejected' | 'unread' | 'read';
  createdAt: number;
  message?: string;
  collaborationReason?: CollaborationReason;
  openFileLink?: string;
}

export type TimeRange = 'Day' | 'Week' | 'Month' | 'Year' | 'Custom';

export interface FeedbackEntry {
  id: string;
  comment: string;
  status: 'pending' | 'accepted' | 'resolved';
  createdAt: number;
  fromUserId: string;
  fromUserName: string;
}

export type CollaborationReason = 
  | 'Video editing required'
  | 'AI Image generation required'
  | 'AI Video generation required'
  | 'Urgent task'
  | 'Not capable of executing'
  | 'Designer absent';

export interface TaskFile {
  id: string;
  taskId: string;
  fileType: 'image' | 'pdf' | 'link';
  fileUrl: string;
  fileName?: string;
  dimensions?: string; // e.g. 1920x1080
  uploadedBy: string;
  uploadedByName: string;
  uploadedAt: number;
}

export interface TaskCollaborator {
  id: string;
  taskId: string;
  designerId: string;
  reason: CollaborationReason;
  creativeType?: CreativeType;
  addedBy: string;
  addedAt: number;
  totalWorkSeconds?: number;
  totalBreakSeconds?: number;
  activeEntryId?: string | null;
  activeEntryStartTime?: number | null;
}

export type ChangeType = 'Internal' | 'Client';

export interface Project {
  id: string;
  name: string;
  clientId: string;
  teamId: string;
  creatorId: string;
  collaboratorIds: string[];
  status: 'active' | 'archived';
  createdAt: number;
  updatedAt?: number;
}

export interface ProjectResource {
  id: string;
  projectId: string;
  name: string;
  url: string;
  description?: string;
  isImportant?: boolean;
  uploadedBy: string;
  uploadedByName: string;
  uploadedAt: number;
}

export interface Task {
  id: string;
  projectId?: string; // New field for project association
  creativeId: string;
  projectDescription: string;
  creativeType: CreativeType;
  status: TaskStatus;
  newChange: NewChange;
  changeType?: ChangeType;
  creatorId: string;
  assigneeId?: string; // Primary designer
  clientId: string;
  teamId: string;
  createdAt: number;
  completedAt?: number;
  imageUrl?: string; // Kept for backward compatibility
  imageUploadedAt?: number;
  isFavourite?: boolean;
  lastNotifiedHour?: number;
  taggedDesignerIds?: string[];
  timeLogs: TimeLog[];
  totalWorkSeconds?: number; // Total for primary designer
  totalBreakSeconds?: number; // Total for primary designer
  activeEntryId?: string | null; // For primary designer
  activeEntryStartTime?: number | null; // For primary designer
  feedback?: {
    comment: string;
    status: 'pending' | 'accepted' | 'resolved';
    createdAt: number;
  };
  feedbackTrail?: FeedbackEntry[];
  
  // Multi-designer collaboration fields
  collaboratorIds?: string[];
  pendingCollaboratorIds?: string[];
  collaborationSummary?: {
    [designerId: string]: {
      fullName: string;
      reason?: CollaborationReason;
      creativeType?: CreativeType;
      totalWorkSeconds: number;
      totalBreakSeconds: number;
      isCompleted?: boolean;
      activeEntryId?: string | null;
      activeEntryType?: 'work' | 'break' | null;
    }
  };
  fileCount?: number;
  openFileLink?: string;
}

export interface Attendance {
  id: string;
  userId: string;
  userName: string;
  date: string; // YYYY-MM-DD
  status: 'present' | 'absent' | 'half-day';
  loginTime?: number;
  markedBy?: string;
}

export interface DashboardStats {
  totalCompletedToday: number;
  staticCount: number;
  reelsCount: number;
  storiesCount: number;
}
