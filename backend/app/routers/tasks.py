from datetime import datetime
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_, and_
from sqlalchemy.orm import Session

from .. import models, auth as auth_lib
from ..database import get_db
from ..serializers import (
    task_to_dict,
    time_entry_to_dict,
    task_file_to_dict,
    task_collaborator_to_dict,
    transfer_to_dict,
)
from ..ws import broadcast

router = APIRouter(prefix="/api/tasks", tags=["tasks"])


def _now_ms() -> int:
    return int(datetime.utcnow().timestamp() * 1000)


# ===== Tasks =====

@router.get("")
def list_tasks(
    db: Session = Depends(get_db),
    user: models.User = Depends(auth_lib.get_current_user),
    creatorId: Optional[str] = None,
    assigneeId: Optional[str] = None,
    teamId: Optional[str] = None,
    collaboratorContains: Optional[str] = None,
    pendingCollaboratorContains: Optional[str] = None,
    taggedDesignerContains: Optional[str] = None,
    orFilter: Optional[bool] = False,
    orderBy: Optional[str] = "createdAt:desc",
    limit: int = Query(1000, ge=1, le=5000),
):
    q = db.query(models.Task)
    filters = []
    if creatorId:
        filters.append(models.Task.creator_id == creatorId)
    if assigneeId:
        filters.append(models.Task.assignee_id == assigneeId)
    if teamId:
        filters.append(models.Task.team_id == teamId)
    if collaboratorContains:
        filters.append(models.Task.collaborator_ids.any(collaboratorContains))
    if pendingCollaboratorContains:
        filters.append(models.Task.pending_collaborator_ids.any(pendingCollaboratorContains))
    if taggedDesignerContains:
        filters.append(models.Task.tagged_designer_ids.any(taggedDesignerContains))
    if filters:
        q = q.filter(or_(*filters) if orFilter else and_(*filters))
    if orderBy:
        try:
            field, direction = orderBy.split(":")
            col = {"createdAt": models.Task.created_at, "completedAt": models.Task.completed_at}.get(field)
            if col is not None:
                q = q.order_by(col.desc() if direction == "desc" else col.asc())
        except Exception:
            pass
    rows = q.limit(limit).all()
    return [task_to_dict(r) for r in rows]


@router.get("/{task_id}")
def get_task(task_id: str, db: Session = Depends(get_db),
             user: models.User = Depends(auth_lib.get_current_user)):
    t = db.query(models.Task).filter(models.Task.id == task_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="Task not found")
    return task_to_dict(t)


@router.post("")
def create_task(payload: Dict[str, Any], db: Session = Depends(get_db),
                user: models.User = Depends(auth_lib.get_current_user)):
    t = models.Task(
        project_id=payload.get("projectId"),
        creative_id=payload.get("creativeId"),
        project_description=payload.get("projectDescription") or "",
        creative_type=payload.get("creativeType"),
        status=payload.get("status") or "Not Started",
        new_change=payload.get("newChange") or "New",
        change_type=payload.get("changeType"),
        creator_id=payload.get("creatorId") or user.id,
        assignee_id=payload.get("assigneeId"),
        client_id=payload.get("clientId"),
        team_id=payload.get("teamId"),
        created_at=payload.get("createdAt") or _now_ms(),
        completed_at=payload.get("completedAt"),
        image_url=payload.get("imageUrl"),
        image_uploaded_at=payload.get("imageUploadedAt"),
        is_favourite=bool(payload.get("isFavourite")),
        last_notified_hour=int(payload.get("lastNotifiedHour") or 0),
        tagged_designer_ids=list(payload.get("taggedDesignerIds") or []),
        total_work_seconds=int(payload.get("totalWorkSeconds") or 0),
        total_break_seconds=int(payload.get("totalBreakSeconds") or 0),
        active_entry_id=payload.get("activeEntryId"),
        active_entry_start_time=payload.get("activeEntryStartTime"),
        feedback=payload.get("feedback"),
        feedback_trail=list(payload.get("feedbackTrail") or []),
        collaborator_ids=list(payload.get("collaboratorIds") or []),
        pending_collaborator_ids=list(payload.get("pendingCollaboratorIds") or []),
        collaboration_summary=dict(payload.get("collaborationSummary") or {}),
        file_count=int(payload.get("fileCount") or 0),
        open_file_link=payload.get("openFileLink"),
    )
    if payload.get("id"):
        t.id = payload["id"]
    db.add(t)
    db.commit()
    db.refresh(t)
    broadcast("tasks", "added", task_to_dict(t))
    return task_to_dict(t)


