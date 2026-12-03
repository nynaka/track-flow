import {
  AlertTriangle,
  ArrowRightCircle,
  BookOpenCheck,
  ClipboardList,
  Edit3,
  ExternalLink,
  FileText,
  Lightbulb,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { MarkdownView } from "../components/MarkdownView";
import type {
  LessonCategory,
  LessonLearned,
  LessonType,
  Retrospective,
  RetrospectiveFramework,
  RetrospectiveTemplate,
  RiskItem,
  RiskLevel,
  RiskStatus,
  TaskSummary,
} from "../types/api";
import {
  LESSON_CATEGORY_LABELS,
  LESSON_TYPE_BADGE_CLASSES,
  LESSON_TYPE_LABELS,
  RETRO_FRAMEWORK_BADGE_CLASSES,
  RETRO_FRAMEWORK_LABELS,
  RISK_LEVEL_LABELS,
  RISK_STATUS_BADGE_CLASSES,
  RISK_STATUS_LABELS,
  computeRiskSeverity,
  todayIsoDate,
} from "../utils/ledger";

type LedgerTab = "retrospectives" | "lessons" | "risks";

function parseTab(raw: string | null): LedgerTab {
  if (raw === "lessons" || raw === "risks") return raw;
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

  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [templates, setTemplates] = useState<RetrospectiveTemplate[]>([]);
  const [retrospectives, setRetrospectives] = useState<Retrospective[]>([]);
  const [lessons, setLessons] = useState<LessonLearned[]>([]);
  const [risks, setRisks] = useState<RiskItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Retrospective tab states
  const [retroQuery, setRetroQuery] = useState("");
  const [retroFrameworkFilter, setRetroFrameworkFilter] = useState<RetrospectiveFramework | "all">(
    "all",
  );
  const [selectedRetroId, setSelectedRetroId] = useState<number | null>(null);
  const [retroMode, setRetroMode] = useState<"view" | "create" | "edit">("view");
  const [showTemplatesPanel, setShowTemplatesPanel] = useState(false);

  // Template form state
  const [editingTemplateId, setEditingTemplateId] = useState<number | null>(null);
  const [tplName, setTplName] = useState("");
  const [tplFramework, setTplFramework] = useState<RetrospectiveFramework>("kpt");
  const [tplContent, setTplContent] = useState("");
  const [tplIsDefault, setTplIsDefault] = useState(false);

  // Retrospective form state
  const [retroTitle, setRetroTitle] = useState("");
  const [retroTaskId, setRetroTaskId] = useState<string>("");
  const [retroTemplateId, setRetroTemplateId] = useState<string>("");
  const [retroFramework, setRetroFramework] = useState<RetrospectiveFramework>("kpt");
  const [retroDate, setRetroDate] = useState<string>(todayIsoDate());
  const [retroContent, setRetroContent] = useState("");

  // Lesson tab states
  const [lessonQuery, setLessonQuery] = useState("");
  const [lessonTypeFilter, setLessonTypeFilter] = useState<LessonType | "all">("all");
  const [lessonCategoryFilter, setLessonCategoryFilter] = useState<LessonCategory | "all">("all");
  const [selectedLessonId, setSelectedLessonId] = useState<number | null>(null);
  const [lessonMode, setLessonMode] = useState<"view" | "create" | "edit">("view");

  // Lesson form state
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

  // Risk form state
  const [riskTitle, setRiskTitle] = useState("");
  const [riskTaskId, setRiskTaskId] = useState<string>("");
  const [riskDescription, setRiskDescription] = useState("");
  const [riskProbability, setRiskProbability] = useState<RiskLevel>("medium");
  const [riskImpact, setRiskImpact] = useState<RiskLevel>("medium");
  const [riskStatus, setRiskStatus] = useState<RiskStatus>("open");
  const [riskDueDate, setRiskDueDate] = useState<string>("");
  const [riskMitigation, setRiskMitigation] = useState("");
  const [riskContingency, setRiskContingency] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [taskList, tplList, retroList, lessonList, riskList] = await Promise.all([
        api.listTasks({ include_archived: true }),
        api.listRetrospectiveTemplates(),
        api.listRetrospectives(),
        api.listLessons(),
        api.listRisks(),
      ]);
      setTasks(taskList);
      setTemplates(tplList);
      setRetrospectives(retroList);
      setLessons(lessonList);
      setRisks(riskList);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "台帳データの読み込みに失敗しました。");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Sync URL ?id=... selection
  useEffect(() => {
    if (!requestedId) return;
    if (activeTab === "retrospectives" && retrospectives.some((r) => r.id === requestedId)) {
      setSelectedRetroId(requestedId);
      setRetroMode("view");
    } else if (activeTab === "lessons" && lessons.some((l) => l.id === requestedId)) {
      setSelectedLessonId(requestedId);
      setLessonMode("view");
    } else if (activeTab === "risks" && risks.some((r) => r.id === requestedId)) {
      setSelectedRiskId(requestedId);
      setRiskMode("view");
    }
  }, [activeTab, requestedId, retrospectives, lessons, risks]);

  const setTab = (tab: LedgerTab, itemId?: number | null) => {
    const next = new URLSearchParams();
    next.set("tab", tab);
    if (itemId) next.set("id", String(itemId));
    setSearchParams(next);
  };

  // Filtered lists
  const filteredRetrospectives = useMemo(() => {
    const q = retroQuery.trim().toLowerCase();
    return retrospectives.filter((r) => {
      if (retroFrameworkFilter !== "all" && r.framework !== retroFrameworkFilter) return false;
      if (!q) return true;
      return `${r.title}\n${r.content}\n${r.task_title ?? ""}`.toLowerCase().includes(q);
    });
  }, [retrospectives, retroQuery, retroFrameworkFilter]);

  const filteredLessons = useMemo(() => {
    const q = lessonQuery.trim().toLowerCase();
    return lessons.filter((l) => {
      if (lessonTypeFilter !== "all" && l.lesson_type !== lessonTypeFilter) return false;
      if (lessonCategoryFilter !== "all" && l.category !== lessonCategoryFilter) return false;
      if (!q) return true;
      return `${l.title}\n${l.situation}\n${l.root_cause}\n${l.countermeasure}\n${l.task_title ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [lessons, lessonQuery, lessonTypeFilter, lessonCategoryFilter]);

  const filteredRisks = useMemo(() => {
    const q = riskQuery.trim().toLowerCase();
    return risks.filter((r) => {
      if (riskStatusFilter !== "all" && r.status !== riskStatusFilter) return false;
      if (!q) return true;
      return `${r.title}\n${r.description}\n${r.mitigation_plan}\n${r.contingency_plan}\n${r.task_title ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [risks, riskQuery, riskStatusFilter]);

  const selectedRetro = useMemo(
    () => retrospectives.find((r) => r.id === selectedRetroId) ?? null,
    [retrospectives, selectedRetroId],
  );
  const selectedLesson = useMemo(
    () => lessons.find((l) => l.id === selectedLessonId) ?? null,
    [lessons, selectedLessonId],
  );
  const selectedRisk = useMemo(
    () => risks.find((r) => r.id === selectedRiskId) ?? null,
    [risks, selectedRiskId],
  );

  const activeRiskCount = useMemo(
    () => risks.filter((r) => r.status !== "closed").length,
    [risks],
  );

  // ---------------------------------------------------------------------------
  // Template handlers
  // ---------------------------------------------------------------------------
  const handleSeedDefaultTemplates = async () => {
    setError(null);
    try {
      const seeded = await api.seedDefaultRetrospectiveTemplates();
      setTemplates(seeded);
      setNotice("標準ひな形（KPT / KPTA）を登録しました。");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "標準ひな形の登録に失敗しました。");
    }
  };

  const resetTemplateForm = () => {
    setEditingTemplateId(null);
    setTplName("");
    setTplFramework("kpt");
    setTplContent("");
    setTplIsDefault(false);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplName.trim()) return;
    setError(null);
    try {
      if (editingTemplateId !== null) {
        await api.updateRetrospectiveTemplate(editingTemplateId, {
          name: tplName.trim(),
          framework: tplFramework,
          content: tplContent,
          is_default: tplIsDefault,
        });
        setNotice("ひな形を更新しました。");
      } else {
        await api.createRetrospectiveTemplate({
          name: tplName.trim(),
          framework: tplFramework,
          content: tplContent,
          is_default: tplIsDefault,
        });
        setNotice("ひな形を作成しました。");
      }
      resetTemplateForm();
      setTemplates(await api.listRetrospectiveTemplates());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ひな形の保存に失敗しました。");
    }
  };

  const handleDeleteTemplate = async (tpl: RetrospectiveTemplate) => {
    if (!window.confirm(`ひな形「${tpl.name}」を削除しますか？`)) return;
    setError(null);
    try {
      await api.deleteRetrospectiveTemplate(tpl.id);
      setTemplates((prev) => prev.filter((t) => t.id !== tpl.id));
      if (editingTemplateId === tpl.id) resetTemplateForm();
      setNotice("ひな形を削除しました。");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ひな形の削除に失敗しました。");
    }
  };

  // ---------------------------------------------------------------------------
  // Retrospective handlers
  // ---------------------------------------------------------------------------
  const startCreateRetro = () => {
    const defaultTpl = templates.find((t) => t.is_default) ?? templates[0] ?? null;
    setRetroTitle("");
    setRetroTaskId("");
    setRetroTemplateId(defaultTpl ? String(defaultTpl.id) : "");
    setRetroFramework(defaultTpl ? defaultTpl.framework : "kpt");
    setRetroDate(todayIsoDate());
    setRetroContent(defaultTpl ? defaultTpl.content : "");
    setRetroMode("create");
  };

  const startEditRetro = (r: Retrospective) => {
    setRetroTitle(r.title);
    setRetroTaskId(r.task_id ? String(r.task_id) : "");
    setRetroTemplateId(r.template_id ? String(r.template_id) : "");
    setRetroFramework(r.framework);
    setRetroDate(r.retrospective_date ?? "");
    setRetroContent(r.content);
    setRetroMode("edit");
  };

  const handleApplyTemplateToRetroForm = (templateIdStr: string) => {
    setRetroTemplateId(templateIdStr);
    const tpl = templates.find((t) => String(t.id) === templateIdStr);
    if (!tpl) return;
    setRetroFramework(tpl.framework);
    if (
      !retroContent.trim() ||
      window.confirm("選択したひな形の内容で本文を置き換えますか？")
    ) {
      setRetroContent(tpl.content);
    }
  };

  const handleSaveRetro = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!retroTitle.trim()) return;
    setError(null);
    try {
      const payload = {
        title: retroTitle.trim(),
        task_id: retroTaskId ? Number(retroTaskId) : null,
        template_id: retroTemplateId ? Number(retroTemplateId) : null,
        framework: retroFramework,
        content: retroContent,
        retrospective_date: retroDate || null,
      };
      if (retroMode === "edit" && selectedRetro) {
        const updated = await api.updateRetrospective(selectedRetro.id, payload);
        setRetrospectives((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
        setSelectedRetroId(updated.id);
        setRetroMode("view");
        setNotice("振り返りを更新しました。");
      } else {
        const created = await api.createRetrospective(payload);
        setRetrospectives((prev) => [created, ...prev]);
        setSelectedRetroId(created.id);
        setRetroMode("view");
        setTab("retrospectives", created.id);
        setNotice("振り返りを作成しました。");
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "振り返りの保存に失敗しました。");
    }
  };

  const handleDeleteRetro = async (r: Retrospective) => {
    if (!window.confirm(`振り返り「${r.title}」を削除しますか？`)) return;
    setError(null);
    try {
      await api.deleteRetrospective(r.id);
      setRetrospectives((prev) => prev.filter((item) => item.id !== r.id));
      setSelectedRetroId(null);
      setRetroMode("view");
      setNotice("振り返りを削除しました。");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "振り返りの削除に失敗しました。");
    }
  };

  // Promote retrospective to Lesson Learned
  const handlePromoteRetroToLesson = (r: Retrospective) => {
    setLessonTitle(`${r.title} からの教訓`);
    setLessonTaskId(r.task_id ? String(r.task_id) : "");
    setLessonRetroId(String(r.id));
    setLessonType("failure");
    setLessonCategory("process");
    setLessonSituation(r.content);
    setLessonRootCause("");
    setLessonCountermeasure("");
    setLessonMode("create");
    setTab("lessons");
  };

  // ---------------------------------------------------------------------------
  // Lesson handlers
  // ---------------------------------------------------------------------------
  const startCreateLesson = () => {
    setLessonTitle("");
    setLessonTaskId("");
    setLessonRetroId("");
    setLessonType("failure");
    setLessonCategory("general");
    setLessonSituation("");
    setLessonRootCause("");
    setLessonCountermeasure("");
    setLessonMode("create");
  };

  const startEditLesson = (l: LessonLearned) => {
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
        lesson_type: lessonType,
        category: lessonCategory,
        situation: lessonSituation,
        root_cause: lessonRootCause,
        countermeasure: lessonCountermeasure,
      };
      if (lessonMode === "edit" && selectedLesson) {
        const updated = await api.updateLesson(selectedLesson.id, payload);
        setLessons((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
        setSelectedLessonId(updated.id);
        setLessonMode("view");
        setNotice("教訓を更新しました。");
      } else {
        const created = await api.createLesson(payload);
        setLessons((prev) => [created, ...prev]);
        setSelectedLessonId(created.id);
        setLessonMode("view");
        setTab("lessons", created.id);
        setNotice("教訓を登録しました。");
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "教訓の保存に失敗しました。");
    }
  };

  const handleDeleteLesson = async (l: LessonLearned) => {
    if (!window.confirm(`教訓「${l.title}」を削除しますか？`)) return;
    setError(null);
    try {
      await api.deleteLesson(l.id);
      setLessons((prev) => prev.filter((item) => item.id !== l.id));
      setSelectedLessonId(null);
      setLessonMode("view");
      setNotice("教訓を削除しました。");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "教訓の削除に失敗しました。");
    }
  };

  // ---------------------------------------------------------------------------
  // Risk handlers
  // ---------------------------------------------------------------------------
  const startCreateRisk = () => {
    setRiskTitle("");
    setRiskTaskId("");
    setRiskDescription("");
    setRiskProbability("medium");
    setRiskImpact("medium");
    setRiskStatus("open");
    setRiskDueDate("");
    setRiskMitigation("");
    setRiskContingency("");
    setRiskMode("create");
  };

  const startEditRisk = (rk: RiskItem) => {
    setRiskTitle(rk.title);
    setRiskTaskId(rk.task_id ? String(rk.task_id) : "");
    setRiskDescription(rk.description);
    setRiskProbability(rk.probability);
    setRiskImpact(rk.impact);
    setRiskStatus(rk.status);
    setRiskDueDate(rk.due_date ?? "");
    setRiskMitigation(rk.mitigation_plan);
    setRiskContingency(rk.contingency_plan);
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
        due_date: riskDueDate || null,
        mitigation_plan: riskMitigation,
        contingency_plan: riskContingency,
      };
      if (riskMode === "edit" && selectedRisk) {
        const updated = await api.updateRisk(selectedRisk.id, payload);
        setRisks((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
        setSelectedRiskId(updated.id);
        setRiskMode("view");
        setNotice("リスクを更新しました。");
      } else {
        const created = await api.createRisk(payload);
        setRisks((prev) => [created, ...prev]);
        setSelectedRiskId(created.id);
        setRiskMode("view");
        setTab("risks", created.id);
        setNotice("リスクを登録しました。");
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "リスクの保存に失敗しました。");
    }
  };

  const handleDeleteRisk = async (rk: RiskItem) => {
    if (!window.confirm(`リスク「${rk.title}」を削除しますか？`)) return;
    setError(null);
    try {
      await api.deleteRisk(rk.id);
      setRisks((prev) => prev.filter((item) => item.id !== rk.id));
      setSelectedRiskId(null);
      setRiskMode("view");
      setNotice("リスクを削除しました。");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "リスクの削除に失敗しました。");
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">管理台帳</h1>
          <p className="mt-1 text-sm text-slate-500">
            振り返り（KPT / KPTA）・教訓台帳・リスク管理台帳をそれぞれ独立して管理できます。
          </p>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs font-medium text-emerald-700 hover:underline"
          >
            閉じる
          </button>
        </div>
      )}

      {/* Tab Navigation */}
      <div
        role="tablist"
        aria-label="管理台帳の種類"
        className="flex flex-wrap gap-2 border-b border-slate-200 pb-3"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "retrospectives"}
          onClick={() => setTab("retrospectives")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            activeTab === "retrospectives"
              ? "bg-blue-600 text-white shadow-xs"
              : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
          }`}
        >
          <ClipboardList className="h-4 w-4" aria-hidden="true" />
          <span>振り返り台帳（KPT / KPTA）</span>
          <span
            className={`rounded-full px-2 py-0.5 text-xs ${
              activeTab === "retrospectives"
                ? "bg-blue-500 text-white"
                : "bg-slate-100 text-slate-600"
            }`}
          >
            {retrospectives.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "lessons"}
          onClick={() => setTab("lessons")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            activeTab === "lessons"
              ? "bg-blue-600 text-white shadow-xs"
              : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
          }`}
        >
          <Lightbulb className="h-4 w-4" aria-hidden="true" />
          <span>教訓台帳</span>
          <span
            className={`rounded-full px-2 py-0.5 text-xs ${
              activeTab === "lessons" ? "bg-blue-500 text-white" : "bg-slate-100 text-slate-600"
            }`}
          >
            {lessons.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "risks"}
          onClick={() => setTab("risks")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            activeTab === "risks"
              ? "bg-blue-600 text-white shadow-xs"
              : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
          }`}
        >
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          <span>リスク管理台帳</span>
          <span
            className={`rounded-full px-2 py-0.5 text-xs ${
              activeTab === "risks" ? "bg-blue-500 text-white" : "bg-slate-100 text-slate-600"
            }`}
          >
            {activeRiskCount}/{risks.length}
          </span>
        </button>
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          読み込み中...
        </div>
      ) : activeTab === "retrospectives" ? (
        /* ================================================================
         * TAB 1: RETROSPECTIVES + TEMPLATES
         * ================================================================ */
        <div className="space-y-4">
          {/* Template Management Bar */}
          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-blue-600" aria-hidden="true" />
                <h2 className="text-sm font-bold text-slate-900">
                  振り返りひな形（{templates.length}件）
                </h2>
                <span className="text-xs text-slate-500">
                  KPT / KPTA などのテンプレートを用意しておくと、タスク詳細や台帳からすぐ作成できます。
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {templates.length === 0 && (
                  <button
                    type="button"
                    onClick={() => void handleSeedDefaultTemplates()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    標準ひな形（KPT / KPTA）を登録
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowTemplatesPanel((prev) => !prev)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {showTemplatesPanel ? "ひな形管理を閉じる" : "ひな形を管理"}
                </button>
              </div>
            </div>

            {showTemplatesPanel && (
              <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 lg:grid-cols-2">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-700">登録済みひな形</h3>
                    <button
                      type="button"
                      onClick={() => void handleSeedDefaultTemplates()}
                      className="text-xs text-indigo-600 hover:underline"
                    >
                      標準ひな形を追加
                    </button>
                  </div>
                  {templates.length === 0 ? (
                    <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
                      まだひな形がありません。右のフォームまたは「標準ひな形を追加」から作成できます。
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {templates.map((tpl) => (
                        <li
                          key={tpl.id}
                          className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-medium text-slate-900">
                                {tpl.name}
                              </span>
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${RETRO_FRAMEWORK_BADGE_CLASSES[tpl.framework]}`}
                              >
                                {RETRO_FRAMEWORK_LABELS[tpl.framework]}
                              </span>
                              {tpl.is_default && (
                                <span className="rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                                  既定
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTemplateId(tpl.id);
                                setTplName(tpl.name);
                                setTplFramework(tpl.framework);
                                setTplContent(tpl.content);
                                setTplIsDefault(tpl.is_default);
                              }}
                              className="text-xs text-blue-600 hover:underline"
                            >
                              編集
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteTemplate(tpl)}
                              className="text-xs text-rose-600 hover:underline"
                            >
                              削除
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <form onSubmit={handleSaveTemplate} className="space-y-3 rounded-lg bg-slate-50 p-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-700">
                      {editingTemplateId !== null ? "ひな形を編集" : "新しいひな形を追加"}
                    </h3>
                    {editingTemplateId !== null && (
                      <button
                        type="button"
                        onClick={resetTemplateForm}
                        className="text-xs text-slate-500 hover:underline"
                      >
                        新規作成に戻る
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700">ひな形名</label>
                      <input
                        type="text"
                        required
                        value={tplName}
                        onChange={(e) => setTplName(e.target.value)}
                        placeholder="例: KPT 簡易ひな形"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">形式</label>
                      <select
                        value={tplFramework}
                        onChange={(e) => setTplFramework(e.target.value as RetrospectiveFramework)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      >
                        <option value="kpt">KPT</option>
                        <option value="kpta">KPTA</option>
                        <option value="other">その他</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      本文ひな形（Markdown）
                    </label>
                    <textarea
                      rows={5}
                      value={tplContent}
                      onChange={(e) => setTplContent(e.target.value)}
                      placeholder={"## Keep\n-\n\n## Problem\n-\n\n## Try\n-"}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={tplIsDefault}
                        onChange={(e) => setTplIsDefault(e.target.checked)}
                      />
                      既定のひな形にする
                    </label>
                    <button
                      type="submit"
                      className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                    >
                      {editingTemplateId !== null ? "ひな形を更新" : "ひな形を作成"}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </section>

          {/* Retrospectives 2-pane */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* List Pane */}
            <aside className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs lg:col-span-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">振り返り一覧</h2>
                <button
                  type="button"
                  onClick={startCreateRetro}
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  新規作成
                </button>
              </div>

              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={retroQuery}
                    onChange={(e) => setRetroQuery(e.target.value)}
                    placeholder="キーワード検索"
                    aria-label="振り返りを検索"
                    className="w-full rounded-lg border border-slate-300 pl-8 pr-2.5 py-1.5 text-xs"
                  />
                </div>
                <select
                  value={retroFrameworkFilter}
                  onChange={(e) =>
                    setRetroFrameworkFilter(e.target.value as RetrospectiveFramework | "all")
                  }
                  aria-label="形式で絞り込み"
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                >
                  <option value="all">全形式</option>
                  <option value="kpt">KPT</option>
                  <option value="kpta">KPTA</option>
                  <option value="other">その他</option>
                </select>
              </div>

              {filteredRetrospectives.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                  振り返り記録がありません。「新規作成」またはタスク詳細画面から作成できます。
                </div>
              ) : (
                <ul className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
                  {filteredRetrospectives.map((r) => (
                    <li key={r.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedRetroId(r.id);
                          setRetroMode("view");
                          setTab("retrospectives", r.id);
                        }}
                        className={`w-full rounded-lg border p-3 text-left transition-colors ${
                          selectedRetroId === r.id && retroMode === "view"
                            ? "border-blue-400 bg-blue-50/60"
                            : "border-slate-200 bg-white hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-medium text-sm text-slate-900 line-clamp-1">
                            {r.title}
                          </span>
                          <span
                            className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${RETRO_FRAMEWORK_BADGE_CLASSES[r.framework]}`}
                          >
                            {RETRO_FRAMEWORK_LABELS[r.framework]}
                          </span>
                        </div>
                        {r.task_title && (
                          <div className="mt-1 truncate text-xs text-slate-500">
                            対象タスク: #{r.task_id} {r.task_title}
                          </div>
                        )}
                        <div className="mt-1 text-[11px] text-slate-400">
                          {r.retrospective_date
                            ? `実施日: ${r.retrospective_date}`
                            : `更新: ${formatDateTime(r.updated_at)}`}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </aside>

            {/* Detail / Editor Pane */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-8">
              {retroMode === "create" || retroMode === "edit" ? (
                <form onSubmit={handleSaveRetro} className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-slate-900">
                      {retroMode === "edit" ? "振り返りを編集" : "新しい振り返りを作成"}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setRetroMode("view")}
                      className="text-xs text-slate-500 hover:underline"
                    >
                      キャンセル
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700">タイトル *</label>
                      <input
                        type="text"
                        required
                        value={retroTitle}
                        onChange={(e) => setRetroTitle(e.target.value)}
                        placeholder="例: 〇〇機能の振り返り"
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">
                        対象タスク（任意）
                      </label>
                      <select
                        value={retroTaskId}
                        onChange={(e) => setRetroTaskId(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      >
                        <option value="">（タスク未紐づけ）</option>
                        {tasks.map((t) => (
                          <option key={t.id} value={String(t.id)}>
                            #{t.id} {t.title}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">
                        ひな形を適用（任意）
                      </label>
                      <select
                        value={retroTemplateId}
                        onChange={(e) => handleApplyTemplateToRetroForm(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      >
                        <option value="">（ひな形なし）</option>
                        {templates.map((tpl) => (
                          <option key={tpl.id} value={String(tpl.id)}>
                            {tpl.name} ({RETRO_FRAMEWORK_LABELS[tpl.framework]})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">形式</label>
                      <select
                        value={retroFramework}
                        onChange={(e) =>
                          setRetroFramework(e.target.value as RetrospectiveFramework)
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      >
                        <option value="kpt">KPT</option>
                        <option value="kpta">KPTA</option>
                        <option value="other">その他</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">実施日</label>
                      <input
                        type="date"
                        value={retroDate}
                        onChange={(e) => setRetroDate(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      振り返り内容（Markdown）
                    </label>
                    <MarkdownEditor
                      value={retroContent}
                      onChange={setRetroContent}
                      rows={12}
                      placeholder="Keep / Problem / Try / Action などを記述..."
                    />
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setRetroMode("view")}
                      className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
                    >
                      キャンセル
                    </button>
                    <button
                      type="submit"
                      className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
                    >
                      保存
                    </button>
                  </div>
                </form>
              ) : selectedRetro ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded border px-2 py-0.5 text-xs font-semibold ${RETRO_FRAMEWORK_BADGE_CLASSES[selectedRetro.framework]}`}
                        >
                          {RETRO_FRAMEWORK_LABELS[selectedRetro.framework]}
                        </span>
                        {selectedRetro.retrospective_date && (
                          <span className="text-xs text-slate-500">
                            実施日: {selectedRetro.retrospective_date}
                          </span>
                        )}
                      </div>
                      <h2 className="text-xl font-bold text-slate-900">{selectedRetro.title}</h2>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                        {selectedRetro.task_id && selectedRetro.task_title && (
                          <Link
                            to={`/tasks/${selectedRetro.task_id}`}
                            className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                          >
                            対象タスク: #{selectedRetro.task_id} {selectedRetro.task_title}
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </Link>
                        )}
                        {selectedRetro.template_name && (
                          <span>使用ひな形: {selectedRetro.template_name}</span>
                        )}
                        <span>更新: {formatDateTime(selectedRetro.updated_at)}</span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handlePromoteRetroToLesson(selectedRetro)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                      >
                        <ArrowRightCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        この振り返りから教訓を登録
                      </button>
                      <button
                        type="button"
                        onClick={() => startEditRetro(selectedRetro)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        編集
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteRetro(selectedRetro)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        削除
                      </button>
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50/70 p-4">
                    <MarkdownView content={selectedRetro.content || "_内容がありません_"} />
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-16 text-center text-sm text-slate-500 space-y-3">
                  <BookOpenCheck className="h-10 w-10 text-slate-300" aria-hidden="true" />
                  <p>左の一覧から振り返りを選ぶか、新しく作成してください。</p>
                  <button
                    type="button"
                    onClick={startCreateRetro}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    振り返りを作成
                  </button>
                </div>
              )}
            </section>
          </div>
        </div>
      ) : activeTab === "lessons" ? (
        /* ================================================================
         * TAB 2: LESSONS LEARNED
         * ================================================================ */
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <aside className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs lg:col-span-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">教訓一覧</h2>
              <button
                type="button"
                onClick={startCreateLesson}
                className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                教訓を登録
              </button>
            </div>

            <div className="space-y-2">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={lessonQuery}
                  onChange={(e) => setLessonQuery(e.target.value)}
                  placeholder="キーワード検索"
                  aria-label="教訓を検索"
                  className="w-full rounded-lg border border-slate-300 pl-8 pr-2.5 py-1.5 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={lessonTypeFilter}
                  onChange={(e) => setLessonTypeFilter(e.target.value as LessonType | "all")}
                  aria-label="種別で絞り込み"
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                >
                  <option value="all">全種別</option>
                  <option value="failure">失敗・課題</option>
                  <option value="success">成功・継続</option>
                  <option value="improvement">改善ノウハウ</option>
                </select>
                <select
                  value={lessonCategoryFilter}
                  onChange={(e) =>
                    setLessonCategoryFilter(e.target.value as LessonCategory | "all")
                  }
                  aria-label="カテゴリで絞り込み"
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                >
                  <option value="all">全カテゴリ</option>
                  {(Object.keys(LESSON_CATEGORY_LABELS) as LessonCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {LESSON_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {filteredLessons.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                登録された教訓がありません。失敗や成功から得た知見を蓄積しましょう。
              </div>
            ) : (
              <ul className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
                {filteredLessons.map((l) => (
                  <li key={l.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedLessonId(l.id);
                        setLessonMode("view");
                        setTab("lessons", l.id);
                      }}
                      className={`w-full rounded-lg border p-3 text-left transition-colors ${
                        selectedLessonId === l.id && lessonMode === "view"
                          ? "border-blue-400 bg-blue-50/60"
                          : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 flex-wrap">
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
                      <div className="mt-1 text-[11px] text-slate-400">
                        更新: {formatDateTime(l.updated_at)}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-8">
            {lessonMode === "create" || lessonMode === "edit" ? (
              <form onSubmit={handleSaveLesson} className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-slate-900">
                    {lessonMode === "edit" ? "教訓を編集" : "新しい教訓を登録"}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setLessonMode("view")}
                    className="text-xs text-slate-500 hover:underline"
                  >
                    キャンセル
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700">タイトル *</label>
                    <input
                      type="text"
                      required
                      value={lessonTitle}
                      onChange={(e) => setLessonTitle(e.target.value)}
                      placeholder="例: 本番適用前にロールバック手順を必ず確認する"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">種別</label>
                    <select
                      value={lessonType}
                      onChange={(e) => setLessonType(e.target.value as LessonType)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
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
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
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
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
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
                      参照する振り返り（任意）
                    </label>
                    <select
                      value={lessonRetroId}
                      onChange={(e) => setLessonRetroId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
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

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    背景・起きたこと（Markdown）
                  </label>
                  <MarkdownEditor value={lessonSituation} onChange={setLessonSituation} rows={4} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    原因・要因（Markdown）
                  </label>
                  <MarkdownEditor value={lessonRootCause} onChange={setLessonRootCause} rows={4} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    教訓・次回からの対策（Markdown）
                  </label>
                  <MarkdownEditor
                    value={lessonCountermeasure}
                    onChange={setLessonCountermeasure}
                    rows={4}
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setLessonMode("view")}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
                  >
                    キャンセル
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
                  >
                    保存
                  </button>
                </div>
              </form>
            ) : selectedLesson ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
                  <div className="space-y-1.5">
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
                    <h2 className="text-xl font-bold text-slate-900">{selectedLesson.title}</h2>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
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
                          onClick={() =>
                            setTab("retrospectives", selectedLesson.retrospective_id)
                          }
                          className="inline-flex items-center gap-1 text-indigo-600 hover:underline"
                        >
                          振り返り: {selectedLesson.retrospective_title}
                        </button>
                      )}
                      <span>更新: {formatDateTime(selectedLesson.updated_at)}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => startEditLesson(selectedLesson)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                      編集
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteLesson(selectedLesson)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      削除
                    </button>
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                    <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">
                      背景・起きたこと
                    </h3>
                    <MarkdownView content={selectedLesson.situation || "_未記入_"} />
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                    <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">
                      原因・要因
                    </h3>
                    <MarkdownView content={selectedLesson.root_cause || "_未記入_"} />
                  </div>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
                    <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-emerald-800">
                      教訓・次回からの対策
                    </h3>
                    <MarkdownView content={selectedLesson.countermeasure || "_未記入_"} />
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-16 text-center text-sm text-slate-500 space-y-3">
                <Lightbulb className="h-10 w-10 text-slate-300" aria-hidden="true" />
                <p>左の一覧から教訓を選ぶか、新しく登録してください。</p>
                <button
                  type="button"
                  onClick={startCreateLesson}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  教訓を登録
                </button>
              </div>
            )}
          </section>
        </div>
      ) : (
        /* ================================================================
         * TAB 3: RISK REGISTER
         * ================================================================ */
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <aside className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs lg:col-span-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">リスク一覧</h2>
              <button
                type="button"
                onClick={startCreateRisk}
                className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                リスクを登録
              </button>
            </div>

            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={riskQuery}
                  onChange={(e) => setRiskQuery(e.target.value)}
                  placeholder="キーワード検索"
                  aria-label="リスクを検索"
                  className="w-full rounded-lg border border-slate-300 pl-8 pr-2.5 py-1.5 text-xs"
                />
              </div>
              <select
                value={riskStatusFilter}
                onChange={(e) => setRiskStatusFilter(e.target.value as RiskStatus | "all")}
                aria-label="ステータスで絞り込み"
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              >
                <option value="all">全状態</option>
                <option value="open">監視中</option>
                <option value="mitigating">対策中</option>
                <option value="occurred">顕在化</option>
                <option value="closed">クローズ</option>
              </select>
            </div>

            {filteredRisks.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                登録されたリスクがありません。想定されるリスクと対策を登録しておきましょう。
              </div>
            ) : (
              <ul className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
                {filteredRisks.map((rk) => {
                  const sev = computeRiskSeverity(rk.probability, rk.impact);
                  return (
                    <li key={rk.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedRiskId(rk.id);
                          setRiskMode("view");
                          setTab("risks", rk.id);
                        }}
                        className={`w-full rounded-lg border p-3 text-left transition-colors ${
                          selectedRiskId === rk.id && riskMode === "view"
                            ? "border-blue-400 bg-blue-50/60"
                            : "border-slate-200 bg-white hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${RISK_STATUS_BADGE_CLASSES[rk.status]}`}
                          >
                            {RISK_STATUS_LABELS[rk.status]}
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${sev.badgeClass}`}
                          >
                            {sev.label} ({RISK_LEVEL_LABELS[rk.probability]}×
                            {RISK_LEVEL_LABELS[rk.impact]})
                          </span>
                        </div>
                        <div className="mt-1 font-medium text-sm text-slate-900 line-clamp-2">
                          {rk.title}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-400">
                          {rk.due_date ? `対策期限: ${rk.due_date}` : `更新: ${formatDateTime(rk.updated_at)}`}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-8">
            {riskMode === "create" || riskMode === "edit" ? (
              <form onSubmit={handleSaveRisk} className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-slate-900">
                    {riskMode === "edit" ? "リスクを編集" : "新しいリスクを登録"}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setRiskMode("view")}
                    className="text-xs text-slate-500 hover:underline"
                  >
                    キャンセル
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700">リスク名 *</label>
                    <input
                      type="text"
                      required
                      value={riskTitle}
                      onChange={(e) => setRiskTitle(e.target.value)}
                      placeholder="例: 外部APIのレート制限超過による処理遅延"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">ステータス</label>
                    <select
                      value={riskStatus}
                      onChange={(e) => setRiskStatus(e.target.value as RiskStatus)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="open">監視中</option>
                      <option value="mitigating">対策中</option>
                      <option value="occurred">顕在化</option>
                      <option value="closed">クローズ</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      確認・対策期限（任意）
                    </label>
                    <input
                      type="date"
                      value={riskDueDate}
                      onChange={(e) => setRiskDueDate(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">発生確率</label>
                    <select
                      value={riskProbability}
                      onChange={(e) => setRiskProbability(e.target.value as RiskLevel)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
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
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="low">低</option>
                      <option value="medium">中</option>
                      <option value="high">高</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700">
                      関連タスク（任意）
                    </label>
                    <select
                      value={riskTaskId}
                      onChange={(e) => setRiskTaskId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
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
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    リスク詳細・発生条件（Markdown）
                  </label>
                  <MarkdownEditor value={riskDescription} onChange={setRiskDescription} rows={4} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    予防策・軽減策（Markdown）
                  </label>
                  <MarkdownEditor value={riskMitigation} onChange={setRiskMitigation} rows={4} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    顕在化時の対応策（Markdown）
                  </label>
                  <MarkdownEditor value={riskContingency} onChange={setRiskContingency} rows={4} />
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setRiskMode("view")}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
                  >
                    キャンセル
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
                  >
                    保存
                  </button>
                </div>
              </form>
            ) : selectedRisk ? (
              (() => {
                const sev = computeRiskSeverity(selectedRisk.probability, selectedRisk.impact);
                return (
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded border px-2 py-0.5 text-xs font-semibold ${RISK_STATUS_BADGE_CLASSES[selectedRisk.status]}`}
                          >
                            {RISK_STATUS_LABELS[selectedRisk.status]}
                          </span>
                          <span
                            className={`rounded border px-2 py-0.5 text-xs font-semibold ${sev.badgeClass}`}
                          >
                            重要度: {sev.label}（確率: {RISK_LEVEL_LABELS[selectedRisk.probability]} /
                            影響: {RISK_LEVEL_LABELS[selectedRisk.impact]}）
                          </span>
                          {selectedRisk.due_date && (
                            <span className="text-xs text-slate-500">
                              対策期限: {selectedRisk.due_date}
                            </span>
                          )}
                        </div>
                        <h2 className="text-xl font-bold text-slate-900">{selectedRisk.title}</h2>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                          {selectedRisk.task_id && selectedRisk.task_title && (
                            <Link
                              to={`/tasks/${selectedRisk.task_id}`}
                              className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                            >
                              関連タスク: #{selectedRisk.task_id} {selectedRisk.task_title}
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </Link>
                          )}
                          <span>更新: {formatDateTime(selectedRisk.updated_at)}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => startEditRisk(selectedRisk)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                          編集
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteRisk(selectedRisk)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          削除
                        </button>
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                        <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">
                          リスク詳細・発生条件
                        </h3>
                        <MarkdownView content={selectedRisk.description || "_未記入_"} />
                      </div>
                      <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4">
                        <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-blue-800">
                          予防策・軽減策
                        </h3>
                        <MarkdownView content={selectedRisk.mitigation_plan || "_未記入_"} />
                      </div>
                      <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4">
                        <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-amber-800">
                          顕在化時の対応策
                        </h3>
                        <MarkdownView content={selectedRisk.contingency_plan || "_未記入_"} />
                      </div>
                    </div>
                  </div>
                );
              })()
            ) : (
              <div className="flex flex-col items-center justify-center py-16 text-center text-sm text-slate-500 space-y-3">
                <AlertTriangle className="h-10 w-10 text-slate-300" aria-hidden="true" />
                <p>左の一覧からリスクを選ぶか、新しく登録してください。</p>
                <button
                  type="button"
                  onClick={startCreateRisk}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  リスクを登録
                </button>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
