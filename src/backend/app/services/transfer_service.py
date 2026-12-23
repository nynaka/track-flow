import hashlib
import io
import json
import zipfile
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

from pydantic import ValidationError
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.exceptions import AppError
from app.models.comment import TaskComment, WorkItemComment
from app.models.file import (
    FileFolder,
    StoredFile,
    StoredFileVersion,
    TaskAttachment,
    WorkItemAttachment,
)
from app.models.ledger import (
    ChecklistItem,
    ChecklistPhase,
    CommentSourceType,
    LessonCategory,
    LessonLearned,
    LessonType,
    Retrospective,
    RetrospectiveAction,
    RetrospectiveCommentCheck,
    RetrospectiveFramework,
    Risk,
    RiskLevel,
    RiskStatus,
)
from app.models.note import Note, NoteFolder, NoteVersion
from app.models.setting import AppSetting
from app.models.task import ArchiveState, Priority, Task, TaskStatus, utcnow
from app.models.work_item import WorkItem
from app.schemas.transfer import (
    ExportAppSettingRecord,
    ExportAttachmentRecord,
    ExportBundle,
    ExportChecklistItemRecord,
    ExportCounts,
    ExportData,
    ExportFileFolderRecord,
    ExportLessonLearnedRecord,
    ExportManifest,
    ExportNoteFolderRecord,
    ExportNoteRecord,
    ExportNoteVersionRecord,
    ExportRetrospectiveActionRecord,
    ExportRetrospectiveCommentCheckRecord,
    ExportRetrospectiveRecord,
    ExportRiskRecord,
    ExportStoredFileRecord,
    ExportStoredFileVersionRecord,
    ExportTaskAttachmentRecord,
    ExportTaskCommentRecord,
    ExportTaskRecord,
    ExportWorkItemCommentRecord,
    ExportWorkItemRecord,
    ImportResult,
    ImportValidationResult,
)
from app.services.file_service import compute_relative_storage_path, sanitize_filename

SUPPORTED_FORMAT_VERSION = "2.7"
ACCEPTED_FORMAT_VERSIONS = {
    "1.0",
    "1.1",
    "1.2",
    "1.3",
    "1.4",
    "1.5",
    "1.6",
    "1.7",
    "1.8",
    "1.9",
    "2.0",
    "2.1",
    "2.2",
    "2.3",
    "2.4",
    "2.5",
    "2.6",
    "2.7",
}