@router.put("/{task_id}")
def upsert_task(task_id: str, payload: Dict[str, Any], db: Session = Depends(get_db),
                user: models.User = Depends(auth_lib.get_current_user)):
    t = db.query(models.Task).filter(models.Task.id == task_id).first()
    is_new = t is None
    if is_new:
        t = models.Task(
            id=task_id,
            creative_type=payload.get("creativeType") or "Static",
            status=payload.get("status") or "Not Started",
            new_change=payload.get("newChange") or "New",
            creator_id=payload.get("creatorId") or user.id,
            created_at=payload.get("createdAt") or _now_ms(),
        )
        db.add(t)
    _apply_task(t, payload)
    db.commit()
    db.refresh(t)
    broadcast("tasks", "added" if is_new else "modified", task_to_dict(t))
    return task_to_dict(t)


@router.patch("/{task_id}")
def update_task(task_id: str, payload: Dict[str, Any], db: Session = Depends(get_db),
                user: models.User = Depends(auth_lib.get_current_user)):
    t = db.query(models.Task).filter(models.Task.id == task_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="Task not found")
    _apply_task(t, payload)
    db.commit()
    db.refresh(t)
    broadcast("tasks", "modified", task_to_dict(t))
    return task_to_dict(t)


@router.delete("/{task_id}")
def delete_task(task_id: str, db: Session = Depends(get_db),
                user: models.User = Depends(auth_lib.get_current_user)):
    t = db.query(models.Task).filter(models.Task.id == task_id).first()
    if not t:
        return {"ok": True}
    payload = task_to_dict(t)
    db.delete(t)
    db.commit()
    broadcast("tasks", "removed", payload)
    return {"ok": True}


def _apply_task(t: models.Task, payload: Dict[str, Any]):
    field_map = {
        "projectId": "project_id",
        "creativeId": "creative_id",
        "projectDescription": "project_description",
        "creativeType": "creative_type",
        "status": "status",
        "newChange": "new_change",
        "changeType": "change_type",
        "creatorId": "creator_id",
        "assigneeId": "assignee_id",
        "clientId": "client_id",
        "teamId": "team_id",
        "createdAt": "created_at",
        "completedAt": "completed_at",
        "imageUrl": "image_url",
        "imageUploadedAt": "image_uploaded_at",
        "isFavourite": "is_favourite",
        "lastNotifiedHour": "last_notified_hour",
        "totalWorkSeconds": "total_work_seconds",
        "totalBreakSeconds": "total_break_seconds",
        "activeEntryId": "active_entry_id",
        "activeEntryStartTime": "active_entry_start_time",
        "feedback": "feedback",
        "fileCount": "file_count",
        "openFileLink": "open_file_link",
    }
    for k, v in payload.items():
        if k in field_map:
            setattr(t, field_map[k], v)

    if "feedbackTrail" in payload and isinstance(payload["feedbackTrail"], list):
        t.feedback_trail = list(payload["feedbackTrail"])
    if "taggedDesignerIds" in payload and isinstance(payload["taggedDesignerIds"], list):
        t.tagged_designer_ids = list(payload["taggedDesignerIds"])
    if "collaboratorIds" in payload and isinstance(payload["collaboratorIds"], list):
        t.collaborator_ids = list(payload["collaboratorIds"])
    if "pendingCollaboratorIds" in payload and isinstance(payload["pendingCollaboratorIds"], list):
        t.pending_collaborator_ids = list(payload["pendingCollaboratorIds"])
    if "collaborationSummary" in payload and isinstance(payload["collaborationSummary"], dict):
        t.collaboration_summary = dict(payload["collaborationSummary"])

    # arrayUnion / arrayRemove helpers
    for arr_attr, add_key, rem_key in [
        ("collaborator_ids", "addCollaboratorId", "removeCollaboratorId"),
        ("pending_collaborator_ids", "addPendingCollaboratorId", "removePendingCollaboratorId"),
        ("tagged_designer_ids", "addTaggedDesignerId", "removeTaggedDesignerId"),
    ]:
        adds = payload.get(add_key)
        if adds:
            adds_list = adds if isinstance(adds, list) else [adds]
            cur = list(getattr(t, arr_attr) or [])
            for a in adds_list:
                if a not in cur:
                    cur.append(a)
            setattr(t, arr_attr, cur)
        rems = payload.get(rem_key)
        if rems:
            rems_list = rems if isinstance(rems, list) else [rems]
            cur = list(getattr(t, arr_attr) or [])
            cur = [x for x in cur if x not in rems_list]
            setattr(t, arr_attr, cur)

    add_fb = payload.get("addFeedbackTrailEntry")
    if add_fb:
        cur = list(t.feedback_trail or [])
        cur.append(add_fb)
        t.feedback_trail = cur

    inc = payload.get("incrementFileCount")
    if inc:
        t.file_count = (t.file_count or 0) + int(inc)

    delete_fields = payload.get("deleteFields") or []
    for f in delete_fields:
        m = field_map.get(f)
        if m:
            setattr(t, m, None)

    # Nested feedback.status (Firestore dot notation)
    for k, v in payload.items():
        if k.startswith("feedback."):
            sub = k.split(".", 1)[1]
            cur = dict(t.feedback or {})
            cur[sub] = v
            t.feedback = cur


