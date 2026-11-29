from datetime import date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.exceptions import AppError
from app.models.file import TaskAttachment, WorkItemAttachment
from app.models.task import Priority, Task, TaskStatus
from app.models.work_item import WorkItem
from app.schemas.comment import TaskCommentRead, WorkItemCommentRead
from app.schemas.file import AttachmentRead, TaskAttachmentRead
from app.schemas.report import (
    PeriodReportResponse,
    PeriodReportSummary,
    PeriodReportTask,
    PeriodReportWorkItem,
)
from app.schemas.task import TaskAncestor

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


def _date_range_overlaps(
    start: date | None,
    end: date | None,
    date_from: date,
    date_to: date,
) -> bool:
    if start is None and end is None:
        return False
    s = start if start is not None else end
    e = end if end is not None else start
    assert s is not None and e is not None
    return s <= date_to and e >= date_from


def _dt_in_period(
    dt: datetime | None,
    date_from: date,
    date_to: date,
    tz_offset_minutes: int,
) -> bool:
    if dt is None:
        return False
    local_date = (dt + timedelta(minutes=tz_offset_minutes)).date()
    return date_from <= local_date <= date_to


def _serialize_wi_attachment(att: WorkItemAttachment) -> AttachmentRead:
    return AttachmentRead(
        id=att.id,
        work_item_id=att.work_item_id,
        file_id=att.file_id,
        display_filename=att.display_filename,
        description=att.description,
        sha256_hash=att.stored_file.sha256_hash,
        content_type=att.stored_file.content_type,
        file_size=att.stored_file.file_size,
        deduplicated=False,
        created_at=att.created_at,
        updated_at=att.updated_at,
    )


def _serialize_task_attachment(att: TaskAttachment) -> TaskAttachmentRead:
    return TaskAttachmentRead(
        id=att.id,
        task_id=att.task_id,
        file_id=att.file_id,
        display_filename=att.display_filename,
        description=att.description,
        sha256_hash=att.stored_file.sha256_hash,
        content_type=att.stored_file.content_type,
        file_size=att.stored_file.file_size,
        deduplicated=False,
        created_at=att.created_at,
        updated_at=att.updated_at,
    )


def _build_ancestors(task: Task, task_by_id: dict[int, Task]) -> list[TaskAncestor]:
    ancestors: list[TaskAncestor] = []
    visited: set[int] = {task.id}
    curr_parent_id = task.parent_id
    while curr_parent_id is not None and curr_parent_id not in visited:
        visited.add(curr_parent_id)
        parent = task_by_id.get(curr_parent_id)
        if parent is None:
            break
        ancestors.append(
            TaskAncestor(id=parent.id, title=parent.title, status=TaskStatus(parent.status))
        )
        curr_parent_id = parent.parent_id
    ancestors.reverse()
    return ancestors


