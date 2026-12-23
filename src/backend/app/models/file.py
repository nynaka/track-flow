from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.task import utcnow


class FileFolder(Base):
    __tablename__ = "file_folders"
    __table_args__ = (
        Index("idx_file_folders_parent_id", "parent_id"),
        Index("idx_file_folders_deleted_at", "deleted_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    parent_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("file_folders.id", ondelete="SET NULL"),
        nullable=True,
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, default=None
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    parent: Mapped["FileFolder | None"] = relationship(
        "FileFolder", remote_side=[id], back_populates="children"
    )
    children: Mapped[list["FileFolder"]] = relationship(
        "FileFolder",
        back_populates="parent",
        passive_deletes=True,
    )
    files: Mapped[list["StoredFile"]] = relationship(
        "StoredFile",
        back_populates="folder",
        passive_deletes=True,
    )


class StoredFile(Base):
    __tablename__ = "stored_files"
    __table_args__ = (
        Index("idx_stored_files_deleted_at", "deleted_at"),
        Index("idx_stored_files_folder_id", "folder_id"),
        Index("idx_stored_files_sha256_hash", "sha256_hash"),
        Index("idx_stored_files_stored_path", "stored_path"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    folder_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("file_folders.id", ondelete="SET NULL"),
        nullable=True,
        default=None,
    )
    sha256_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    stored_path: Mapped[str] = mapped_column(String(255), nullable=False)
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    content_type: Mapped[str] = mapped_column(String(128), nullable=False)
    file_size: Mapped[int] = mapped_column(Integer, nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, default=None
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )

    folder: Mapped["FileFolder | None"] = relationship("FileFolder", back_populates="files")
    attachments: Mapped[list["WorkItemAttachment"]] = relationship(
        "WorkItemAttachment",
        back_populates="stored_file",
        passive_deletes=True,
    )
    task_attachments: Mapped[list["TaskAttachment"]] = relationship(
        "TaskAttachment",
        back_populates="stored_file",
        passive_deletes=True,
    )
    versions: Mapped[list["StoredFileVersion"]] = relationship(
        "StoredFileVersion",
        back_populates="stored_file",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="StoredFileVersion.version_number.desc()",
    )


class StoredFileVersion(Base):
    __tablename__ = "stored_file_versions"
    __table_args__ = (
        UniqueConstraint("file_id", "version_number", name="uq_stored_file_versions_file_ver"),
        Index("idx_stored_file_versions_file_id", "file_id"),
        Index("idx_stored_file_versions_stored_path", "stored_path"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    file_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("stored_files.id", ondelete="CASCADE"),
        nullable=False,
    )
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    stored_path: Mapped[str] = mapped_column(String(255), nullable=False)
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    content_type: Mapped[str] = mapped_column(String(128), nullable=False)
    file_size: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )

    stored_file: Mapped["StoredFile"] = relationship("StoredFile", back_populates="versions")


class WorkItemAttachment(Base):
    __tablename__ = "work_item_attachments"
    __table_args__ = (
        UniqueConstraint("work_item_id", "file_id", name="uq_work_item_attachments_item_file"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    work_item_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("work_items.id", ondelete="CASCADE"),
        nullable=False,
    )
    file_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("stored_files.id", ondelete="RESTRICT"),
        nullable=False,
    )
    display_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    work_item: Mapped["WorkItem"] = relationship(  # noqa: F821
        "WorkItem", back_populates="attachments"
    )
    stored_file: Mapped["StoredFile"] = relationship("StoredFile", back_populates="attachments")


class TaskAttachment(Base):
    __tablename__ = "task_attachments"
    __table_args__ = (
        UniqueConstraint("task_id", "file_id", name="uq_task_attachments_task_file"),
        Index("idx_task_attachments_task_id", "task_id"),
        Index("idx_task_attachments_file_id", "file_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    task_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("tasks.id", ondelete="CASCADE"),
        nullable=False,
    )
    file_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("stored_files.id", ondelete="RESTRICT"),
        nullable=False,
    )
    display_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    task: Mapped["Task"] = relationship(  # noqa: F821
        "Task", back_populates="attachments"
    )
    stored_file: Mapped["StoredFile"] = relationship(
        "StoredFile", back_populates="task_attachments"
    )