# ===== Time Entries =====

@router.get("/{task_id}/time_entries")
def list_time_entries(task_id: str, db: Session = Depends(get_db),
                      user: models.User = Depends(auth_lib.get_current_user)):
    rows = db.query(models.TimeEntry).filter(models.TimeEntry.task_id == task_id).all()
    return [time_entry_to_dict(r) for r in rows]


@router.get("/{task_id}/time_entries/{entry_id}")
def get_time_entry(task_id: str, entry_id: str, db: Session = Depends(get_db),
                   user: models.User = Depends(auth_lib.get_current_user)):
    e = db.query(models.TimeEntry).filter(models.TimeEntry.id == entry_id).first()
    if not e:
        raise HTTPException(status_code=404, detail="Entry not found")
    return time_entry_to_dict(e)


@router.post("/{task_id}/time_entries")
def create_time_entry(task_id: str, payload: Dict[str, Any], db: Session = Depends(get_db),
                      user: models.User = Depends(auth_lib.get_current_user)):
    e = models.TimeEntry(
        task_id=task_id,
        user_id=payload.get("userId") or user.id,
        type=payload.get("type") or "work",
        start_time=payload.get("startTime") or _now_ms(),
        end_time=payload.get("endTime"),
        duration_seconds=payload.get("durationSeconds"),
    )
    if payload.get("id"):
        e.id = payload["id"]
    db.add(e)
    db.commit()
    db.refresh(e)
    broadcast(f"tasks/{task_id}/time_entries", "added", time_entry_to_dict(e))
    return time_entry_to_dict(e)


@router.patch("/{task_id}/time_entries/{entry_id}")
def update_time_entry(task_id: str, entry_id: str, payload: Dict[str, Any],
                      db: Session = Depends(get_db),
                      user: models.User = Depends(auth_lib.get_current_user)):
    e = db.query(models.TimeEntry).filter(models.TimeEntry.id == entry_id).first()
    if not e:
        raise HTTPException(status_code=404, detail="Entry not found")
    if "endTime" in payload:
        e.end_time = payload["endTime"]
    if "durationSeconds" in payload:
        e.duration_seconds = payload["durationSeconds"]
    if "type" in payload and payload["type"] is not None:
        e.type = payload["type"]
    if "startTime" in payload:
        e.start_time = payload["startTime"]
    db.commit()
    db.refresh(e)
    broadcast(f"tasks/{task_id}/time_entries", "modified", time_entry_to_dict(e))
    return time_entry_to_dict(e)


@router.delete("/{task_id}/time_entries/{entry_id}")
def delete_time_entry(task_id: str, entry_id: str, db: Session = Depends(get_db),
                      user: models.User = Depends(auth_lib.get_current_user)):
    e = db.query(models.TimeEntry).filter(models.TimeEntry.id == entry_id).first()
    if not e:
        return {"ok": True}
    payload = time_entry_to_dict(e)
    db.delete(e)
    db.commit()
    broadcast(f"tasks/{task_id}/time_entries", "removed", payload)
    return {"ok": True}


@router.get("-time-entries")
def collection_group_time_entries(
    db: Session = Depends(get_db),
    user: models.User = Depends(auth_lib.get_current_user),
    userId: Optional[str] = None,
    limit: int = Query(2000, ge=1, le=5000),
):
    q = db.query(models.TimeEntry)
    if userId:
        q = q.filter(models.TimeEntry.user_id == userId)
    rows = q.limit(limit).all()
    return [time_entry_to_dict(r) for r in rows]


# ===== Task Files =====

@router.get("/{task_id}/files")
def list_task_files(task_id: str, db: Session = Depends(get_db),
                    user: models.User = Depends(auth_lib.get_current_user)):
    rows = db.query(models.TaskFile).filter(models.TaskFile.task_id == task_id).order_by(models.TaskFile.uploaded_at.desc()).all()
    return [task_file_to_dict(r) for r in rows]


@router.post("/{task_id}/files")
def create_task_file(task_id: str, payload: Dict[str, Any], db: Session = Depends(get_db),
                     user: models.User = Depends(auth_lib.get_current_user)):
    f = models.TaskFile(
        task_id=task_id,
        file_type=payload.get("fileType") or "link",
        file_url=payload.get("fileUrl") or "",
        file_name=payload.get("fileName"),
        dimensions=payload.get("dimensions"),
        uploaded_by=payload.get("uploadedBy") or user.id,
        uploaded_by_name=payload.get("uploadedByName") or user.full_name,
        uploaded_at=payload.get("uploadedAt") or _now_ms(),
    )
    if payload.get("id"):
        f.id = payload["id"]
    db.add(f)
    db.commit()
    db.refresh(f)
    broadcast(f"tasks/{task_id}/files", "added", task_file_to_dict(f))
    return task_file_to_dict(f)