def build_period_report(
    db: Session,
    date_from: date,
    date_to: date,
    period_label: str | None = None,
    tz_offset_minutes: int = 0,
) -> PeriodReportResponse:
    if date_from > date_to:
        raise AppError(
            status_code=400,
            code="INVALID_DATE_RANGE",
            message="開始日は終了日以前の日付を指定してください。",
            details={"date_from": date_from.isoformat(), "date_to": date_to.isoformat()},
        )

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

    report_tasks: list[PeriodReportTask] = []
    for task in all_tasks:
        matched_work_items: list[PeriodReportWorkItem] = []
        for wi in task.work_items:
            wi_reasons: list[str] = []
            has_actual = wi.actual_start_date is not None or wi.actual_end_date is not None
            if has_actual:
                if _date_range_overlaps(
                    wi.actual_start_date, wi.actual_end_date, date_from, date_to
                ):
                    wi_reasons.append("実績期間")
            elif _date_range_overlaps(
                wi.planned_start_date, wi.planned_end_date, date_from, date_to
            ):
                wi_reasons.append("予定期間")

            if any(
                _dt_in_period(c.created_at, date_from, date_to, tz_offset_minutes)
                or _dt_in_period(c.updated_at, date_from, date_to, tz_offset_minutes)
                for c in wi.comments
            ):
                wi_reasons.append("作業コメント")

            if any(
                _dt_in_period(a.created_at, date_from, date_to, tz_offset_minutes)
                or _dt_in_period(a.updated_at, date_from, date_to, tz_offset_minutes)
                for a in wi.attachments
            ):
                wi_reasons.append("作業添付")

            if wi_reasons:
                matched_work_items.append(
                    PeriodReportWorkItem(
                        id=wi.id,
                        task_id=wi.task_id,
                        title=wi.title,
                        description=wi.description,
                        priority=Priority(wi.priority),
                        planned_start_date=wi.planned_start_date,
                        planned_end_date=wi.planned_end_date,
                        actual_start_date=wi.actual_start_date,
                        actual_end_date=wi.actual_end_date,
                        sort_order=wi.sort_order,
                        match_reasons=wi_reasons,
                        comments=[WorkItemCommentRead.model_validate(c) for c in wi.comments],
                        attachments=[_serialize_wi_attachment(a) for a in wi.attachments],
                        created_at=wi.created_at,
                        updated_at=wi.updated_at,
                    )
                )

        task_reasons: list[str] = []
        if matched_work_items:
            task_reasons.append("対象作業あり")
        if any(
            _dt_in_period(c.created_at, date_from, date_to, tz_offset_minutes)
            or _dt_in_period(c.updated_at, date_from, date_to, tz_offset_minutes)
            for c in task.comments
        ):
            task_reasons.append("タスクコメント")
        if any(
            _dt_in_period(a.created_at, date_from, date_to, tz_offset_minutes)
            or _dt_in_period(a.updated_at, date_from, date_to, tz_offset_minutes)
            for a in task.attachments
        ):
            task_reasons.append("タスク添付")

        if task_reasons:
            report_tasks.append(
                PeriodReportTask(
                    id=task.id,
                    parent_id=task.parent_id,
                    title=task.title,
                    description=task.description,
                    status=TaskStatus(task.status),
                    priority=Priority(task.priority),
                    ancestors=_build_ancestors(task, task_by_id),
                    match_reasons=task_reasons,
                    work_items=matched_work_items,
                    comments=[TaskCommentRead.model_validate(c) for c in task.comments],
                    attachments=[_serialize_task_attachment(a) for a in task.attachments],
                    created_at=task.created_at,
                    updated_at=task.updated_at,
                )
            )

    summary = PeriodReportSummary(
        task_count=len(report_tasks),
        work_item_count=sum(len(t.work_items) for t in report_tasks),
        comment_count=sum(
            len(t.comments) + sum(len(w.comments) for w in t.work_items) for t in report_tasks
        ),
        attachment_count=sum(
            len(t.attachments) + sum(len(w.attachments) for w in t.work_items) for t in report_tasks
        ),
    )

    resolved_label = (
        period_label.strip()
        if period_label and period_label.strip()
        else (
            date_from.isoformat()
            if date_from == date_to
            else f"{date_from.isoformat()} 〜 {date_to.isoformat()}"
        )
    )

    return PeriodReportResponse(
        date_from=date_from,
        date_to=date_to,
        period_label=resolved_label,
        summary=summary,
        tasks=report_tasks,
    )


def _format_size(num_bytes: int) -> str:
    if num_bytes < 1024:
        return f"{num_bytes} B"
    if num_bytes < 1024 * 1024:
        return f"{num_bytes / 1024:.1f} KB"
    return f"{num_bytes / (1024 * 1024):.2f} MB"


def _format_period(start: date | None, end: date | None) -> str:
    if start is None and end is None:
        return "-"
    return f"{start.isoformat() if start else '-'} 〜 {end.isoformat() if end else '-'}"


def _escape_cell(text: str) -> str:
    return text.replace("|", "\\|").replace("\r\n", "\n").replace("\n", "<br>")


