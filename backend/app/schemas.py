from typing import Optional, List, Any, Dict
from pydantic import BaseModel, EmailStr, Field


# ===== Auth =====
class RegisterRequest(BaseModel):
    email: EmailStr
    password: str
    fullName: str
    role: str
    teamId: Optional[str] = None


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: "UserOut"


class GoogleAuthRequest(BaseModel):
    idToken: str
    role: Optional[str] = None


# ===== User =====
class UserOut(BaseModel):
    id: str
    fullName: str
    email: str
    role: str
    teamId: Optional[str] = None
    pendingTeamId: Optional[str] = None
    pendingRole: Optional[str] = None
    status: str = "active"
    isTagMode: Optional[bool] = False
    isLoggedIn: Optional[bool] = False
    lastActive: Optional[int] = None
    createdAt: int

    class Config:
        from_attributes = True


class UserUpdate(BaseModel):
    fullName: Optional[str] = None
    teamId: Optional[str] = None
    pendingTeamId: Optional[str] = None
    pendingRole: Optional[str] = None
    status: Optional[str] = None
    isTagMode: Optional[bool] = None
    isLoggedIn: Optional[bool] = None
    lastActive: Optional[int] = None
    role: Optional[str] = None  # admin only


# ===== Team =====
class TeamCreate(BaseModel):
    name: str
    leaderId: Optional[str] = None
    memberIds: Optional[List[str]] = []
    clientIds: Optional[List[str]] = []


class TeamOut(BaseModel):
    id: str
    name: str
    leaderId: Optional[str] = None
    memberIds: List[str] = []
    clientIds: List[str] = []

    class Config:
        from_attributes = True


class TeamUpdate(BaseModel):
    name: Optional[str] = None
    leaderId: Optional[str] = None
    memberIds: Optional[List[str]] = None
    clientIds: Optional[List[str]] = None
    addClientId: Optional[str] = None
    removeClientId: Optional[str] = None
    addMemberId: Optional[str] = None
    removeMemberId: Optional[str] = None


# ===== Client =====
class ClientCreate(BaseModel):
    name: str


class ClientOut(BaseModel):
    id: str
    name: str

    class Config:
        from_attributes = True


# ===== Project =====
class ProjectCreate(BaseModel):
    name: str
    clientId: str
    teamId: str
    creatorId: Optional[str] = None
    collaboratorIds: Optional[List[str]] = []
    status: str = "active"


class ProjectOut(BaseModel):
    id: str
    name: str
    clientId: str
    teamId: str
    creatorId: str
    collaboratorIds: List[str] = []
    status: str
    createdAt: int
    updatedAt: Optional[int] = None

    class Config:
        from_attributes = True


class ProjectUpdate(BaseModel):
    name: Optional[str] = None
    clientId: Optional[str] = None
    status: Optional[str] = None
    collaboratorIds: Optional[List[str]] = None
    addCollaboratorId: Optional[str] = None
    removeCollaboratorId: Optional[str] = None
    updatedAt: Optional[int] = None


class ProjectResourceCreate(BaseModel):
    name: str
    url: Optional[str] = None
    description: Optional[str] = None
    isImportant: Optional[bool] = False
    uploadedBy: Optional[str] = None
    uploadedByName: Optional[str] = None
    uploadedAt: Optional[int] = None


class ProjectResourceOut(BaseModel):
    id: str
    projectId: str
    name: str
    url: Optional[str] = None
    description: Optional[str] = None
    isImportant: Optional[bool] = False
    uploadedBy: Optional[str] = None
    uploadedByName: Optional[str] = None
    uploadedAt: Optional[int] = None

    class Config:
        from_attributes = True


