import uuid
from datetime import datetime
from sqlalchemy import (
    Column, String, Boolean, BigInteger, Integer, Text, ForeignKey,
    DateTime, Index
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import relationship
from .database import Base


def gen_id() -> str:
    return uuid.uuid4().hex


class User(Base):
    __tablename__ = "users"
    id = Column(String(64), primary_key=True, default=gen_id)
    full_name = Column(String(200), nullable=False)
    email = Column(String(256), nullable=False, unique=True, index=True)
    hashed_password = Column(Text, nullable=True)  # nullable for OAuth-only accounts
    auth_provider = Column(String(32), default="password")  # password|google
    role = Column(String(32), nullable=False)  # Admin|Team Leader|Designer
    team_id = Column(String(64), ForeignKey("teams.id", ondelete="SET NULL"), nullable=True)
    pending_team_id = Column(String(64), nullable=True)
    pending_role = Column(String(32), nullable=True)
    status = Column(String(32), default="active")
    is_tag_mode = Column(Boolean, default=False)
    is_logged_in = Column(Boolean, default=False)
    last_active = Column(BigInteger, nullable=True)
    created_at = Column(BigInteger, nullable=False, default=lambda: int(datetime.utcnow().timestamp() * 1000))


class Team(Base):
    __tablename__ = "teams"
    id = Column(String(64), primary_key=True, default=gen_id)
    name = Column(String(200), nullable=False)
    leader_id = Column(String(64), nullable=True)
    member_ids = Column(ARRAY(String), default=list)
    client_ids = Column(ARRAY(String), default=list)


class Client(Base):
    __tablename__ = "clients"
    id = Column(String(64), primary_key=True, default=gen_id)
    name = Column(String(200), nullable=False)


class Project(Base):
    __tablename__ = "projects"
    id = Column(String(64), primary_key=True, default=gen_id)
    name = Column(String(300), nullable=False)
    client_id = Column(String(64), nullable=False)
    team_id = Column(String(64), nullable=False)
    creator_id = Column(String(64), nullable=False)
    collaborator_ids = Column(ARRAY(String), default=list)
    status = Column(String(32), default="active")
    created_at = Column(BigInteger, nullable=False, default=lambda: int(datetime.utcnow().timestamp() * 1000))
    updated_at = Column(BigInteger, nullable=True)

    resources = relationship("ProjectResource", backref="project", cascade="all,delete-orphan")


class ProjectResource(Base):
    __tablename__ = "project_resources"
    id = Column(String(64), primary_key=True, default=gen_id)
    project_id = Column(String(64), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(300), nullable=False)
    url = Column(Text, nullable=True)
    description = Column(Text, nullable=True)
    is_important = Column(Boolean, default=False)
    uploaded_by = Column(String(64), nullable=True)
    uploaded_by_name = Column(String(200), nullable=True)
    uploaded_at = Column(BigInteger, nullable=True)


class Task(Base):
    __tablename__ = "tasks"
    id = Column(String(64), primary_key=True, default=gen_id)
    project_id = Column(String(64), nullable=True)
    creative_id = Column(String(100), nullable=True)
    project_description = Column(Text, default="")
    creative_type = Column(String(64), nullable=False)
    status = Column(String(64), nullable=False)
    new_change = Column(String(32), default="New")
    change_type = Column(String(32), nullable=True)
    creator_id = Column(String(64), nullable=False)
    assignee_id = Column(String(64), nullable=True)
    client_id = Column(String(64), nullable=True)
    team_id = Column(String(64), nullable=True)
    created_at = Column(BigInteger, nullable=False, default=lambda: int(datetime.utcnow().timestamp() * 1000))
    completed_at = Column(BigInteger, nullable=True)
    image_url = Column(Text, nullable=True)
    image_uploaded_at = Column(BigInteger, nullable=True)
    is_favourite = Column(Boolean, default=False)
    last_notified_hour = Column(Integer, default=0)
    tagged_designer_ids = Column(ARRAY(String), default=list)
    total_work_seconds = Column(BigInteger, default=0)
    total_break_seconds = Column(BigInteger, default=0)
    active_entry_id = Column(String(64), nullable=True)
    active_entry_start_time = Column(BigInteger, nullable=True)
    feedback = Column(JSONB, nullable=True)
    feedback_trail = Column(JSONB, default=list)
    collaborator_ids = Column(ARRAY(String), default=list)
    pending_collaborator_ids = Column(ARRAY(String), default=list)
    collaboration_summary = Column(JSONB, default=dict)
    file_count = Column(Integer, default=0)
    open_file_link = Column(Text, nullable=True)

    __table_args__ = (
        Index("ix_tasks_assignee", "assignee_id"),
        Index("ix_tasks_creator", "creator_id"),
        Index("ix_tasks_team", "team_id"),
        Index("ix_tasks_created_at", "created_at"),
    )


class TimeEntry(Base):
    __tablename__ = "time_entries"
    id = Column(String(64), primary_key=True, default=gen_id)
    task_id = Column(String(64), ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(String(64), nullable=False)
    type = Column(String(16), nullable=False)
    start_time = Column(BigInteger, nullable=False)
    end_time = Column(BigInteger, nullable=True)
    duration_seconds = Column(BigInteger, nullable=True)


class Transfer(Base):
    __tablename__ = "transfers"
    id = Column(String(64), primary_key=True, default=gen_id)
    task_id = Column(String(64), ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False)
    from_user_id = Column(String(64), nullable=True)
    to_user_id = Column(String(64), nullable=True)
    changed_by_id = Column(String(64), nullable=True)
    reason = Column(Text, nullable=True)
    timestamp = Column(BigInteger, nullable=False, default=lambda: int(datetime.utcnow().timestamp() * 1000))


class TaskFile(Base):
    __tablename__ = "task_files"
    id = Column(String(64), primary_key=True, default=gen_id)
    task_id = Column(String(64), ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False)
    file_type = Column(String(32), default="link")
    file_url = Column(Text, nullable=False)
    file_name = Column(String(300), nullable=True)
    dimensions = Column(String(64), nullable=True)
    uploaded_by = Column(String(64), nullable=True)
    uploaded_by_name = Column(String(200), nullable=True)
    uploaded_at = Column(BigInteger, nullable=False, default=lambda: int(datetime.utcnow().timestamp() * 1000))


class TaskCollaborator(Base):
    __tablename__ = "task_collaborators"
    id = Column(String(64), primary_key=True, default=gen_id)
    task_id = Column(String(64), ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False)
    designer_id = Column(String(64), nullable=False)
    reason = Column(String(100), nullable=True)
    creative_type = Column(String(64), nullable=True)
    added_by = Column(String(64), nullable=True)
    added_at = Column(BigInteger, nullable=False, default=lambda: int(datetime.utcnow().timestamp() * 1000))
    total_work_seconds = Column(BigInteger, default=0)
    total_break_seconds = Column(BigInteger, default=0)
    active_entry_id = Column(String(64), nullable=True)
    active_entry_start_time = Column(BigInteger, nullable=True)


class Notification(Base):
    __tablename__ = "notifications"
    id = Column(String(64), primary_key=True, default=gen_id)
    type = Column(String(64), nullable=False)
    from_user_id = Column(String(64), nullable=False)
    from_user_name = Column(String(200), nullable=True)
    to_user_id = Column(String(64), nullable=True, index=True)
    task_id = Column(String(64), nullable=True)
    task_name = Column(String(500), nullable=True)
    old_team_id = Column(String(64), nullable=True)
    new_team_id = Column(String(64), nullable=True)
    requested_role = Column(String(32), nullable=True)
    status = Column(String(32), default="unread")
    created_at = Column(BigInteger, nullable=False, default=lambda: int(datetime.utcnow().timestamp() * 1000))
    message = Column(Text, nullable=True)
    collaboration_reason = Column(String(100), nullable=True)
    open_file_link = Column(Text, nullable=True)


class Attendance(Base):
    __tablename__ = "attendance"
    id = Column(String(128), primary_key=True)  # {userId}_{YYYY-MM-DD}
    user_id = Column(String(64), nullable=False, index=True)
    user_name = Column(String(200), nullable=True)
    date = Column(String(16), nullable=False, index=True)
    status = Column(String(32), nullable=False)
    login_time = Column(BigInteger, nullable=True)
    marked_by = Column(String(64), nullable=True)
    role = Column(String(32), nullable=True)
    team_id = Column(String(64), nullable=True)
