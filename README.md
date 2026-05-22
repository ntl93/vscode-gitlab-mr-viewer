# GitLab MR View

Developer guide for the `GitLab MR View` VS Code extension.

For end-user installation and usage instructions, see `USER_MANUAL.md`.

**What This Project Is**

`GitLab MR View` is a focused VS Code extension for working with GitLab merge requests inside the editor.

It intentionally supports a smaller surface area than the official GitLab Workflow extension:

- one configured local repository
- one configured GitLab project
- one Personal Access Token stored in VS Code Secret Storage
- fixed merge request query groups
- merge request overview panel
- changed-file diffs through a custom review URI scheme
- inline text-diff discussions with create, reply, edit, delete, and resolve/unresolve

It does not try to be a general GitLab client. Issues, pipelines, account switching, OAuth, checkout flows, and image diff review are out of scope.

**GitLab Compatibility**

This extension is verified against a self-hosted GitLab Enterprise Edition `13.9.5-ee` instance.

When changing merge request discussion or note behavior, keep compatibility with older/self-hosted GitLab GraphQL schemas in mind. Newer fields may need an explicit fallback path instead of being sent unconditionally.

**Reference Source**

The `reference-src/` directory contains the official GitLab extension source used as a behavior reference during implementation.

Important:

- code under `src/` is the actual extension implementation
- `reference-src/` is not imported by the extension at runtime
- `reference-src/` is excluded from packaging by `.vscodeignore`

**Tech Stack**

- TypeScript
- VS Code extension host APIs
- Node.js runtime APIs
- `markdown-it` for server-side markdown rendering for the overview webview
- Jest with `ts-jest` for tests

**Repository Layout**

```text
.
|- .vscode/
|  |- launch.json
|  `- tasks.json
|- media/
|  |- gitlab.svg
|  `- overview.css
|- src/
|  |- auth/
|  |- comments/
|  |- config/
|  |- context/
|  |- git/
|  |- gitlab/
|  |- review/
|  |- sidebar/
|  |- webview/
|  `- extension.ts
|- test/
|  |- integration/
|  `- support/
|- reference-src/
|- package.json
|- tsconfig.json
`- USER_MANUAL.md
```

**Architecture**

The extension is deliberately split into a few narrow layers so UI code does not need to know GitLab API details and API code does not need to know VS Code tree or comment mechanics.

**System Diagram**

```mermaid
flowchart LR
  User[Reviewer in VS Code] --> VSCode[VS Code UI]

  subgraph Extension[GitLab MR View Extension]
    Entry[src/extension.ts]
    Tree[Sidebar tree<br/>mrTreeProvider + treeItems]
    Overview[Overview webview<br/>mrOverviewPanel]
    Review[ReviewContentProvider]
    Comments[Comment subsystem<br/>discussionCommands + threads + models]
    Auth[Settings + Secret storage + Workspace context]
    Service[MergeRequestService]
    Client[GitLabClient]
    LocalGit[localGit.ts]

    VSCode --> Entry
    Entry --> Tree
    Entry --> Overview
    Entry --> Review
    Entry --> Comments
    Entry --> Auth
    Tree --> Service
    Overview --> Service
    Review --> Service
    Comments --> Service
    Review --> LocalGit
    Service --> Client
    Service --> Auth
  end

  Client --> Rest[GitLab REST API]
  Client --> GraphQL[GitLab GraphQL API]
  LocalGit --> Repo[Local Git repository]
  Auth --> Settings[VS Code settings]
  Auth --> Secrets[VS Code SecretStorage]
```

**Sequence Diagram**

This sequence shows the main reviewer flow: expand an MR, open a diff, then create a new inline comment.

```mermaid
sequenceDiagram
    participant U as User
    participant T as MergeRequestItem / Tree
    participant S as MergeRequestService
    participant C as GitLabClient
    participant G as GitLab APIs
    participant R as ReviewContentProvider
    participant L as Local Git
    participant D as discussionCommands
    participant CT as GitLabCommentThread

    U->>T: Expand merge request in sidebar
    T->>S: getLatestDiffVersion(mr)
    S->>C: listMergeRequestVersions()
    C->>G: REST GET MR versions
    G-->>C: version list
    S->>C: getMergeRequestVersion()
    C->>G: REST GET version detail
    G-->>C: diffs
    T->>S: getDiscussions(mr)
    S->>C: getDiscussions(projectPath, iid)
    C->>G: GraphQL discussions query
    G-->>C: text diff discussions
    T->>T: Create comment controller and VS Code threads

    U->>R: Open changed-file diff
    R->>L: git show commit:path
    alt Local git content exists
        L-->>R: file content
    else Local git content missing
        R->>S: getReviewFileContent()
        S->>C: getRepositoryFileRaw()
        C->>G: REST raw file request
        G-->>C: file content
        C-->>S: file content
        S-->>R: file content
    end

    U->>D: Create inline comment
    D->>S: getCachedMrVersion()
    D->>S: createDiffNote(mrId, body, position)
    S->>C: createDiffNote()
    C->>G: GraphQL CreateDiffNote mutation
    G-->>C: created discussion
    C-->>S: discussion
    S-->>D: discussion
    D->>CT: Wrap empty thread as synced discussion thread
