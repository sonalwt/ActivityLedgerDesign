from datetime import datetime
from typing import Optional, List, Any, Dict

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_, and_
from sqlalchemy.orm import Session

from .. import models, schemas, auth as auth_lib
from ..database import get_db
from ..serializers import user_to_dict
from ..ws import broadcast

router = APIRouter(prefix="/api/users", tags=["users"])


def _now_ms() -> int:
    return int(datetime.utcnow().timestamp() * 1000)


@router.get("")
def list_users(
    db: Session = Depends(get_db),
    user: models.User = Depends(auth_lib.get_current_user),
    teamId: Optional[str] = None,
    role: Optional[str] = None,
    isTagMode: Optional[bool] = None,
    isLoggedIn: Optional[bool] = None,
    limit: int = Query(500, ge=1, le=2000),
    orderBy: Optional[str] = None,  # e.g. "lastActive:desc"
):
    q = db.query(models.User)
    if teamId is not None:
        q = q.filter(models.User.team_id == teamId)
    if role is not None:
        q = q.filter(models.User.role == role)
    if isTagMode is not None:
        q = q.filter(models.User.is_tag_mode == isTagMode)
    if isLoggedIn is not None:
        q = q.filter(models.User.is_logged_in == isLoggedIn)
    if orderBy:
        try:
            field, direction = orderBy.split(":")
            colmap = {"lastActive": models.User.last_active, "createdAt": models.User.created_at}
            col = colmap.get(field)
            if col is not None:
                q = q.order_by(col.desc() if direction == "desc" else col.asc())
        except Exception:
            pass
    rows = q.limit(limit).all()
    return [user_to_dict(r) for r in rows]


@router.get("/{user_id}")
def get_user(user_id: str, db: Session = Depends(get_db), user: models.User = Depends(auth_lib.get_current_user)):
    target = db.query(models.User).filter(models.User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    return user_to_dict(target)


@router.put("/{user_id}")
def upsert_user(user_id: str, payload: Dict[str, Any], db: Session = Depends(get_db),
                user: models.User = Depends(auth_lib.get_current_user)):
    """setDoc semantics — overwrite full doc."""
    target = db.query(models.User).filter(models.User.id == user_id).first()
    is_new = target is None
    if is_new:
        target = models.User(id=user_id)
        db.add(target)
    for k, v in (payload or {}).items():
        _apply_user_field(target, k, v)
    db.commit()
    db.refresh(target)
    broadcast("users", "added" if is_new else "modified", user_to_dict(target))
    return user_to_dict(target)


@router.patch("/{user_id}")
def update_user(user_id: str, payload: Dict[str, Any], db: Session = Depends(get_db),
                user: models.User = Depends(auth_lib.get_current_user)):
    target = db.query(models.User).filter(models.User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    for k, v in (payload or {}).items():
        _apply_user_field(target, k, v)
    db.commit()
    db.refresh(target)
    broadcast("users", "modified", user_to_dict(target))
    return user_to_dict(target)


def _apply_user_field(u: models.User, key: str, value: Any):
    mapping = {
        "fullName": "full_name",
        "email": "email",
        "role": "role",
        "teamId": "team_id",
        "pendingTeamId": "pending_team_id",
        "pendingRole": "pending_role",
        "status": "status",
        "isTagMode": "is_tag_mode",
        "isLoggedIn": "is_logged_in",
        "lastActive": "last_active",
        "createdAt": "created_at",
    }
    if key in mapping:
        setattr(u, mapping[key], value)
