import hashlib
import io
import json
import mimetypes
import re
import zipfile
from dataclasses import dataclass
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any
from urllib.parse import unquote

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.config import Settings
from app.core.exceptions import AppError
from app.models.comment import TaskComment, WorkItemComment
from app.models.file import StoredFile, TaskAttachment, WorkItemAttachment
from app.models.task import ArchiveState, Priority, Task, TaskStatus, utcnow
from app.models.work_item import WorkItem
from app.schemas.task import TaskZipImportResult
from app.services.file_service import compute_relative_storage_path, sanitize_filename

TASK_EXPORT_METADATA_FILENAME = "task-export.json"

_UNSAFE_PATH_RE = re.compile(r'[\\/:*?"<>|\x00-\x1f]+')
_MERMAID_UNSAFE_RE = re.compile(r"[\r\n]+")

_STATUS_LABELS: dict[str, str] = {
    TaskStatus.NEW.value: "新規",
    TaskStatus.IN_PROGRESS.value: "進行中",
    TaskStatus.COMPLETED.value: "完了",
    TaskStatus.ON_HOLD.value: "中断",
    TaskStatus.DEFERRED.value: "先送り",
}

_PRIORITY_LABELS: dict[str, str] = {
    Priority.HIGHEST.value: "最優先",
    Priority.HIGH.value: "高優先",
    Priority.NORMAL.value: "普通",
    Priority.LOW.value: "低優先",
}


@dataclass
class _ExportAttachmentEntry:
    source_label: str
    source_md_link: str | None
    display_filename: str
    archive_filename: str
    attachment_description: str
    stored_file: StoredFile
    created_at: datetime
    updated_at: datetime
    missing_on_disk: bool


def _sanitize_segment(raw: str, fallback: str, max_len: int = 80) -> str:
    cleaned = _UNSAFE_PATH_RE.sub("_", raw).strip().strip(".")
    if len(cleaned) > max_len:
        cleaned = cleaned[:max_len].strip().strip(".")
    return cleaned or fallback


def _sanitize_filename(raw: str, fallback: str = "file") -> str:
    base = Path(raw.replace("\\", "/")).name
    cleaned = _UNSAFE_PATH_RE.sub("_", base).strip().strip(".")
    return cleaned[:200] or fallback


def _sanitize_mermaid_label(text: str) -> str:
    cleaned = _MERMAID_UNSAFE_RE.sub(" ", text).strip()
    cleaned = cleaned.replace(":", "：").replace(";", "；").replace("#", "＃")
    return cleaned or "無題"


def _escape_md_cell(text: str) -> str:
    return text.replace("|", "\\|").replace("\r\n", "\n").replace("\n", "<br>")


def _encode_md_link(path: str) -> str:
    return (
        path.replace("%", "%25")
        .replace(" ", "%20")
        .replace("(", "%28")
        .replace(")", "%29")
        .replace("#", "%23")
        .replace("?", "%3F")
    )


def _format_datetime(dt: datetime | None) -> str:
    if dt is None:
        return "-"
    return dt.isoformat(timespec="seconds")


def _format_size(num_bytes: int) -> str:
    if num_bytes < 1024:
        return f"{num_bytes} B"
    if num_bytes < 1024 * 1024:
        return f"{num_bytes / 1024:.1f} KB ({num_bytes:,} B)"
    return f"{num_bytes / (1024 * 1024):.2f} MB ({num_bytes:,} B)"


def _format_period(start: date | None, end: date | None) -> str:
    if start is None and end is None:
        return "-"
    return f"{start.isoformat() if start else '-'} 〜 {end.isoformat() if end else '-'}"


def _format_mermaid_span(start: date | None, end: date | None) -> str | None:
    if start is None and end is None:
        return None
    if start is not None and end is not None:
        if start == end:
            return f"{start.isoformat()}, 1d"
        return f"{start.isoformat()}, {end.isoformat()}"
    single = start if start is not None else end
    assert single is not None
    return f"{single.isoformat()}, 1d"


def build_task_folder_name(task: Task) -> str:
    return f"task-{task.id}_{_sanitize_segment(task.title, 'task')}"


def build_export_zip_filename(task: Task) -> str:
    return f"{build_task_folder_name(task)}.zip"


def _build_work_item_filename(index: int, item: WorkItem) -> str:
    return f"{index:02d}_wi-{item.id}_{_sanitize_segment(item.title, 'work_item')}.md"


def _allocate_attachment_filename(
    stored_file: StoredFile,
    display_filename: str,
    file_key_to_name: dict[tuple[int, str], str],
    used_lower: set[str],
) -> tuple[str, bool]:
    sanitized = _sanitize_filename(display_filename or stored_file.original_filename)
    key = (stored_file.id, sanitized.lower())
    if key in file_key_to_name:
        return file_key_to_name[key], False

    candidate = sanitized
    if candidate.lower() in used_lower:
        stem = Path(sanitized).stem
        suffix = Path(sanitized).suffix
        candidate = f"{stem}_file-{stored_file.id}{suffix}"
        counter = 2
        while candidate.lower() in used_lower:
            candidate = f"{stem}_file-{stored_file.id}_{counter}{suffix}"
            counter += 1

    file_key_to_name[key] = candidate
    used_lower.add(candidate.lower())
    return candidate, True


