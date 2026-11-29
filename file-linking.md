# Flow Quick Access – VS Code Editor Integration

## 1. Overview

Build a feature called **Flow Quick Access** that allows developers to quickly access Flow documentation directly from the VS Code editor.

When a developer opens a source file that is already documented in Flow, a small Flow icon should appear in the VS Code editor toolbar.

When the developer clicks this icon:

1. The corresponding documentation node should open in the Flow extension.
2. Flow should automatically generate a detailed prompt containing the documentation and relevant context.
3. The generated prompt should automatically be copied to the clipboard.
4. The developer can paste this prompt into Claude Code to get a complete explanation of the feature documented in Flow.

The objective is to make Flow documentation accessible directly from the code without requiring developers to manually search for documentation or construct prompts.

---

## 2. User Experience

### Scenario

Suppose a developer is working on a project with the following documented feature:

**Feature:** User Authentication

**Related source files:**
- `src/auth/login.ts`
- `src/auth/session.ts`
- `src/api/auth.ts`
- `src/middleware/authMiddleware.ts`

The developer opens:

`src/auth/login.ts`

Flow recognizes that this file is associated with the User Authentication documentation node.

A Flow icon appears in the editor toolbar.

<details>
<summary>Expected interaction</summary>

1. Developer opens `src/auth/login.ts`.
2. Flow checks whether the file is referenced by any documentation node.
3. Flow finds the User Authentication node.
4. The Flow icon becomes visible in the editor toolbar.
5. Developer clicks the icon.
6. Flow opens the User Authentication documentation node.
7. Flow generates a Claude Code prompt using the node's documentation and source-file context.
8. Flow copies the prompt to the clipboard.
9. Developer pastes the prompt into Claude Code.
10. Claude Code investigates the actual implementation and explains the feature.

</details>

### Important behaviour

- The Flow panel does not need to be open for file detection.
- The icon should only appear when the currently active file has associated Flow documentation.
- If a file is not documented, the icon should remain hidden.
- If multiple documentation nodes reference the same file, Flow should allow the developer to select the relevant node.
- Switching between editor tabs should update the icon's visibility automatically.
- Clicking the icon should both open the documentation and copy the generated prompt.

---

## 3. File-to-Documentation Mapping

Flow already has provenance metadata on documentation nodes.

Use the existing `provenance.sourceFiles` property to identify which files are associated with each documentation node.

Example:

```ts
{
  id: "node_123",
  title: "User Authentication",
  markdown: "# User Authentication\n...",
  provenance: {
    tool: "claude-code",
    sourceFiles: [
      "src/auth/login.ts",
      "src/auth/session.ts",
      "src/api/auth.ts"
    ]
  }
}
```

### Build a reverse index

Create a file-to-node mapping when Flow loads the project.

```ts
Map<string, string[]> = {
  "src/auth/login.ts": ["node_123"],
  "src/auth/session.ts": ["node_123"],
  "src/api/auth.ts": ["node_123"]
};
```

Suggested interface:

```ts
interface DocumentedFileIndex {
  getNodesForFile(filePath: string): string[];
  rebuild(): Promise<void>;
  updateNode(node: FlowNode): void;
  removeNode(nodeId: string): void;
}
```

This index should be cached in the VS Code extension host.

Do not scan all documentation nodes every time the user switches editor tabs.

### Path handling

- Use workspace-relative paths.
- Normalize path separators across Windows, Linux, and macOS.
- Handle case sensitivity appropriately for the operating system.
- Support files inside nested directories.
- Ignore files outside the active workspace.
- Handle deleted or renamed files safely.

---

## 4. VS Code Editor Toolbar Integration

Add a Flow command to the VS Code editor title toolbar.

Suggested command:

```ts
flow.openDocumentation
```

Suggested package.json contribution:

```json
{
  "contributes": {
    "commands": [
      {
        "command": "flow.openDocumentation",
        "title": "Open Flow Documentation",
        "icon": "$(info)"
      }
    ],
    "menus": {
      "editor/title": [
        {
          "command": "flow.openDocumentation",
          "when": "flow.hasDocumentation",
          "group": "navigation"
        }
      ]
    }
  }
}
```

Use a Flow-specific icon if the project already has an appropriate icon asset.

### Visibility management

Use a VS Code context key:

```ts
flow.hasDocumentation
```

Whenever the active editor changes:

