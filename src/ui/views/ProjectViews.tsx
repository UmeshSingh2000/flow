import type { MapView } from '../../state/store';
import type { Project } from '../../core/types';
import { BoardView } from './BoardView';
import { DocsView } from './DocsView';
import { ReaderView } from './ReaderView';
import { TableView } from './TableView';

const MAP_VIEWS: { id: MapView; label: string }[] = [
  { id: 'canvas', label: 'Canvas' },
  { id: 'table', label: 'Table' },
  { id: 'board', label: 'Board' },
  { id: 'docs', label: 'Docs' },
  { id: 'reader', label: 'Reader' },
];

export function ProjectViewSwitch({ view, setView }: { view: MapView; setView(view: MapView): void }) {
  return (
    <div className="view-switch" role="tablist" aria-label="Project view">
      {MAP_VIEWS.map((entry) => (
        <button
          key={entry.id}
          type="button"
          role="tab"
          aria-selected={view === entry.id}
          className={view === entry.id ? 'is-active' : undefined}
          onClick={() => setView(entry.id)}
        >
          {entry.label}
        </button>
      ))}
    </div>
  );
}

export interface ViewProps {
  project: Project;
  search: string;
  setSearch(query: string): void;
  selectedNodeId: string | null;
  selectNode(id: string): void;
  openInCanvas(id: string): void;
  openMarkdownEditor?(id: string): void;
}

export function ProjectViews({ view, ...props }: ViewProps & { view: Exclude<MapView, 'canvas'> }) {
  switch (view) {
    case 'table': return <TableView {...props} />;
    case 'board': return <BoardView {...props} />;
    case 'docs': return <DocsView {...props} />;
    case 'reader': return <ReaderView {...props} />;
  }
}