def _render_mermaid_wbs(task: Task, work_item_rel_paths: dict[int, str]) -> str | None:
    sections: list[str] = []
    for idx, wi in enumerate(task.work_items, start=1):
        p_span = _format_mermaid_span(wi.planned_start_date, wi.planned_end_date)
        a_span = _format_mermaid_span(wi.actual_start_date, wi.actual_end_date)
        if p_span is None and a_span is None:
            continue
        rel_link = _encode_md_link(f"./{work_item_rel_paths[wi.id]}")
        lines = [f"    section {idx}. {_sanitize_mermaid_label(wi.title)}"]
        if p_span is not None:
            lines.append(f"    予定 :p_{wi.id}, {p_span}")
            lines.append(f'    click p_{wi.id} href "{rel_link}"')
        if a_span is not None:
            lines.append(f"    実績 :done, a_{wi.id}, {a_span}")
            lines.append(f'    click a_{wi.id} href "{rel_link}"')
        sections.append("\n".join(lines))

    if not sections:
        return None

    header = "\n".join(
        [
            "```mermaid",
            "gantt",
            f"    title {_sanitize_mermaid_label(task.title)} WBS",
            "    dateFormat YYYY-MM-DD",
            "    axisFormat %Y-%m-%d",
        ]
    )
    return header + "\n" + "\n".join(sections) + "\n```"


def _render_work_item_md(
    task: Task,
    wi: WorkItem,
    att_entries: list[_ExportAttachmentEntry],
) -> str:
    priority_label = _PRIORITY_LABELS.get(wi.priority, wi.priority)
    lines: list[str] = [
        f"[← タスクへ戻る: {task.title}](../index.md)",
        "",
        f"# {wi.title}",
        "",
        "## 基本情報",
        "",
        "| 項目 | 内容 |",
        "| --- | --- |",
        f"| 作業項目ID | #{wi.id} |",
        f"| 所属タスク | [#{task.id} {_escape_md_cell(task.title)}](../index.md) |",
        f"| 優先度 | {priority_label} ({wi.priority}) |",
        f"| 予定期間 | {_format_period(wi.planned_start_date, wi.planned_end_date)} |",
        f"| 実績期間 | {_format_period(wi.actual_start_date, wi.actual_end_date)} |",
        f"| 表示順 | {wi.sort_order} |",
        f"| 作成日時 | {_format_datetime(wi.created_at)} |",
        f"| 更新日時 | {_format_datetime(wi.updated_at)} |",
        "",
        "## 作業概要",
        "",
        wi.description.strip() if wi.description.strip() else "（なし）",
        "",
        "## 添付ファイル",
        "",
    ]

    if att_entries:
        lines.append("詳細情報は [添付ファイル詳細一覧](../attachments.md) を参照してください。")
        lines.append("")
        lines.append("| ファイル名 | 説明 | サイズ |")
        lines.append("| --- | --- | --- |")
        for entry in att_entries:
            file_link = _encode_md_link(f"../attachments/{entry.archive_filename}")
            display = _escape_md_cell(entry.display_filename)
            if entry.missing_on_disk:
                name_cell = f"{display}（ファイル実体欠損）"
            else:
                name_cell = f"[{display}]({file_link})"
            desc = _escape_md_cell(entry.attachment_description or "-")
            lines.append(f"| {name_cell} | {desc} | {_format_size(entry.stored_file.file_size)} |")
    else:
        lines.append("添付ファイルはありません。")

    lines.extend(["", "## コメント", ""])
    if wi.comments:
        for idx, comment in enumerate(wi.comments, start=1):
            lines.append(f"### コメント {idx} ({_format_datetime(comment.created_at)})")
            lines.append("")
            lines.append(comment.body.strip() if comment.body.strip() else "（空）")
            lines.append("")
    else:
        lines.append("コメントはありません。")

    return "\n".join(lines).rstrip() + "\n"


