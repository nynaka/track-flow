import {
  AlertTriangle,
  BookOpenCheck,
  CheckSquare,
  ClipboardList,
  Edit3,
  ExternalLink,
  Lightbulb,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { ActionCandidatesPanel } from "../components/ActionCandidatesPanel";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { MarkdownView } from "../components/MarkdownView";
import { RetrospectiveKanbanTab } from "../components/RetrospectiveKanbanTab";
import type {
  ChecklistItem,
  ChecklistPhase,
  LessonCategory,
  LessonLearned,
  LessonType,
  Retrospective,
  RetrospectiveAction,
  RiskItem,
  RiskLevel,
  RiskStatus,
  TaskSummary,
} from "../types/api";
import {
  CHECKLIST_PHASE_BADGE_CLASSES,
  CHECKLIST_PHASE_LABELS,
  CHECKLIST_PHASE_ORDER,
  LESSON_CATEGORY_LABELS,
  LESSON_TYPE_BADGE_CLASSES,
  LESSON_TYPE_LABELS,
  RISK_LEVEL_LABELS,
  RISK_STATUS_BADGE_CLASSES,
  RISK_STATUS_LABELS,
  computeRiskSeverity,
} from "../utils/ledger";

type LedgerTab = "retrospectives" | "lessons" | "risks" | "checklists";

function parseTab(raw: string | null): LedgerTab {
  if (raw === "lessons" || raw === "risks" || raw === "checklists") return raw;
  return "retrospectives";
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function LedgersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = parseTab(searchParams.get("tab"));
  const requestedId = Number(searchParams.get("id")) || null;
  const requestedTaskId = Number(searchParams.get("taskId")) || null;

  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [retrospectives, setRetrospectives] = useState<Retrospective[]>([]);
  const [lessons, setLessons] = useState<LessonLearned[]>([]);
  const [risks, setRisks] = useState<RiskItem[]>([]);
  const [checklists, setChecklists] = useState<ChecklistItem[]>([]);

  // Action candidates for each ledger
  const [lessonCandidates, setLessonCandidates] = useState<RetrospectiveAction[]>([]);
  const [riskCandidates, setRiskCandidates] = useState<RetrospectiveAction[]>([]);
  const [checklistCandidates, setChecklistCandidates] = useState<RetrospectiveAction[]>([]);
  const [showCompletedLessonCand, setShowCompletedLessonCand] = useState(false);
  const [showCompletedRiskCand, setShowCompletedRiskCand] = useState(false);
  const [showCompletedChecklistCand, setShowCompletedChecklistCand] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Lesson tab states
  const [lessonQuery, setLessonQuery] = useState("");
  const [lessonTypeFilter, setLessonTypeFilter] = useState<LessonType | "all">("all");
  const [lessonCategoryFilter, setLessonCategoryFilter] = useState<LessonCategory | "all">("all");
  const [selectedLessonId, setSelectedLessonId] = useState<number | null>(null);
  const [lessonMode, setLessonMode] = useState<"view" | "create" | "edit">("view");
  const [lessonSourceActionId, setLessonSourceActionId] = useState<number | null>(null);

  const [lessonTitle, setLessonTitle] = useState("");
  const [lessonTaskId, setLessonTaskId] = useState<string>("");
  const [lessonRetroId, setLessonRetroId] = useState<string>("");
  const [lessonType, setLessonType] = useState<LessonType>("failure");
  const [lessonCategory, setLessonCategory] = useState<LessonCategory>("general");
  const [lessonSituation, setLessonSituation] = useState("");
  const [lessonRootCause, setLessonRootCause] = useState("");
  const [lessonCountermeasure, setLessonCountermeasure] = useState("");

  // Risk tab states
  const [riskQuery, setRiskQuery] = useState("");
  const [riskStatusFilter, setRiskStatusFilter] = useState<RiskStatus | "all">("all");
  const [selectedRiskId, setSelectedRiskId] = useState<number | null>(null);
  const [riskMode, setRiskMode] = useState<"view" | "create" | "edit">("view");
  const [riskSourceActionId, setRiskSourceActionId] = useState<number | null>(null);

  const [riskTitle, setRiskTitle] = useState("");
  const [riskTaskId, setRiskTaskId] = useState<string>("");
  const [riskDescription, setRiskDescription] = useState("");
  const [riskProbability, setRiskProbability] = useState<RiskLevel>("medium");
  const [riskImpact, setRiskImpact] = useState<RiskLevel>("medium");
  const [riskStatus, setRiskStatus] = useState<RiskStatus>("open");
  const [riskMitigation, setRiskMitigation] = useState("");
  const [riskContingency, setRiskContingency] = useState("");
  const [riskDueDate, setRiskDueDate] = useState("");

  // Checklist tab states
  const [checklistQuery, setChecklistQuery] = useState("");
  const [checklistPhaseFilter, setChecklistPhaseFilter] = useState<ChecklistPhase | "all">("all");
  const [selectedChecklistId, setSelectedChecklistId] = useState<number | null>(null);
  const [checklistMode, setChecklistMode] = useState<"view" | "create" | "edit">("view");
  const [checklistSourceActionId, setChecklistSourceActionId] = useState<number | null>(null);

  const [checklistPhase, setChecklistPhase] = useState<ChecklistPhase>("requirements");
  const [checklistTitle, setChecklistTitle] = useState("");
  const [checklistDesc, setChecklistDesc] = useState("");
  const [checklistTaskId, setChecklistTaskId] = useState<string>("");
  const [checklistRetroId, setChecklistRetroId] = useState<string>("");

  const loadCandidates = useCallback(async () => {
    try {
      const [lCand, rCand, cCand] = await Promise.all([
        api.listActionCandidates({
          target: "lesson",
          include_completed: showCompletedLessonCand,
        }),
        api.listActionCandidates({
          target: "risk",
          include_completed: showCompletedRiskCand,
        }),
        api.listActionCandidates({
          target: "checklist",
          include_completed: showCompletedChecklistCand,
        }),
      ]);
      setLessonCandidates(lCand);
      setRiskCandidates(rCand);
      setChecklistCandidates(cCand);
    } catch {
      // Ignore candidate fetch error if base load already handles errors
    }
  }, [showCompletedLessonCand, showCompletedRiskCand, showCompletedChecklistCand]);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [taskList, retroList, lessonList, riskList, checklistList] = await Promise.all([
        api.listTasks(),
        api.listRetrospectives(),
        api.listLessons(),
        api.listRisks(),
        api.listChecklistItems(),
      ]);
      setTasks(taskList);
      setRetrospectives(retroList);
      setLessons(lessonList);
      setRisks(riskList);
      setChecklists(checklistList);
      await loadCandidates();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "台帳データの取得に失敗しました。");
    } finally {
      setLoading(false);
    }
  }, [loadCandidates]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    void loadCandidates();
  }, [loadCandidates]);

  // Sync URL query id -> selected item
  useEffect(() => {
    if (activeTab === "lessons" && requestedId && lessons.some((l) => l.id === requestedId)) {
      setSelectedLessonId(requestedId);
      setLessonMode("view");
    } else if (activeTab === "risks" && requestedId && risks.some((r) => r.id === requestedId)) {
      setSelectedRiskId(requestedId);
      setRiskMode("view");
    } else if (
      activeTab === "checklists" &&
      requestedId &&
      checklists.some((c) => c.id === requestedId)
    ) {
      setSelectedChecklistId(requestedId);
      setChecklistMode("view");
    }
  }, [activeTab, requestedId, lessons, risks, checklists]);

  const switchTab = (tab: LedgerTab) => {
    setNotice(null);
    setError(null);
    const next = new URLSearchParams();
    next.set("tab", tab);
    setSearchParams(next);
  };

  // Filtered lists
  const filteredLessons = useMemo(() => {
    const tokens = lessonQuery
      .replace(/\u3000/g, " ")
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    return lessons.filter((l) => {
      if (lessonTypeFilter !== "all" && l.lesson_type !== lessonTypeFilter) return false;
      if (lessonCategoryFilter !== "all" && l.category !== lessonCategoryFilter) return false;
      if (tokens.length === 0) return true;
      const hay =
        `${l.title}\n${l.situation}\n${l.root_cause}\n${l.countermeasure}\n${l.task_title ?? ""}`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });
  }, [lessons, lessonQuery, lessonTypeFilter, lessonCategoryFilter]);

  const filteredRisks = useMemo(() => {
    const tokens = riskQuery
      .replace(/\u3000/g, " ")
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    return risks.filter((r) => {
      if (riskStatusFilter !== "all" && r.status !== riskStatusFilter) return false;
      if (tokens.length === 0) return true;
      const hay =
        `${r.title}\n${r.description}\n${r.mitigation_plan}\n${r.contingency_plan}\n${r.task_title ?? ""}`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });
  }, [risks, riskQuery, riskStatusFilter]);

  const filteredChecklists = useMemo(() => {
    const tokens = checklistQuery
      .replace(/\u3000/g, " ")
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    return checklists.filter((c) => {
      if (checklistPhaseFilter !== "all" && c.phase !== checklistPhaseFilter) return false;
      if (tokens.length === 0) return true;
      const hay = `${c.title}\n${c.description}\n${c.task_title ?? ""}`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });
  }, [checklists, checklistQuery, checklistPhaseFilter]);

  const selectedLesson = useMemo(
    () => lessons.find((l) => l.id === selectedLessonId) ?? null,
    [lessons, selectedLessonId],
  );
  const selectedRisk = useMemo(
    () => risks.find((r) => r.id === selectedRiskId) ?? null,
    [risks, selectedRiskId],
  );
  const selectedChecklist = useMemo(
    () => checklists.find((c) => c.id === selectedChecklistId) ?? null,
    [checklists, selectedChecklistId],
  );

  // ---- Lesson Handlers ----
  const startCreateLesson = (fromAction?: RetrospectiveAction) => {
    setError(null);
    setNotice(null);
    setLessonSourceActionId(fromAction ? fromAction.id : null);
    setLessonTitle(fromAction ? fromAction.title : "");
    setLessonTaskId(fromAction?.task_id ? String(fromAction.task_id) : "");
    setLessonRetroId(fromAction ? String(fromAction.retrospective_id) : "");
    setLessonType("improvement");
    setLessonCategory("general");
    setLessonSituation("");
    setLessonRootCause("");
    setLessonCountermeasure(fromAction ? fromAction.description : "");
    setLessonMode("create");
  };

  const startEditLesson = (l: LessonLearned) => {
    setLessonSourceActionId(null);
    setLessonTitle(l.title);
    setLessonTaskId(l.task_id ? String(l.task_id) : "");
    setLessonRetroId(l.retrospective_id ? String(l.retrospective_id) : "");
    setLessonType(l.lesson_type);
    setLessonCategory(l.category);
    setLessonSituation(l.situation);
    setLessonRootCause(l.root_cause);
    setLessonCountermeasure(l.countermeasure);
    setLessonMode("edit");
  };

  const handleSaveLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lessonTitle.trim()) return;
    setError(null);
    try {
      const payload = {
        title: lessonTitle.trim(),
        task_id: lessonTaskId ? Number(lessonTaskId) : null,
        retrospective_id: lessonRetroId ? Number(lessonRetroId) : null,
        category: lessonCategory,
        lesson_type: lessonType,
        situation: lessonSituation,
        root_cause: lessonRootCause,
        countermeasure: lessonCountermeasure,
      };
      if (lessonMode === "create") {
        const created = await api.createLesson({
          ...payload,
          source_action_id: lessonSourceActionId,
        });
        setSelectedLessonId(created.id);
        setNotice(
          lessonSourceActionId
            ? "候補から教訓を登録し、登録済みに更新しました。"
            : "教訓を登録しました。",
        );
      } else if (selectedLesson) {
        await api.updateLesson(selectedLesson.id, payload);
        setNotice("教訓を更新しました。");
      }
      setLessonSourceActionId(null);
      setLessonMode("view");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "教訓の保存に失敗しました。");
    }
  };

  const handleDeleteLesson = async (id: number) => {
    if (!window.confirm("この教訓を削除しますか？")) return;
    setError(null);
    try {
      await api.deleteLesson(id);
      if (selectedLessonId === id) setSelectedLessonId(null);
      setNotice("教訓を削除しました。");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "教訓の削除に失敗しました。");
    }
  };

  // ---- Risk Handlers ----
  const startCreateRisk = (fromAction?: RetrospectiveAction) => {
    setError(null);
    setNotice(null);
    setRiskSourceActionId(fromAction ? fromAction.id : null);
    setRiskTitle(fromAction ? fromAction.title : "");
    setRiskTaskId(fromAction?.task_id ? String(fromAction.task_id) : "");
    setRiskDescription(fromAction ? fromAction.description : "");
    setRiskProbability("medium");
    setRiskImpact("medium");
    setRiskStatus("open");
    setRiskMitigation("");
    setRiskContingency("");
    setRiskDueDate("");
    setRiskMode("create");
  };

  const startEditRisk = (r: RiskItem) => {
    setRiskSourceActionId(null);
    setRiskTitle(r.title);
    setRiskTaskId(r.task_id ? String(r.task_id) : "");
    setRiskDescription(r.description);
    setRiskProbability(r.probability);
    setRiskImpact(r.impact);
    setRiskStatus(r.status);
    setRiskMitigation(r.mitigation_plan);
    setRiskContingency(r.contingency_plan);
    setRiskDueDate(r.due_date ?? "");
    setRiskMode("edit");
  };

  const handleSaveRisk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!riskTitle.trim()) return;
    setError(null);
    try {
      const payload = {
        title: riskTitle.trim(),
        task_id: riskTaskId ? Number(riskTaskId) : null,
        description: riskDescription,
        probability: riskProbability,
        impact: riskImpact,
        status: riskStatus,
        mitigation_plan: riskMitigation,
        contingency_plan: riskContingency,
        due_date: riskDueDate || null,
      };
      if (riskMode === "create") {
        const created = await api.createRisk({
          ...payload,
          source_action_id: riskSourceActionId,
        });
        setSelectedRiskId(created.id);
        setNotice(
          riskSourceActionId
            ? "候補からリスクを登録し、登録済みに更新しました。"
            : "リスクを登録しました。",
        );
      } else if (selectedRisk) {
        await api.updateRisk(selectedRisk.id, payload);
        setNotice("リスクを更新しました。");
      }
      setRiskSourceActionId(null);
      setRiskMode("view");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "リスクの保存に失敗しました。");
    }
  };

  const handleDeleteRisk = async (id: number) => {
    if (!window.confirm("このリスクを削除しますか？")) return;
    setError(null);
    try {
      await api.deleteRisk(id);
      if (selectedRiskId === id) setSelectedRiskId(null);
      setNotice("リスクを削除しました。");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "リスクの削除に失敗しました。");
    }
  };

  // ---- Checklist Handlers ----
  const startCreateChecklist = (fromAction?: RetrospectiveAction) => {
    setError(null);
    setNotice(null);
    setChecklistSourceActionId(fromAction ? fromAction.id : null);
    setChecklistPhase(checklistPhaseFilter !== "all" ? checklistPhaseFilter : "requirements");
    setChecklistTitle(fromAction ? fromAction.title : "");
    setChecklistDesc(fromAction ? fromAction.description : "");
    setChecklistTaskId(fromAction?.task_id ? String(fromAction.task_id) : "");
    setChecklistRetroId(fromAction ? String(fromAction.retrospective_id) : "");
    setChecklistMode("create");
  };

  const startEditChecklist = (c: ChecklistItem) => {
    setChecklistSourceActionId(null);
    setChecklistPhase(c.phase);
    setChecklistTitle(c.title);
    setChecklistDesc(c.description);
    setChecklistTaskId(c.task_id ? String(c.task_id) : "");
    setChecklistRetroId(c.retrospective_id ? String(c.retrospective_id) : "");
    setChecklistMode("edit");
  };

  const handleSaveChecklist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checklistTitle.trim()) return;
    setError(null);
    try {
      const payload = {
        phase: checklistPhase,
        title: checklistTitle.trim(),
        description: checklistDesc,
        task_id: checklistTaskId ? Number(checklistTaskId) : null,
        retrospective_id: checklistRetroId ? Number(checklistRetroId) : null,
      };
      if (checklistMode === "create") {
        const created = await api.createChecklistItem({
          ...payload,
          source_action_id: checklistSourceActionId,
        });
        setSelectedChecklistId(created.id);
        setNotice(
          checklistSourceActionId
            ? "候補からチェックリスト項目を登録し、登録済みに更新しました。"
            : "チェックリスト項目を登録しました。",
        );
      } else if (selectedChecklist) {
        await api.updateChecklistItem(selectedChecklist.id, payload);
        setNotice("チェックリスト項目を更新しました。");
      }
      setChecklistSourceActionId(null);
      setChecklistMode("view");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "チェックリスト項目の保存に失敗しました。");
    }
  };

  const handleDeleteChecklist = async (id: number) => {
    if (!window.confirm("このチェックリスト項目を削除しますか？")) return;
    setError(null);
    try {
      await api.deleteChecklistItem(id);
      if (selectedChecklistId === id) setSelectedChecklistId(null);
      setNotice("チェックリスト項目を削除しました。");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "チェックリスト項目の削除に失敗しました。");
    }
  };

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <ClipboardList className="h-6 w-6 text-blue-600" aria-hidden="true" />
            管理台帳
          </h1>
          <p className="text-sm text-slate-500">
            タスクごとの KPTA 振り返りボード・教訓台帳・リスク管理台帳・フェーズ別チェックリスト台帳を連携管理します。
          </p>
        </div>
      </header>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="管理台帳タブ"
        className="flex flex-wrap gap-1 border-b border-slate-200"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "retrospectives"}
          onClick={() => switchTab("retrospectives")}
          className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
            activeTab === "retrospectives"
              ? "border-blue-600 text-blue-700"
              : "border-transparent text-slate-600 hover:text-slate-900"
          }`}
        >
          <BookOpenCheck className="h-4 w-4" aria-hidden="true" />
          振り返り（KPTA）
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
            {retrospectives.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "lessons"}
          onClick={() => switchTab("lessons")}
          className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
            activeTab === "lessons"
              ? "border-blue-600 text-blue-700"
              : "border-transparent text-slate-600 hover:text-slate-900"
          }`}
        >
          <Lightbulb className="h-4 w-4" aria-hidden="true" />
          教訓台帳
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
            {lessons.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "risks"}
          onClick={() => switchTab("risks")}
          className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
            activeTab === "risks"
              ? "border-blue-600 text-blue-700"
              : "border-transparent text-slate-600 hover:text-slate-900"
          }`}
        >
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          リスク管理台帳
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
            {risks.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "checklists"}
          onClick={() => switchTab("checklists")}
          className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
            activeTab === "checklists"
              ? "border-blue-600 text-blue-700"
              : "border-transparent text-slate-600 hover:text-slate-900"
          }`}
        >
          <CheckSquare className="h-4 w-4" aria-hidden="true" />
          チェックリスト
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
            {checklists.length}
          </span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700"
        >
          {notice}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">
          読み込み中...
        </div>
      ) : activeTab === "retrospectives" ? (
        <RetrospectiveKanbanTab
          tasks={tasks}
          retrospectives={retrospectives}
          initialTaskId={requestedTaskId}
          onTaskSelected={(taskId) => {
            const next = new URLSearchParams(searchParams);
            next.set("tab", "retrospectives");
            next.set("taskId", String(taskId));
            setSearchParams(next);
          }}
          onChanged={loadAll}
          onError={setError}
          onNotice={setNotice}
        />
      ) : activeTab === "lessons" ? (
        /* ==================== LESSONS LEARNED TAB ==================== */
        <div className="space-y-4">
          <ActionCandidatesPanel
            target="lesson"
            candidates={lessonCandidates}
            includeCompleted={showCompletedLessonCand}
            onToggleIncludeCompleted={setShowCompletedLessonCand}
            onSelectCandidate={(action) => startCreateLesson(action)}
            onToggleRegistered={async (action, nextValue) => {
              await api.updateRetrospectiveActionFlags(action.id, {
                lesson_registered: nextValue,
              });
              await loadCandidates();
            }}
          />

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Left list */}
            <aside className="lg:col-span-4 space-y-3">
              <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-xs space-y-2">
                <button
                  type="button"
                  onClick={() => startCreateLesson()}
                  className="inline-flex w-full items-center justify-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  教訓を新規登録
                </button>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={lessonQuery}
                    onChange={(e) => setLessonQuery(e.target.value)}
                    placeholder="キーワード検索..."
                    className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-2.5 text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    aria-label="教訓種別フィルタ"
                    value={lessonTypeFilter}
                    onChange={(e) => setLessonTypeFilter(e.target.value as LessonType | "all")}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                  >
                    <option value="all">すべての種別</option>
                    <option value="failure">失敗・課題</option>
                    <option value="success">成功・継続</option>
                    <option value="improvement">改善ノウハウ</option>
                  </select>
                  <select
                    aria-label="教訓カテゴリフィルタ"
                    value={lessonCategoryFilter}
                    onChange={(e) =>
                      setLessonCategoryFilter(e.target.value as LessonCategory | "all")
                    }
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                  >
                    <option value="all">すべてのカテゴリ</option>
                    {(Object.keys(LESSON_CATEGORY_LABELS) as LessonCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {LESSON_CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white shadow-xs divide-y divide-slate-100">
                {filteredLessons.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-400">
                    教訓はまだ登録されていません。
                  </p>
                ) : (
                  filteredLessons.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => {
                        setSelectedLessonId(l.id);
                        setLessonMode("view");
                      }}
                      className={`w-full text-left p-3 transition-colors hover:bg-slate-50 ${
                        selectedLessonId === l.id && lessonMode === "view" ? "bg-blue-50/70" : ""
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${LESSON_TYPE_BADGE_CLASSES[l.lesson_type]}`}
                        >
                          {LESSON_TYPE_LABELS[l.lesson_type]}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                          {LESSON_CATEGORY_LABELS[l.category]}
                        </span>
                      </div>
                      <div className="mt-1 font-medium text-sm text-slate-900 line-clamp-2">
                        {l.title}
                      </div>
                      {l.task_title && (
                        <div className="mt-1 truncate text-xs text-slate-500">
                          発生元タスク: {l.task_title}
                        </div>
                      )}
                    </button>
                  ))
                )}
              </div>
            </aside>

            {/* Right detail / form */}
            <section className="lg:col-span-8 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              {lessonMode === "create" || lessonMode === "edit" ? (
                <form onSubmit={handleSaveLesson} className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-slate-900">
                      {lessonMode === "create" ? "教訓を新規登録" : "教訓を編集"}
                    </h2>
                    {lessonSourceActionId !== null && (
                      <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-medium text-indigo-800">
                        振り返り Action 候補から登録
                      </span>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      教訓タイトル *
                    </label>
                    <input
                      type="text"
                      required
                      value={lessonTitle}
                      onChange={(e) => setLessonTitle(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-700">種別</label>
                      <select
                        value={lessonType}
                        onChange={(e) => setLessonType(e.target.value as LessonType)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                      >
                        <option value="failure">失敗・課題</option>
                        <option value="success">成功・継続</option>
                        <option value="improvement">改善ノウハウ</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">カテゴリ</label>
                      <select
                        value={lessonCategory}
                        onChange={(e) => setLessonCategory(e.target.value as LessonCategory)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                      >
                        {(Object.keys(LESSON_CATEGORY_LABELS) as LessonCategory[]).map((cat) => (
                          <option key={cat} value={cat}>
                            {LESSON_CATEGORY_LABELS[cat]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">
                        発生元タスク（任意）
                      </label>
                      <select
                        value={lessonTaskId}
                        onChange={(e) => setLessonTaskId(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                      >
                        <option value="">（なし）</option>
                        {tasks.map((t) => (
                          <option key={t.id} value={String(t.id)}>
                            #{t.id} {t.title}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">
                        参照振り返り（任意）
                      </label>
                      <select
                        value={lessonRetroId}
                        onChange={(e) => setLessonRetroId(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                      >
                        <option value="">（なし）</option>
                        {retrospectives.map((r) => (
                          <option key={r.id} value={String(r.id)}>
                            #{r.id} {r.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <MarkdownEditor
                    label="発生状況・背景（Markdown）"
                    value={lessonSituation}
                    onChange={setLessonSituation}
                    rows={4}
                  />
                  <MarkdownEditor
                    label="原因・要因（Markdown）"
                    value={lessonRootCause}
                    onChange={setLessonRootCause}
                    rows={4}
                  />
                  <MarkdownEditor
                    label="次回からの対策・再現ポイント（Markdown）"
                    value={lessonCountermeasure}
                    onChange={setLessonCountermeasure}
                    rows={4}
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setLessonSourceActionId(null);
                        setLessonMode("view");
                      }}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-700"
                    >
                      キャンセル
                    </button>
                    <button
                      type="submit"
                      className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                    >
                      保存
                    </button>
                  </div>
                </form>
              ) : selectedLesson ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded border px-2 py-0.5 text-xs font-semibold ${LESSON_TYPE_BADGE_CLASSES[selectedLesson.lesson_type]}`}
                        >
                          {LESSON_TYPE_LABELS[selectedLesson.lesson_type]}
                        </span>
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                          {LESSON_CATEGORY_LABELS[selectedLesson.category]}
                        </span>
                      </div>
                      <h2 className="text-lg font-bold text-slate-900">{selectedLesson.title}</h2>
                      <div className="flex flex-wrap gap-3 text-xs text-slate-500">
                        {selectedLesson.task_id && selectedLesson.task_title && (
                          <Link
                            to={`/tasks/${selectedLesson.task_id}`}
                            className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                          >
                            発生元タスク: #{selectedLesson.task_id} {selectedLesson.task_title}
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </Link>
                        )}
                        {selectedLesson.retrospective_id && selectedLesson.retrospective_title && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = new URLSearchParams();
                              next.set("tab", "retrospectives");
                              if (selectedLesson.task_id) {
                                next.set("taskId", String(selectedLesson.task_id));
                              }
                              setSearchParams(next);
                            }}
                            className="text-blue-600 hover:underline"
                          >
                            参照振り返り: {selectedLesson.retrospective_title}
                          </button>
                        )}
                        <span>更新: {formatDateTime(selectedLesson.updated_at)}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => startEditLesson(selectedLesson)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
                      >
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        編集
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteLesson(selectedLesson.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        削除
                      </button>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1">
                        発生状況・背景
                      </h3>
                      <div className="rounded-lg bg-slate-50 p-3">
                        {selectedLesson.situation.trim() ? (
                          <MarkdownView content={selectedLesson.situation} />
                        ) : (
                          <p className="text-xs text-slate-400">未記入</p>
                        )}
                      </div>
                    </div>
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1">
                        原因・要因
                      </h3>
                      <div className="rounded-lg bg-slate-50 p-3">
                        {selectedLesson.root_cause.trim() ? (
                          <MarkdownView content={selectedLesson.root_cause} />
                        ) : (
                          <p className="text-xs text-slate-400">未記入</p>
                        )}
                      </div>
                    </div>
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1">
                        次回からの対策・再現ポイント
                      </h3>
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3">
                        {selectedLesson.countermeasure.trim() ? (
                          <MarkdownView content={selectedLesson.countermeasure} />
                        ) : (
                          <p className="text-xs text-slate-400">未記入</p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="py-16 text-center text-sm text-slate-400">
                  上の登録項目候補から登録するか、左の一覧から教訓を選択してください。
                </div>
              )}
            </section>
          </div>
        </div>
      ) : activeTab === "risks" ? (
        /* ==================== RISKS TAB ==================== */
        <div className="space-y-4">
          <ActionCandidatesPanel
            target="risk"
            candidates={riskCandidates}
            includeCompleted={showCompletedRiskCand}
            onToggleIncludeCompleted={setShowCompletedRiskCand}
            onSelectCandidate={(action) => startCreateRisk(action)}
            onToggleRegistered={async (action, nextValue) => {
              await api.updateRetrospectiveActionFlags(action.id, {
                risk_registered: nextValue,
              });
              await loadCandidates();
            }}
          />

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Left list */}
            <aside className="lg:col-span-4 space-y-3">
              <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-xs space-y-2">
                <button
                  type="button"
                  onClick={() => startCreateRisk()}
                  className="inline-flex w-full items-center justify-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  リスクを新規登録
                </button>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={riskQuery}
                    onChange={(e) => setRiskQuery(e.target.value)}
                    placeholder="キーワード検索..."
                    className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-2.5 text-xs"
                  />
                </div>
                <select
                  aria-label="リスクステータスフィルタ"
                  value={riskStatusFilter}
                  onChange={(e) => setRiskStatusFilter(e.target.value as RiskStatus | "all")}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="all">すべてのステータス</option>
                  <option value="open">監視中</option>
                  <option value="mitigating">対策中</option>
                  <option value="occurred">顕在化</option>
                  <option value="closed">クローズ</option>
                </select>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white shadow-xs divide-y divide-slate-100">
                {filteredRisks.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-400">
                    リスクはまだ登録されていません。
                  </p>
                ) : (
                  filteredRisks.map((r) => {
                    const sev = computeRiskSeverity(r.probability, r.impact);
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => {
                          setSelectedRiskId(r.id);
                          setRiskMode("view");
                        }}
                        className={`w-full text-left p-3 transition-colors hover:bg-slate-50 ${
                          selectedRiskId === r.id && riskMode === "view" ? "bg-blue-50/70" : ""
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${RISK_STATUS_BADGE_CLASSES[r.status]}`}
                          >
                            {RISK_STATUS_LABELS[r.status]}
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${sev.badgeClass}`}
                          >
                            重要度: {sev.label} ({sev.score})
                          </span>
                        </div>
                        <div className="mt-1 font-medium text-sm text-slate-900 line-clamp-2">
                          {r.title}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-slate-500">
                          <span>
                            確率:{RISK_LEVEL_LABELS[r.probability]} / 影響:
                            {RISK_LEVEL_LABELS[r.impact]}
                          </span>
                          {r.due_date && <span>期限: {r.due_date}</span>}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </aside>

            {/* Right detail / form */}
            <section className="lg:col-span-8 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              {riskMode === "create" || riskMode === "edit" ? (
                <form onSubmit={handleSaveRisk} className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-slate-900">
                      {riskMode === "create" ? "リスクを新規登録" : "リスクを編集"}
                    </h2>
                    {riskSourceActionId !== null && (
                      <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-medium text-indigo-800">
                        振り返り Action 候補から登録
                      </span>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      リスク名 *
                    </label>
                    <input
                      type="text"
                      required
                      value={riskTitle}
                      onChange={(e) => setRiskTitle(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700">発生確率</label>
                      <select
                        value={riskProbability}
                        onChange={(e) => setRiskProbability(e.target.value as RiskLevel)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                      >
                        <option value="low">低</option>
                        <option value="medium">中</option>
                        <option value="high">高</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">影響度</label>
                      <select
                        value={riskImpact}
                        onChange={(e) => setRiskImpact(e.target.value as RiskLevel)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                      >
                        <option value="low">低</option>
                        <option value="medium">中</option>
                        <option value="high">高</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">ステータス</label>
                      <select
                        value={riskStatus}
                        onChange={(e) => setRiskStatus(e.target.value as RiskStatus)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                      >
                        <option value="open">監視中</option>
                        <option value="mitigating">対策中</option>
                        <option value="occurred">顕在化</option>
                        <option value="closed">クローズ</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700">
                        関連タスク（任意）
                      </label>
                      <select
                        value={riskTaskId}
                        onChange={(e) => setRiskTaskId(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                      >
                        <option value="">（なし）</option>
                        {tasks.map((t) => (
                          <option key={t.id} value={String(t.id)}>
                            #{t.id} {t.title}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">対策期限</label>
                      <input
                        type="date"
                        value={riskDueDate}
                        onChange={(e) => setRiskDueDate(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                      />
                    </div>
                  </div>
                  <MarkdownEditor
                    label="リスク内容・懸念事項（Markdown）"
                    value={riskDescription}
                    onChange={setRiskDescription}
                    rows={4}
                  />
                  <MarkdownEditor
                    label="予防策・軽減策（Markdown）"
                    value={riskMitigation}
                    onChange={setRiskMitigation}
                    rows={4}
                  />
                  <MarkdownEditor
                    label="顕在化時の対応策（Markdown）"
                    value={riskContingency}
                    onChange={setRiskContingency}
                    rows={4}
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setRiskSourceActionId(null);
                        setRiskMode("view");
                      }}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-700"
                    >
                      キャンセル
                    </button>
                    <button
                      type="submit"
                      className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                    >
                      保存
                    </button>
                  </div>
                </form>
              ) : selectedRisk ? (
                <div className="space-y-4">
                  {(() => {
                    const sev = computeRiskSeverity(selectedRisk.probability, selectedRisk.impact);
                    return (
                      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded border px-2 py-0.5 text-xs font-semibold ${RISK_STATUS_BADGE_CLASSES[selectedRisk.status]}`}
                            >
                              {RISK_STATUS_LABELS[selectedRisk.status]}
                            </span>
                            <span
                              className={`rounded border px-2 py-0.5 text-xs font-semibold ${sev.badgeClass}`}
                            >
                              重要度: {sev.label} ({sev.score})
                            </span>
                            <span className="text-xs text-slate-500">
                              確率: {RISK_LEVEL_LABELS[selectedRisk.probability]} / 影響:{" "}
                              {RISK_LEVEL_LABELS[selectedRisk.impact]}
                            </span>
                          </div>
                          <h2 className="text-lg font-bold text-slate-900">{selectedRisk.title}</h2>
                          <div className="flex flex-wrap gap-3 text-xs text-slate-500">
                            {selectedRisk.task_id && selectedRisk.task_title && (
                              <Link
                                to={`/tasks/${selectedRisk.task_id}`}
                                className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                              >
                                関連タスク: #{selectedRisk.task_id} {selectedRisk.task_title}
                                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                              </Link>
                            )}
                            {selectedRisk.due_date && (
                              <span>対策期限: {selectedRisk.due_date}</span>
                            )}
                            <span>更新: {formatDateTime(selectedRisk.updated_at)}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => startEditRisk(selectedRisk)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
                          >
                            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            編集
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteRisk(selectedRisk.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700 hover:bg-rose-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            削除
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  <div className="space-y-4">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1">
                        リスク内容・懸念事項
                      </h3>
                      <div className="rounded-lg bg-slate-50 p-3">
                        {selectedRisk.description.trim() ? (
                          <MarkdownView content={selectedRisk.description} />
                        ) : (
                          <p className="text-xs text-slate-400">未記入</p>
                        )}
                      </div>
                    </div>
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1">
                        予防策・軽減策
                      </h3>
                      <div className="rounded-lg border border-blue-200 bg-blue-50/40 p-3">
                        {selectedRisk.mitigation_plan.trim() ? (
                          <MarkdownView content={selectedRisk.mitigation_plan} />
                        ) : (
                          <p className="text-xs text-slate-400">未記入</p>
                        )}
                      </div>
                    </div>
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1">
                        顕在化時の対応策
                      </h3>
                      <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3">
                        {selectedRisk.contingency_plan.trim() ? (
                          <MarkdownView content={selectedRisk.contingency_plan} />
                        ) : (
                          <p className="text-xs text-slate-400">未記入</p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="py-16 text-center text-sm text-slate-400">
                  上の登録項目候補から登録するか、左の一覧からリスクを選択してください。
                </div>
              )}
            </section>
          </div>
        </div>
      ) : (
        /* ==================== CHECKLISTS TAB ==================== */
        <div className="space-y-4">
          <ActionCandidatesPanel
            target="checklist"
            candidates={checklistCandidates}
            includeCompleted={showCompletedChecklistCand}
            onToggleIncludeCompleted={setShowCompletedChecklistCand}
            onSelectCandidate={(action) => startCreateChecklist(action)}
            onToggleRegistered={async (action, nextValue) => {
              await api.updateRetrospectiveActionFlags(action.id, {
                checklist_registered: nextValue,
              });
              await loadCandidates();
            }}
          />

          {/* Phase filter pills */}
          <div
            role="group"
            aria-label="フェーズフィルタ"
            className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-3 shadow-xs"
          >
            <button
              type="button"
              onClick={() => setChecklistPhaseFilter("all")}
              className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                checklistPhaseFilter === "all"
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
            >
              全フェーズ ({checklists.length})
            </button>
            {CHECKLIST_PHASE_ORDER.map((phase) => {
              const count = checklists.filter((c) => c.phase === phase).length;
              const active = checklistPhaseFilter === phase;
              return (
                <button
                  key={phase}
                  type="button"
                  onClick={() => setChecklistPhaseFilter(phase)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "border-blue-600 bg-blue-600 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {CHECKLIST_PHASE_LABELS[phase]} ({count})
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Left list */}
            <aside className="lg:col-span-4 space-y-3">
              <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-xs space-y-2">
                <button
                  type="button"
                  onClick={() => startCreateChecklist()}
                  className="inline-flex w-full items-center justify-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  チェック項目を新規登録
                </button>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={checklistQuery}
                    onChange={(e) => setChecklistQuery(e.target.value)}
                    placeholder="キーワード検索..."
                    className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-2.5 text-xs"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white shadow-xs divide-y divide-slate-100">
                {filteredChecklists.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-400">
                    チェックリスト項目はまだ登録されていません。
                  </p>
                ) : (
                  filteredChecklists.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setSelectedChecklistId(c.id);
                        setChecklistMode("view");
                      }}
                      className={`w-full text-left p-3 transition-colors hover:bg-slate-50 ${
                        selectedChecklistId === c.id && checklistMode === "view"
                          ? "bg-blue-50/70"
                          : ""
                      }`}
                    >
                      <span
                        className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${CHECKLIST_PHASE_BADGE_CLASSES[c.phase]}`}
                      >
                        {CHECKLIST_PHASE_LABELS[c.phase]}
                      </span>
                      <div className="mt-1 font-medium text-sm text-slate-900 line-clamp-2">
                        {c.title}
                      </div>
                      {c.task_title && (
                        <div className="mt-1 truncate text-xs text-slate-500">
                          発生元タスク: {c.task_title}
                        </div>
                      )}
                    </button>
                  ))
                )}
              </div>
            </aside>

            {/* Right detail / form */}
            <section className="lg:col-span-8 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              {checklistMode === "create" || checklistMode === "edit" ? (
                <form onSubmit={handleSaveChecklist} className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-slate-900">
                      {checklistMode === "create"
                        ? "チェックリスト項目を新規登録"
                        : "チェックリスト項目を編集"}
                    </h2>
                    {checklistSourceActionId !== null && (
                      <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-medium text-indigo-800">
                        振り返り Action 候補から登録
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-700">フェーズ *</label>
                      <select
                        value={checklistPhase}
                        onChange={(e) => setChecklistPhase(e.target.value as ChecklistPhase)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                      >
                        {CHECKLIST_PHASE_ORDER.map((phase) => (
                          <option key={phase} value={phase}>
                            {CHECKLIST_PHASE_LABELS[phase]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">
                        発生元タスク（任意）
                      </label>
                      <select
                        value={checklistTaskId}
                        onChange={(e) => setChecklistTaskId(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                      >
                        <option value="">（なし）</option>
                        {tasks.map((t) => (
                          <option key={t.id} value={String(t.id)}>
                            #{t.id} {t.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      チェック項目 *
                    </label>
                    <input
                      type="text"
                      required
                      value={checklistTitle}
                      onChange={(e) => setChecklistTitle(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <MarkdownEditor
                    label="確認観点・詳細（Markdown）"
                    value={checklistDesc}
                    onChange={setChecklistDesc}
                    rows={5}
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setChecklistSourceActionId(null);
                        setChecklistMode("view");
                      }}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-700"
                    >
                      キャンセル
                    </button>
                    <button
                      type="submit"
                      className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                    >
                      保存
                    </button>
                  </div>
                </form>
              ) : selectedChecklist ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="space-y-1">
                      <span
                        className={`inline-block rounded border px-2 py-0.5 text-xs font-semibold ${CHECKLIST_PHASE_BADGE_CLASSES[selectedChecklist.phase]}`}
                      >
                        {CHECKLIST_PHASE_LABELS[selectedChecklist.phase]}
                      </span>
                      <h2 className="text-lg font-bold text-slate-900">
                        {selectedChecklist.title}
                      </h2>
                      <div className="flex flex-wrap gap-3 text-xs text-slate-500">
                        {selectedChecklist.task_id && selectedChecklist.task_title && (
                          <Link
                            to={`/tasks/${selectedChecklist.task_id}`}
                            className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                          >
                            発生元タスク: #{selectedChecklist.task_id}{" "}
                            {selectedChecklist.task_title}
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </Link>
                        )}
                        <span>更新: {formatDateTime(selectedChecklist.updated_at)}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => startEditChecklist(selectedChecklist)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
                      >
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        編集
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteChecklist(selectedChecklist.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        削除
                      </button>
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-4">
                    {selectedChecklist.description.trim() ? (
                      <MarkdownView content={selectedChecklist.description} />
                    ) : (
                      <p className="text-xs text-slate-400">詳細・確認観点は未記入です。</p>
                    )}
                  </div>
                </div>
              ) : (
                <div className="py-16 text-center text-sm text-slate-400">
                  上の登録項目候補から登録するか、左の一覧からチェック項目を選択してください。
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
