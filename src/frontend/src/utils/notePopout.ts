export type NotePopoutMode = "view" | "edit";

const NOTE_SYNC_CHANNEL = "track-flow-notes-sync";

export interface NoteSyncMessage {
  type: "note-updated";
  noteId: number;
}

export function buildNotePopoutUrl(noteId: number, mode: NotePopoutMode = "view"): string {
  return mode === "edit" ? `/notes/${noteId}/popout?mode=edit` : `/notes/${noteId}/popout`;
}

export function openNotePopout(noteId: number, mode: NotePopoutMode = "view"): boolean {
  const url = buildNotePopoutUrl(noteId, mode);
  const windowName = `trackflow-note-${noteId}`;
  const features = "popup=yes,width=1280,height=900,resizable=yes,scrollbars=yes";
  const win = window.open(url, windowName, features);
  if (win) {
    win.focus();
    return true;
  }
  return false;
}

export function broadcastNoteUpdated(noteId: number): void {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const channel = new BroadcastChannel(NOTE_SYNC_CHANNEL);
    const msg: NoteSyncMessage = { type: "note-updated", noteId };
    channel.postMessage(msg);
    channel.close();
  } catch {
    // Ignore environments where BroadcastChannel is unavailable
  }
}

export function subscribeNoteUpdated(onUpdated: (noteId: number) => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  try {
    const channel = new BroadcastChannel(NOTE_SYNC_CHANNEL);
    const handler = (event: MessageEvent<NoteSyncMessage>) => {
      if (event.data?.type === "note-updated" && typeof event.data.noteId === "number") {
        onUpdated(event.data.noteId);
      }
    };
    channel.addEventListener("message", handler);
    return () => {
      channel.removeEventListener("message", handler);
      channel.close();
    };
  } catch {
    return () => {};
  }
}
