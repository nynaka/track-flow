import type {
  ActionTarget,
  ArchiveState,
  Attachment,
  ChecklistItem,
  ChecklistPhase,
  CommentSourceType,
  CommentTag,
  FileFolder,
  FileTextContent,
  FileVersion,
  ImportResult,
  ImportValidationResult,
  LessonCategory,
  LessonLearned,
  LessonType,
  NoteDetail,
  NoteFolder,
  NoteTrashPurgeResult,
  NoteTrashResponse,
  NoteTreeResponse,
  NoteVersion,
  PeriodReportResponse,
  Priority,
  Retrospective,
  RetrospectiveAction,
  RetrospectiveFramework,
  RiskItem,
  RiskLevel,
  RiskStatus,
  SearchEntityType,
  SearchResponse,
  StoredFile,
  StoredFileDetail,
  StoredFileUploadResult,
  TaskAttachment,
  TaskComment,
  TaskDetail,
  TaskRetrospectiveBoard,
  TaskStatus,
  TaskSummary,
  TaskZipImportResult,
  TrashedFile,
  TrashedFileFolder,
  WbsBanner,
  WorkItemComment,
  WorkItemDetail,
} from "../types/api";

const API_BASE = "/api/v1";

export class ApiError extends Error {
  status: number;
  code: string;
  details: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, init);
  if (!res.ok) {
    let code = "HTTP_ERROR";
    let message = `リクエストに失敗しました (${res.status})`;
    let details: Record<string, unknown> = {};
    try {
      const body = await res.json();
      if (body?.error) {
        code = body.error.code ?? code;
        message = body.error.message ?? message;
        details = body.error.details ?? details;
      }
    } catch {
      // ignore parse failure
    }
    throw new ApiError(res.status, code, message, details);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  // Tasks
  listTasks(params?: {
    q?: string;
    date_from?: string;
    date_to?: string;
    status?: TaskStatus[];
    exclude_status?: TaskStatus[];
    archive_state?: ArchiveState[];
    include_archived?: boolean;
  }): Promise<TaskSummary[]> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set("q", params.q);
    if (params?.date_from) qs.set("date_from", params.date_from);
    if (params?.date_to) qs.set("date_to", params.date_to);
    if (params?.status) {
      for (const s of params.status) qs.append("status", s);
    }
    if (params?.exclude_status) {
      for (const s of params.exclude_status) qs.append("exclude_status", s);
    }
    if (params?.archive_state) {
      for (const a of params.archive_state) qs.append("archive_state", a);
    }
    if (params?.include_archived) {
      qs.set("include_archived", "true");
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<TaskSummary[]>(`/tasks${suffix}`);
  },
  createTask(payload: {
    title: string;
    description?: string;
    parent_id?: number | null;
    status?: TaskStatus;
    priority?: Priority;
    archive_state?: ArchiveState;
  }): Promise<TaskSummary> {
    return request<TaskSummary>("/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  getTask(taskId: number): Promise<TaskDetail> {
    return request<TaskDetail>(`/tasks/${taskId}`);
  },
  updateTask(
    taskId: number,
    payload: {
      title?: string;
      description?: string;
      parent_id?: number | null;
      status?: TaskStatus;
      priority?: Priority;
      archive_state?: ArchiveState;
    },
  ): Promise<TaskDetail> {
    return request<TaskDetail>(`/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  deleteTask(taskId: number): Promise<void> {
    return request<void>(`/tasks/${taskId}`, { method: "DELETE" });
  },
  getTaskExportUrl(taskId: number): string {
    return `${API_BASE}/tasks/${taskId}/export`;
  },
  importTaskZip(file: File, parentId?: number | null): Promise<TaskZipImportResult> {
    const form = new FormData();
    form.append("file", file);
    if (parentId !== undefined && parentId !== null) {
      form.append("parent_id", String(parentId));
    }
    return request<TaskZipImportResult>("/tasks/import", {
      method: "POST",
      body: form,
    });
  },
  reorderTasks(taskIds: number[]): Promise<TaskSummary[]> {
    return request<TaskSummary[]>("/tasks/reorder", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task_ids: taskIds }),
    });
  },

  // Work Items
  createWorkItem(
    taskId: number,
    payload: {
      title: string;
      description?: string;
      priority?: Priority;
      planned_start_date?: string | null;
      planned_end_date?: string | null;
      actual_start_date?: string | null;
      actual_end_date?: string | null;
      progress?: number;
    },
  ): Promise<WorkItemDetail> {
    return request<WorkItemDetail>(`/tasks/${taskId}/work-items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  getWorkItem(itemId: number): Promise<WorkItemDetail> {
    return request<WorkItemDetail>(`/work-items/${itemId}`);
  },
  updateWorkItem(
    itemId: number,
    payload: {
      title?: string;
      description?: string;
      priority?: Priority;
      planned_start_date?: string | null;
      planned_end_date?: string | null;
      actual_start_date?: string | null;
      actual_end_date?: string | null;
      progress?: number;
      sort_order?: number;
    },
  ): Promise<WorkItemDetail> {
    return request<WorkItemDetail>(`/work-items/${itemId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  reorderWorkItems(taskId: number, workItemIds: number[]): Promise<WorkItemDetail[]> {
    return request<WorkItemDetail[]>(`/tasks/${taskId}/work-items/reorder`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ work_item_ids: workItemIds }),
    });
  },
  updateWorkItemSchedule(
    itemId: number,
    payload: { planned_start_date: string | null; planned_end_date: string | null },
  ): Promise<WorkItemDetail> {
    return request<WorkItemDetail>(`/work-items/${itemId}/schedule`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  deleteWorkItem(itemId: number): Promise<void> {
    return request<void>(`/work-items/${itemId}`, { method: "DELETE" });
  },

  // Comments
  createTaskComment(
    taskId: number,
    body: string,
    tags: CommentTag[] = [],
  ): Promise<TaskComment> {
    return request<TaskComment>(`/tasks/${taskId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body, tags }),
    });
  },
  updateTaskComment(
    commentId: number,
    body: string,
    tags?: CommentTag[],
  ): Promise<TaskComment> {
    const payload: { body: string; tags?: CommentTag[] } = { body };
    if (tags !== undefined) payload.tags = tags;
    return request<TaskComment>(`/task-comments/${commentId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  deleteTaskComment(commentId: number): Promise<void> {
    return request<void>(`/task-comments/${commentId}`, { method: "DELETE" });
  },
  createWorkItemComment(
    itemId: number,
    body: string,
    tags: CommentTag[] = [],
  ): Promise<WorkItemComment> {
    return request<WorkItemComment>(`/work-items/${itemId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body, tags }),
    });
  },
  updateWorkItemComment(
    commentId: number,
    body: string,
    tags?: CommentTag[],
  ): Promise<WorkItemComment> {
    const payload: { body: string; tags?: CommentTag[] } = { body };
    if (tags !== undefined) payload.tags = tags;
    return request<WorkItemComment>(`/work-item-comments/${commentId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  deleteWorkItemComment(commentId: number): Promise<void> {
    return request<void>(`/work-item-comments/${commentId}`, { method: "DELETE" });
  },

  // Attachments & Files
  uploadAttachment(itemId: number, file: File, description: string): Promise<Attachment> {
    const form = new FormData();
    form.append("file", file);
    form.append("description", description);
    return request<Attachment>(`/work-items/${itemId}/attachments`, {
      method: "POST",
      body: form,
    });
  },
  linkExistingFile(
    itemId: number,
    payload: { file_id: number; display_filename?: string; description?: string },
  ): Promise<Attachment> {
    return request<Attachment>(`/work-items/${itemId}/attachments/link`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  updateAttachment(
    attachmentId: number,
    payload: { display_filename?: string; description?: string },
  ): Promise<Attachment> {
    return request<Attachment>(`/attachments/${attachmentId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  unlinkAttachment(attachmentId: number): Promise<void> {
    return request<void>(`/attachments/${attachmentId}`, { method: "DELETE" });
  },
  uploadTaskAttachment(taskId: number, file: File, description: string): Promise<TaskAttachment> {
    const form = new FormData();
    form.append("file", file);
    form.append("description", description);
    return request<TaskAttachment>(`/tasks/${taskId}/attachments`, {
      method: "POST",
      body: form,
    });
  },
  linkExistingFileToTask(
    taskId: number,
    payload: { file_id: number; display_filename?: string; description?: string },
  ): Promise<TaskAttachment> {
    return request<TaskAttachment>(`/tasks/${taskId}/attachments/link`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  updateTaskAttachment(
    attachmentId: number,
    payload: { display_filename?: string; description?: string },
  ): Promise<TaskAttachment> {
    return request<TaskAttachment>(`/task-attachments/${attachmentId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  unlinkTaskAttachment(attachmentId: number): Promise<void> {
    return request<void>(`/task-attachments/${attachmentId}`, { method: "DELETE" });
  },
  listFileFolders(): Promise<FileFolder[]> {
    return request<FileFolder[]>("/file-folders");
  },
  createFileFolder(payload: { name: string; parent_id?: number | null }): Promise<FileFolder> {
    return request<FileFolder>("/file-folders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  updateFileFolder(
    folderId: number,
    payload: { name?: string; parent_id?: number | null },
  ): Promise<FileFolder> {
    return request<FileFolder>(`/file-folders/${folderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  deleteFileFolder(folderId: number, force = false): Promise<void> {
    const suffix = force ? "?force=true" : "";
    return request<void>(`/file-folders/${folderId}${suffix}`, { method: "DELETE" });
  },
  listTrashedFileFolders(): Promise<TrashedFileFolder[]> {
    return request<TrashedFileFolder[]>("/file-folders/trash");
  },
  restoreFileFolder(folderId: number): Promise<FileFolder> {
    return request<FileFolder>(`/file-folders/${folderId}/restore`, { method: "POST" });
  },
  permanentlyDeleteFileFolder(folderId: number): Promise<void> {
    return request<void>(`/file-folders/${folderId}/permanent`, { method: "DELETE" });
  },
  listFiles(params?: {
    q?: string;
    content_type?: string;
    orphans_only?: boolean;
    unassigned_only?: boolean;
  }): Promise<StoredFile[]> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set("q", params.q);
    if (params?.content_type) qs.set("content_type", params.content_type);
    if (params?.orphans_only) qs.set("orphans_only", "true");
    if (params?.unassigned_only) qs.set("unassigned_only", "true");
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<StoredFile[]>(`/files${suffix}`);
  },
  uploadFile(
    file: File,
    options?: { description?: string; folder_id?: number | null },
  ): Promise<StoredFileUploadResult> {
    const form = new FormData();
    form.append("file", file);
    form.append("description", options?.description ?? "");
    if (options?.folder_id !== undefined && options?.folder_id !== null) {
      form.append("folder_id", String(options.folder_id));
    }
    return request<StoredFileUploadResult>("/files", {
      method: "POST",
      body: form,
    });
  },
  getFileDetail(fileId: number): Promise<StoredFileDetail> {
    return request<StoredFileDetail>(`/files/${fileId}`);
  },
  updateFile(
    fileId: number,
    payload: { description?: string; folder_id?: number | null },
  ): Promise<StoredFileDetail> {
    return request<StoredFileDetail>(`/files/${fileId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  getFileDownloadUrl(fileId: number, filename?: string): string {
    const qs = filename ? `?filename=${encodeURIComponent(filename)}` : "";
    return `${API_BASE}/files/${fileId}/download${qs}`;
  },
  listFileVersions(fileId: number): Promise<FileVersion[]> {
    return request<FileVersion[]>(`/files/${fileId}/versions`);
  },
  getFileText(fileId: number): Promise<FileTextContent> {
    return request<FileTextContent>(`/files/${fileId}/text`);
  },
  getFileVersionText(fileId: number, versionId: number): Promise<FileTextContent> {
    return request<FileTextContent>(`/files/${fileId}/versions/${versionId}/text`);
  },
  getFileVersionDownloadUrl(fileId: number, versionId: number): string {
    return `${API_BASE}/files/${fileId}/versions/${versionId}/download`;
  },
  restoreFileVersion(fileId: number, versionId: number): Promise<StoredFileDetail> {
    return request<StoredFileDetail>(`/files/${fileId}/versions/${versionId}/restore`, {
      method: "POST",
    });
  },
  deleteFile(fileId: number, force = false): Promise<void> {
    const suffix = force ? "?force=true" : "";
    return request<void>(`/files/${fileId}${suffix}`, { method: "DELETE" });
  },
  listTrashedFiles(): Promise<TrashedFile[]> {
    return request<TrashedFile[]>("/files/trash");
  },
  restoreFile(fileId: number): Promise<StoredFileDetail> {
    return request<StoredFileDetail>(`/files/${fileId}/restore`, { method: "POST" });
  },
  permanentlyDeleteFile(fileId: number): Promise<void> {
    return request<void>(`/files/${fileId}/permanent`, { method: "DELETE" });
  },
  purgeFileTrash(
    fileIds: number[],
    folderIds: number[] = [],
  ): Promise<{ deleted_count: number; freed_bytes: number; deleted_folders?: number }> {
    return request<{ deleted_count: number; freed_bytes: number; deleted_folders?: number }>(
      "/files/trash/purge",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file_ids: fileIds, folder_ids: folderIds }),
      },
    );
  },

  // Export & Import
  getExportUrl(format: "zip" | "json"): string {
    return `${API_BASE}/export?format=${format}`;
  },
  validateImport(file: File): Promise<ImportValidationResult> {
    const form = new FormData();
    form.append("file", file);
    return request<ImportValidationResult>("/import/validate", {
      method: "POST",
      body: form,
    });
  },
  executeImport(file: File, mode: "merge" | "replace"): Promise<ImportResult> {
    const form = new FormData();
    form.append("file", file);
    return request<ImportResult>(`/import?mode=${mode}`, {
      method: "POST",
      body: form,
    });
  },

  // Notes & Note Folders
  getNoteTree(): Promise<NoteTreeResponse> {
    return request<NoteTreeResponse>("/notes/tree");
  },
  createNoteFolder(payload: { name: string; parent_id?: number | null }): Promise<NoteFolder> {
    return request<NoteFolder>("/note-folders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  updateNoteFolder(
    folderId: number,
    payload: { name?: string; parent_id?: number | null },
  ): Promise<NoteFolder> {
    return request<NoteFolder>(`/note-folders/${folderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  deleteNoteFolder(folderId: number): Promise<void> {
    return request<void>(`/note-folders/${folderId}`, { method: "DELETE" });
  },
  createNote(payload: {
    title: string;
    content?: string;
    folder_id?: number | null;
    is_favorite?: boolean;
  }): Promise<NoteDetail> {
    return request<NoteDetail>("/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  getNote(noteId: number): Promise<NoteDetail> {
    return request<NoteDetail>(`/notes/${noteId}`);
  },
  updateNote(
    noteId: number,
    payload: { title?: string; content?: string; folder_id?: number | null; is_favorite?: boolean },
  ): Promise<NoteDetail> {
    return request<NoteDetail>(`/notes/${noteId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  deleteNote(noteId: number): Promise<void> {
    return request<void>(`/notes/${noteId}`, { method: "DELETE" });
  },
  getNoteDownloadUrl(noteId: number): string {
    return `${API_BASE}/notes/${noteId}/download`;
  },
  getNoteTrash(): Promise<NoteTrashResponse> {
    return request<NoteTrashResponse>("/notes/trash");
  },
  restoreNote(noteId: number): Promise<NoteDetail> {
    return request<NoteDetail>(`/notes/${noteId}/restore`, { method: "POST" });
  },
  restoreNoteFolder(folderId: number): Promise<NoteFolder> {
    return request<NoteFolder>(`/note-folders/${folderId}/restore`, { method: "POST" });
  },
  permanentlyDeleteNote(noteId: number): Promise<void> {
    return request<void>(`/notes/${noteId}/permanent`, { method: "DELETE" });
  },
  permanentlyDeleteNoteFolder(folderId: number): Promise<void> {
    return request<void>(`/note-folders/${folderId}/permanent`, { method: "DELETE" });
  },
  purgeNoteTrash(payload: {
    note_ids: number[];
    folder_ids: number[];
  }): Promise<NoteTrashPurgeResult> {
    return request<NoteTrashPurgeResult>("/notes/trash/purge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  listNoteVersions(noteId: number): Promise<NoteVersion[]> {
    return request<NoteVersion[]>(`/notes/${noteId}/versions`);
  },
  restoreNoteVersion(noteId: number, versionId: number): Promise<NoteDetail> {
    return request<NoteDetail>(`/notes/${noteId}/versions/${versionId}/restore`, {
      method: "POST",
    });
  },

  // Period Activity Reports
  getPeriodReport(params: {
    date_from: string;
    date_to: string;
    period_label?: string;
    tz_offset_minutes?: number;
  }): Promise<PeriodReportResponse> {
    const qs = new URLSearchParams({
      date_from: params.date_from,
      date_to: params.date_to,
    });
    if (params.period_label) qs.set("period_label", params.period_label);
    if (params.tz_offset_minutes !== undefined) {
      qs.set("tz_offset_minutes", String(params.tz_offset_minutes));
    }
    return request<PeriodReportResponse>(`/reports/period?${qs.toString()}`);
  },
  getPeriodReportDownloadUrl(params: {
    date_from: string;
    date_to: string;
    period_label?: string;
    tz_offset_minutes?: number;
  }): string {
    const qs = new URLSearchParams({
      date_from: params.date_from,
      date_to: params.date_to,
    });
    if (params.period_label) qs.set("period_label", params.period_label);
    if (params.tz_offset_minutes !== undefined) {
      qs.set("tz_offset_minutes", String(params.tz_offset_minutes));
    }
    return `${API_BASE}/reports/period/markdown?${qs.toString()}`;
  },

  // Global Text Search
  searchTexts(params?: {
    q?: string;
    types?: SearchEntityType[];
    limit?: number;
    offset?: number;
  }): Promise<SearchResponse> {
    const qs = new URLSearchParams();
    qs.set("q", params?.q ?? "");
    if (params?.types) {
      for (const t of params.types) {
        qs.append("types", t);
      }
    }
    if (params?.limit !== undefined) qs.set("limit", String(params.limit));
    if (params?.offset !== undefined) qs.set("offset", String(params.offset));
    return request<SearchResponse>(`/search?${qs.toString()}`);
  },

  // Ledgers: Retrospectives (1 per task, KPTA)
  listRetrospectives(params?: {
    task_id?: number;
    framework?: RetrospectiveFramework;
    q?: string;
  }): Promise<Retrospective[]> {
    const qs = new URLSearchParams();
    if (params?.task_id !== undefined) qs.set("task_id", String(params.task_id));
    if (params?.framework) qs.set("framework", params.framework);
    if (params?.q) qs.set("q", params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<Retrospective[]>(`/ledgers/retrospectives${suffix}`);
  },
  createRetrospective(payload: {
    title: string;
    task_id?: number | null;
    framework?: RetrospectiveFramework;
    content?: string;
    retrospective_date?: string | null;
  }): Promise<Retrospective> {
    return request<Retrospective>("/ledgers/retrospectives", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  updateRetrospective(
    retrospectiveId: number,
    payload: {
      title?: string;
      task_id?: number | null;
      framework?: RetrospectiveFramework;
      content?: string;
      retrospective_date?: string | null;
    },
  ): Promise<Retrospective> {
    return request<Retrospective>(`/ledgers/retrospectives/${retrospectiveId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  deleteRetrospective(retrospectiveId: number): Promise<void> {
    return request<void>(`/ledgers/retrospectives/${retrospectiveId}`, {
      method: "DELETE",
    });
  },
  getTaskRetrospectiveBoard(taskId: number): Promise<TaskRetrospectiveBoard> {
    return request<TaskRetrospectiveBoard>(`/ledgers/tasks/${taskId}/retrospective`);
  },
  ensureTaskRetrospectiveBoard(taskId: number): Promise<TaskRetrospectiveBoard> {
    return request<TaskRetrospectiveBoard>(`/ledgers/tasks/${taskId}/retrospective`, {
      method: "POST",
    });
  },
  toggleRetrospectiveCommentCheck(
    retrospectiveId: number,
    payload: { comment_type: CommentSourceType; comment_id: number; checked: boolean },
  ): Promise<{
    retrospective_id: number;
    comment_type: CommentSourceType;
    comment_id: number;
    checked: boolean;
  }> {
    return request(`/ledgers/retrospectives/${retrospectiveId}/comment-checks`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },

  // Ledgers: Retrospective Actions & Candidates
  createRetrospectiveAction(
    retrospectiveId: number,
    payload: { title: string; description?: string; targets: ActionTarget[] },
  ): Promise<RetrospectiveAction> {
    return request<RetrospectiveAction>(`/ledgers/retrospectives/${retrospectiveId}/actions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  updateRetrospectiveAction(
    actionId: number,
    payload: { title?: string; description?: string; targets?: ActionTarget[] },
  ): Promise<RetrospectiveAction> {
    return request<RetrospectiveAction>(`/ledgers/retrospective-actions/${actionId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  updateRetrospectiveActionFlags(
    actionId: number,
    payload: {
      lesson_registered?: boolean;
      risk_registered?: boolean;
      checklist_registered?: boolean;
      note_reflected?: boolean;
      is_completed?: boolean;
    },
  ): Promise<RetrospectiveAction> {
    return request<RetrospectiveAction>(`/ledgers/retrospective-actions/${actionId}/flags`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  deleteRetrospectiveAction(actionId: number): Promise<void> {
    return request<void>(`/ledgers/retrospective-actions/${actionId}`, {
      method: "DELETE",
    });
  },
  listActionCandidates(params: {
    target: ActionTarget;
    include_completed?: boolean;
  }): Promise<RetrospectiveAction[]> {
    const qs = new URLSearchParams({ target: params.target });
    if (params.include_completed) qs.set("include_completed", "true");
    return request<RetrospectiveAction[]>(`/ledgers/action-candidates?${qs.toString()}`);
  },

  // Ledgers: Lessons Learned
  listLessons(params?: {
    task_id?: number;
    retrospective_id?: number;
    lesson_type?: LessonType;
    category?: LessonCategory;
    q?: string;
  }): Promise<LessonLearned[]> {
    const qs = new URLSearchParams();
    if (params?.task_id !== undefined) qs.set("task_id", String(params.task_id));
    if (params?.retrospective_id !== undefined) {
      qs.set("retrospective_id", String(params.retrospective_id));
    }
    if (params?.lesson_type) qs.set("lesson_type", params.lesson_type);
    if (params?.category) qs.set("category", params.category);
    if (params?.q) qs.set("q", params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<LessonLearned[]>(`/ledgers/lessons${suffix}`);
  },
  createLesson(payload: {
    title: string;
    task_id?: number | null;
    retrospective_id?: number | null;
    source_action_id?: number | null;
    category?: LessonCategory;
    lesson_type?: LessonType;
    situation?: string;
    root_cause?: string;
    countermeasure?: string;
  }): Promise<LessonLearned> {
    return request<LessonLearned>("/ledgers/lessons", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  updateLesson(
    lessonId: number,
    payload: {
      title?: string;
      task_id?: number | null;
      retrospective_id?: number | null;
      category?: LessonCategory;
      lesson_type?: LessonType;
      situation?: string;
      root_cause?: string;
      countermeasure?: string;
    },
  ): Promise<LessonLearned> {
    return request<LessonLearned>(`/ledgers/lessons/${lessonId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  deleteLesson(lessonId: number): Promise<void> {
    return request<void>(`/ledgers/lessons/${lessonId}`, {
      method: "DELETE",
    });
  },

  // Ledgers: Risks
  listRisks(params?: {
    task_id?: number;
    status?: RiskStatus;
    probability?: RiskLevel;
    impact?: RiskLevel;
    q?: string;
  }): Promise<RiskItem[]> {
    const qs = new URLSearchParams();
    if (params?.task_id !== undefined) qs.set("task_id", String(params.task_id));
    if (params?.status) qs.set("status", params.status);
    if (params?.probability) qs.set("probability", params.probability);
    if (params?.impact) qs.set("impact", params.impact);
    if (params?.q) qs.set("q", params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<RiskItem[]>(`/ledgers/risks${suffix}`);
  },
  createRisk(payload: {
    title: string;
    task_id?: number | null;
    source_action_id?: number | null;
    description?: string;
    probability?: RiskLevel;
    impact?: RiskLevel;
    status?: RiskStatus;
    mitigation_plan?: string;
    contingency_plan?: string;
    due_date?: string | null;
  }): Promise<RiskItem> {
    return request<RiskItem>("/ledgers/risks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  updateRisk(
    riskId: number,
    payload: {
      title?: string;
      task_id?: number | null;
      description?: string;
      probability?: RiskLevel;
      impact?: RiskLevel;
      status?: RiskStatus;
      mitigation_plan?: string;
      contingency_plan?: string;
      due_date?: string | null;
    },
  ): Promise<RiskItem> {
    return request<RiskItem>(`/ledgers/risks/${riskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  deleteRisk(riskId: number): Promise<void> {
    return request<void>(`/ledgers/risks/${riskId}`, {
      method: "DELETE",
    });
  },

  // Ledgers: Checklists (Phase-based)
  listChecklistItems(params?: {
    phase?: ChecklistPhase;
    task_id?: number;
    retrospective_id?: number;
    q?: string;
  }): Promise<ChecklistItem[]> {
    const qs = new URLSearchParams();
    if (params?.phase) qs.set("phase", params.phase);
    if (params?.task_id !== undefined) qs.set("task_id", String(params.task_id));
    if (params?.retrospective_id !== undefined) {
      qs.set("retrospective_id", String(params.retrospective_id));
    }
    if (params?.q) qs.set("q", params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<ChecklistItem[]>(`/ledgers/checklists${suffix}`);
  },
  createChecklistItem(payload: {
    phase: ChecklistPhase;
    title: string;
    description?: string;
    task_id?: number | null;
    retrospective_id?: number | null;
    source_action_id?: number | null;
    sort_order?: number;
  }): Promise<ChecklistItem> {
    return request<ChecklistItem>("/ledgers/checklists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  updateChecklistItem(
    itemId: number,
    payload: {
      phase?: ChecklistPhase;
      title?: string;
      description?: string;
      task_id?: number | null;
      retrospective_id?: number | null;
      sort_order?: number;
    },
  ): Promise<ChecklistItem> {
    return request<ChecklistItem>(`/ledgers/checklists/${itemId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },
  deleteChecklistItem(itemId: number): Promise<void> {
    return request<void>(`/ledgers/checklists/${itemId}`, {
      method: "DELETE",
    });
  },

  // App Settings / WBS Memo Banner
  getWbsBanner(): Promise<WbsBanner> {
    return request<WbsBanner>("/settings/wbs-banner");
  },
  updateWbsBanner(content: string): Promise<WbsBanner> {
    return request<WbsBanner>("/settings/wbs-banner", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    });
  },
};