def _render_attachments_md(task: Task, entries: list[_ExportAttachmentEntry]) -> str:
    lines: list[str] = [
        f"[← タスクへ戻る: {task.title}](./index.md)",
        "",
        f"# 添付ファイル詳細一覧: {task.title}",
        "",
    ]

    if not entries:
        lines.append("添付ファイルはありません。")
        return "\n".join(lines).rstrip() + "\n"

    lines.extend(
        [
            "## 一覧",
            "",
            "| # | ファイル名 | 添付先 | 添付時の説明 | サイズ | Content-Type |",
            "| --- | --- | --- | --- | --- | --- |",
        ]
    )
    for idx, entry in enumerate(entries, start=1):
        file_link = _encode_md_link(f"./attachments/{entry.archive_filename}")
        display = _escape_md_cell(entry.display_filename)
        if entry.missing_on_disk:
            name_cell = f"{display}（ファイル実体欠損）"
        else:
            name_cell = f"[{display}]({file_link})"
        if entry.source_md_link:
            source_cell = (
                f"[{_escape_md_cell(entry.source_label)}]({_encode_md_link(entry.source_md_link)})"
            )
        else:
            source_cell = _escape_md_cell(entry.source_label)
        desc_cell = _escape_md_cell(entry.attachment_description or "-")
        size_cell = _format_size(entry.stored_file.file_size)
        ctype_cell = _escape_md_cell(entry.stored_file.content_type)
        lines.append(
            f"| {idx} | {name_cell} | {source_cell} | {desc_cell} | {size_cell} | {ctype_cell} |"
        )

    lines.extend(["", "## 詳細情報", ""])
    for idx, entry in enumerate(entries, start=1):
        sf = entry.stored_file
        file_link = _encode_md_link(f"./attachments/{entry.archive_filename}")
        lines.append(f"### {idx}. {entry.display_filename}")
        lines.append("")
        lines.append("| 項目 | 内容 |")
        lines.append("| --- | --- |")
        if entry.missing_on_disk:
            lines.append("| 保存ファイル | 欠損（物理ファイルが存在しません） |")
        else:
            lines.append(
                f"| 保存ファイル | [{_escape_md_cell(entry.archive_filename)}]({file_link}) |"
            )
        if entry.source_md_link:
            src = (
                f"[{_escape_md_cell(entry.source_label)}]({_encode_md_link(entry.source_md_link)})"
            )
        else:
            src = _escape_md_cell(entry.source_label)
        lines.append(f"| 添付先 | {src} |")
        lines.append(f"| 元ファイル名 | {_escape_md_cell(sf.original_filename)} |")
        att_desc = _escape_md_cell(entry.attachment_description or "（なし）")
        lines.append(f"| 添付時の説明 | {att_desc} |")
        lines.append(f"| ファイル共通説明 | {_escape_md_cell(sf.description or '（なし）')} |")
        lines.append(f"| Content-Type | {_escape_md_cell(sf.content_type)} |")
        lines.append(f"| ファイルサイズ | {_format_size(sf.file_size)} |")
        lines.append(f"| SHA-256 | `{sf.sha256_hash}` |")
        lines.append(f"| 添付日時 | {_format_datetime(entry.created_at)} |")
        lines.append(f"| 更新日時 | {_format_datetime(entry.updated_at)} |")
        lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def _render_task_index_md(
    task: Task,
    parent_task: Task | None,
    parent_in_export: bool,
    children: list[Task],
    work_item_rel_paths: dict[int, str],
    task_att_entries: list[_ExportAttachmentEntry],
    total_att_count: int,
) -> str:
    status_label = _STATUS_LABELS.get(task.status, task.status)
    priority_label = _PRIORITY_LABELS.get(task.priority, task.priority)

    if parent_task is None:
        parent_cell = "なし"
    elif parent_in_export:
        parent_cell = f"[#{parent_task.id} {_escape_md_cell(parent_task.title)}](../index.md)"
    else:
        parent_cell = f"#{parent_task.id} {_escape_md_cell(parent_task.title)}"

    lines: list[str] = [
        f"# {task.title}",
        "",
        "## 基本情報",
        "",
        "| 項目 | 内容 |",
        "| --- | --- |",
        f"| タスクID | #{task.id} |",
        f"| ステータス | {status_label} ({task.status}) |",
        f"| 優先度 | {priority_label} ({task.priority}) |",
        f"| 親タスク | {parent_cell} |",
        f"| 作成日時 | {_format_datetime(task.created_at)} |",
        f"| 更新日時 | {_format_datetime(task.updated_at)} |",
        "",
        "## タスク概要",
        "",
        task.description.strip() if task.description.strip() else "（なし）",
        "",
        "## WBS",
        "",
    ]

    if task.work_items:
        mermaid_block = _render_mermaid_wbs(task, work_item_rel_paths)
        if mermaid_block:
            lines.append(mermaid_block)
            lines.append("")
        else:
            lines.append("※ 日程が設定された作業項目がないため、ガントチャートは省略されています。")
            lines.append("")

        lines.extend(
            [
                "### 作業項目一覧",
                "",
                "| # | 作業項目 | 優先度 | 予定期間 | 実績期間 | 添付 | コメント |",
                "| --- | --- | --- | --- | --- | --- | --- |",
            ]
        )
        for idx, wi in enumerate(task.work_items, start=1):
            wi_link = _encode_md_link(f"./{work_item_rel_paths[wi.id]}")
            wi_priority = _PRIORITY_LABELS.get(wi.priority, wi.priority)
            lines.append(
                f"| {idx} | [{_escape_md_cell(wi.title)}]({wi_link}) | {wi_priority} | "
                f"{_format_period(wi.planned_start_date, wi.planned_end_date)} | "
                f"{_format_period(wi.actual_start_date, wi.actual_end_date)} | "
                f"{len(wi.attachments)} | {len(wi.comments)} |"
            )
    else:
        lines.append("作業項目はありません。")

    if children:
        lines.extend(
            [
                "",
                "## 子タスク",
                "",
                "| ID | タスク名 | ステータス | 優先度 |",
                "| --- | --- | --- | --- |",
            ]
        )
        for child in children:
            child_dir = build_task_folder_name(child)
            child_link = _encode_md_link(f"./{child_dir}/index.md")
            c_status = _STATUS_LABELS.get(child.status, child.status)
            c_priority = _PRIORITY_LABELS.get(child.priority, child.priority)
            lines.append(
                f"| #{child.id} | [{_escape_md_cell(child.title)}]({child_link}) | "
                f"{c_status} | {c_priority} |"
            )

    lines.extend(["", "## 添付ファイル", ""])
    lines.append(
        f"詳細情報は [添付ファイル詳細一覧（全 {total_att_count} 件）](./attachments.md) "
        "を参照してください。"
    )
    if task_att_entries:
        lines.append("")
        lines.append("| ファイル名 | 説明 | サイズ |")
        lines.append("| --- | --- | --- |")
        for entry in task_att_entries:
            file_link = _encode_md_link(f"./attachments/{entry.archive_filename}")
            display = _escape_md_cell(entry.display_filename)
            if entry.missing_on_disk:
                name_cell = f"{display}（ファイル実体欠損）"
            else:
                name_cell = f"[{display}]({file_link})"
            desc = _escape_md_cell(entry.attachment_description or "-")
            lines.append(f"| {name_cell} | {desc} | {_format_size(entry.stored_file.file_size)} |")

    lines.extend(["", "## コメント", ""])
    if task.comments:
        for idx, comment in enumerate(task.comments, start=1):
            lines.append(f"### コメント {idx} ({_format_datetime(comment.created_at)})")
            lines.append("")
            lines.append(comment.body.strip() if comment.body.strip() else "（空）")
            lines.append("")
    else:
        lines.append("コメントはありません。")

    return "\n".join(lines).rstrip() + "\n"


