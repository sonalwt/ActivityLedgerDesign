from . import models


def user_to_dict(u: models.User) -> dict:
    return {
        "id": u.id,
        "fullName": u.full_name,
        "email": u.email,
        "role": u.role,
        "teamId": u.team_id,
        "pendingTeamId": u.pending_team_id,
        "pendingRole": u.pending_role,
        "status": u.status,
        "isTagMode": bool(u.is_tag_mode),
        "isLoggedIn": bool(u.is_logged_in),
        "lastActive": u.last_active,
        "createdAt": u.created_at,
    }


def team_to_dict(t: models.Team) -> dict:
    return {
        "id": t.id,
        "name": t.name,
        "leaderId": t.leader_id,
        "memberIds": list(t.member_ids or []),
        "clientIds": list(t.client_ids or []),
    }


def client_to_dict(c: models.Client) -> dict:
    return {"id": c.id, "name": c.name}


def project_to_dict(p: models.Project) -> dict:
    return {
        "id": p.id,
        "name": p.name,
        "clientId": p.client_id,
        "teamId": p.team_id,
        "creatorId": p.creator_id,
        "collaboratorIds": list(p.collaborator_ids or []),
        "status": p.status,
        "createdAt": p.created_at,
        "updatedAt": p.updated_at,
    }


def project_resource_to_dict(r: models.ProjectResource) -> dict:
    return {
        "id": r.id,
        "projectId": r.project_id,
        "name": r.name,
        "url": r.url,
        "description": r.description,
        "isImportant": bool(r.is_important),
        "uploadedBy": r.uploaded_by,
        "uploadedByName": r.uploaded_by_name,
        "uploadedAt": r.uploaded_at,
    }


def task_to_dict(t: models.Task) -> dict:
    return {
        "id": t.id,
        "projectId": t.project_id,
        "creativeId": t.creative_id,
        "projectDescription": t.project_description or "",
        "creativeType": t.creative_type,
        "status": t.status,
        "newChange": t.new_change,
        "changeType": t.change_type,
        "creatorId": t.creator_id,
        "assigneeId": t.assignee_id,
        "clientId": t.client_id,
        "teamId": t.team_id,
        "createdAt": t.created_at,
        "completedAt": t.completed_at,
        "imageUrl": t.image_url,
        "imageUploadedAt": t.image_uploaded_at,
        "isFavourite": bool(t.is_favourite),
        "lastNotifiedHour": t.last_notified_hour or 0,
        "taggedDesignerIds": list(t.tagged_designer_ids or []),
        "totalWorkSeconds": t.total_work_seconds or 0,
        "totalBreakSeconds": t.total_break_seconds or 0,
        "activeEntryId": t.active_entry_id,
        "activeEntryStartTime": t.active_entry_start_time,
        "feedback": t.feedback,
        "feedbackTrail": list(t.feedback_trail or []),
        "collaboratorIds": list(t.collaborator_ids or []),
        "pendingCollaboratorIds": list(t.pending_collaborator_ids or []),
        "collaborationSummary": dict(t.collaboration_summary or {}),
        "fileCount": t.file_count or 0,
        "openFileLink": t.open_file_link,
    }


def time_entry_to_dict(e: models.TimeEntry) -> dict:
    return {
        "id": e.id,
        "taskId": e.task_id,
        "userId": e.user_id,
        "type": e.type,
        "startTime": e.start_time,
        "endTime": e.end_time,
        "durationSeconds": e.duration_seconds,
    }


def transfer_to_dict(tr: models.Transfer) -> dict:
    return {
        "id": tr.id,
        "taskId": tr.task_id,
        "fromUserId": tr.from_user_id,
        "toUserId": tr.to_user_id,
        "changedById": tr.changed_by_id,
        "reason": tr.reason,
        "timestamp": tr.timestamp,
    }


def task_file_to_dict(f: models.TaskFile) -> dict:
    return {
        "id": f.id,
        "taskId": f.task_id,
        "fileType": f.file_type,
        "fileUrl": f.file_url,
        "fileName": f.file_name,
        "dimensions": f.dimensions,
        "uploadedBy": f.uploaded_by,
        "uploadedByName": f.uploaded_by_name,
        "uploadedAt": f.uploaded_at,
    }


def task_collaborator_to_dict(c: models.TaskCollaborator) -> dict:
    return {
        "id": c.id,
        "taskId": c.task_id,
        "designerId": c.designer_id,
        "reason": c.reason,
        "creativeType": c.creative_type,
        "addedBy": c.added_by,
        "addedAt": c.added_at,
        "totalWorkSeconds": c.total_work_seconds or 0,
        "totalBreakSeconds": c.total_break_seconds or 0,
        "activeEntryId": c.active_entry_id,
        "activeEntryStartTime": c.active_entry_start_time,
    }


def notification_to_dict(n: models.Notification) -> dict:
    return {
        "id": n.id,
        "type": n.type,
        "fromUserId": n.from_user_id,
        "fromUserName": n.from_user_name,
        "toUserId": n.to_user_id,
        "taskId": n.task_id,
        "taskName": n.task_name,
        "oldTeamId": n.old_team_id,
        "newTeamId": n.new_team_id,
        "requestedRole": n.requested_role,
        "status": n.status,
        "createdAt": n.created_at,
        "message": n.message,
        "collaborationReason": n.collaboration_reason,
        "openFileLink": n.open_file_link,
    }


def attendance_to_dict(a: models.Attendance) -> dict:
    return {
        "id": a.id,
        "userId": a.user_id,
        "userName": a.user_name,
        "date": a.date,
        "status": a.status,
        "loginTime": a.login_time,
        "markedBy": a.marked_by,
        "role": a.role,
        "teamId": a.team_id,
    }