def build_export_bundle(db: Session, includes_files: bool) -> ExportBundle:
    tasks = db.scalars(select(Task).order_by(Task.id)).all()
    work_items = db.scalars(select(WorkItem).order_by(WorkItem.id)).all()
    task_comments = db.scalars(select(TaskComment).order_by(TaskComment.id)).all()
    work_item_comments = db.scalars(select(WorkItemComment).order_by(WorkItemComment.id)).all()
    file_folders = db.scalars(select(FileFolder).order_by(FileFolder.id)).all()
    stored_files = db.scalars(select(StoredFile).order_by(StoredFile.id)).all()
    stored_file_versions = db.scalars(
        select(StoredFileVersion).order_by(StoredFileVersion.id)
    ).all()
    attachments = db.scalars(select(WorkItemAttachment).order_by(WorkItemAttachment.id)).all()
    task_attachments = db.scalars(select(TaskAttachment).order_by(TaskAttachment.id)).all()
    note_folders = db.scalars(select(NoteFolder).order_by(NoteFolder.id)).all()
    notes = db.scalars(select(Note).order_by(Note.id)).all()
    note_versions = db.scalars(select(NoteVersion).order_by(NoteVersion.id)).all()
    retrospectives = db.scalars(select(Retrospective).order_by(Retrospective.id)).all()
    retrospective_actions = db.scalars(
        select(RetrospectiveAction).order_by(RetrospectiveAction.id)
    ).all()
    retrospective_comment_checks = db.scalars(
        select(RetrospectiveCommentCheck).order_by(RetrospectiveCommentCheck.id)
    ).all()
    lessons_learned = db.scalars(select(LessonLearned).order_by(LessonLearned.id)).all()
    risks = db.scalars(select(Risk).order_by(Risk.id)).all()
    checklist_items = db.scalars(select(ChecklistItem).order_by(ChecklistItem.id)).all()
    app_settings = db.scalars(select(AppSetting).order_by(AppSetting.key)).all()

    data = ExportData(
        tasks=[
            ExportTaskRecord(
                id=t.id,
                parent_id=t.parent_id,
                title=t.title,
                description=t.description,
                status=TaskStatus(t.status),
                priority=Priority(t.priority),
                archive_state=ArchiveState(t.archive_state),
                sort_order=t.sort_order,
                created_at=t.created_at,
                updated_at=t.updated_at,
            )
            for t in tasks
        ],
        work_items=[
            ExportWorkItemRecord(
                id=w.id,
                task_id=w.task_id,
                title=w.title,
                description=w.description,
                priority=Priority(w.priority),
                planned_start_date=w.planned_start_date,
                planned_end_date=w.planned_end_date,
                actual_start_date=w.actual_start_date,
                actual_end_date=w.actual_end_date,
                progress=w.progress,
                sort_order=w.sort_order,
                created_at=w.created_at,
                updated_at=w.updated_at,
            )
            for w in work_items
        ],
        task_comments=[
            ExportTaskCommentRecord(
                id=c.id,
                task_id=c.task_id,
                body=c.body,
                tags=c.tags,
                created_at=c.created_at,
                updated_at=c.updated_at,
            )
            for c in task_comments
        ],
        work_item_comments=[
            ExportWorkItemCommentRecord(
                id=c.id,
                work_item_id=c.work_item_id,
                body=c.body,
                tags=c.tags,
                created_at=c.created_at,
                updated_at=c.updated_at,
            )
            for c in work_item_comments
        ],
        file_folders=[
            ExportFileFolderRecord(
                id=ff.id,
                parent_id=ff.parent_id,
                name=ff.name,
                deleted_at=ff.deleted_at,
                created_at=ff.created_at,
                updated_at=ff.updated_at,
            )
            for ff in file_folders
        ],
        stored_files=[
            ExportStoredFileRecord(
                id=f.id,
                folder_id=f.folder_id,
                sha256_hash=f.sha256_hash,
                original_filename=f.original_filename,
                description=f.description,
                content_type=f.content_type,
                file_size=f.file_size,
                deleted_at=f.deleted_at,
                created_at=f.created_at,
            )
            for f in stored_files
        ],
        stored_file_versions=[
            ExportStoredFileVersionRecord(
                id=fv.id,
                file_id=fv.file_id,
                version_number=fv.version_number,
                sha256_hash=fv.sha256_hash,
                original_filename=fv.original_filename,
                description=fv.description,
                content_type=fv.content_type,
                file_size=fv.file_size,
                created_at=fv.created_at,
            )
            for fv in stored_file_versions
        ],
        work_item_attachments=[
            ExportAttachmentRecord(
                id=a.id,
                work_item_id=a.work_item_id,
                file_id=a.file_id,
                display_filename=a.display_filename,
                description=a.description,
                created_at=a.created_at,
                updated_at=a.updated_at,
            )
            for a in attachments
        ],
        task_attachments=[
            ExportTaskAttachmentRecord(
                id=a.id,
                task_id=a.task_id,
                file_id=a.file_id,
                display_filename=a.display_filename,
                description=a.description,
                created_at=a.created_at,
                updated_at=a.updated_at,
            )
            for a in task_attachments
        ],
        note_folders=[
            ExportNoteFolderRecord(
                id=nf.id,
                parent_id=nf.parent_id,
                name=nf.name,
                deleted_at=nf.deleted_at,
                created_at=nf.created_at,
                updated_at=nf.updated_at,
            )
            for nf in note_folders
        ],
        notes=[
            ExportNoteRecord(
                id=n.id,
                folder_id=n.folder_id,
                title=n.title,
                content=n.content,
                is_favorite=n.is_favorite,
                deleted_at=n.deleted_at,
                created_at=n.created_at,
                updated_at=n.updated_at,
            )
            for n in notes
        ],
        note_versions=[
            ExportNoteVersionRecord(
                id=nv.id,
                note_id=nv.note_id,
                version_number=nv.version_number,
                title=nv.title,
                content=nv.content,
                created_at=nv.created_at,
            )
            for nv in note_versions
        ],
        retrospectives=[
            ExportRetrospectiveRecord(
                id=r.id,
                task_id=r.task_id,
                title=r.title,
                framework=RetrospectiveFramework(r.framework),
                content=r.content,
                retrospective_date=r.retrospective_date,
                created_at=r.created_at,
                updated_at=r.updated_at,
            )
            for r in retrospectives
        ],
        retrospective_actions=[
            ExportRetrospectiveActionRecord(
                id=a.id,
                retrospective_id=a.retrospective_id,
                title=a.title,
                description=a.description,
                targets=a.targets,
                lesson_registered=a.lesson_registered,
                risk_registered=a.risk_registered,
                checklist_registered=a.checklist_registered,
                note_reflected=a.note_reflected,
                is_completed=a.is_completed,
                lesson_id=a.lesson_id,
                risk_id=a.risk_id,
                checklist_item_id=a.checklist_item_id,
                created_at=a.created_at,
                updated_at=a.updated_at,
            )
            for a in retrospective_actions
        ],
        retrospective_comment_checks=[
            ExportRetrospectiveCommentCheckRecord(
                id=chk.id,
                retrospective_id=chk.retrospective_id,
                comment_type=CommentSourceType(chk.comment_type),
                comment_id=chk.comment_id,
                created_at=chk.created_at,
            )
            for chk in retrospective_comment_checks
        ],
        lessons_learned=[
            ExportLessonLearnedRecord(
                id=ls.id,
                task_id=ls.task_id,
                retrospective_id=ls.retrospective_id,
                title=ls.title,
                category=LessonCategory(ls.category),
                lesson_type=LessonType(ls.lesson_type),
                situation=ls.situation,
                root_cause=ls.root_cause,
                countermeasure=ls.countermeasure,
                created_at=ls.created_at,
                updated_at=ls.updated_at,
            )
            for ls in lessons_learned
        ],
        risks=[
            ExportRiskRecord(
                id=rk.id,
                task_id=rk.task_id,
                title=rk.title,
                description=rk.description,
                probability=RiskLevel(rk.probability),
                impact=RiskLevel(rk.impact),
                status=RiskStatus(rk.status),
                mitigation_plan=rk.mitigation_plan,
                contingency_plan=rk.contingency_plan,
                due_date=rk.due_date,
                created_at=rk.created_at,
                updated_at=rk.updated_at,
            )
            for rk in risks
        ],
        checklist_items=[
            ExportChecklistItemRecord(
                id=ci.id,
                phase=ChecklistPhase(ci.phase),
                title=ci.title,
                description=ci.description,
                task_id=ci.task_id,
                retrospective_id=ci.retrospective_id,
                sort_order=ci.sort_order,
                created_at=ci.created_at,
                updated_at=ci.updated_at,
            )
            for ci in checklist_items
        ],
        app_settings=[
            ExportAppSettingRecord(
                key=s.key,
                value=s.value,
                created_at=s.created_at,
                updated_at=s.updated_at,
            )
            for s in app_settings
        ],
    )
    manifest = ExportManifest(
        format_version=SUPPORTED_FORMAT_VERSION,
        app="track-flow",
        exported_at=datetime.now(UTC),
        includes_files=includes_files,
        counts=ExportCounts(
            tasks=len(data.tasks),
            work_items=len(data.work_items),
            task_comments=len(data.task_comments),
            work_item_comments=len(data.work_item_comments),
            file_folders=len(data.file_folders),
            stored_files=len(data.stored_files),
            stored_file_versions=len(data.stored_file_versions),
            work_item_attachments=len(data.work_item_attachments),
            task_attachments=len(data.task_attachments),
            note_folders=len(data.note_folders),
            notes=len(data.notes),
            note_versions=len(data.note_versions),
            retrospectives=len(data.retrospectives),
            retrospective_actions=len(data.retrospective_actions),
            retrospective_comment_checks=len(data.retrospective_comment_checks),
            lessons_learned=len(data.lessons_learned),
            risks=len(data.risks),
            checklist_items=len(data.checklist_items),
            app_settings=len(data.app_settings),
        ),
    )
    return ExportBundle(manifest=manifest, data=data)