def render_period_report_markdown(report: PeriodReportResponse) -> str:
    lines: list[str] = [
        f"# 作業レポート: {report.period_label}",
        "",
        "## 対象期間・サマリー",
        "",
        "| 項目 | 内容 |",
        "| --- | --- |",
        f"| 対象期間 | {report.date_from.isoformat()} 〜 {report.date_to.isoformat()} |",
        f"| 該当タスク数 | {report.summary.task_count} 件 |",
        f"| 該当作業項目数 | {report.summary.work_item_count} 件 |",
        f"| コメント数 | {report.summary.comment_count} 件 |",
        f"| 添付ファイル数 | {report.summary.attachment_count} 件 |",
        "",
    ]

    if not report.tasks:
        lines.append("この期間に該当するタスク・作業はありませんでした。")
        return "\n".join(lines).rstrip() + "\n"

    for task in report.tasks:
        status_label = _STATUS_LABELS.get(task.status.value, task.status.value)
        priority_label = _PRIORITY_LABELS.get(task.priority.value, task.priority.value)
        breadcrumb = " / ".join(a.title for a in task.ancestors) if task.ancestors else "なし"
        lines.extend(
            [
                "---",
                "",
                f"## #{task.id} {task.title}",
                "",
                "| 項目 | 内容 |",
                "| --- | --- |",
                f"| ステータス | {status_label} ({task.status.value}) |",
                f"| 優先度 | {priority_label} ({task.priority.value}) |",
                f"| 親階層 | {_escape_cell(breadcrumb)} |",
                f"| 抽出理由 | {', '.join(task.match_reasons)} |",
                "",
                "### タスク概要・メモ",
                "",
                task.description.strip() if task.description.strip() else "（なし）",
                "",
            ]
        )

        if task.attachments:
            lines.extend(
                [
                    "### タスク添付ファイル",
                    "",
                    "| ファイル名 | 説明 | サイズ | Content-Type |",
                    "| --- | --- | --- | --- |",
                ]
            )
            for att in task.attachments:
                lines.append(
                    f"| {_escape_cell(att.display_filename)} | "
                    f"{_escape_cell(att.description or '-')} | "
                    f"{_format_size(att.file_size)} | "
                    f"{_escape_cell(att.content_type)} |"
                )
            lines.append("")

        if task.comments:
            lines.extend(["### タスクコメント", ""])
            for idx, comment in enumerate(task.comments, start=1):
                ts = comment.created_at.isoformat(timespec="seconds")
                lines.append(f"#### コメント {idx} ({ts})")
                lines.append("")
                lines.append(comment.body.strip() if comment.body.strip() else "（空）")
                lines.append("")

        if task.work_items:
            lines.extend(["### 作業項目", ""])
            for wi in task.work_items:
                wi_priority = _PRIORITY_LABELS.get(wi.priority.value, wi.priority.value)
                planned_str = _format_period(wi.planned_start_date, wi.planned_end_date)
                actual_str = _format_period(wi.actual_start_date, wi.actual_end_date)
                lines.extend(
                    [
                        f"#### #{wi.id} {wi.title}",
                        "",
                        "| 項目 | 内容 |",
                        "| --- | --- |",
                        f"| 優先度 | {wi_priority} ({wi.priority.value}) |",
                        f"| 予定期間 | {planned_str} |",
                        f"| 実績期間 | {actual_str} |",
                        f"| 抽出理由 | {', '.join(wi.match_reasons)} |",
                        "",
                        "**作業概要・メモ**",
                        "",
                        wi.description.strip() if wi.description.strip() else "（なし）",
                        "",
                    ]
                )

                if wi.attachments:
                    lines.extend(
                        [
                            "**添付ファイル**",
                            "",
                            "| ファイル名 | 説明 | サイズ | Content-Type |",
                            "| --- | --- | --- | --- |",
                        ]
                    )
                    for att in wi.attachments:
                        lines.append(
                            f"| {_escape_cell(att.display_filename)} | "
                            f"{_escape_cell(att.description or '-')} | "
                            f"{_format_size(att.file_size)} | "
                            f"{_escape_cell(att.content_type)} |"
                        )
                    lines.append("")

                if wi.comments:
                    lines.extend(["**コメント**", ""])
                    for c_idx, comment in enumerate(wi.comments, start=1):
                        ts = comment.created_at.isoformat(timespec="seconds")
                        lines.append(f"- **コメント {c_idx}** ({ts}):")
                        for body_line in (comment.body.strip() or "（空）").splitlines():
                            lines.append(f"  {body_line}")
                    lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def build_report_filename(date_from: date, date_to: date) -> str:
    if date_from == date_to:
        return f"work-report_{date_from.isoformat()}.md"
    return f"work-report_{date_from.isoformat()}_{date_to.isoformat()}.md"