# ===== Task =====
class TaskCreate(BaseModel):
    projectDescription: str
    creativeType: str
    status: str
    newChange: str
    creatorId: Optional[str] = None
    teamId: str
    createdAt: Optional[int] = None
    projectId: Optional[str] = None
    creativeId: Optional[str] = None
    changeType: Optional[str] = None
    assigneeId: Optional[str] = None
    clientId: Optional[str] = None
    imageUrl: Optional[str] = None
    imageUploadedAt: Optional[int] = None
    isFavourite: Optional[bool] = False
    taggedDesignerIds: Optional[List[str]] = []
    collaboratorIds: Optional[List[str]] = []
    pendingCollaboratorIds: Optional[List[str]] = []
    collaborationSummary: Optional[Dict[str, Any]] = {}


class TaskOut(BaseModel):
    id: str
    projectId: Optional[str] = None
    creativeId: Optional[str] = None
    projectDescription: str = ""
    creativeType: str
    status: str
    newChange: str
    changeType: Optional[str] = None
    creatorId: str
    assigneeId: Optional[str] = None
    clientId: Optional[str] = None
    teamId: Optional[str] = None
    createdAt: int
    completedAt: Optional[int] = None
    imageUrl: Optional[str] = None
    imageUploadedAt: Optional[int] = None
    isFavourite: Optional[bool] = False
    lastNotifiedHour: Optional[int] = 0
    taggedDesignerIds: List[str] = []
    totalWorkSeconds: Optional[int] = 0
    totalBreakSeconds: Optional[int] = 0
    activeEntryId: Optional[str] = None
    activeEntryStartTime: Optional[int] = None
    feedback: Optional[Dict[str, Any]] = None
    feedbackTrail: List[Dict[str, Any]] = []
    collaboratorIds: List[str] = []
    pendingCollaboratorIds: List[str] = []
    collaborationSummary: Dict[str, Any] = {}
    fileCount: Optional[int] = 0
    openFileLink: Optional[str] = None

    class Config:
        from_attributes = True


class TaskUpdate(BaseModel):
    projectId: Optional[str] = None
    creativeId: Optional[str] = None
    projectDescription: Optional[str] = None
    creativeType: Optional[str] = None
    status: Optional[str] = None
    newChange: Optional[str] = None
    changeType: Optional[str] = None
    assigneeId: Optional[str] = None
    clientId: Optional[str] = None
    teamId: Optional[str] = None
    completedAt: Optional[int] = None
    imageUrl: Optional[str] = None
    imageUploadedAt: Optional[int] = None
    isFavourite: Optional[bool] = None
    lastNotifiedHour: Optional[int] = None
    taggedDesignerIds: Optional[List[str]] = None
    totalWorkSeconds: Optional[int] = None
    totalBreakSeconds: Optional[int] = None
    activeEntryId: Optional[str] = None
    activeEntryStartTime: Optional[int] = None
    feedback: Optional[Dict[str, Any]] = None
    feedbackTrail: Optional[List[Dict[str, Any]]] = None
    collaboratorIds: Optional[List[str]] = None
    pendingCollaboratorIds: Optional[List[str]] = None
    collaborationSummary: Optional[Dict[str, Any]] = None
    fileCount: Optional[int] = None
    openFileLink: Optional[str] = None

    # Helpers (server applies)
    addCollaboratorId: Optional[str] = None
    removeCollaboratorId: Optional[str] = None
    addPendingCollaboratorId: Optional[str] = None
    removePendingCollaboratorId: Optional[str] = None
    addTaggedDesignerId: Optional[str] = None
    removeTaggedDesignerId: Optional[str] = None
    addFeedbackTrailEntry: Optional[Dict[str, Any]] = None
    incrementFileCount: Optional[int] = None
    deleteFields: Optional[List[str]] = None


# ===== TimeEntry =====
class TimeEntryCreate(BaseModel):
    userId: str
    type: str
    startTime: int
    taskId: Optional[str] = None


class TimeEntryUpdate(BaseModel):
    endTime: Optional[int] = None
    durationSeconds: Optional[int] = None


class TimeEntryOut(BaseModel):
    id: str
    taskId: str
    userId: str
    type: str
    startTime: int
    endTime: Optional[int] = None
    durationSeconds: Optional[int] = None

    class Config:
        from_attributes = True


