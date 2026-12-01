import { TestingWorkspace } from './TestingWorkspace';
import { isVsCodeWebview } from './vscodeBridge';
import { useEffect, useState } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { getRootNode } from '../core/graph';
import { useGuideStore } from '../state/guideStore';
import { flushStorage, useFlowStore } from '../state/store';
import { CanvasArea } from './CanvasArea';
import { CommandPalette } from './CommandPalette';
import { ConnectionMenu } from './ConnectionMenu';
import { DialogHost } from './DialogHost';
import { Guide } from './Guide';
import { ImageViewer } from './ImageViewer';
import { MarkdownEditor } from './MarkdownEditor';
import { ChangelogSheet } from './ChangelogSheet';
import { PropertiesPanel } from './PropertiesPanel';
import { ShareDialog } from './ShareDialog';
import { Sidebar } from './Sidebar';
import { Toasts } from './Toasts';
import { IconPanelLeft } from './icons';

export default function App() {
  const [testing, setTesting] = useState(false);
  const init = useFlowStore((state) => state.init);
  const status = useFlowStore((state) => state.status);
  const sidebarOpen = useFlowStore((state) => state.sidebarOpen);
  const toggleSidebar = useFlowStore((state) => state.toggleSidebar);
  const hideProperties = useFlowStore((state) => state.view === 'reader');
  const hasSelection = useFlowStore(
    (state) =>
      state.selectedNodeId !== null ||
      state.selectedConnectionId !== null,
  );
  const guideActive = useGuideStore((state) => state.status === 'active');

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (testing) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        target.closest('input, textarea, select, [contenteditable="true"]')
      ) {
        return;
      }

      // While the tour is running, only the highlighted control may be used.
      if (useGuideStore.getState().status === 'active') return;

      const state = useFlowStore.getState();

      // The palette owns its own keyboard handling while it is open.
      if (state.commandPaletteOpen) return;

      if (event.key === 'Escape') {
        if (state.imageViewer) {
          state.closeImageViewer();
          return;
        }
        if (state.markdownEditorNodeId) {
          state.closeMarkdownEditor();
          return;
        }
        if (state.changelogSheetOpen) {
          state.closeChangelogSheet();
          return;
        }
        state.closeDialog();
        state.closeConnectionMenu();
        state.selectNode(null);
        return;
      }

      if (state.view === 'reader') return;
      if (event.key !== 'Delete' && event.key !== 'Backspace') return;
      if (state.dialog || state.connectionMenu) return;

      if (state.selectedConnectionId) {
        event.preventDefault();
        state.deleteConnection(state.selectedConnectionId);
        return;
      }

      if (state.selectedNodeId) {
        const project = state.projects.find(
          (candidate) => candidate.id === state.activeProjectId,
        );
        const node = project?.nodes.find(
          (candidate) => candidate.id === state.selectedNodeId,
        );
        if (!project || !node) return;
        event.preventDefault();
        const isRoot = getRootNode(project)?.id === node.id;
        if (isRoot) {
          state.notify(
            'The project root cannot be deleted. Delete the project instead.',
            'error',
          );
        } else {
          state.openDialog({ kind: 'delete-node', id: node.id });
        }
      }
    };

    // Persist buffered edits when the tab is hidden or closed.
    const onVisibilityChange = () => {
      if (document.hidden) void flushStorage();
    };
    const onBeforeUnload = () => {
      void flushStorage();
    };

    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [testing]);

  if (status === 'loading') {
    return (
      <div className="boot">
        <div className="brand-mark" aria-hidden>
          F
        </div>
        <p>Loading your workspace…</p>
      </div>
    );
  }

  return (
    <ReactFlowProvider>
      {isVsCodeWebview() && <nav className="workspace-switch" aria-label="Workspace">
        <button aria-pressed={!testing} onClick={() => setTesting(false)}>Documentation</button>
        <button aria-pressed={testing} onClick={() => setTesting(true)}>Testing</button>
      </nav>}
      {testing ? <TestingWorkspace /> : <>
      <div
        className={[
          'app',
          sidebarOpen ? '' : 'is-sidebar-collapsed',
          hasSelection && !hideProperties ? '' : 'is-no-properties',
          guideActive ? 'guide-active' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <Sidebar />
        <CanvasArea />
        {!hideProperties && <PropertiesPanel />}
        {!sidebarOpen && (
          <button
            type="button"
            className="sidebar-rail-toggle"
            title="Open sidebar"
            aria-label="Open sidebar"
            aria-pressed="false"
            onClick={toggleSidebar}
          >
            <IconPanelLeft size={15} />
          </button>
        )}
      </div>
      <Toasts />
      <DialogHost />
      <ShareDialog />
      <ConnectionMenu />
      <CommandPalette />
      <MarkdownEditor />
      <ImageViewer />
      <ChangelogSheet />
      <Guide />
      </>}
    </ReactFlowProvider>
  );
}
