import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { ActivityReportPage } from "./pages/ActivityReportPage";
import { FilesPage } from "./pages/FilesPage";
import { LedgersPage } from "./pages/LedgersPage";
import { NotesPage } from "./pages/NotesPage";
import { OtherTaskListPage } from "./pages/OtherTaskListPage";
import { SearchPage } from "./pages/SearchPage";
import { TaskDetailPage } from "./pages/TaskDetailPage";
import { TaskListPage } from "./pages/TaskListPage";
import { TransferPage } from "./pages/TransferPage";

export function App() {
  return (
    <BrowserRouter>
      <Layout>
        <Routes>
          <Route path="/" element={<TaskListPage />} />
          <Route path="/other-tasks" element={<OtherTaskListPage />} />
          <Route path="/tasks/:taskId" element={<TaskDetailPage />} />
          <Route path="/activity" element={<ActivityReportPage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/notes" element={<NotesPage />} />
          <Route path="/ledgers" element={<LedgersPage />} />
          <Route path="/files" element={<FilesPage />} />
          <Route path="/transfer" element={<TransferPage />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  );
}

export default App;
