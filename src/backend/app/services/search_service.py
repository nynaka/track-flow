from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models.comment import TaskComment, WorkItemComment
from app.models.file import StoredFile, TaskAttachment, WorkItemAttachment
from app.models.ledger import ChecklistItem, LessonLearned, Retrospective, Risk
from app.models.note import Note
from app.models.task import ArchiveState, Task
from app.models.work_item import WorkItem
from app.schemas.search import SearchEntityType, SearchResponse, SearchResultItem

_ALL_TYPES: frozenset[SearchEntityType] = frozenset(SearchEntityType)


def _normalize_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def _tokenize_query(query: str) -> list[str]:
    normalized = query.replace("\u3000", " ").strip()
    if not normalized:
        return []
    return [tok.casefold() for tok in normalized.split() if tok]


def _matches_tokens(tokens: list[str], *fields: str) -> bool:
    if not tokens:
        return True
    haystack = "\n".join(fields).casefold()
    return all(tok in haystack for tok in tokens)


def search_texts(
    db: Session,
    q: str = "",
    types: list[SearchEntityType] | None = None,
    limit: int = 100,
    offset: int = 0,
) -> SearchResponse:
    cleaned_query = q.strip()
    tokens = _tokenize_query(cleaned_query)
    selected_types = set(types) if types else set(_ALL_TYPES)
    explicit_stored_file_only = types is not None and SearchEntityType.STORED_FILE in selected_types

    results: list[SearchResultItem] = []

    if SearchEntityType.TASK in selected_types:
        tasks = db.scalars(select(Task)).all()
        for task in tasks:
            if _matches_tokens(tokens, task.title, task.description):
                results.append(
                    SearchResultItem(
                        entity_type=SearchEntityType.TASK,
                        entity_id=task.id,
                        title=f"#{task.id} {task.title}",
                        text=task.description,
                        timestamp=_normalize_utc(task.updated_at),
                        link=f"/tasks/{task.id}",
                        task_id=task.id,
                        task_title=task.title,
                        task_archive_state=ArchiveState(task.archive_state),
                    )
                )

    if SearchEntityType.WORK_ITEM in selected_types:
        work_items = db.scalars(
            select(WorkItem).options(selectinload(WorkItem.task))
        ).all()
        for wi in work_items:
            if _matches_tokens(tokens, wi.title, wi.description):
                results.append(
                    SearchResultItem(
                        entity_type=SearchEntityType.WORK_ITEM,
                        entity_id=wi.id,
                        title=f"#{wi.id} {wi.title}",
                        text=wi.description,
                        timestamp=_normalize_utc(wi.updated_at),
                        link=f"/tasks/{wi.task_id}?workItemId={wi.id}",
                        task_id=wi.task_id,
                        task_title=wi.task.title if wi.task else None,
                        task_archive_state=(
                            ArchiveState(wi.task.archive_state) if wi.task else None
                        ),
                        work_item_id=wi.id,
                        work_item_title=wi.title,
                    )
                )

    if SearchEntityType.TASK_COMMENT in selected_types:
        task_comments = db.scalars(
            select(TaskComment).options(selectinload(TaskComment.task))
        ).all()
        for comment in task_comments:
            if _matches_tokens(tokens, comment.body):
                task_title = comment.task.title if comment.task else ""
                results.append(
                    SearchResultItem(
                        entity_type=SearchEntityType.TASK_COMMENT,
                        entity_id=comment.id,
                        title=f"#{comment.task_id} {task_title}",
                        text=comment.body,
                        timestamp=_normalize_utc(comment.updated_at),
                        link=f"/tasks/{comment.task_id}",
                        task_id=comment.task_id,
                        task_title=task_title or None,
                        task_archive_state=(
                            ArchiveState(comment.task.archive_state) if comment.task else None
                        ),
                    )
                )

    if SearchEntityType.WORK_ITEM_COMMENT in selected_types:
        wi_comments = db.scalars(
            select(WorkItemComment).options(
                selectinload(WorkItemComment.work_item).selectinload(WorkItem.task)
            )
        ).all()
        for comment in wi_comments:
            if _matches_tokens(tokens, comment.body):
                wi = comment.work_item
                task_id = wi.task_id if wi else None
                task_title = wi.task.title if wi and wi.task else None
                wi_title = wi.title if wi else ""
                link = (
                    f"/tasks/{task_id}?workItemId={comment.work_item_id}"
                    if task_id is not None
                    else "/"
                )
                results.append(
                    SearchResultItem(
                        entity_type=SearchEntityType.WORK_ITEM_COMMENT,
                        entity_id=comment.id,
                        title=f"#{comment.work_item_id} {wi_title}",
                        text=comment.body,
                        timestamp=_normalize_utc(comment.updated_at),
                        link=link,
                        task_id=task_id,
                        task_title=task_title,
                        task_archive_state=(
                            ArchiveState(wi.task.archive_state) if wi and wi.task else None
                        ),
                        work_item_id=comment.work_item_id,
                        work_item_title=wi_title or None,
                    )
                )

    if SearchEntityType.TASK_ATTACHMENT in selected_types:
        task_attachments = db.scalars(
            select(TaskAttachment).options(selectinload(TaskAttachment.task))
        ).all()
        for att in task_attachments:
            if _matches_tokens(tokens, att.display_filename, att.description):
                results.append(
                    SearchResultItem(
                        entity_type=SearchEntityType.TASK_ATTACHMENT,
                        entity_id=att.id,
                        title=att.display_filename,
                        text=att.description,
                        timestamp=_normalize_utc(att.updated_at),
                        link=f"/tasks/{att.task_id}",
                        task_id=att.task_id,
                        task_title=att.task.title if att.task else None,
                        task_archive_state=(
                            ArchiveState(att.task.archive_state) if att.task else None
                        ),
                        file_id=att.file_id,
                        display_filename=att.display_filename,
                    )
                )

    if SearchEntityType.WORK_ITEM_ATTACHMENT in selected_types:
        wi_attachments = db.scalars(
            select(WorkItemAttachment).options(
                selectinload(WorkItemAttachment.work_item).selectinload(WorkItem.task)
            )
        ).all()
        for att in wi_attachments:
            if _matches_tokens(tokens, att.display_filename, att.description):
                wi = att.work_item
                task_id = wi.task_id if wi else None
                task_title = wi.task.title if wi and wi.task else None
                wi_title = wi.title if wi else None
                link = (
                    f"/tasks/{task_id}?workItemId={att.work_item_id}"
                    if task_id is not None
                    else "/"
                )
                results.append(
                    SearchResultItem(
                        entity_type=SearchEntityType.WORK_ITEM_ATTACHMENT,
                        entity_id=att.id,
                        title=att.display_filename,
                        text=att.description,
                        timestamp=_normalize_utc(att.updated_at),
                        link=link,
                        task_id=task_id,
                        task_title=task_title,
                        task_archive_state=(
                            ArchiveState(wi.task.archive_state) if wi and wi.task else None
                        ),
                        work_item_id=att.work_item_id,
                        work_item_title=wi_title,
                        file_id=att.file_id,
                        display_filename=att.display_filename,
                    )
                )

    if SearchEntityType.STORED_FILE in selected_types:
        stored_files = db.scalars(
            select(StoredFile)
            .where(StoredFile.deleted_at.is_(None))
            .options(
                selectinload(StoredFile.task_attachments),
                selectinload(StoredFile.attachments),
            )
        ).all()
        for sf in stored_files:
            # Avoid duplicate entries when an attachment already mirrors the exact same description
            if not explicit_stored_file_only:
                linked_descs = {a.description for a in sf.task_attachments} | {
                    a.description for a in sf.attachments
                }
                if linked_descs and sf.description in linked_descs:
                    continue
            if _matches_tokens(tokens, sf.original_filename, sf.description):
                results.append(
                    SearchResultItem(
                        entity_type=SearchEntityType.STORED_FILE,
                        entity_id=sf.id,
                        title=sf.original_filename,
                        text=sf.description,
                        timestamp=_normalize_utc(sf.created_at),
                        link="/files",
                        file_id=sf.id,
                        display_filename=sf.original_filename,
                    )
                )

    if SearchEntityType.NOTE in selected_types:
        notes = db.scalars(select(Note).where(Note.deleted_at.is_(None))).all()
        for note in notes:
            if _matches_tokens(tokens, note.title, note.content):
                results.append(
                    SearchResultItem(
                        entity_type=SearchEntityType.NOTE,
                        entity_id=note.id,
                        title=note.title,
                        text=note.content,
                        timestamp=_normalize_utc(note.updated_at),
                        link=f"/notes?noteId={note.id}",
                        note_id=note.id,
                        note_title=note.title,
                    )
                )

    if SearchEntityType.RETROSPECTIVE in selected_types:
        retrospectives = db.scalars(
            select(Retrospective).options(
                selectinload(Retrospective.task),
                selectinload(Retrospective.actions),
            )
        ).all()
        for retro in retrospectives:
            action_texts = [f"{a.title}\n{a.description}" for a in retro.actions]
            combined = "\n".join(p for p in [retro.content, *action_texts] if p)
            if _matches_tokens(tokens, retro.title, retro.content, *action_texts):
                results.append(
                    SearchResultItem(
                        entity_type=SearchEntityType.RETROSPECTIVE,
                        entity_id=retro.id,
                        title=retro.title,
                        text=combined,
                        timestamp=_normalize_utc(retro.updated_at),
                        link=(
                            f"/ledgers?tab=retrospectives&taskId={retro.task_id}"
                            if retro.task_id is not None
                            else f"/ledgers?tab=retrospectives&id={retro.id}"
                        ),
                        task_id=retro.task_id,
                        task_title=retro.task.title if retro.task else None,
                    )
                )

    if SearchEntityType.LESSON in selected_types:
        lessons = db.scalars(
            select(LessonLearned).options(selectinload(LessonLearned.task))
        ).all()
        for lesson in lessons:
            combined = "\n".join(
                p for p in (lesson.situation, lesson.root_cause, lesson.countermeasure) if p
            )
            if _matches_tokens(
                tokens, lesson.title, lesson.situation, lesson.root_cause, lesson.countermeasure
            ):
                results.append(
                    SearchResultItem(
                        entity_type=SearchEntityType.LESSON,
                        entity_id=lesson.id,
                        title=lesson.title,
                        text=combined,
                        timestamp=_normalize_utc(lesson.updated_at),
                        link=f"/ledgers?tab=lessons&id={lesson.id}",
                        task_id=lesson.task_id,
                        task_title=lesson.task.title if lesson.task else None,
                    )
                )

    if SearchEntityType.RISK in selected_types:
        risks = db.scalars(select(Risk).options(selectinload(Risk.task))).all()
        for risk in risks:
            combined = "\n".join(
                p for p in (risk.description, risk.mitigation_plan, risk.contingency_plan) if p
            )
            if _matches_tokens(
                tokens, risk.title, risk.description, risk.mitigation_plan, risk.contingency_plan
            ):
                results.append(
                    SearchResultItem(
                        entity_type=SearchEntityType.RISK,
                        entity_id=risk.id,
                        title=risk.title,
                        text=combined,
                        timestamp=_normalize_utc(risk.updated_at),
                        link=f"/ledgers?tab=risks&id={risk.id}",
                        task_id=risk.task_id,
                        task_title=risk.task.title if risk.task else None,
                    )
                )

    if SearchEntityType.CHECKLIST in selected_types:
        checklists = db.scalars(
            select(ChecklistItem).options(selectinload(ChecklistItem.task))
        ).all()
        for ci in checklists:
            if _matches_tokens(tokens, ci.title, ci.description):
                results.append(
                    SearchResultItem(
                        entity_type=SearchEntityType.CHECKLIST,
                        entity_id=ci.id,
                        title=ci.title,
                        text=ci.description,
                        timestamp=_normalize_utc(ci.updated_at),
                        link=f"/ledgers?tab=checklists&id={ci.id}",
                        task_id=ci.task_id,
                        task_title=ci.task.title if ci.task else None,
                    )
                )

    results.sort(
        key=lambda item: (item.timestamp, item.entity_id, item.entity_type.value),
        reverse=True,
    )
    total = len(results)
    sliced = results[offset : offset + limit]
    return SearchResponse(query=cleaned_query, total=total, items=sliced)