def _write_task_subtree(
    zf: zipfile.ZipFile,
    settings: Settings,
    task: Task,
    task_by_id: dict[int, Task],
    children_map: dict[int, list[Task]],
    prefix: str,
    parent_in_export: bool,
    visited: set[int],
    manifest_tasks: list[dict[str, Any]],
) -> None:
    if task.id in visited:
        return
    visited.add(task.id)

    folder_name = build_task_folder_name(task)
    task_dir = f"{prefix}/{folder_name}" if prefix else folder_name

    work_item_rel_paths: dict[int, str] = {}
    for idx, wi in enumerate(task.work_items, start=1):
        work_item_rel_paths[wi.id] = f"work_items/{_build_work_item_filename(idx, wi)}"

    file_key_to_name: dict[tuple[int, str], str] = {}
    used_lower: set[str] = set()
    all_att_entries: list[_ExportAttachmentEntry] = []
    task_att_entries: list[_ExportAttachmentEntry] = []
    wi_att_entries: dict[int, list[_ExportAttachmentEntry]] = {}

    def _register_attachment(
        stored_file: StoredFile,
        display_filename: str,
        description: str,
        created_at: datetime,
        updated_at: datetime,
        source_label: str,
        source_md_link: str | None,
    ) -> _ExportAttachmentEntry:
        archive_name, is_new = _allocate_attachment_filename(
            stored_file, display_filename, file_key_to_name, used_lower
        )
        phys_path = settings.upload_dir / stored_file.stored_path
        missing = not phys_path.is_file()
        if is_new and not missing:
            zf.write(phys_path, arcname=f"{task_dir}/attachments/{archive_name}")
        entry = _ExportAttachmentEntry(
            source_label=source_label,
            source_md_link=source_md_link,
            display_filename=display_filename,
            archive_filename=archive_name,
            attachment_description=description,
            stored_file=stored_file,
            created_at=created_at,
            updated_at=updated_at,
            missing_on_disk=missing,
        )
        all_att_entries.append(entry)
        return entry

    for att in task.attachments:
        entry = _register_attachment(
            stored_file=att.stored_file,
            display_filename=att.display_filename,
            description=att.description,
            created_at=att.created_at,
            updated_at=att.updated_at,
            source_label="タスク本体",
            source_md_link="./index.md",
        )
        task_att_entries.append(entry)

    for wi in task.work_items:
        entries_for_wi: list[_ExportAttachmentEntry] = []
        wi_rel = work_item_rel_paths[wi.id]
        for att in wi.attachments:
            entry = _register_attachment(
                stored_file=att.stored_file,
                display_filename=att.display_filename,
                description=att.description,
                created_at=att.created_at,
                updated_at=att.updated_at,
                source_label=f"作業項目: {wi.title}",
                source_md_link=f"./{wi_rel}",
            )
            entries_for_wi.append(entry)
        wi_att_entries[wi.id] = entries_for_wi

    # Record lossless metadata for task ZIP import
    def _serialize_att_meta(entry: _ExportAttachmentEntry) -> dict[str, Any]:
        return {
            "display_filename": entry.display_filename,
            "description": entry.attachment_description,
            "archive_path": (
                None
                if entry.missing_on_disk
                else f"{task_dir}/attachments/{entry.archive_filename}"
            ),
            "original_filename": entry.stored_file.original_filename,
            "file_description": entry.stored_file.description,
            "content_type": entry.stored_file.content_type,
            "sha256_hash": entry.stored_file.sha256_hash,
            "created_at": entry.created_at.isoformat(),
            "updated_at": entry.updated_at.isoformat(),
        }

    manifest_tasks.append(
        {
            "id": task.id,
            "parent_id": task.parent_id if parent_in_export else None,
            "title": task.title,
            "description": task.description,
            "status": task.status,
            "priority": task.priority,
            "archive_state": task.archive_state,
            "sort_order": task.sort_order,
            "created_at": task.created_at.isoformat(),
            "updated_at": task.updated_at.isoformat(),
            "comments": [
                {
                    "body": c.body,
                    "created_at": c.created_at.isoformat(),
                    "updated_at": c.updated_at.isoformat(),
                }
                for c in task.comments
            ],
            "attachments": [_serialize_att_meta(e) for e in task_att_entries],
            "work_items": [
                {
                    "id": wi.id,
                    "title": wi.title,
                    "description": wi.description,
                    "priority": wi.priority,
                    "planned_start_date": (
                        wi.planned_start_date.isoformat() if wi.planned_start_date else None
                    ),
                    "planned_end_date": (
                        wi.planned_end_date.isoformat() if wi.planned_end_date else None
                    ),
                    "actual_start_date": (
                        wi.actual_start_date.isoformat() if wi.actual_start_date else None
                    ),
                    "actual_end_date": (
                        wi.actual_end_date.isoformat() if wi.actual_end_date else None
                    ),
                    "progress": wi.progress,
                    "sort_order": wi.sort_order,
                    "created_at": wi.created_at.isoformat(),
                    "updated_at": wi.updated_at.isoformat(),
                    "comments": [
                        {
                            "body": c.body,
                            "created_at": c.created_at.isoformat(),
                            "updated_at": c.updated_at.isoformat(),
                        }
                        for c in wi.comments
                    ],
                    "attachments": [_serialize_att_meta(e) for e in wi_att_entries[wi.id]],
                }
                for wi in task.work_items
            ],
        }
    )

    # Write work item detail markdown files
    for wi in task.work_items:
        wi_md = _render_work_item_md(task, wi, wi_att_entries[wi.id])
        zf.writestr(f"{task_dir}/{work_item_rel_paths[wi.id]}", wi_md.encode("utf-8"))

    # Write attachments.md
    attachments_md = _render_attachments_md(task, all_att_entries)
    zf.writestr(f"{task_dir}/attachments.md", attachments_md.encode("utf-8"))

    # Write index.md
    children = children_map.get(task.id, [])
    parent_task = task_by_id.get(task.parent_id) if task.parent_id is not None else None
    index_md = _render_task_index_md(
        task=task,
        parent_task=parent_task,
        parent_in_export=parent_in_export,
        children=children,
        work_item_rel_paths=work_item_rel_paths,
        task_att_entries=task_att_entries,
        total_att_count=len(all_att_entries),
    )
    zf.writestr(f"{task_dir}/index.md", index_md.encode("utf-8"))

    # Recurse into child tasks
    for child in children:
        _write_task_subtree(
            zf=zf,
            settings=settings,
            task=child,
            task_by_id=task_by_id,
            children_map=children_map,
            prefix=task_dir,
            parent_in_export=True,
            visited=visited,
            manifest_tasks=manifest_tasks,
        )


