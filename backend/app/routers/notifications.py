from datetime import datetime
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_, and_
from sqlalchemy.orm import Session

from .. import models, auth as auth_lib
from ..database import get_db
from ..serializers import notification_to_dict
from ..ws import broadcast

router = APIRouter(prefix="/api/notifications", tags=["notifications"])


def _now_ms() -> int:
    return int(datetime.utcnow().timestamp() * 1000)


@router.get("")
def list_notifications(
    db: Session = Depends(get_db),
    user: models.User = Depends(auth_lib.get_current_user),
    toUserId: Optional[str] = None,
    fromUserId: Optional[str] = None,
    newTeamId: Optional[str] = None,
    orFilter: Optional[bool] = True,
    orderBy: Optional[str] = "createdAt:desc",
    limit: int = Query(500, ge=1, le=5000),
):
    q = db.query(models.Notification)
    filters = []
    if toUserId:
        filters.append(models.Notification.to_user_id == toUserId)
    if fromUserId:
        filters.append(models.Notification.from_user_id == fromUserId)
    if newTeamId:
        filters.append(models.Notification.new_team_id == newTeamId)
    if filters:
        q = q.filter(or_(*filters) if orFilter else and_(*filters))
    if orderBy:
        try:
            field, direction = orderBy.split(":")
            col = {"createdAt": models.Notification.created_at}.get(field)
            if col is not None:
                q = q.order_by(col.desc() if direction == "desc" else col.asc())
        except Exception:
            pass
    rows = q.limit(limit).all()
    return [notification_to_dict(r) for r in rows]


@router.post("")
def create_notification(payload: Dict[str, Any], db: Session = Depends(get_db),
                        user: models.User = Depends(auth_lib.get_current_user)):
    n = models.Notification(
        type=payload.get("type"),
        from_user_id=payload.get("fromUserId") or user.id,
        from_user_name=payload.get("fromUserName") or user.full_name,
        to_user_id=payload.get("toUserId"),
        task_id=payload.get("taskId"),
        task_name=payload.get("taskName"),
        old_team_id=payload.get("oldTeamId"),
        new_team_id=payload.get("newTeamId"),
        requested_role=payload.get("requestedRole"),
        status=payload.get("status") or "unread",
        created_at=payload.get("createdAt") or _now_ms(),
        message=payload.get("message"),
        collaboration_reason=payload.get("collaborationReason"),
        open_file_link=payload.get("openFileLink"),
    )
    if payload.get("id"):
        n.id = payload["id"]
    db.add(n)
    db.commit()
    db.refresh(n)
    broadcast("notifications", "added", notification_to_dict(n))
    return notification_to_dict(n)


@router.patch("/{notif_id}")
def update_notification(notif_id: str, payload: Dict[str, Any],
                        db: Session = Depends(get_db),
                        user: models.User = Depends(auth_lib.get_current_user)):
    n = db.query(models.Notification).filter(models.Notification.id == notif_id).first()
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found")
    if "status" in payload and payload["status"] is not None:
        n.status = payload["status"]
    if "message" in payload:
        n.message = payload["message"]
    db.commit()
    db.refresh(n)
    broadcast("notifications", "modified", notification_to_dict(n))
    return notification_to_dict(n)


@router.delete("/{notif_id}")
def delete_notification(notif_id: str, db: Session = Depends(get_db),
                        user: models.User = Depends(auth_lib.get_current_user)):
    n = db.query(models.Notification).filter(models.Notification.id == notif_id).first()
    if not n:
        return {"ok": True}
    payload = notification_to_dict(n)
    db.delete(n)
    db.commit()
    broadcast("notifications", "removed", payload)
    return {"ok": True}