1. Get the active file path.
2. Check the file-to-node index.
3. Set `flow.hasDocumentation` to true if documentation exists.
4. Otherwise set it to false.

Example:

```ts
vscode.window.onDidChangeActiveTextEditor(editor => {
  if (!editor) return;

  const filePath = vscode.workspace.asRelativePath(
    editor.document.uri
  );

  const nodes = fileIndex.getNodesForFile(filePath);

  vscode.commands.executeCommand(
    "setContext",
    "flow.hasDocumentation",
    nodes.length > 0
  );
});
```

Also initialize the context when the extension activates and when the active workspace changes.

---

## 5. Clicking the Flow Icon

Register the `flow.openDocumentation` command.

Expected behaviour:

1. Identify the currently active file.
2. Retrieve its associated documentation nodes.
3. If one node exists, open it directly.
4. If multiple nodes exist, show a VS Code Quick Pick with their titles.
5. Open the selected node in the Flow webview.
6. Generate the Claude Code prompt.
7. Copy the prompt using the VS Code clipboard API.
8. Display a notification confirming that the documentation opened and the prompt was copied.

Example notification:

`Flow documentation opened. Claude Code prompt copied to clipboard.`

### Webview behaviour

The Flow panel may be closed when the developer clicks the toolbar icon.

The extension must be able to:

- Create or reveal the Flow webview.
- Send the selected documentation node ID to the webview.
- Open the selected node once the webview is ready.

Do not assume that the webview is already initialized.

Use the existing webview message protocol wherever possible rather than introducing a second communication mechanism.

---

## 6. Claude Code Prompt Generation

This is one of the most important parts of the feature.

Flow should not simply copy a documentation node ID or a short message.

It should generate a self-contained, context-rich prompt using:

- Documentation node title.
- Complete documentation Markdown.
- Related source-file paths.
- Current active file.
- Relevant implementation context, if available.

### Example generated prompt

```text
I am working on a codebase that has architecture and
feature documentation maintained in Flow.

I want you to explain the following feature in detail.

FEATURE:
User Authentication

FLOW DOCUMENTATION:
[Insert the complete Markdown documentation from Flow here]

RELATED SOURCE FILES:
- src/auth/login.ts
- src/auth/session.ts
- src/api/auth.ts
- src/middleware/authMiddleware.ts

CURRENTLY OPEN FILE:
src/auth/login.ts

YOUR TASK:

Use the Flow documentation as the starting point.

Inspect the actual source code in the repository and
trace the complete implementation of this feature.

Explain:

1. What this feature does and why it exists.
2. The complete execution flow, step by step.
3. How the related files interact with each other.
4. Important functions, classes, hooks, and components.
5. API calls and backend interactions.
6. Data flow and state management.
7. Database interactions, if applicable.
8. Authentication, authorization, and security logic.
9. Error handling and edge cases.
10. Dependencies on other modules or features.

IMPORTANT REQUIREMENTS:

- Do not rely only on the documentation.
- Verify the documentation against the actual implementation.
- Follow function calls and imports to understand the
  complete execution flow.
- Reference actual file paths and function names.
- Clearly distinguish documented behaviour from
  implementation behaviour.
- Highlight missing, outdated, or contradictory documentation.
- Do not modify any source files.
- Do not make code changes.

Finally, provide a clear explanation that a developer
who is new to this feature can understand.
```

The generated prompt should contain the actual documentation Markdown rather than the placeholder text shown above.

### Prompt generation interface

Suggested function:

```ts
interface FlowPromptContext {
  node: FlowNode;
  activeFile: string;
  relatedFiles: string[];
}

function generateClaudePrompt(
  context: FlowPromptContext
): string;
```

Keep prompt generation separate from the VS Code command implementation so it can be tested independently.

---

## 7. Extension Lifecycle and Background Behaviour

A critical requirement is that this feature must work when the Flow webview/panel is closed.

There is an important distinction:

- **Flow panel closed:** The VS Code extension remains active. Quick Access must continue working.
- **Flow extension disabled or uninstalled:** Quick Access cannot work because VS Code is not running the extension code.

The extension host should own the file-to-node index and documentation lookup.

Do not depend on the webview being open to detect documented files.

### Activation

When the extension activates:

1. Resolve the current workspace.
2. Load the existing Flow project from its current storage mechanism.
3. Build the file-to-node index.
4. Register editor event listeners.
5. Register the Quick Access command.
6. Initialize the context key for the active editor.

