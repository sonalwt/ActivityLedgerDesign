from datetime import datetime
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from .. import models, auth as auth_lib
from ..database import get_db
from ..serializers import attendance_to_dict
from ..ws import broadcast

router = APIRouter(prefix="/api/attendance", tags=["attendance"])


@router.get("")
def list_attendance(
    db: Session = Depends(get_db),
    user: models.User = Depends(auth_lib.get_current_user),
    userId: Optional[str] = None,
    teamId: Optional[str] = None,
    date: Optional[str] = None,
    orderBy: Optional[str] = "date:desc",
    limit: int = Query(1000, ge=1, le=5000),
):
    q = db.query(models.Attendance)
    if userId:
        q = q.filter(models.Attendance.user_id == userId)
    if teamId:
        q = q.filter(models.Attendance.team_id == teamId)
    if date:
        q = q.filter(models.Attendance.date == date)
    if orderBy:
        try:
            field, direction = orderBy.split(":")
            col = {"date": models.Attendance.date}.get(field)
            if col is not None:
                q = q.order_by(col.desc() if direction == "desc" else col.asc())
        except Exception:
            pass
    rows = q.limit(limit).all()
    return [attendance_to_dict(r) for r in rows]


@router.get("/{att_id}")
def get_attendance(att_id: str, db: Session = Depends(get_db),
                   user: models.User = Depends(auth_lib.get_current_user)):
    a = db.query(models.Attendance).filter(models.Attendance.id == att_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Not found")
    return attendance_to_dict(a)


@router.put("/{att_id}")
def upsert_attendance(att_id: str, payload: Dict[str, Any], db: Session = Depends(get_db),
                      user: models.User = Depends(auth_lib.get_current_user)):
    a = db.query(models.Attendance).filter(models.Attendance.id == att_id).first()
    is_new = a is None
    if is_new:
        a = models.Attendance(id=att_id, user_id=payload.get("userId") or "", date=payload.get("date") or "",
                              status=payload.get("status") or "present")
        db.add(a)
    _apply(a, payload)
    db.commit()
    db.refresh(a)
    broadcast("attendance", "added" if is_new else "modified", attendance_to_dict(a))
    return attendance_to_dict(a)


@router.patch("/{att_id}")
def update_attendance(att_id: str, payload: Dict[str, Any], db: Session = Depends(get_db),
                      user: models.User = Depends(auth_lib.get_current_user)):
    a = db.query(models.Attendance).filter(models.Attendance.id == att_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Not found")
    _apply(a, payload)
    db.commit()
    db.refresh(a)
    broadcast("attendance", "modified", attendance_to_dict(a))
    return attendance_to_dict(a)


def _apply(a: models.Attendance, payload: Dict[str, Any]):
    field_map = {
        "userId": "user_id",
        "userName": "user_name",
        "date": "date",
        "status": "status",
        "loginTime": "login_time",
        "markedBy": "marked_by",
        "role": "role",
        "teamId": "team_id",
    }
    for k, v in payload.items():
        if k in field_map:
            setattr(a, field_map[k], v)