def build_export_zip(db: Session, settings: Settings) -> bytes:
    bundle = build_export_bundle(db, includes_files=True)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("manifest.json", bundle.manifest.model_dump_json(indent=2))
        zf.writestr("data.json", bundle.data.model_dump_json(indent=2))
        written_hashes: set[str] = set()
        for sf in bundle.data.stored_files:
            if sf.sha256_hash in written_hashes:
                continue
            rel_path = compute_relative_storage_path(sf.sha256_hash)
            phys_path = settings.upload_dir / rel_path
            if phys_path.is_file():
                zf.write(phys_path, arcname=f"files/{sf.sha256_hash}")
                written_hashes.add(sf.sha256_hash)
        for fv in bundle.data.stored_file_versions:
            if fv.sha256_hash in written_hashes:
                continue
            rel_path = compute_relative_storage_path(fv.sha256_hash)
            phys_path = settings.upload_dir / rel_path
            if phys_path.is_file():
                zf.write(phys_path, arcname=f"files/{fv.sha256_hash}")
                written_hashes.add(fv.sha256_hash)
    return buf.getvalue()


def _parse_upload_payload(
    raw_bytes: bytes,
    filename: str | None,
    settings: Settings,
) -> tuple[ExportBundle, dict[str, bytes]]:
    is_zip = zipfile.is_zipfile(io.BytesIO(raw_bytes)) or (
        filename is not None and filename.lower().endswith(".zip")
    )

    if not is_zip:
        try:
            obj = json.loads(raw_bytes.decode("utf-8"))
            bundle = ExportBundle.model_validate(obj)
        except (UnicodeDecodeError, json.JSONDecodeError, ValidationError) as exc:
            raise AppError(
                status_code=400,
                code="INVALID_IMPORT_FORMAT",
                message="JSONインポートデータの形式が不正です。",
                details={"reason": str(exc)},
            ) from exc
        return bundle, {}

    try:
        zf = zipfile.ZipFile(io.BytesIO(raw_bytes), mode="r")
    except zipfile.BadZipFile as exc:
        raise AppError(
            status_code=400,
            code="INVALID_ZIP_ARCHIVE",
            message="ZIPアーカイブが破損しています。",
        ) from exc

    with zf:
        infos = zf.infolist()
        if len(infos) > settings.max_import_entries:
            raise AppError(
                status_code=400,
                code="ZIP_TOO_MANY_ENTRIES",
                message="ZIP内のエントリ数が上限を超えています。",
            )
        total_uncompressed = 0
        for info in infos:
            if info.filename.startswith("/") or ".." in Path(info.filename).parts:
                raise AppError(
                    status_code=400,
                    code="ZIP_PATH_TRAVERSAL",
                    message="ZIP内に不正なパスが含まれています。",
                    details={"entry": info.filename},
                )
            total_uncompressed += info.file_size
            if total_uncompressed > settings.max_import_uncompressed_bytes:
                raise AppError(
                    status_code=400,
                    code="ZIP_SIZE_LIMIT_EXCEEDED",
                    message="ZIPの展開後サイズが上限を超えています。",
                )

        names = set(zf.namelist())
        if "manifest.json" not in names or "data.json" not in names:
            raise AppError(
                status_code=400,
                code="INVALID_ZIP_STRUCTURE",
                message="ZIPアーカイブに manifest.json または data.json が含まれていません。",
            )
        try:
            manifest = ExportManifest.model_validate_json(zf.read("manifest.json"))
            data = ExportData.model_validate_json(zf.read("data.json"))
        except ValidationError as exc:
            raise AppError(
                status_code=400,
                code="INVALID_IMPORT_SCHEMA",
                message="インポートデータのスキーマ検証に失敗しました。",
                details={"reason": str(exc)},
            ) from exc

        file_blobs: dict[str, bytes] = {}
        for info in infos:
            if info.filename.startswith("files/") and not info.is_dir():
                hash_name = info.filename.removeprefix("files/")
                file_blobs[hash_name] = zf.read(info.filename)

    return ExportBundle(manifest=manifest, data=data), file_blobs


