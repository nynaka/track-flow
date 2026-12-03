import {
  ArrowLeftRight,
  BookOpenCheck,
  CalendarRange,
  FolderKanban,
  HardDrive,
  ListTodo,
  NotebookPen,
  Search,
} from "lucide-react";
import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";

interface LayoutProps {
  children: ReactNode;
}

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
    isActive
      ? "bg-blue-50 text-blue-700"
      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
  }`;

export function Layout({ children }: LayoutProps) {
  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-6">
            <NavLink to="/" className="flex items-center gap-2 font-bold text-slate-900">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white text-sm font-extrabold">
                TF
              </span>
              <span className="text-lg tracking-tight">track-flow</span>
            </NavLink>
            <nav className="flex items-center gap-1" aria-label="メインナビゲーション">
              <NavLink to="/" end className={navLinkClass}>
                <FolderKanban className="h-4 w-4" aria-hidden="true" />
                <span>タスク・WBS</span>
              </NavLink>
              <NavLink to="/other-tasks" className={navLinkClass}>
                <ListTodo className="h-4 w-4" aria-hidden="true" />
                <span>カンバンボード</span>
              </NavLink>
              <NavLink to="/activity" className={navLinkClass}>
                <CalendarRange className="h-4 w-4" aria-hidden="true" />
                <span>作業レポート</span>
              </NavLink>
              <NavLink to="/search" className={navLinkClass}>
                <Search className="h-4 w-4" aria-hidden="true" />
                <span>検索</span>
              </NavLink>
              <NavLink to="/notes" className={navLinkClass}>
                <NotebookPen className="h-4 w-4" aria-hidden="true" />
                <span>ノート</span>
              </NavLink>
              <NavLink to="/ledgers" className={navLinkClass}>
                <BookOpenCheck className="h-4 w-4" aria-hidden="true" />
                <span>台帳</span>
              </NavLink>
              <NavLink to="/files" className={navLinkClass}>
                <HardDrive className="h-4 w-4" aria-hidden="true" />
                <span>ファイル管理</span>
              </NavLink>
              <NavLink to="/transfer" className={navLinkClass}>
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                <span>インポート / エクスポート</span>
              </NavLink>
            </nav>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">{children}</main>
    </div>
  );
}