When the documentation changes:

- Update the affected index entries.
- Remove obsolete mappings.
- Keep the index synchronized with the current project.

Avoid repeatedly reading and parsing the complete project on every editor change.

---

## 8. Suggested Architecture

Keep the implementation modular.

### DocumentedFileIndex

Responsibilities:

- Build the reverse file-to-node index.
- Resolve documentation nodes for a file.
- Update mappings when documentation changes.
- Handle deleted or renamed source files.

### FlowEditorAction

Responsibilities:

- Listen for active editor changes.
- Determine whether the active file is documented.
- Update the VS Code context key.
- Control toolbar action visibility.

### OpenFlowNodeCommand

Responsibilities:

- Resolve the active file.
- Retrieve matching documentation nodes.
- Handle multiple matches using Quick Pick.
- Open the selected documentation node.

### FlowPromptGenerator

Responsibilities:

- Generate the complete Claude Code prompt.
- Include the documentation Markdown.
- Include source-file context.
- Include implementation-analysis instructions.

### FlowWebviewBridge

Responsibilities:

- Reveal or initialize the Flow webview.
- Send the selected node ID.
- Handle webview readiness.
- Reuse existing message communication patterns.

---

## 9. Performance Requirements

The feature should not affect the normal VS Code editing experience.

Requirements:

- No full documentation scan on every tab switch.
- Use an in-memory reverse index.
- Avoid expensive filesystem operations during editor changes.
- Build or refresh the index only when necessary.
- Do not block editor interactions while loading Flow data.
- Handle large projects efficiently.

---

## 10. Security and Reliability

- Only include source files belonging to the active workspace.
- Validate paths before reading any source files.
- Do not include environment variables, credentials, or secrets in generated prompts.
- Handle missing documentation nodes gracefully.
- Handle deleted source files gracefully.
- Handle unavailable or closed webviews.
- Avoid copying incomplete prompts.
- If clipboard copying fails, show an appropriate error notification.

The initial version should use the documentation already stored in Flow and its source-file references. Reading complete source-file contents into the clipboard is not required.

---

## 11. Future Improvements

These are not required for the first implementation.

### Symbol-level documentation

Instead of mapping only files to nodes, Flow could eventually map specific functions, classes, or components.

Example:

```ts
interface SourceReference {
  path: string;
  sha256?: string;
  symbolName?: string;
  startLine?: number;
  endLine?: number;
}
```

This would allow Flow to show documentation relevant to the function under the developer's cursor.

### Multiple documentation matches

When one file belongs to several features, Flow could rank matches based on the current symbol or surrounding code.

### Documentation freshness

Use source-file snapshots to identify whether the documentation is potentially outdated before generating the Claude Code prompt.

---

## 12. Acceptance Criteria

The feature is considered complete when all the following work:

- [ ] Flow detects whether an opened file is documented.
- [ ] Flow icon appears in the editor toolbar only for documented files.
- [ ] Switching between files updates icon visibility.
- [ ] Clicking the icon opens the correct Flow documentation node.
- [ ] Multiple matching nodes are handled correctly.
- [ ] The feature works while the Flow webview is closed.
- [ ] The Claude Code prompt is generated automatically.
- [ ] The complete documentation Markdown is included in the prompt.
- [ ] Related source-file paths are included.
- [ ] The prompt is automatically copied to the clipboard.
- [ ] A confirmation notification is displayed.
- [ ] The feature does not scan all nodes on every editor change.
- [ ] Existing Flow functionality and CLI/MCP behaviour remain unaffected.

---

## 13. Implementation Instructions

Before implementing:

1. Inspect the existing Flow repository architecture.
2. Understand the extension activation lifecycle.
3. Inspect the current Flow project storage mechanism.
4. Inspect the existing webview message protocol.
5. Understand how documentation nodes and provenance are stored.
6. Reuse existing utilities and services wherever possible.

Do not create duplicate storage systems or unnecessary abstractions.

Do not break existing CLI, MCP, or webview functionality.

Implement this as an extension-host feature, with the webview used only to display the selected documentation node.

The first version should focus on file-level mapping using the existing `provenance.sourceFiles` metadata.

**Final goal:** A developer opens a documented source file, clicks one Flow icon, gets the corresponding documentation opened in Flow, and receives a ready-to-paste Claude Code prompt that explains the entire feature using both Flow documentation and the actual source code.