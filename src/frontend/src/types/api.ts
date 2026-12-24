export type TaskStatus = "new" | "in_progress" | "completed" | "on_hold" | "deferred";
export type Priority = "highest" | "high" | "normal" | "low";
export type ArchiveState = "active" | "archive" | "deep_archive";

export interface TaskSummary {
  id: number;
  parent_id: number | null;
  parent_title: string | null;
  parent_status: TaskStatus | null;
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  archive_state: ArchiveState;
  sort_order?: number;
  planned_start_date: string | null;
  planned_end_date: string | null;
  actual_start_date: string | null;
  actual_end_date: string | null;
  progress?: number | null;
  work_item_count: number;
  created_at: string;
  updated_at: string;
}

export interface TaskAncestor {
  id: number;
  title: string;
  status: TaskStatus;
}

export type CommentTag = "keep" | "problem" | "try" | "knowledge";

export interface TaskComment {
  id: number;
  task_id: number;
  body: string;
  tags?: CommentTag[];
  created_at: string;
  updated_at: string;
}

export interface WorkItemComment {
  id: number;
  work_item_id: number;
  body: string;
  tags?: CommentTag[];
  created_at: string;
  updated_at: string;
}

export interface Attachment {
  id: number;
  work_item_id: number;
  file_id: number;
  display_filename: string;
  description: string;
  sha256_hash: string;
  content_type: string;
  file_size: number;
  deduplicated: boolean;
  new_version_created?: boolean;
  created_at: string;
  updated_at: string;
}

export interface TaskAttachment {
  id: number;
  task_id: number;
  file_id: number;
  display_filename: string;
  description: string;
  sha256_hash: string;
  content_type: string;
  file_size: number;
  deduplicated: boolean;
  new_version_created?: boolean;
  created_at: string;
  updated_at: string;
}

export interface WorkItemDetail {
  id: number;
  task_id: number;
  title: string;
  description: string;
  priority: Priority;
  planned_start_date: string | null;
  planned_end_date: string | null;
  actual_start_date: string | null;
  actual_end_date: string | null;
  progress?: number;
  sort_order: number;
  attachment_count: number;
  comment_count: number;
  created_at: string;
  updated_at: string;
  attachments: Attachment[];
  comments: WorkItemComment[];
}

export interface TaskDetail {
  id: number;
  parent_id: number | null;
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  archive_state: ArchiveState;
  sort_order?: number;
  ancestors: TaskAncestor[];
  children_ids: number[];
  work_items: WorkItemDetail[];
  comments: TaskComment[];
  attachments: TaskAttachment[];
  created_at: string;
  updated_at: string;
}

export interface FileReference {
  attachment_id: number;
  target_type?: "task" | "work_item";
  work_item_id: number | null;
  work_item_title: string | null;
  task_id: number;
  task_title: string;
  display_filename: string;
  description: string;
}

export interface FileFolder {
  id: number;
  parent_id: number | null;
  name: string;
  created_at: string;
  updated_at: string;
}

export interface FileFolderAncestor {
  id: number;
  name: string;
}