def build_task_export_zip(db: Session, settings: Settings, task_id: int) -> tuple[bytes, str]:
    stmt = (
        select(Task)
        .options(
            selectinload(Task.comments),
            selectinload(Task.attachments).selectinload(TaskAttachment.stored_file),
            selectinload(Task.work_items).selectinload(WorkItem.comments),
            selectinload(Task.work_items)
            .selectinload(WorkItem.attachments)
            .selectinload(WorkItemAttachment.stored_file),
        )
        .order_by(Task.id)
    )
    all_tasks = db.scalars(stmt).all()
    task_by_id = {t.id: t for t in all_tasks}
    root_task = task_by_id.get(task_id)
    if root_task is None:
        raise AppError(
            status_code=404,
            code="TASK_NOT_FOUND",
            message="指定されたタスクが見つかりません。",
            details={"task_id": task_id},
        )

    children_map: dict[int, list[Task]] = {}
    for t in all_tasks:
        if t.parent_id is not None:
            children_map.setdefault(t.parent_id, []).append(t)

    manifest_tasks: list[dict[str, Any]] = []
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        _write_task_subtree(
            zf=zf,
            settings=settings,
            task=root_task,
            task_by_id=task_by_id,
            children_map=children_map,
            prefix="",
            parent_in_export=False,
            visited=set(),
            manifest_tasks=manifest_tasks,
        )
        metadata_payload = {
            "format_version": "1.0",
            "root_task_id": root_task.id,
            "tasks": manifest_tasks,
        }
        zf.writestr(
            TASK_EXPORT_METADATA_FILENAME,
            json.dumps(metadata_payload, ensure_ascii=False, indent=2).encode("utf-8"),
        )

    return buf.getvalue(), build_export_zip_filename(root_task)


def _parse_iso_datetime(raw: str | None) -> datetime | None:
    if not raw or raw.strip() in {"-", ""}:
        return None
    try:
        dt = datetime.fromisoformat(raw.strip())
        if dt.tzinfo is None:
            return dt.replace(tzinfo=UTC)
        return dt.astimezone(UTC)
    except ValueError:
        return None


def _parse_iso_date(raw: str | None) -> date | None:
    if not raw or raw.strip() in {"-", ""}:
        return None
    try:
        return date.fromisoformat(raw.strip())
    except ValueError:
        return None


def _parse_enum_from_cell(cell: str, enum_cls: type[TaskStatus] | type[Priority], default: Any):
    match = re.search(r"\(([a-z_]+)\)", cell)
    if match:
        val = match.group(1)
        try:
            return enum_cls(val)
        except ValueError:
            pass
    return default


def _extract_markdown_section(md: str, heading: str) -> str:
    pattern = re.compile(
        rf"^## {re.escape(heading)}\s*$\n(.*?)(?=^## |\Z)",
        re.MULTILINE | re.DOTALL,
    )
    match = pattern.search(md)
    return match.group(1).strip() if match else ""


def _parse_table_kv(section: str) -> dict[str, str]:
    kv: dict[str, str] = {}
    for line in section.splitlines():
        line = line.strip()
        if not line.startswith("|") or line.startswith("| ---"):
            continue
        parts = [p.strip() for p in line.strip("|").split("|")]
        if len(parts) >= 2 and parts[0] != "項目":
            kv[parts[0]] = parts[1]
    return kv


def _parse_comments_section(section: str) -> list[dict[str, Any]]:
    if not section or section == "コメントはありません。":
        return []
    comments: list[dict[str, Any]] = []
    pattern = re.compile(
        r"^### コメント \d+ \(([^)]*)\)\s*$\n(.*?)(?=^### コメント |\Z)",
        re.MULTILINE | re.DOTALL,
    )
    for m in pattern.finditer(section):
        ts = m.group(1).strip()
        body = m.group(2).strip()
        if body and body != "（空）":
            comments.append({"body": body, "created_at": ts, "updated_at": ts})
    return comments