def _validate_bundle_integrity(
    db: Session,
    bundle: ExportBundle,
    file_blobs: dict[str, bytes],
) -> ImportValidationResult:
    errors: list[str] = []
    warnings: list[str] = []

    if bundle.manifest.format_version not in ACCEPTED_FORMAT_VERSIONS:
        errors.append(f"未対応のフォーマットバージョンです: {bundle.manifest.format_version}")

    data = bundle.data
    task_map = {t.id: t for t in data.tasks}
    if len(task_map) != len(data.tasks):
        errors.append("タスクIDが重複しています。")

    # Cycle detection & parent existence
    for t in data.tasks:
        if t.parent_id is not None and t.parent_id not in task_map:
            errors.append(f"タスク {t.id} の親タスク {t.parent_id} が存在しません。")
        visited: set[int] = {t.id}
        curr = t.parent_id
        while curr is not None:
            if curr in visited:
                errors.append(f"タスク {t.id} に親子関係の循環参照が検出されました。")
                break
            visited.add(curr)
            parent = task_map.get(curr)
            curr = parent.parent_id if parent else None

    work_item_ids = {w.id for w in data.work_items}
    for w in data.work_items:
        if w.task_id not in task_map:
            errors.append(f"作業項目 {w.id} の所属タスク {w.task_id} が存在しません。")

    for tc in data.task_comments:
        if tc.task_id not in task_map:
            errors.append(f"タスクコメント {tc.id} の対象タスク {tc.task_id} が存在しません。")

    for wc in data.work_item_comments:
        if wc.work_item_id not in work_item_ids:
            errors.append(
                f"作業項目コメント {wc.id} の対象作業項目 {wc.work_item_id} が存在しません。"
            )

    file_map = {f.id: f for f in data.stored_files}
    seen_att_pairs: set[tuple[int, int]] = set()
    for a in data.work_item_attachments:
        if a.work_item_id not in work_item_ids:
            errors.append(f"添付 {a.id} の作業項目 {a.work_item_id} が存在しません。")
        if a.file_id not in file_map:
            errors.append(f"添付 {a.id} のファイル {a.file_id} が存在しません。")
        pair = (a.work_item_id, a.file_id)
        if pair in seen_att_pairs:
            errors.append(
                f"作業項目 {a.work_item_id} に同一ファイル {a.file_id} が重複しています。"
            )
        seen_att_pairs.add(pair)

    seen_task_att_pairs: set[tuple[int, int]] = set()
    for ta in data.task_attachments:
        if ta.task_id not in task_map:
            errors.append(f"タスク添付 {ta.id} のタスク {ta.task_id} が存在しません。")
        if ta.file_id not in file_map:
            errors.append(f"タスク添付 {ta.id} のファイル {ta.file_id} が存在しません。")
        t_pair = (ta.task_id, ta.file_id)
        if t_pair in seen_task_att_pairs:
            errors.append(
                f"タスク {ta.task_id} に同一ファイル {ta.file_id} が重複しています。"
            )
        seen_task_att_pairs.add(t_pair)

    # File folders cycle & reference checks
    file_folder_map = {ff.id: ff for ff in data.file_folders}
    if len(file_folder_map) != len(data.file_folders):
        errors.append("ファイルフォルダIDが重複しています。")
    for ff in data.file_folders:
        if ff.parent_id is not None and ff.parent_id not in file_folder_map:
            errors.append(
                f"ファイルフォルダ {ff.id} の親フォルダ {ff.parent_id} が存在しません。"
            )
        visited_ff: set[int] = {ff.id}
        curr_ff = ff.parent_id
        while curr_ff is not None:
            if curr_ff in visited_ff:
                errors.append(f"ファイルフォルダ {ff.id} に親子関係の循環参照が検出されました。")
                break
            visited_ff.add(curr_ff)
            parent_ff = file_folder_map.get(curr_ff)
            curr_ff = parent_ff.parent_id if parent_ff else None

    existing_hashes = set(db.scalars(select(StoredFile.sha256_hash)).all()) | set(
        db.scalars(select(StoredFileVersion.sha256_hash)).all()
    )
    duplicate_files_count = 0

    for sf in data.stored_files:
        if sf.folder_id is not None and sf.folder_id not in file_folder_map:
            errors.append(f"ファイル {sf.id} の所属フォルダ {sf.folder_id} が存在しません。")
        if sf.sha256_hash in existing_hashes:
            duplicate_files_count += 1
        if sf.sha256_hash in file_blobs:
            actual_hash = hashlib.sha256(file_blobs[sf.sha256_hash]).hexdigest()
            if actual_hash != sf.sha256_hash:
                errors.append(f"ファイル {sf.original_filename} のSHA-256ハッシュが一致しません。")
        elif bundle.manifest.includes_files:
            errors.append(f"ZIP内にファイル実体が不足しています: {sf.sha256_hash}")
        elif sf.sha256_hash not in existing_hashes:
            warnings.append(
                f"ファイル実体が含まれていません（メタデータのみ）: {sf.original_filename}"
            )

    for fv in data.stored_file_versions:
        if fv.file_id not in file_map:
            errors.append(
                f"ファイルバージョン {fv.id} の参照元ファイル {fv.file_id} が存在しません。"
            )
        if fv.sha256_hash in file_blobs:
            actual_hash = hashlib.sha256(file_blobs[fv.sha256_hash]).hexdigest()
            if actual_hash != fv.sha256_hash:
                errors.append(
                    f"ファイルバージョン {fv.original_filename} (v{fv.version_number}) の"
                    "SHA-256ハッシュが一致しません。"
                )
        elif bundle.manifest.includes_files:
            errors.append(f"ZIP内に過去バージョンファイル実体が不足しています: {fv.sha256_hash}")

    # Note folders cycle & reference checks
    folder_map = {nf.id: nf for nf in data.note_folders}
    if len(folder_map) != len(data.note_folders):
        errors.append("ノートフォルダIDが重複しています。")
    for nf in data.note_folders:
        if nf.parent_id is not None and nf.parent_id not in folder_map:
            errors.append(f"ノートフォルダ {nf.id} の親フォルダ {nf.parent_id} が存在しません。")
        visited_nf: set[int] = {nf.id}
        curr_nf = nf.parent_id
        while curr_nf is not None:
            if curr_nf in visited_nf:
                errors.append(f"ノートフォルダ {nf.id} に親子関係の循環参照が検出されました。")
                break
            visited_nf.add(curr_nf)
            parent_nf = folder_map.get(curr_nf)
            curr_nf = parent_nf.parent_id if parent_nf else None

    for n in data.notes:
        if n.folder_id is not None and n.folder_id not in folder_map:
            errors.append(f"ノート {n.id} の所属フォルダ {n.folder_id} が存在しません。")

    retro_ids = {r.id for r in data.retrospectives}
    tc_ids = {tc.id for tc in data.task_comments}
    wc_ids = {wc.id for wc in data.work_item_comments}
    lesson_ids = {ls.id for ls in data.lessons_learned}
    risk_ids = {rk.id for rk in data.risks}
    checklist_ids = {ci.id for ci in data.checklist_items}
    for r in data.retrospectives:
        if r.task_id is not None and r.task_id not in task_map:
            errors.append(f"振り返り {r.id} の対象タスク {r.task_id} が存在しません。")
    for ls in data.lessons_learned:
        if ls.task_id is not None and ls.task_id not in task_map:
            errors.append(f"教訓 {ls.id} の対象タスク {ls.task_id} が存在しません。")
        if ls.retrospective_id is not None and ls.retrospective_id not in retro_ids:
            errors.append(f"教訓 {ls.id} の参照振り返り {ls.retrospective_id} が存在しません。")
    for rk in data.risks:
        if rk.task_id is not None and rk.task_id not in task_map:
            errors.append(f"リスク {rk.id} の対象タスク {rk.task_id} が存在しません。")
    for ci in data.checklist_items:
        if ci.task_id is not None and ci.task_id not in task_map:
            errors.append(f"チェックリスト {ci.id} の対象タスク {ci.task_id} が存在しません。")
        if ci.retrospective_id is not None and ci.retrospective_id not in retro_ids:
            errors.append(
                f"チェックリスト {ci.id} の参照振り返り {ci.retrospective_id} が存在しません。"
            )
    for act in data.retrospective_actions:
        if act.retrospective_id not in retro_ids:
            errors.append(
                f"アクション {act.id} の振り返り {act.retrospective_id} が存在しません。"
            )
        if act.lesson_id is not None and act.lesson_id not in lesson_ids:
            errors.append(f"アクション {act.id} の参照教訓 {act.lesson_id} が存在しません。")
        if act.risk_id is not None and act.risk_id not in risk_ids:
            errors.append(f"アクション {act.id} の参照リスク {act.risk_id} が存在しません。")
        if act.checklist_item_id is not None and act.checklist_item_id not in checklist_ids:
            errors.append(
                f"アクション {act.id} の参照チェックリスト {act.checklist_item_id} が存在しません。"
            )
    for chk in data.retrospective_comment_checks:
        if chk.retrospective_id not in retro_ids:
            errors.append(
                f"コメントチェック {chk.id} の振り返り {chk.retrospective_id} が存在しません。"
            )
        if chk.comment_type == CommentSourceType.TASK_COMMENT and chk.comment_id not in tc_ids:
            errors.append(
                f"コメントチェック {chk.id} のタスクコメント {chk.comment_id} が存在しません。"
            )
        if (
            chk.comment_type == CommentSourceType.WORK_ITEM_COMMENT
            and chk.comment_id not in wc_ids
        ):
            errors.append(
                f"コメントチェック {chk.id} の作業項目コメント {chk.comment_id} が存在しません。"
            )

    counts = ExportCounts(
        tasks=len(data.tasks),
        work_items=len(data.work_items),
        task_comments=len(data.task_comments),
        work_item_comments=len(data.work_item_comments),
        file_folders=len(data.file_folders),
        stored_files=len(data.stored_files),
        stored_file_versions=len(data.stored_file_versions),
        work_item_attachments=len(data.work_item_attachments),
        task_attachments=len(data.task_attachments),
        note_folders=len(data.note_folders),
        notes=len(data.notes),
        retrospectives=len(data.retrospectives),
        retrospective_actions=len(data.retrospective_actions),
        retrospective_comment_checks=len(data.retrospective_comment_checks),
        lessons_learned=len(data.lessons_learned),
        risks=len(data.risks),
        checklist_items=len(data.checklist_items),
        app_settings=len(data.app_settings),
    )

    return ImportValidationResult(
        valid=len(errors) == 0,
        format_version=bundle.manifest.format_version,
        includes_files=bundle.manifest.includes_files,
        counts=counts,
        duplicate_files_count=duplicate_files_count,
        warnings=warnings,
        errors=errors,
    )