# ===== TaskFile =====
class TaskFileCreate(BaseModel):
    fileType: str = "link"
    fileUrl: str
    fileName: Optional[str] = None
    dimensions: Optional[str] = None
    uploadedBy: Optional[str] = None
    uploadedByName: Optional[str] = None


class TaskFileOut(BaseModel):
    id: str
    taskId: str
    fileType: str
    fileUrl: str
    fileName: Optional[str] = None
    dimensions: Optional[str] = None
    uploadedBy: Optional[str] = None
    uploadedByName: Optional[str] = None
    uploadedAt: int

    class Config:
        from_attributes = True


# ===== TaskCollaborator =====
class TaskCollaboratorCreate(BaseModel):
    designerId: str
    reason: Optional[str] = None
    creativeType: Optional[str] = None
    addedBy: Optional[str] = None


class TaskCollaboratorOut(BaseModel):
    id: str
    taskId: str
    designerId: str
    reason: Optional[str] = None
    creativeType: Optional[str] = None
    addedBy: Optional[str] = None
    addedAt: int
    totalWorkSeconds: Optional[int] = 0
    totalBreakSeconds: Optional[int] = 0
    activeEntryId: Optional[str] = None
    activeEntryStartTime: Optional[int] = None

    class Config:
        from_attributes = True


# ===== Transfer =====
class TransferCreate(BaseModel):
    fromUserId: Optional[str] = None
    toUserId: Optional[str] = None
    changedById: Optional[str] = None
    reason: Optional[str] = None


class TransferOut(BaseModel):
    id: str
    taskId: str
    fromUserId: Optional[str] = None
    toUserId: Optional[str] = None
    changedById: Optional[str] = None
    reason: Optional[str] = None
    timestamp: int

    class Config:
        from_attributes = True


# ===== Notification =====
class NotificationCreate(BaseModel):
    type: str
    fromUserId: str
    fromUserName: Optional[str] = None
    toUserId: Optional[str] = None
    taskId: Optional[str] = None
    taskName: Optional[str] = None
    oldTeamId: Optional[str] = None
    newTeamId: Optional[str] = None
    requestedRole: Optional[str] = None
    status: str = "unread"
    message: Optional[str] = None
    collaborationReason: Optional[str] = None
    openFileLink: Optional[str] = None
    createdAt: Optional[int] = None


class NotificationOut(BaseModel):
    id: str
    type: str
    fromUserId: str
    fromUserName: Optional[str] = None
    toUserId: Optional[str] = None
    taskId: Optional[str] = None
    taskName: Optional[str] = None
    oldTeamId: Optional[str] = None
    newTeamId: Optional[str] = None
    requestedRole: Optional[str] = None
    status: str
    createdAt: int
    message: Optional[str] = None
    collaborationReason: Optional[str] = None
    openFileLink: Optional[str] = None

    class Config:
        from_attributes = True


class NotificationUpdate(BaseModel):
    status: Optional[str] = None


# ===== Attendance =====
class AttendanceCreate(BaseModel):
    userId: str
    userName: str
    date: str
    status: str
    loginTime: Optional[int] = None
    markedBy: Optional[str] = None
    role: Optional[str] = None
    teamId: Optional[str] = None


class AttendanceOut(BaseModel):
    id: str
    userId: str
    userName: Optional[str] = None
    date: str
    status: str
    loginTime: Optional[int] = None
    markedBy: Optional[str] = None
    role: Optional[str] = None
    teamId: Optional[str] = None

    class Config:
        from_attributes = True


# ===== Generic command bag (Firestore-shim compat) =====
class GenericQuery(BaseModel):
    """Used by the Firebase shim to pass arbitrary Firestore-style filters."""
    filters: Optional[List[Dict[str, Any]]] = []
    orFilters: Optional[List[Dict[str, Any]]] = []
    orderBy: Optional[List[Dict[str, str]]] = []
    limit: Optional[int] = None


TokenResponse.model_rebuild()
