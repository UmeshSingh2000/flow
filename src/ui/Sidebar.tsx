import { useEffect, useMemo, useRef, useState } from 'react';
import { filterAiModels, findAiModel, type AiModelOption } from '../core/aiModels';
import { AiUsageError, aiUsageMeters, type AiUsageSnapshot } from '../core/aiUsage';
import { useAiStore } from '../state/aiStore';
import { useGuideStore } from '../state/guideStore';
import { useShareStore } from '../state/shareStore';
import { useActiveProject, useFlowStore } from '../state/store';
import { ProjectTree } from './ProjectTree';
import { StorageStatus } from './StorageStatus';
import {
  IconChevronDown,
  IconDownload,
  IconFolder,
  IconHelp,
  IconLink,
  IconMore,
  IconPanelLeft,
  IconPencil,
  IconPlus,
  IconSearch,
  IconSettings,
  IconTrash,
  IconUpload,
  IconX,
} from './icons';
import { isVsCodeWebview, loadTokenHarborUsage, openDataFolder } from './vscodeBridge';

function formatStorageSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

function formatResetDate(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatProjectDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function Sidebar() {
  const projects = useFlowStore((state) => state.projects);
  const active = useActiveProject();
  const storageWarning = useFlowStore((state) => state.storageWarning);
  const selectProject = useFlowStore((state) => state.selectProject);
  const addNode = useFlowStore((state) => state.addNode);
  const openDialog = useFlowStore((state) => state.openDialog);
  const exportBackup = useFlowStore((state) => state.exportBackup);
  const importBackup = useFlowStore((state) => state.importBackup);
  const notify = useFlowStore((state) => state.notify);
  const search = useFlowStore((state) => state.search);
  const setSearch = useFlowStore((state) => state.setSearch);
  const toggleSidebar = useFlowStore((state) => state.toggleSidebar);
  const theme = useFlowStore((state) => state.theme);
  const setTheme = useFlowStore((state) => state.setTheme);
  const cliUpdateVersion = useFlowStore((state) => state.cliUpdateVersion);
  const dismissCliUpdate = useFlowStore((state) => state.dismissCliUpdate);
  const openShareDialog = useShareStore((state) => state.openDialog);

  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [projectListOpen, setProjectListOpen] = useState(false);
  const [projectCursor, setProjectCursor] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const aiSettings = useAiStore((state) => state.settings);
  const aiSaveError = useAiStore((state) => state.saveError);
  const saveAiSettings = useAiStore((state) => state.save);
  const clearAiKey = useAiStore((state) => state.clearKey);
  const openChangelogSheet = useFlowStore((state) => state.openChangelogSheet);
  const [aiKeyDraft, setAiKeyDraft] = useState('');
  const [aiModelDraft, setAiModelDraft] = useState(aiSettings.model);
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [modelListOpen, setModelListOpen] = useState(false);
  const [modelFilter, setModelFilter] = useState('');
  const [activeModel, setActiveModel] = useState(0);
  const modelOptions = useMemo(() => filterAiModels(modelFilter), [modelFilter]);
  const selectedModelLabel = findAiModel(aiModelDraft)?.label ?? aiModelDraft;
  const tourCompleted = useGuideStore((state) => state.completed);
  const inVsCode = isVsCodeWebview();

  const chooseModel = (model: AiModelOption) => {
    setAiModelDraft(model.id);
    setModelFilter('');
    setModelListOpen(false);
    setActiveModel(0);
    // Persist immediately so the selection survives closing Settings or
    // reloading the app without submitting the form; the model is a
    // device-level preference (FR-AI-02) and must never reach project data.
    const result = saveAiSettings({ apiKey: aiSettings.apiKey, model: model.id });
    if (!result.ok) setAiMessage(result.error ?? 'Could not save the selected model.');
  };

  const openModelList = () => {
    setModelListOpen(true);
    setModelFilter('');
    setActiveModel(0);
  };

  const openProjectList = () => {
    const index = projects.findIndex((project) => project.id === active?.id);
    setProjectCursor(index >= 0 ? index : 0);
    setProjectListOpen(true);
  };

  const pickProject = (id: string) => {
    selectProject(id);
    setProjectListOpen(false);
  };

  // Serialized size of the records Flow keeps in IndexedDB. Computed lazily
  // while Settings is open so editing never pays for it.
  const projectDataSize = useMemo(
    () => (settingsOpen ? new TextEncoder().encode(JSON.stringify(projects)).length : null),
    [settingsOpen, projects],
  );
  // Whole-origin estimate (database overhead plus cached assets), when the
  // host exposes the Storage API.
  const [storageUsage, setStorageUsage] = useState<number | null>(null);

  // TokenHarbor usage is fetched only while Settings is open and a key is
  // saved, so the app never polls or contacts the network in the background.
  const [aiUsage, setAiUsage] = useState<AiUsageSnapshot | null>(null);
  const [aiUsageError, setAiUsageError] = useState<string | null>(null);
  const [aiUsageLoading, setAiUsageLoading] = useState(false);
  const [aiUsageRequest, setAiUsageRequest] = useState(0);
  const usageMeters = useMemo(() => (aiUsage ? aiUsageMeters(aiUsage) : []), [aiUsage]);
  const usageReset = aiUsage?.resetAt ? formatResetDate(aiUsage.resetAt) : null;

  useEffect(() => {
    if (!settingsOpen) setModelListOpen(false);
  }, [settingsOpen]);

  useEffect(() => {
    if (!settingsOpen) return;
    const storage = navigator.storage;
    if (!storage || typeof storage.estimate !== 'function') return;
    let cancelled = false;
    void storage.estimate().then(
      (estimate) => {
        if (!cancelled) {
          setStorageUsage(typeof estimate.usage === 'number' ? estimate.usage : null);
        }
      },
      () => {
        if (!cancelled) setStorageUsage(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [settingsOpen]);

  useEffect(() => {
    if (!settingsOpen) return;
    if (!aiSettings.apiKey) {
      setAiUsage(null);
      setAiUsageError(null);
      setAiUsageLoading(false);
      return;
    }
    const controller = new AbortController();
    setAiUsageLoading(true);
    setAiUsageError(null);
    void loadTokenHarborUsage(aiSettings.apiKey, controller.signal).then(
      (snapshot) => {
        if (controller.signal.aborted) return;
        setAiUsage(snapshot);
        setAiUsageLoading(false);
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setAiUsage(null);
        setAiUsageLoading(false);
        setAiUsageError(
          error instanceof AiUsageError
            ? error.message
            : 'Could not load TokenHarbor usage right now.',
        );
      },
    );
    return () => controller.abort();
  }, [settingsOpen, aiSettings.apiKey, aiUsageRequest]);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      await importBackup(text);
    } catch {
      notify('Could not read that file.', 'error');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark" aria-hidden>
          F
        </div>
        <div className="brand-text">
          <div className="brand-name">Flow</div>
          <div className="brand-tag">Offline-first project maps</div>
        </div>
        <button
          type="button"
          className="icon-btn brand-collapse"
          title="Collapse sidebar"
          aria-label="Collapse sidebar"
          aria-pressed="false"
          onClick={toggleSidebar}
        >
          <IconPanelLeft size={15} />
        </button>
      </div>

      <section className="project-block">
        <div className="eyebrow">CURRENT PROJECT</div>
        <div className="project-title-row">
          {active ? (
            <div className="project-picker">
              <button
                type="button"
                className="project-picker-btn"
                aria-haspopup="listbox"
                aria-expanded={projectListOpen}
                aria-controls="project-switcher-list"
                aria-activedescendant={
                  projectListOpen ? `project-option-${projectCursor}` : undefined
                }
                title={`${active.name} — switch project`}
                onClick={() =>
                  projectListOpen ? setProjectListOpen(false) : openProjectList()
                }
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault();
                    if (!projectListOpen) {
                      openProjectList();
                      return;
                    }
                    const delta = event.key === 'ArrowDown' ? 1 : -1;
                    setProjectCursor((index) =>
                      Math.min(Math.max(0, projects.length - 1), Math.max(0, index + delta)),
                    );
                  } else if (event.key === 'Enter' && projectListOpen) {
                    event.preventDefault();
                    const target = projects[projectCursor];
                    if (target) pickProject(target.id);
                  } else if (event.key === 'Escape' && projectListOpen) {
                    // Close only the picker; stop the global Escape handler
                    // from also clearing the canvas selection.
                    event.preventDefault();
                    event.stopPropagation();
                    setProjectListOpen(false);
                  } else if (event.key === 'Tab' && projectListOpen) {
                    setProjectListOpen(false);
                  }
                }}
              >
                <span className="project-picker-name">{active.name}</span>
                <IconChevronDown size={12} className="project-picker-chevron" />
              </button>
              {projectListOpen && (
                <>
                  <div className="menu-scrim" onClick={() => setProjectListOpen(false)} />
                  <div
                    className="project-menu"
                    id="project-switcher-list"
                    role="listbox"
                    aria-label="Switch project"
                  >
                    {projects.map((project, index) => (
                      <button
                        type="button"
                        key={project.id}
                        id={`project-option-${index}`}
                        role="option"
                        aria-selected={project.id === active.id}
                        className={[
                          'project-option',
                          project.id === active.id ? 'is-active' : '',
                          index === projectCursor ? 'is-cursor' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        onMouseDown={(event) => event.preventDefault()}
                        onMouseEnter={() => setProjectCursor(index)}
                        onClick={() => pickProject(project.id)}
                        title={project.description || project.name}
                      >
                        <span className="project-option-name">{project.name}</span>
                        <span className="project-option-meta">
                          {project.nodes.length}{' '}
                          {project.nodes.length === 1 ? 'node' : 'nodes'} · updated{' '}
                          {formatProjectDate(project.updatedAt)}
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : (
            <span className="project-none">No project open</span>
          )}
          <button
            type="button"
            className="icon-btn"
            data-guide="new-project"
            title="New project"
            aria-label="New project"
            onClick={() => openDialog({ kind: 'new-project' })}
          >
            <IconPlus size={15} />
          </button>
          {active && (
            <button
              type="button"
              className="icon-btn delete-project-btn"
              title="Delete project"
              aria-label={`Delete project ${active.name}`}
              onClick={() => openDialog({ kind: 'delete-project', id: active.id })}
            >
              <IconTrash size={15} />
            </button>
          )}
          <div className="menu-anchor">
            <button
              type="button"
              className="icon-btn"
              data-guide="project-menu"
              aria-label="Project actions"
              aria-expanded={menuOpen}
              disabled={!active}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <IconMore size={15} />
            </button>
            {menuOpen && active && (
              <>
                <div className="menu-scrim" onClick={() => setMenuOpen(false)} />
                <div className="menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      openDialog({ kind: 'edit-project', id: active.id });
                      setMenuOpen(false);
                    }}
                  >
                    <IconPencil size={13} /> Rename project
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      exportBackup('project');
                      setMenuOpen(false);
                    }}
                  >
                    <IconDownload size={13} /> Export project backup
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      exportBackup('workspace');
                      setMenuOpen(false);
                    }}
                  >
                    <IconDownload size={13} /> Export all projects
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      openShareDialog();
                      setMenuOpen(false);
                    }}
                  >
                    <IconLink size={13} /> Share read-only…
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      fileInputRef.current?.click();
                      setMenuOpen(false);
                    }}
                  >
                    <IconUpload size={13} /> Import backup…
                  </button>
                  <hr />
                  <button
                    type="button"
                    role="menuitem"
                    className="danger"
                    onClick={() => {
                      openDialog({ kind: 'delete-project', id: active.id });
                      setMenuOpen(false);
                    }}
                  >
                    <IconTrash size={13} /> Delete project
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
        <p className="project-description">
          {active?.description || 'Create a project to start mapping.'}
        </p>
        <button
          type="button"
          className="btn btn-primary btn-block"
          data-guide="add-node"
          onClick={() => addNode()}
          disabled={!active}
        >
          <IconPlus size={14} /> Add node
        </button>
      </section>

      <div className="sidebar-scroll">
        <section className="structure-block">
          <div className="section-head">
            <span className="eyebrow">STRUCTURE</span>
            <span className="section-count">{active ? active.nodes.length : 0}</span>
          </div>
          <div className="search-box">
            <IconSearch size={13} className="search-icon" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search title, description, or ID…"
              aria-label="Search nodes by title, description, or node ID"
            />
            {search && (
              <button
                type="button"
                className="search-clear"
                aria-label="Clear search"
                onClick={() => setSearch('')}
              >
                <IconX size={11} />
              </button>
            )}
          </div>
          <ProjectTree />
        </section>
      </div>

      <footer className="sidebar-footer">
        {storageWarning && <p className="storage-warning">{storageWarning}</p>}
        {cliUpdateVersion && (
          <div className="update-note" role="status">
            <p>
              Flow terminal tools updated to {cliUpdateVersion}. Restart Claude Code
              to load the updated MCP tools.
            </p>
            <button
              type="button"
              className="icon-btn"
              aria-label="Dismiss update note"
              onClick={dismissCliUpdate}
            >
              <IconX size={11} />
            </button>
          </div>
        )}
        <StorageStatus />
        <div className="menu-anchor settings-anchor">
          <button
            type="button"
            className="link-btn"
            data-guide="settings"
            aria-haspopup="menu"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen((open) => !open)}
          >
            <IconSettings size={12} /> Settings
          </button>
          {settingsOpen && (
            <>
              <div className="menu-scrim" onClick={() => setSettingsOpen(false)} />
              <div className="menu settings-menu" role="menu">
                <div className="menu-section">
                  <span className="eyebrow">THEME</span>
                  <div className="theme-switch" aria-label="Theme">
                    <button
                      type="button"
                      className={theme === 'light' ? 'is-active' : ''}
                      role="menuitemradio"
                      aria-checked={theme === 'light'}
                      onClick={() => setTheme('light')}
                    >
                      Light
                    </button>
                    <button
                      type="button"
                      className={theme === 'dark' ? 'is-active' : ''}
                      role="menuitemradio"
                      aria-checked={theme === 'dark'}
                      onClick={() => setTheme('dark')}
                    >
                      Dark
                    </button>
                  </div>
                </div>
                <hr />
                <div className="menu-section">
                  <span className="eyebrow">GUIDED TOUR</span>
                  <p className="menu-hint">
                    {tourCompleted ? 'Completed' : 'Not taken yet'} — 10 steps through
                    every feature.
                  </p>
                  <button
                    type="button"
                    role="menuitem"
                    data-guide="tour"
                    onClick={() => {
                      useGuideStore.getState().start();
                      setSettingsOpen(false);
                    }}
                  >
                    <IconHelp size={13} />
                    {tourCompleted ? 'Replay the tour' : 'Start the tour'}
                  </button>
                </div>
                <hr />
                <div className="menu-section">
                  <span className="eyebrow">AI (TOKENHARBOR)</span>
                  <p className="menu-hint">
                    Optional. Used only when you ask for a summary or chat. The key
                    stays on this device; project content is sent to TokenHarbor
                    only for those requests.
                  </p>
                  <form
                    className="ai-settings-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const result = saveAiSettings({
                        apiKey: aiKeyDraft || aiSettings.apiKey,
                        model: aiModelDraft,
                      });
                      if (result.ok) {
                        setAiKeyDraft('');
                        setAiMessage('AI settings saved on this device.');
                      } else {
                        setAiMessage(result.error ?? 'Could not save the AI settings.');
                      }
                    }}
                  >
                    <label>
                      <span className="menu-hint">
                        API key {aiSettings.apiKey ? '(saved — enter to replace)' : ''}
                      </span>
                      <input
                        type="password"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder={aiSettings.apiKey ? '••••••••' : 'thk_live_…'}
                        value={aiKeyDraft}
                        onChange={(event) => setAiKeyDraft(event.target.value)}
                      />
                    </label>
                    <div className="ai-field">
                      <div className="ai-field-head">
                        <span className="menu-hint">Model</span>
                      </div>
                      <div className="ai-model-combobox">
                        <input
                          type="text"
                          role="combobox"
                          aria-expanded={modelListOpen}
                          aria-controls="ai-model-list"
                          aria-autocomplete="list"
                          aria-activedescendant={
                            modelListOpen && modelOptions[activeModel]
                              ? `ai-model-option-${activeModel}`
                              : undefined
                          }
                          autoComplete="off"
                          spellCheck={false}
                          placeholder="Choose a model"
                          value={modelFilter !== '' ? modelFilter : selectedModelLabel}
                          onFocus={openModelList}
                          onChange={(event) => {
                            setModelFilter(event.target.value);
                            setActiveModel(0);
                            setModelListOpen(true);
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'ArrowDown') {
                              event.preventDefault();
                              if (!modelListOpen) {
                                openModelList();
                              } else {
                                setActiveModel((index) =>
                                  Math.min(index + 1, Math.max(0, modelOptions.length - 1)),
                                );
                              }
                            } else if (event.key === 'ArrowUp') {
                              event.preventDefault();
                              if (!modelListOpen) openModelList();
                              else setActiveModel((index) => Math.max(0, index - 1));
                            } else if (event.key === 'Enter' && modelListOpen && modelOptions.length > 0) {
                              event.preventDefault();
                              chooseModel(modelOptions[activeModel] ?? modelOptions[0]);
                            } else if (event.key === 'Escape') {
                              setModelListOpen(false);
                              setModelFilter('');
                            }
                          }}
                          onBlur={() => {
                            setModelListOpen(false);
                            setModelFilter('');
                          }}
                        />
                        {modelListOpen && (
                          <div className="ai-model-list" id="ai-model-list" role="listbox">
                            {modelOptions.length === 0 && (
                              <p className="menu-hint">No matching models.</p>
                            )}
                            {modelOptions.map((model, index) => (
                              <button
                                type="button"
                                key={model.id}
                                id={`ai-model-option-${index}`}
                                role="option"
                                title={model.id}
                                aria-selected={index === activeModel}
                                className={index === activeModel ? 'is-active' : ''}
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => chooseModel(model)}
                              >
                                <span>{model.label}</span>
                                <span className="ai-model-access">
                                  {model.access === 'free' ? 'Free' : 'Agent Pass'}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <span className="menu-hint">
                        Only models available to your token are listed.
                      </span>
                    </div>
                    <div className="ai-settings-actions">
                      <button type="submit" role="menuitem">
                        Save AI settings
                      </button>
                      {aiSettings.apiKey && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            clearAiKey();
                            setAiMessage('Saved API key removed.');
                          }}
                        >
                          Remove key
                        </button>
                      )}
                    </div>
                    {(aiMessage || aiSaveError) && (
                      <p className="menu-hint" role="status">
                        {aiSaveError ?? aiMessage}
                      </p>
                    )}
                  </form>
                  <div className="ai-usage">
                    <div className="ai-usage-head">
                      <span className="menu-hint">Usage</span>
                      {aiSettings.apiKey && (
                        <button
                          type="button"
                          className="ai-usage-refresh"
                          disabled={aiUsageLoading}
                          onClick={() => setAiUsageRequest((request) => request + 1)}
                        >
                          {aiUsageLoading ? 'Checking…' : 'Refresh'}
                        </button>
                      )}
                    </div>
                    {!aiSettings.apiKey ? (
                      <p className="menu-hint">Add an API key to see your TokenHarbor usage.</p>
                    ) : aiUsageError ? (
                      <p className="menu-hint ai-usage-error" role="status">
                        {aiUsageError}
                      </p>
                    ) : !aiUsage ? (
                      <p className="menu-hint">Checking usage…</p>
                    ) : (
                      <>
                        {usageMeters.map((meter) => (
                          <div className="ai-usage-row" key={meter.id}>
                            <div className="ai-usage-row-head">
                              <span>{meter.label}</span>
                              <strong>
                                {meter.exhausted
                                  ? 'Exhausted'
                                  : `${Math.round(meter.remainingPercent)}% remaining`}
                              </strong>
                            </div>
                            <div
                              className="ai-usage-track"
                              role="progressbar"
                              aria-label={`${meter.label} remaining`}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-valuenow={Math.round(meter.remainingPercent)}
                            >
                              <span
                                className={meter.exhausted ? 'ai-usage-fill is-empty' : 'ai-usage-fill'}
                                style={{ width: `${meter.remainingPercent}%` }}
                              />
                            </div>
                          </div>
                        ))}
                        {aiUsage.activated === false && (
                          <p className="menu-hint">Free tier is not activated yet.</p>
                        )}
                        {usageReset && <p className="menu-hint">Resets {usageReset}.</p>}
                      </>
                    )}
                  </div>
                </div>
                <hr />
                <div className="menu-section">
                  <span className="eyebrow">DATA</span>
                  {(storageUsage ?? projectDataSize) !== null && (
                    <p
                      className="storage-figure"
                      title="Estimated total storage Flow uses on this device."
                    >
                      <span>Storage used</span>
                      <strong className="storage-figure-value">
                        {formatStorageSize(storageUsage ?? projectDataSize ?? 0)}
                      </strong>
                    </p>
                  )}
                  {inVsCode ? (
                    <>
                      <p className="menu-hint">
                        Opens Flow&apos;s application-data folder: workspace links,
                        queued commands, and pre-apply backups.
                      </p>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          openDataFolder();
                          setSettingsOpen(false);
                        }}
                      >
                        <IconFolder size={13} /> Open data folder
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          openChangelogSheet();
                          setSettingsOpen(false);
                        }}
                      >
                        <IconHelp size={13} /> What&apos;s new
                      </button>
                    </>
                  ) : (
                    <p className="menu-hint">
                      Projects are stored in this browser&apos;s local database.
                      Use Export to save a portable copy.
                    </p>
                  )}
                </div>
                <hr />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    fileInputRef.current?.click();
                    setSettingsOpen(false);
                  }}
                >
                  <IconUpload size={13} /> Import backup…
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!active}
                  onClick={() => {
                    exportBackup('workspace');
                    setSettingsOpen(false);
                  }}
                >
                  <IconDownload size={13} /> Export all projects
                </button>
              </div>
            </>
          )}
        </div>
      </footer>

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(event) => void handleFile(event.target.files?.[0])}
      />
    </aside>
  );
}