def _parse_attachment_table(section: str, task_dir: str) -> list[dict[str, Any]]:
    entries: list[dict[str, Any]] = []
    for line in section.splitlines():
        line = line.strip()
        if not line.startswith("|") or line.startswith("| ---") or "| ファイル名 |" in line:
            continue
        parts = [p.strip() for p in line.strip("|").split("|")]
        if len(parts) < 2:
            continue
        name_cell, desc_cell = parts[0], parts[1]
        link_match = re.match(r"\[(.+?)\]\((.+?)\)", name_cell)
        if not link_match:
            continue
        display_name = link_match.group(1).replace("\\|", "|")
        rel_href = unquote(link_match.group(2))
        archive_filename = Path(rel_href).name
        archive_path = f"{task_dir}/attachments/{archive_filename}"
        desc = "" if desc_cell == "-" else desc_cell.replace("<br>", "\n").replace("\\|", "|")
        ctype = mimetypes.guess_type(display_name)[0] or "application/octet-stream"
        entries.append(
            {
                "display_filename": display_name,
                "description": desc,
                "archive_path": archive_path,
                "original_filename": display_name,
                "file_description": desc,
                "content_type": ctype,
            }
        )
    return entries


def _parse_legacy_markdown_zip(zf: zipfile.ZipFile) -> tuple[int, list[dict[str, Any]]]:
    index_paths = sorted(
        [n for n in zf.namelist() if n.endswith("/index.md") and not n.startswith("__MACOSX/")],
        key=lambda p: (p.count("/"), p),
    )
    if not index_paths:
        raise AppError(
            status_code=400,
            code="INVALID_ARCHIVE",
            message="タスクエクスポート形式の index.md が見つかりません。",
        )

    dir_to_id: dict[str, int] = {}
    parsed_tasks: list[dict[str, Any]] = []

    for idx, index_path in enumerate(index_paths, start=1):
        task_dir = index_path[: -len("/index.md")]
        dir_to_id[task_dir] = idx

    for idx, index_path in enumerate(index_paths, start=1):
        task_dir = index_path[: -len("/index.md")]
        parent_dir = task_dir.rsplit("/", 1)[0] if "/" in task_dir else ""
        parent_id = dir_to_id.get(parent_dir)

        md = zf.read(index_path).decode("utf-8", errors="replace")
        title_match = re.search(r"^# (.+)$", md, re.MULTILINE)
        title = title_match.group(1).strip() if title_match else Path(task_dir).name

        basic_kv = _parse_table_kv(_extract_markdown_section(md, "基本情報"))
        status_enum = _parse_enum_from_cell(
            basic_kv.get("ステータス", ""), TaskStatus, TaskStatus.NEW
        )
        priority_enum = _parse_enum_from_cell(
            basic_kv.get("優先度", ""), Priority, Priority.NORMAL
        )
        desc = _extract_markdown_section(md, "タスク概要")
        if desc == "（なし）":
            desc = ""

        task_comments = _parse_comments_section(_extract_markdown_section(md, "コメント"))
        task_attachments = _parse_attachment_table(
            _extract_markdown_section(md, "添付ファイル"), task_dir
        )

        # Parse work_items/*.md under this task_dir
        wi_prefix = f"{task_dir}/work_items/"
        wi_paths = sorted(
            n for n in zf.namelist() if n.startswith(wi_prefix) and n.endswith(".md")
        )
        work_items: list[dict[str, Any]] = []
        for wi_idx, wi_path in enumerate(wi_paths):
            wi_md = zf.read(wi_path).decode("utf-8", errors="replace")
            wi_title_m = re.search(r"^# (.+)$", wi_md, re.MULTILINE)
            wi_title = wi_title_m.group(1).strip() if wi_title_m else Path(wi_path).stem
            wi_kv = _parse_table_kv(_extract_markdown_section(wi_md, "基本情報"))
            wi_prio = _parse_enum_from_cell(
                wi_kv.get("優先度", ""), Priority, Priority.NORMAL
            )
            planned_parts = [p.strip() for p in wi_kv.get("予定期間", "-").split("〜")]
            actual_parts = [p.strip() for p in wi_kv.get("実績期間", "-").split("〜")]
            wi_desc = _extract_markdown_section(wi_md, "作業概要")
            if wi_desc == "（なし）":
                wi_desc = ""
            work_items.append(
                {
                    "title": wi_title,
                    "description": wi_desc,
                    "priority": wi_prio.value,
                    "planned_start_date": planned_parts[0] if len(planned_parts) == 2 else None,
                    "planned_end_date": planned_parts[1] if len(planned_parts) == 2 else None,
                    "actual_start_date": actual_parts[0] if len(actual_parts) == 2 else None,
                    "actual_end_date": actual_parts[1] if len(actual_parts) == 2 else None,
                    "sort_order": wi_idx,
                    "created_at": wi_kv.get("作成日時"),
                    "updated_at": wi_kv.get("更新日時"),
                    "comments": _parse_comments_section(
                        _extract_markdown_section(wi_md, "コメント")
                    ),
                    "attachments": _parse_attachment_table(
                        _extract_markdown_section(wi_md, "添付ファイル"), task_dir
                    ),
                }
            )

        parsed_tasks.append(
            {
                "id": idx,
                "parent_id": parent_id,
                "title": title,
                "description": desc,
                "status": status_enum.value,
                "priority": priority_enum.value,
                "archive_state": ArchiveState.ACTIVE.value,
                "created_at": basic_kv.get("作成日時"),
                "updated_at": basic_kv.get("更新日時"),
                "comments": task_comments,
                "attachments": task_attachments,
                "work_items": work_items,
            }
        )

    return 1, parsed_tasks


def _validate_zip_safety(zf: zipfile.ZipFile, settings: Settings) -> None:
    infos = zf.infolist()
    if len(infos) > settings.max_import_entries:
        raise AppError(
            status_code=413,
            code="ARCHIVE_TOO_MANY_ENTRIES",
            message="ZIP 内のファイル数が上限を超えています。",
        )
    total_size = 0
    for info in infos:
        if info.filename.startswith("/") or ".." in Path(info.filename).parts:
            raise AppError(
                status_code=400,
                code="INVALID_ARCHIVE_PATH",
                message="不正なファイルパスを含む ZIP はインポートできません。",
            )
        total_size += info.file_size
        if total_size > settings.max_import_uncompressed_bytes:
            raise AppError(
                status_code=413,
                code="ARCHIVE_TOO_LARGE",
                message="ZIP の展開後サイズが上限を超えています。",
            )