@router.delete("/{task_id}/files/{file_id}")
def delete_task_file(task_id: str, file_id: str, db: Session = Depends(get_db),
                     user: models.User = Depends(auth_lib.get_current_user)):
    f = db.query(models.TaskFile).filter(models.TaskFile.id == file_id).first()
    if not f:
        return {"ok": True}
    payload = task_file_to_dict(f)
    db.delete(f)
    db.commit()
    broadcast(f"tasks/{task_id}/files", "removed", payload)
    return {"ok": True}


# ===== Task Collaborators (subcollection) =====

@router.get("/{task_id}/collaborators")
def list_task_collaborators(task_id: str, db: Session = Depends(get_db),
                            user: models.User = Depends(auth_lib.get_current_user)):
    rows = db.query(models.TaskCollaborator).filter(models.TaskCollaborator.task_id == task_id).all()
    return [task_collaborator_to_dict(r) for r in rows]


@router.post("/{task_id}/collaborators")
def add_task_collaborator(task_id: str, payload: Dict[str, Any], db: Session = Depends(get_db),
                          user: models.User = Depends(auth_lib.get_current_user)):
    c = models.TaskCollaborator(
        task_id=task_id,
        designer_id=payload.get("designerId"),
        reason=payload.get("reason"),
        creative_type=payload.get("creativeType"),
        added_by=payload.get("addedBy") or user.id,
        added_at=payload.get("addedAt") or _now_ms(),
    )
    if payload.get("id"):
        c.id = payload["id"]
    db.add(c)
    db.commit()
    db.refresh(c)
    broadcast(f"tasks/{task_id}/collaborators", "added", task_collaborator_to_dict(c))
    return task_collaborator_to_dict(c)


@router.patch("/{task_id}/collaborators/{collab_id}")
def update_task_collaborator(task_id: str, collab_id: str, payload: Dict[str, Any],
                             db: Session = Depends(get_db),
                             user: models.User = Depends(auth_lib.get_current_user)):
    c = db.query(models.TaskCollaborator).filter(models.TaskCollaborator.id == collab_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Collaborator not found")
    field_map = {
        "designerId": "designer_id",
        "reason": "reason",
        "creativeType": "creative_type",
        "addedBy": "added_by",
        "addedAt": "added_at",
        "totalWorkSeconds": "total_work_seconds",
        "totalBreakSeconds": "total_break_seconds",
        "activeEntryId": "active_entry_id",
        "activeEntryStartTime": "active_entry_start_time",
    }
    for k, v in payload.items():
        if k in field_map:
            setattr(c, field_map[k], v)
    db.commit()
    db.refresh(c)
    broadcast(f"tasks/{task_id}/collaborators", "modified", task_collaborator_to_dict(c))
    return task_collaborator_to_dict(c)


@router.delete("/{task_id}/collaborators/{collab_id}")
def remove_task_collaborator(task_id: str, collab_id: str, db: Session = Depends(get_db),
                             user: models.User = Depends(auth_lib.get_current_user)):
    c = db.query(models.TaskCollaborator).filter(models.TaskCollaborator.id == collab_id).first()
    if not c:
        return {"ok": True}
    payload = task_collaborator_to_dict(c)
    db.delete(c)
    db.commit()
    broadcast(f"tasks/{task_id}/collaborators", "removed", payload)
    return {"ok": True}


# ===== Transfers =====

@router.get("/{task_id}/transfers")
def list_transfers(task_id: str, db: Session = Depends(get_db),
                   user: models.User = Depends(auth_lib.get_current_user)):
    rows = db.query(models.Transfer).filter(models.Transfer.task_id == task_id).order_by(models.Transfer.timestamp.desc()).all()
    return [transfer_to_dict(r) for r in rows]


@router.post("/{task_id}/transfers")
def create_transfer(task_id: str, payload: Dict[str, Any], db: Session = Depends(get_db),
                    user: models.User = Depends(auth_lib.get_current_user)):
    tr = models.Transfer(
        task_id=task_id,
        from_user_id=payload.get("fromUserId"),
        to_user_id=payload.get("toUserId"),
        changed_by_id=payload.get("changedById") or user.id,
        reason=payload.get("reason"),
        timestamp=payload.get("timestamp") or _now_ms(),
    )
    if payload.get("id"):
        tr.id = payload["id"]
    db.add(tr)
    db.commit()
    db.refresh(tr)
    broadcast(f"tasks/{task_id}/transfers", "added", transfer_to_dict(tr))
    return transfer_to_dict(tr)
