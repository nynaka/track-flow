const WORK_ITEM_SYNC_CHANNEL = "track-flow-work-items-sync";

export interface WorkItemSyncMessage {
  type: "work-item-updated";
  taskId: number;
  itemId: number;
}

export function buildWorkItemPopoutUrl(itemId: number): string {
  return `/work-items/${itemId}/popout`;
}

export function openWorkItemPopout(itemId: number): boolean {
  const url = buildWorkItemPopoutUrl(itemId);
  const windowName = `trackflow-work-item-${itemId}`;
  const features = "popup=yes,width=1280,height=900,resizable=yes,scrollbars=yes";
  const win = window.open(url, windowName, features);
  if (win) {
    win.focus();
    return true;
  }
  return false;
}

export function broadcastWorkItemUpdated(taskId: number, itemId: number): void {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const channel = new BroadcastChannel(WORK_ITEM_SYNC_CHANNEL);
    const msg: WorkItemSyncMessage = { type: "work-item-updated", taskId, itemId };
    channel.postMessage(msg);
    channel.close();
  } catch {
    // Ignore environments where BroadcastChannel is unavailable
  }
}

export function subscribeWorkItemUpdated(
  onUpdated: (payload: { taskId: number; itemId: number }) => void,
): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  try {
    const channel = new BroadcastChannel(WORK_ITEM_SYNC_CHANNEL);
    const handler = (event: MessageEvent<WorkItemSyncMessage>) => {
      if (
        event.data?.type === "work-item-updated" &&
        typeof event.data.taskId === "number" &&
        typeof event.data.itemId === "number"
      ) {
        onUpdated({ taskId: event.data.taskId, itemId: event.data.itemId });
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