def validate_import_bytes(
    db: Session,
    settings: Settings,
    raw_bytes: bytes,
    filename: str | None = None,
) -> ImportValidationResult:
    bundle, file_blobs = _parse_upload_payload(raw_bytes, filename, settings)
    return _validate_bundle_integrity(db, bundle, file_blobs)


def execute_import_bytes(
    db: Session,
    settings: Settings,
    raw_bytes: bytes,
    mode: Literal["merge", "replace"] = "merge",
    filename: str | None = None,
) -> ImportResult:
    bundle, file_blobs = _parse_upload_payload(raw_bytes, filename, settings)
    validation = _validate_bundle_integrity(db, bundle, file_blobs)
    if not validation.valid:
        raise AppError(
            status_code=400,
            code="IMPORT_VALIDATION_FAILED",
            message="インポートデータの検証に失敗しました。",
            details={"errors": validation.errors},
        )

    data = bundle.data
    newly_written_paths: list[Path] = []
    reused_files_count = 0
    old_orphan_paths: list[Path] = []

    try:
        if mode == "replace":
            existing_stored = db.scalars(select(StoredFile)).all()
            existing_versions = db.scalars(select(StoredFileVersion)).all()
            incoming_hashes = {sf.sha256_hash for sf in data.stored_files} | {
                fv.sha256_hash for fv in data.stored_file_versions
            }
            seen_old_paths: set[str] = set()
            for sf_old in existing_stored:
                if (
                    sf_old.sha256_hash not in incoming_hashes
                    and sf_old.stored_path not in seen_old_paths
                ):
                    seen_old_paths.add(sf_old.stored_path)
                    old_orphan_paths.append(settings.upload_dir / sf_old.stored_path)
            for fv_old in existing_versions:
                if (
                    fv_old.sha256_hash not in incoming_hashes
                    and fv_old.stored_path not in seen_old_paths
                ):
                    seen_old_paths.add(fv_old.stored_path)
                    old_orphan_paths.append(settings.upload_dir / fv_old.stored_path)

            db.execute(delete(RetrospectiveAction))
            db.execute(delete(RetrospectiveCommentCheck))
            db.execute(delete(ChecklistItem))
            db.execute(delete(Risk))
            db.execute(delete(LessonLearned))
            db.execute(delete(Retrospective))
            db.execute(delete(WorkItemAttachment))
            db.execute(delete(TaskAttachment))
            db.execute(delete(WorkItemComment))
            db.execute(delete(TaskComment))
            db.execute(delete(WorkItem))
            db.execute(delete(Task))
            db.execute(delete(StoredFileVersion))
            db.execute(delete(StoredFile))
            db.execute(delete(FileFolder))
            db.execute(delete(NoteVersion))
            db.execute(delete(Note))
            db.execute(delete(NoteFolder))
            db.execute(delete(AppSetting))
            db.flush()

        # 1. Tasks (insert without parent_id first, then update parent_id via remap)
        task_id_map: dict[int, int] = {}
        new_tasks: dict[int, Task] = {}
        for t in data.tasks:
            now = utcnow()
            model = Task(
                parent_id=None,
                title=t.title,
                description=t.description,
                status=t.status.value,
                priority=t.priority.value,
                archive_state=t.archive_state.value,
                sort_order=t.sort_order,
                created_at=t.created_at or now,
                updated_at=t.updated_at or now,
            )
            db.add(model)
            db.flush()
            task_id_map[t.id] = model.id
            new_tasks[t.id] = model

        for t in data.tasks:
            if t.parent_id is not None:
                new_tasks[t.id].parent_id = task_id_map[t.parent_id]
        db.flush()

        # 2. Work items
        wi_id_map: dict[int, int] = {}
        for w in data.work_items:
            now = utcnow()
            wi = WorkItem(
                task_id=task_id_map[w.task_id],
                title=w.title,
                description=w.description,
                priority=w.priority.value,
                planned_start_date=w.planned_start_date,
                planned_end_date=w.planned_end_date,
                actual_start_date=w.actual_start_date,
                actual_end_date=w.actual_end_date,
                progress=w.progress,
                sort_order=w.sort_order,
                created_at=w.created_at or now,
                updated_at=w.updated_at or now,
            )
            db.add(wi)
            db.flush()
            wi_id_map[w.id] = wi.id

        # 3. Comments
        tc_id_map: dict[int, int] = {}
        for tc in data.task_comments:
            now = utcnow()
            model_tc = TaskComment(
                task_id=task_id_map[tc.task_id],
                body=tc.body,
                created_at=tc.created_at or now,
                updated_at=tc.updated_at or now,
            )
            model_tc.tags = tc.tags
            db.add(model_tc)
            db.flush()
            tc_id_map[tc.id] = model_tc.id

        wc_id_map: dict[int, int] = {}
        for wc in data.work_item_comments:
            now = utcnow()
            model_wc = WorkItemComment(
                work_item_id=wi_id_map[wc.work_item_id],
                body=wc.body,
                created_at=wc.created_at or now,
                updated_at=wc.updated_at or now,
            )
            model_wc.tags = wc.tags
            db.add(model_wc)
            db.flush()
            wc_id_map[wc.id] = model_wc.id

        # 4. File folders & stored files
        ff_id_map: dict[int, int] = {}
        new_file_folders: dict[int, FileFolder] = {}
        for ff in data.file_folders:
            now = utcnow()
            model_ff = FileFolder(
                parent_id=None,
                name=ff.name,
                deleted_at=ff.deleted_at,
                created_at=ff.created_at or now,
                updated_at=ff.updated_at or now,
            )
            db.add(model_ff)
            db.flush()
            ff_id_map[ff.id] = model_ff.id
            new_file_folders[ff.id] = model_ff

        for ff in data.file_folders:
            if ff.parent_id is not None:
                new_file_folders[ff.id].parent_id = ff_id_map[ff.parent_id]
        db.flush()

        # Stored files (deduplicate by sha256_hash when not versioned, never overwrite disk)
        file_id_map: dict[int, int] = {}
        existing_by_hash = {sf.sha256_hash: sf for sf in db.scalars(select(StoredFile)).all()}
        imported_new_file_ids: set[int] = set()
        for sf in data.stored_files:
            if sf.sha256_hash in existing_by_hash:
                file_id_map[sf.id] = existing_by_hash[sf.sha256_hash].id
                reused_files_count += 1
                continue

            rel_path = compute_relative_storage_path(sf.sha256_hash)
            phys_path = settings.upload_dir / rel_path
            if sf.sha256_hash in file_blobs and not phys_path.exists():
                phys_path.parent.mkdir(parents=True, exist_ok=True)
                phys_path.write_bytes(file_blobs[sf.sha256_hash])
                newly_written_paths.append(phys_path)

            model_sf = StoredFile(
                folder_id=ff_id_map[sf.folder_id] if sf.folder_id is not None else None,
                sha256_hash=sf.sha256_hash,
                stored_path=rel_path,
                original_filename=sanitize_filename(sf.original_filename),
                description=sf.description,
                content_type=sf.content_type,
                file_size=sf.file_size,
                deleted_at=sf.deleted_at,
                created_at=sf.created_at or utcnow(),
            )
            db.add(model_sf)
            db.flush()
            existing_by_hash[sf.sha256_hash] = model_sf
            file_id_map[sf.id] = model_sf.id
            imported_new_file_ids.add(sf.id)

        for fv in data.stored_file_versions:
            if fv.file_id not in imported_new_file_ids:
                continue
            rel_path = compute_relative_storage_path(fv.sha256_hash)
            phys_path = settings.upload_dir / rel_path
            if fv.sha256_hash in file_blobs and not phys_path.exists():
                phys_path.parent.mkdir(parents=True, exist_ok=True)
                phys_path.write_bytes(file_blobs[fv.sha256_hash])
                newly_written_paths.append(phys_path)
            db.add(
                StoredFileVersion(
                    file_id=file_id_map[fv.file_id],
                    version_number=fv.version_number,
                    sha256_hash=fv.sha256_hash,
                    stored_path=rel_path,
                    original_filename=sanitize_filename(fv.original_filename),
                    description=fv.description,
                    content_type=fv.content_type,
                    file_size=fv.file_size,
                    created_at=fv.created_at or utcnow(),
                )
            )

        # 5. Attachments
        for a in data.work_item_attachments:
            now = utcnow()
            db.add(
                WorkItemAttachment(
                    work_item_id=wi_id_map[a.work_item_id],
                    file_id=file_id_map[a.file_id],
                    display_filename=sanitize_filename(a.display_filename),
                    description=a.description,
                    created_at=a.created_at or now,
                    updated_at=a.updated_at or now,
                )
            )
        for ta in data.task_attachments:
            now = utcnow()
            db.add(
                TaskAttachment(
                    task_id=task_id_map[ta.task_id],
                    file_id=file_id_map[ta.file_id],
                    display_filename=sanitize_filename(ta.display_filename),
                    description=ta.description,
                    created_at=ta.created_at or now,
                    updated_at=ta.updated_at or now,
                )
            )

        # 6. Note folders & notes
        nf_id_map: dict[int, int] = {}
        new_folders: dict[int, NoteFolder] = {}
        for nf in data.note_folders:
            now = utcnow()
            model_nf = NoteFolder(
                parent_id=None,
                name=nf.name,
                deleted_at=nf.deleted_at,
                created_at=nf.created_at or now,
                updated_at=nf.updated_at or now,
            )
            db.add(model_nf)
            db.flush()
            nf_id_map[nf.id] = model_nf.id
            new_folders[nf.id] = model_nf

        for nf in data.note_folders:
            if nf.parent_id is not None:
                new_folders[nf.id].parent_id = nf_id_map[nf.parent_id]
        db.flush()

        note_id_map: dict[int, int] = {}
        for n in data.notes:
            now = utcnow()
            model_n = Note(
                folder_id=nf_id_map[n.folder_id] if n.folder_id is not None else None,
                title=n.title,
                content=n.content,
                is_favorite=n.is_favorite,
                deleted_at=n.deleted_at,
                created_at=n.created_at or now,
                updated_at=n.updated_at or now,
            )
            db.add(model_n)
            db.flush()
            note_id_map[n.id] = model_n.id

        for nv in data.note_versions:
            if nv.note_id not in note_id_map:
                continue
            db.add(
                NoteVersion(
                    note_id=note_id_map[nv.note_id],
                    version_number=nv.version_number,
                    title=nv.title,
                    content=nv.content,
                    created_at=nv.created_at or utcnow(),
                )
            )

        # 7. Ledgers (retrospectives, lessons learned, risks, checklists, actions, checks)
        retro_id_map: dict[int, int] = {}
        used_retro_task_ids: set[int] = set()
        for r in data.retrospectives:
            now = utcnow()
            mapped_task_id = task_id_map[r.task_id] if r.task_id is not None else None
            if mapped_task_id is not None and mapped_task_id in used_retro_task_ids:
                mapped_task_id = None
            if mapped_task_id is not None:
                used_retro_task_ids.add(mapped_task_id)
            model_retro = Retrospective(
                task_id=mapped_task_id,
                title=r.title,
                framework=r.framework.value,
                content=r.content,
                retrospective_date=r.retrospective_date,
                created_at=r.created_at or now,
                updated_at=r.updated_at or now,
            )
            db.add(model_retro)
            db.flush()
            retro_id_map[r.id] = model_retro.id

        lesson_id_map: dict[int, int] = {}
        for ls in data.lessons_learned:
            now = utcnow()
            model_ls = LessonLearned(
                task_id=task_id_map[ls.task_id] if ls.task_id is not None else None,
                retrospective_id=(
                    retro_id_map[ls.retrospective_id]
                    if ls.retrospective_id is not None
                    else None
                ),
                title=ls.title,
                category=ls.category.value,
                lesson_type=ls.lesson_type.value,
                situation=ls.situation,
                root_cause=ls.root_cause,
                countermeasure=ls.countermeasure,
                created_at=ls.created_at or now,
                updated_at=ls.updated_at or now,
            )
            db.add(model_ls)
            db.flush()
            lesson_id_map[ls.id] = model_ls.id

        risk_id_map: dict[int, int] = {}
        for rk in data.risks:
            now = utcnow()
            model_rk = Risk(
                task_id=task_id_map[rk.task_id] if rk.task_id is not None else None,
                title=rk.title,
                description=rk.description,
                probability=rk.probability.value,
                impact=rk.impact.value,
                status=rk.status.value,
                mitigation_plan=rk.mitigation_plan,
                contingency_plan=rk.contingency_plan,
                due_date=rk.due_date,
                created_at=rk.created_at or now,
                updated_at=rk.updated_at or now,
            )
            db.add(model_rk)
            db.flush()
            risk_id_map[rk.id] = model_rk.id

        checklist_id_map: dict[int, int] = {}
        for ci in data.checklist_items:
            now = utcnow()
            model_ci = ChecklistItem(
                phase=ci.phase.value,
                title=ci.title,
                description=ci.description,
                task_id=task_id_map[ci.task_id] if ci.task_id is not None else None,
                retrospective_id=(
                    retro_id_map[ci.retrospective_id]
                    if ci.retrospective_id is not None
                    else None
                ),
                sort_order=ci.sort_order,
                created_at=ci.created_at or now,
                updated_at=ci.updated_at or now,
            )
            db.add(model_ci)
            db.flush()
            checklist_id_map[ci.id] = model_ci.id

        for act in data.retrospective_actions:
            now = utcnow()
            model_act = RetrospectiveAction(
                retrospective_id=retro_id_map[act.retrospective_id],
                title=act.title,
                description=act.description,
                lesson_registered=act.lesson_registered,
                risk_registered=act.risk_registered,
                checklist_registered=act.checklist_registered,
                note_reflected=act.note_reflected,
                is_completed=act.is_completed,
                lesson_id=lesson_id_map[act.lesson_id] if act.lesson_id is not None else None,
                risk_id=risk_id_map[act.risk_id] if act.risk_id is not None else None,
                checklist_item_id=(
                    checklist_id_map[act.checklist_item_id]
                    if act.checklist_item_id is not None
                    else None
                ),
                created_at=act.created_at or now,
                updated_at=act.updated_at or now,
            )
            model_act.targets = act.targets
            db.add(model_act)

        for chk in data.retrospective_comment_checks:
            now = utcnow()
            mapped_comment_id = (
                tc_id_map[chk.comment_id]
                if chk.comment_type == CommentSourceType.TASK_COMMENT
                else wc_id_map[chk.comment_id]
            )
            db.add(
                RetrospectiveCommentCheck(
                    retrospective_id=retro_id_map[chk.retrospective_id],
                    comment_type=chk.comment_type.value,
                    comment_id=mapped_comment_id,
                    created_at=chk.created_at or now,
                )
            )

        for setting_rec in data.app_settings:
            now = utcnow()
            existing_setting = db.get(AppSetting, setting_rec.key)
            if existing_setting is None:
                db.add(
                    AppSetting(
                        key=setting_rec.key,
                        value=setting_rec.value,
                        created_at=setting_rec.created_at or now,
                        updated_at=setting_rec.updated_at or now,
                    )
                )
            elif mode == "replace" or not existing_setting.value.strip():
                existing_setting.value = setting_rec.value
                existing_setting.updated_at = setting_rec.updated_at or now

        db.commit()
    except Exception:
        db.rollback()
        for path in newly_written_paths:
            path.unlink(missing_ok=True)
        raise

    for old_path in old_orphan_paths:
        old_path.unlink(missing_ok=True)

    return ImportResult(
        mode=mode,
        imported_counts=validation.counts,
        reused_files_count=reused_files_count,
        warnings=validation.warnings,
    )