```

**1. Composition Root**

File: `src/extension.ts`

Responsibilities:

- creates the long-lived services once on activation
- wires command registration
- registers the tree data provider
- registers the custom review URI content provider
- initializes discussion command dependencies

Main instantiated objects:

- `ConnectionStore`
- `GitLabClient`
- `WorkspaceContext`
- `MergeRequestService`
- `MrTreeProvider`
- `MrOverviewPanel`
- `ReviewContentProvider`
- `CommentControllerProvider`

This file is the extension composition root. If you add a new subsystem, it should usually be composed here instead of creating global singletons elsewhere.

**2. Configuration And Authentication**

Files:

- `src/config/settings.ts`
- `src/auth/connectionStore.ts`
- `src/context/workspaceContext.ts`

Responsibilities:

- read and validate extension settings
- normalize `instanceUrl`
- persist the PAT in `context.secrets`
- resolve the single active repository root
- resolve and cache the target GitLab project and current username

Current configuration keys:

- `gitlabMrView.instanceUrl`
- `gitlabMrView.projectPath`
- `gitlabMrView.repositoryRoot`

Current secret key:

- `gitlabMrView.personalAccessToken`

Design notes:

- the PAT is never written into normal settings
- `repositoryRoot` is optional only when exactly one workspace folder is open
- multiple workspace folders require explicit `repositoryRoot`

**3. GitLab API Layer**

Files:

- `src/gitlab/types.ts`
- `src/gitlab/gitlabClient.ts`
- `src/gitlab/mergeRequestService.ts`

`GitLabClient` is the thin transport and API-shape layer.

Responsibilities:

- build REST and GraphQL requests
- attach auth headers
- normalize GitLab responses into local types
- expose only the API calls needed by this extension

Transport rules:

- REST uses `PRIVATE-TOKEN`
- GraphQL uses `Authorization: Bearer <token>`

`MergeRequestService` is the UI-facing service layer.

Responsibilities:

- expand query placeholders like `<current_user>`
- fetch overview payloads
- cache MR versions and MR summaries
- expose file content lookups for review URIs
- enforce optimistic-lock-style note editing checks
- provide the simplified API surface used by tree items, comments, and webviews

The service layer exists so tree items and comment commands do not need to know GitLab endpoint details.

**4. Sidebar Tree Model**

Files:

- `src/sidebar/queryDefinitions.ts`
- `src/sidebar/treeItems.ts`
- `src/sidebar/mrTreeProvider.ts`

Top-level model:

- `MrTreeProvider` returns either:
  - setup/help items when configuration is incomplete
  - the fixed MR query groups when configuration is valid

Tree item types:

- `SetupActionItem`
- `MessageItem`
- `MrQueryGroupItem`
- `MergeRequestItem`
- `ChangedFolderItem`
- `ChangedFileItem`

Expansion flow for a merge request:

1. `MergeRequestItem.getChildren()` asks `MergeRequestService` for the latest diff version.
2. It loads discussions.
3. It borrows a VS Code comment controller for that MR.
4. It creates VS Code comment threads for existing discussions.
5. It returns `Overview` first, then the changed-file tree.

Current fixed query groups:

- `Assigned to me`
- `Review requested`
- `Created by me`
- `All open merge requests`

**5. Review URI And Diff Content Pipeline**

Files:

- `src/review/reviewUri.ts`
- `src/git/localGit.ts`
- `src/review/reviewContentProvider.ts`

This extension does not open GitLab files directly from the network first. It uses a custom URI scheme and a content provider.

Flow:

1. `ChangedFileItem` creates a base-side and head-side review URI.
2. `vscode.diff` is invoked with those URIs.
3. `ReviewContentProvider` decodes the URI.
4. It first tries `git show <commit>:<path>` through `readFileAtCommit()`.
5. If local Git cannot provide the content, it falls back to the GitLab raw file API through `MergeRequestService`.

This gives the extension the official-extension-style review experience without depending entirely on local Git state.

Empty review URIs are used for added and deleted files.

**6. Comment System**

Files:

- `src/comments/commentControllerProvider.ts`
- `src/comments/commentingRangeProvider.ts`
- `src/comments/diffLineCount.ts`
- `src/comments/positionParser.ts`
- `src/comments/gitlabComment.ts`
- `src/comments/gitlabCommentThread.ts`
- `src/comments/discussionCommands.ts`

Comment subsystem responsibilities:

- create one VS Code `CommentController` per MR
- restrict where users can create comments
- map GitLab discussion positions to VS Code ranges and URIs
- wrap GitLab notes as VS Code comments
- handle reply, edit, delete, resolve/unresolve, and failed draft retry flows

Key pieces:

- `CommentControllerProvider`
  - creates controller IDs like `gitlab-mr-view-<mrReference>`
  - immediately sets `commentingRangeProvider` after controller creation

- `CommentingRangeProvider`
  - old side: allows the full file range
  - new side: allows only added lines parsed from diff hunks

- `diffLineCount.ts`
  - parses unified diff hunks
  - computes added lines and old-to-new unchanged line mapping

- `GitLabCommentThread`
  - holds the service-backed thread behavior
  - mutates VS Code thread state after API actions

- `discussionCommands.ts`
  - command handlers registered in the extension manifest
  - decides whether a submitted comment becomes a new discussion or a reply

New discussion creation flow:

1. Decode the review URI from the selected thread.
2. Read the cached MR version from `MergeRequestService`.
3. Identify the diff file and whether the comment is on the old or new side.
4. Build `DiffPositionInput`.
5. Call `createDiffNote()`.
6. Replace the empty VS Code thread with a `GitLabCommentThread`.

Reply flow:

1. Read the first synced comment in the thread.
2. Use its backing `GitLabCommentThread`.
3. Call `reply()`.

Failed comment flow:

- if creating a new discussion fails, the thread is left in place with a `failed-comment` draft
- the user can retry or cancel it from the comment UI

**7. Overview Panel**

Files:

- `src/webview/mrOverviewPanel.ts`
- `src/webview/overviewHtml.ts`
- `media/overview.css`

The overview panel is intentionally simple:

- one webview panel per MR id
- data fetched in the extension host before render
- static HTML only
- no client-side framework
- styling based on VS Code theme variables

Rendered sections:

- title and state
- source and target branches
- author, assignees, reviewers
- labels
- description
- timeline of notes and label events

**8. Tests**

Files:

- unit tests colocated under `src/**/*.test.ts`
- narrow integration-style tests under `test/integration/`
- VS Code shim under `test/support/vscode.ts`

Current strategy:

- use Jest for fast, deterministic tests
- mock VS Code APIs instead of requiring a live extension host
- mock service behavior in UI/comment tests
- keep tests focused on behavior contracts and command flow

Note: current tests are mock-based. There is no committed live GitLab integration test harness yet.

**Runtime Flow Summary**

Common startup and usage flow:

1. VS Code activates the extension from the view or command activation events.
2. `activate()` creates the service graph.
3. The sidebar asks `MrTreeProvider` for top-level items.
4. If the connection is incomplete, setup items are shown.
5. If the connection is valid, fixed query groups are shown.
6. Expanding a query group fetches MRs.
7. Expanding an MR fetches the latest diff version and preloads discussions.
8. Opening a changed file launches a diff backed by review URIs.
9. Creating or editing comments goes through `discussionCommands` and `GitLabCommentThread`.

**Local Development**

**Prerequisites**

- Node.js 20+ recommended
- npm
- VS Code 1.85.0 or newer
- Git available on `PATH`
- a GitLab Personal Access Token

For full read and write comment support on private projects, an `api` scope token is the safest choice.

**Install Dependencies**

```bash
npm install
```

**Build**

```bash
npm run compile
```

Build output goes to `dist/`.

**Watch Mode**

```bash
npm run watch
```

**Run Tests**

```bash
npm test
```

**Checked-In VS Code Configurations**

This repository now includes concrete VS Code debug and task configuration under `.vscode/`.

Launch configurations:

- `Run Extension`
  - launches an Extension Development Host
  - starts the background TypeScript watcher first
  - loads the extension from the workspace root, using `dist/extension.js` from `package.json`

- `Jest Tests`
  - runs the full Jest suite in-band

- `Current Jest File`
  - runs the currently open test file with Jest

Tasks:

- `npm: watch`
  - runs `npm run watch`
  - background TypeScript compile/watch task used by the debug launcher

- `npm: compile`
  - runs one-shot compilation

- `npm: test`
  - runs the Jest suite

- `Terminate All Tasks`
  - stops the watch task when the debug session ends

**Run In VS Code During Development**

1. Open this repository in VS Code.
2. Run `npm install` once if dependencies are not installed yet.
3. Open `Run and Debug`.
4. Select `Run Extension`.
5. Press `F5`.
6. VS Code starts the `npm: watch` task from `.vscode/tasks.json` and waits for TypeScript compilation.
7. A new Extension Development Host window opens.
8. In that host window, open the repository you want to review with the extension.
9. Run `GitLab MR View: Configure Connection`.
10. Test the sidebar, overview panel, diff opening, and comment flows.
11. Stop debugging when finished. The `Terminate All Tasks` post-debug task stops the watcher.

Notes:

- the extension host loads the workspace root as the development extension path
- the compiled entrypoint remains `dist/extension.js`, as defined in `package.json`
- if the watcher gets out of sync, run the `npm: compile` task once and relaunch

**Debugging Tests In VS Code**

Recommended options:

1. Use `Jest Tests` to debug the whole suite.
2. Use `Current Jest File` when iterating on a single test file.
3. Use the `npm: test` task if you only want a task run without a debugger.

**Developer Configuration Notes**

The setup command prompts in this order:

1. instance URL
2. project path
3. optional repository root
4. PAT

If the user cancels during setup, nothing should be partially persisted.

**Packaging For Local Installation**

This project does not currently ship a dedicated package script. Use `vsce` directly.

Install `vsce` one of these ways:

```bash
npm install -g @vscode/vsce
```

or

```bash
npx @vscode/vsce --help
```

Create a VSIX:

```bash
npx @vscode/vsce package
```

That produces a file similar to:

```text
gitlab-mr-view-0.0.1.vsix
```

Install it locally:

```bash
code --install-extension gitlab-mr-view-0.0.1.vsix
```

Or use `Extensions: Install from VSIX...` from VS Code.

**Publishing**

Before publishing, update at least:

- `package.json` `version`
- `package.json` `publisher`
- `README.md` and `USER_MANUAL.md` if behavior changed

Recommended release checklist:

1. `npm install`
2. `npm run compile`
3. `npm test`
4. package with `npx @vscode/vsce package`
5. install the produced VSIX locally and smoke test it
6. publish

Example publish flow for the Visual Studio Marketplace:

```bash
vsce login <publisher>
npx @vscode/vsce publish
```

If you also publish to Open VSX, use the appropriate `ovsx` workflow separately.

**Commands Contributed By The Extension**

User-facing or semi-user-facing commands:

- `gitlabMrView.configureConnection`
- `gitlabMrView.refresh`
- `gitlabMrView.openOverview`
- `gitlabMrView.showUnsupportedImageDiff`

Comment commands are intentionally hidden from the command palette and are meant to be invoked from the VS Code comments UI:

- `gitlabMrView.createComment`
- `gitlabMrView.resolveThread`
- `gitlabMrView.unresolveThread`
- `gitlabMrView.deleteComment`
- `gitlabMrView.editComment`
- `gitlabMrView.cancelEditComment`
- `gitlabMrView.submitEditComment`
- `gitlabMrView.cancelFailedComment`
- `gitlabMrView.retryFailedComment`

**Extension Settings**

- `gitlabMrView.instanceUrl`
  - GitLab base URL, for example `https://gitlab.com`

- `gitlabMrView.projectPath`
  - GitLab namespace path, for example `group/project`

- `gitlabMrView.repositoryRoot`
  - optional absolute path to the local repository root

**Current Limitations**

- only one project/repository/token at a time
- image diffs are not supported
- only text-position discussions are supported
- no issue view, pipeline view, branch widgets, OAuth, or multi-account support
- no live integration tests against a real GitLab instance committed in the repo

**Troubleshooting For Developers**

- Sidebar only shows setup items:
  - check the three settings and PAT secret

- Error about multiple workspace folders:
  - set `gitlabMrView.repositoryRoot`

- Diff content cannot be loaded from local Git:
  - the extension falls back to the GitLab raw file API
  - ensure the commit and file exist in GitLab for that MR version

- Comments fail after a refresh or long idle period:
  - the comment creation flow depends on cached MR version data
  - refresh the sidebar and reopen the MR

- Publish package includes files you do not want:
  - review `.vscodeignore`
  - inspect the generated VSIX before publishing

**Related Docs**

- `USER_MANUAL.md`: end-user installation and usage guide
- `gitlab-mr-view-ext-impl-plan.md`: original implementation plan