export interface TrashedFileFolder {
  id: number;
  parent_id: number | null;
  name: string;
  folder_path: string;
  deleted_at: string;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

export interface StoredFile {
  id: number;
  folder_id: number | null;
  sha256_hash: string;
  original_filename: string;
  description: string;
  content_type: string;
  file_size: number;
  reference_count: number;
  version_count?: number;
  current_version?: number;
  is_text?: boolean;
  created_at: string;
}

export interface StoredFileDetail extends StoredFile {
  ancestors?: FileFolderAncestor[];
  references: FileReference[];
}

export interface StoredFileUploadResult extends StoredFileDetail {
  deduplicated: boolean;
  new_version_created?: boolean;
}

export interface FileVersion {
  id: number;
  file_id: number;
  version_number: number;
  sha256_hash: string;
  original_filename: string;
  description: string;
  content_type: string;
  file_size: number;
  is_text: boolean;
  created_at: string;
}

export interface FileTextContent {
  is_text: boolean;
  content: string | null;
  reason: string | null;
  file_size: number;
  content_type: string;
}

export interface ExportCounts {
  tasks: number;
  work_items: number;
  task_comments: number;
  work_item_comments: number;
  file_folders?: number;
  stored_files: number;
  stored_file_versions?: number;
  work_item_attachments: number;
  task_attachments?: number;
  note_folders?: number;
  notes?: number;
  retrospective_templates?: number;
  retrospectives?: number;
  lessons_learned?: number;
  risks?: number;
}

export interface NoteFolder {
  id: number;
  parent_id: number | null;
  name: string;
  created_at: string;
  updated_at: string;
}

export interface NoteFolderAncestor {
  id: number;
  name: string;
}

export interface NoteSummary {
  id: number;
  folder_id: number | null;
  title: string;
  is_favorite?: boolean;
  created_at: string;
  updated_at: string;
}

export interface NoteDetail {
  id: number;
  folder_id: number | null;
  title: string;
  content: string;
  is_favorite?: boolean;
  ancestors: NoteFolderAncestor[];
  version_count?: number;
  created_at: string;
  updated_at: string;
}

export interface NoteVersion {
  id: number;
  note_id: number;
  version_number: number;
  title: string;
  content: string;
  created_at: string;
}

export interface NoteTreeResponse {
  folders: NoteFolder[];
  notes: NoteSummary[];
}

export interface TrashedNoteFolder {
  id: number;
  parent_id: number | null;
  name: string;
  folder_path: string;
  deleted_at: string;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

export interface TrashedNote {
  id: number;
  folder_id: number | null;
  folder_path: string;
  title: string;
  content_preview: string;
  deleted_at: string;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

export interface NoteTrashResponse {
  retention_days: number;
  folders: TrashedNoteFolder[];
  notes: TrashedNote[];
}

export interface NoteTrashPurgeResult {
  deleted_notes: number;
  deleted_folders: number;
}

export interface TrashedFile {
  id: number;
  folder_id?: number | null;
  folder_path?: string;
  sha256_hash: string;
  original_filename: string;
  description: string;
  content_type: string;
  file_size: number;
  created_at: string;
  deleted_at: string;
  expires_at: string;
}

export interface ImportValidationResult {
  valid: boolean;
  format_version: string;
  includes_files: boolean;
  counts: ExportCounts;
  duplicate_files_count: number;
  warnings: string[];
  errors: string[];
}

export interface ImportResult {
  mode: "merge" | "replace";
  imported_counts: ExportCounts;
  reused_files_count: number;
  warnings: string[];
}

export interface PeriodReportSummary {
  task_count: number;
  work_item_count: number;
  comment_count: number;
  attachment_count: number;
}

export interface PeriodReportWorkItem {
  id: number;
  task_id: number;
  title: string;
  description: string;
  priority: Priority;
  planned_start_date: string | null;
  planned_end_date: string | null;
  actual_start_date: string | null;
  actual_end_date: string | null;
  progress?: number;
  sort_order: number;
  match_reasons: string[];
  comments: WorkItemComment[];
  attachments: Attachment[];
  created_at: string;
  updated_at: string;
}

export interface PeriodReportTask {
  id: number;
  parent_id: number | null;
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  ancestors: TaskAncestor[];
  match_reasons: string[];
  work_items: PeriodReportWorkItem[];
  comments: TaskComment[];
  attachments: TaskAttachment[];
  created_at: string;
  updated_at: string;
}

export interface PeriodReportResponse {
  date_from: string;
  date_to: string;
  period_label: string;
  summary: PeriodReportSummary;
  tasks: PeriodReportTask[];
}

export type SearchEntityType =
  | "task"
  | "work_item"
  | "task_comment"
  | "work_item_comment"
  | "task_attachment"
  | "work_item_attachment"
  | "stored_file"
  | "note"
  | "retrospective"
  | "lesson"
  | "risk"
  | "checklist";

export interface SearchResultItem {
  entity_type: SearchEntityType;
  entity_id: number;
  title: string;
  text: string;
  timestamp: string;
  link: string;
  task_id?: number | null;
  task_title?: string | null;
  task_archive_state?: ArchiveState | null;
  work_item_id?: number | null;
  work_item_title?: string | null;
  note_id?: number | null;
  note_title?: string | null;
  file_id?: number | null;
  display_filename?: string | null;
}

export interface SearchResponse {
  query: string;
  total: number;
  items: SearchResultItem[];
}

export interface TaskZipImportResult {
  root_task_id: number;
  root_task_title: string;
  imported_tasks: number;
  imported_work_items: number;
  imported_comments: number;
  imported_attachments: number;
  reused_files: number;
  warnings: string[];
}

export type RetrospectiveFramework = "kpt" | "kpta" | "other";
export type ActionTarget = "lesson" | "risk" | "checklist" | "knowledge";
export type CommentSourceType = "task_comment" | "work_item_comment";
export type ChecklistPhase =
  | "requirements"
  | "basic_design"
  | "detailed_design"
  | "implementation_original"
  | "implementation_ai"
  | "automated_test"
  | "manual_test"
  | "integration_acceptance_test";
export type LessonType = "failure" | "success" | "improvement";
export type LessonCategory =
  | "process"
  | "technical"
  | "communication"
  | "estimation"
  | "quality"
  | "general";
export type RiskLevel = "low" | "medium" | "high";
export type RiskStatus = "open" | "mitigating" | "occurred" | "closed";

export interface Retrospective {
  id: number;
  task_id: number | null;
  task_title: string | null;
  title: string;
  framework: RetrospectiveFramework;
  content: string;
  retrospective_date: string | null;
  actions_count: number;
  created_at: string;
  updated_at: string;
}

export interface CheckedRetrospectiveRef {
  retrospective_id: number;
  task_id: number | null;
  task_title: string | null;
}

export interface KptCommentItem {
  comment_type: CommentSourceType;
  comment_id: number;
  task_id: number;
  task_title: string;
  is_descendant: boolean;
  work_item_id: number | null;
  work_item_title: string | null;
  body: string;
  tags: CommentTag[];
  created_at: string;
  updated_at: string;
  checked_in_current: boolean;
  checked_in_descendants: CheckedRetrospectiveRef[];
}

export interface RetrospectiveAction {
  id: number;
  retrospective_id: number;
  retrospective_title: string;
  task_id: number | null;
  task_title: string | null;
  title: string;
  description: string;
  targets: ActionTarget[];
  lesson_registered: boolean;
  risk_registered: boolean;
  checklist_registered: boolean;
  note_reflected: boolean;
  is_completed?: boolean;
  lesson_id: number | null;
  risk_id: number | null;
  checklist_item_id: number | null;
  created_at: string;
  updated_at: string;
}

export interface TaskRetrospectiveBoard {
  task_id: number;
  task_title: string;
  retrospective: Retrospective | null;
  kpt_comments: KptCommentItem[];
  actions: RetrospectiveAction[];
}

export interface ChecklistItem {
  id: number;
  phase: ChecklistPhase;
  title: string;
  description: string;
  task_id: number | null;
  task_title: string | null;
  retrospective_id: number | null;
  retrospective_title: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface LessonLearned {
  id: number;
  task_id: number | null;
  task_title: string | null;
  retrospective_id: number | null;
  retrospective_title: string | null;
  title: string;
  category: LessonCategory;
  lesson_type: LessonType;
  situation: string;
  root_cause: string;
  countermeasure: string;
  created_at: string;
  updated_at: string;
}

export interface RiskItem {
  id: number;
  task_id: number | null;
  task_title: string | null;
  title: string;
  description: string;
  probability: RiskLevel;
  impact: RiskLevel;
  status: RiskStatus;
  mitigation_plan: string;
  contingency_plan: string;
  due_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface WbsBanner {
  content: string;
  updated_at: string | null;
}