def _store_or_reuse_file(
    db: Session,
    settings: Settings,
    raw_bytes: bytes,
    original_filename: str,
    description: str,
    content_type: str,
    hash_cache: dict[str, StoredFile],
) -> tuple[StoredFile, bool]:
    sha256_hash = hashlib.sha256(raw_bytes).hexdigest()
    cached = hash_cache.get(sha256_hash)
    if cached is not None:
        return cached, True

    existing = db.scalars(
        select(StoredFile).where(StoredFile.sha256_hash == sha256_hash)
    ).first()
    if existing is not None:
        hash_cache[sha256_hash] = existing
        return existing, True

    rel_path = compute_relative_storage_path(sha256_hash)
    dest_path = settings.upload_dir / rel_path
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    if not dest_path.exists():
        dest_path.write_bytes(raw_bytes)

    stored = StoredFile(
        sha256_hash=sha256_hash,
        stored_path=rel_path,
        original_filename=sanitize_filename(original_filename),
        description=description,
        content_type=content_type or "application/octet-stream",
        file_size=len(raw_bytes),
    )
    db.add(stored)
    db.flush()
    hash_cache[sha256_hash] = stored
    return stored, False


def import_task_from_zip(
    db: Session,
    settings: Settings,
    zip_bytes: bytes,
    parent_id: int | None = None,
) -> TaskZipImportResult:
    if parent_id is not None and db.get(Task, parent_id) is None:
        raise AppError(
            status_code=404,
            code="TASK_NOT_FOUND",
            message="指定された親タスクが見つかりません。",
            details={"parent_id": parent_id},
        )

    try:
        zf = zipfile.ZipFile(io.BytesIO(zip_bytes), "r")
    except zipfile.BadZipFile as exc:
        raise AppError(
            status_code=400,
            code="INVALID_ARCHIVE",
            message="有効な ZIP ファイルではありません。",
        ) from exc

    with zf:
        _validate_zip_safety(zf, settings)
        names = set(zf.namelist())
        warnings: list[str] = []

        if TASK_EXPORT_METADATA_FILENAME in names:
            try:
                meta = json.loads(zf.read(TASK_EXPORT_METADATA_FILENAME).decode("utf-8"))
                raw_tasks = meta.get("tasks", [])
                root_old_id = meta.get("root_task_id")
            except (UnicodeDecodeError, json.JSONDecodeError, AttributeError) as exc:
                raise AppError(
                    status_code=400,
                    code="INVALID_ARCHIVE",
                    message="タスクエクスポートメタデータの読み込みに失敗しました。",
                ) from exc
            if not raw_tasks:
                raise AppError(
                    status_code=400,
                    code="INVALID_ARCHIVE",
                    message="インポート対象のタスクが含まれていません。",
                )
        else:
            root_old_id, raw_tasks = _parse_legacy_markdown_zip(zf)

        old_to_new_task: dict[int, Task] = {}
        hash_cache: dict[str, StoredFile] = {}
        imported_work_items = 0
        imported_comments = 0
        imported_attachments = 0
        reused_files = 0
        now = utcnow()

        # Pass 1: Create tasks (parents first by keeping export order, remap parent_id after)
        for t_data in raw_tasks:
            status_val = t_data.get("status", TaskStatus.NEW.value)
            try:
                status_enum = TaskStatus(status_val)
            except ValueError:
                status_enum = TaskStatus.NEW

            prio_val = t_data.get("priority", Priority.NORMAL.value)
            try:
                prio_enum = Priority(prio_val)
            except ValueError:
                prio_enum = Priority.NORMAL

            arch_val = t_data.get("archive_state", ArchiveState.ACTIVE.value)
            try:
                arch_enum = ArchiveState(arch_val)
            except ValueError:
                arch_enum = ArchiveState.ACTIVE

            created_dt = _parse_iso_datetime(t_data.get("created_at")) or now
            updated_dt = _parse_iso_datetime(t_data.get("updated_at")) or created_dt

            task_model = Task(
                parent_id=None,
                title=str(t_data.get("title") or "無題タスク")[:255],
                description=str(t_data.get("description") or ""),
                status=status_enum.value,
                priority=prio_enum.value,
                archive_state=arch_enum.value,
                created_at=created_dt,
                updated_at=updated_dt,
            )
            db.add(task_model)
            db.flush()
            old_to_new_task[int(t_data["id"])] = task_model

        # Pass 2: Wire parent relationships
        for t_data in raw_tasks:
            old_id = int(t_data["id"])
            old_parent = t_data.get("parent_id")
            task_model = old_to_new_task[old_id]
            if old_parent is not None and int(old_parent) in old_to_new_task:
                task_model.parent_id = old_to_new_task[int(old_parent)].id
            elif old_id == root_old_id or old_parent is None:
                task_model.parent_id = parent_id

        # Pass 3: Comments, attachments, work items
        for t_data in raw_tasks:
            task_model = old_to_new_task[int(t_data["id"])]

            for c_data in t_data.get("comments", []):
                body = str(c_data.get("body") or "").strip()
                if not body:
                    continue
                c_created = _parse_iso_datetime(c_data.get("created_at")) or now
                c_updated = _parse_iso_datetime(c_data.get("updated_at")) or c_created
                db.add(
                    TaskComment(
                        task_id=task_model.id,
                        body=body,
                        created_at=c_created,
                        updated_at=c_updated,
                    )
                )
                imported_comments += 1

            seen_task_files: set[int] = set()
            for a_data in t_data.get("attachments", []):
                arc_path = a_data.get("archive_path")
                if not arc_path or arc_path not in names:
                    warnings.append(
                        "タスク添付ファイルが見つかりませんでした: "
                        f"{a_data.get('display_filename')}"
                    )
                    continue
                stored, reused = _store_or_reuse_file(
                    db=db,
                    settings=settings,
                    raw_bytes=zf.read(arc_path),
                    original_filename=a_data.get("original_filename")
                    or a_data.get("display_filename")
                    or Path(arc_path).name,
                    description=str(a_data.get("file_description") or ""),
                    content_type=str(a_data.get("content_type") or "application/octet-stream"),
                    hash_cache=hash_cache,
                )
                if reused:
                    reused_files += 1
                if stored.id in seen_task_files:
                    continue
                seen_task_files.add(stored.id)
                a_created = _parse_iso_datetime(a_data.get("created_at")) or now
                a_updated = _parse_iso_datetime(a_data.get("updated_at")) or a_created
                db.add(
                    TaskAttachment(
                        task_id=task_model.id,
                        file_id=stored.id,
                        display_filename=sanitize_filename(
                            a_data.get("display_filename") or stored.original_filename
                        ),
                        description=str(a_data.get("description") or ""),
                        created_at=a_created,
                        updated_at=a_updated,
                    )
                )
                imported_attachments += 1

            for wi_idx, wi_data in enumerate(t_data.get("work_items", [])):
                try:
                    wi_prio = Priority(wi_data.get("priority", Priority.NORMAL.value))
                except ValueError:
                    wi_prio = Priority.NORMAL
                p_start = _parse_iso_date(wi_data.get("planned_start_date"))
                p_end = _parse_iso_date(wi_data.get("planned_end_date"))
                if p_start and p_end and p_start > p_end:
                    p_start, p_end = p_end, p_start
                a_start = _parse_iso_date(wi_data.get("actual_start_date"))
                a_end = _parse_iso_date(wi_data.get("actual_end_date"))
                if a_start and a_end and a_start > a_end:
                    a_start, a_end = a_end, a_start

                wi_created = _parse_iso_datetime(wi_data.get("created_at")) or now
                wi_updated = _parse_iso_datetime(wi_data.get("updated_at")) or wi_created
                raw_progress = wi_data.get("progress", 0)
                try:
                    wi_progress = max(0, min(100, int(raw_progress)))
                except (TypeError, ValueError):
                    wi_progress = 0
                wi_model = WorkItem(
                    task_id=task_model.id,
                    title=str(wi_data.get("title") or "無題作業")[:255],
                    description=str(wi_data.get("description") or ""),
                    priority=wi_prio.value,
                    planned_start_date=p_start,
                    planned_end_date=p_end,
                    actual_start_date=a_start,
                    actual_end_date=a_end,
                    progress=wi_progress,
                    sort_order=int(wi_data.get("sort_order", wi_idx)),
                    created_at=wi_created,
                    updated_at=wi_updated,
                )
                db.add(wi_model)
                db.flush()
                imported_work_items += 1

                for c_data in wi_data.get("comments", []):
                    body = str(c_data.get("body") or "").strip()
                    if not body:
                        continue
                    c_created = _parse_iso_datetime(c_data.get("created_at")) or now
                    c_updated = _parse_iso_datetime(c_data.get("updated_at")) or c_created
                    db.add(
                        WorkItemComment(
                            work_item_id=wi_model.id,
                            body=body,
                            created_at=c_created,
                            updated_at=c_updated,
                        )
                    )
                    imported_comments += 1

                seen_wi_files: set[int] = set()
                for a_data in wi_data.get("attachments", []):
                    arc_path = a_data.get("archive_path")
                    if not arc_path or arc_path not in names:
                        warnings.append(
                            f"作業項目添付ファイルが見つかりませんでした: "
                            f"{a_data.get('display_filename')}"
                        )
                        continue
                    stored, reused = _store_or_reuse_file(
                        db=db,
                        settings=settings,
                        raw_bytes=zf.read(arc_path),
                        original_filename=a_data.get("original_filename")
                        or a_data.get("display_filename")
                        or Path(arc_path).name,
                        description=str(a_data.get("file_description") or ""),
                        content_type=str(a_data.get("content_type") or "application/octet-stream"),
                        hash_cache=hash_cache,
                    )
                    if reused:
                        reused_files += 1
                    if stored.id in seen_wi_files:
                        continue
                    seen_wi_files.add(stored.id)
                    a_created = _parse_iso_datetime(a_data.get("created_at")) or now
                    a_updated = _parse_iso_datetime(a_data.get("updated_at")) or a_created
                    db.add(
                        WorkItemAttachment(
                            work_item_id=wi_model.id,
                            file_id=stored.id,
                            display_filename=sanitize_filename(
                                a_data.get("display_filename") or stored.original_filename
                            ),
                            description=str(a_data.get("description") or ""),
                            created_at=a_created,
                            updated_at=a_updated,
                        )
                    )
                    imported_attachments += 1

        db.commit()

        root_model = old_to_new_task.get(root_old_id) or next(iter(old_to_new_task.values()))
        return TaskZipImportResult(
            root_task_id=root_model.id,
            root_task_title=root_model.title,
            imported_tasks=len(old_to_new_task),
            imported_work_items=imported_work_items,
            imported_comments=imported_comments,
            imported_attachments=imported_attachments,
            reused_files=reused_files,
            warnings=warnings,
        )
