import { create } from "zustand";

export type WorkspaceView = "chat" | "evidence" | "world";

type UiState = {
  selectedProjectId: string | null;
  selectedConversationId: string | null;
  activeView: WorkspaceView;
  setProjectContext: (projectId: string) => void;
  setSelectedConversationId: (conversationId: string | null) => void;
  setActiveView: (view: WorkspaceView) => void;
  reset: () => void;
};

export const useUiStore = create<UiState>((set, get) => {
  return {
    selectedProjectId: null,
    selectedConversationId: null,
    activeView: "chat",
    setProjectContext: (projectId: string) => {
      const currentProjectId = get().selectedProjectId;
      if (currentProjectId !== projectId) {
        set({
          selectedProjectId: projectId,
          selectedConversationId: null
        });
        return;
      }

      set({ selectedProjectId: projectId });
    },
    setSelectedConversationId: (conversationId: string | null) => {
      set({ selectedConversationId: conversationId });
    },
    setActiveView: (view: WorkspaceView) => {
      set({ activeView: view });
    },
    reset: () => {
      set({
        selectedProjectId: null,
        selectedConversationId: null,
        activeView: "chat"
      });
    }
  };
});
