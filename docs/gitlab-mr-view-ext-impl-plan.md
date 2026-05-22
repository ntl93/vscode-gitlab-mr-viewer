## Plan: GitLab MR View Extension (with Comments)

**TL;DR**
Build a brand new standalone TypeScript VS Code extension from scratch that supports one configured local repository, one configured GitLab project, and one Personal Access Token stored in VS Code SecretStorage. The extension exposes four MR workflows: a sidebar MR list, an MR overview panel, changed-file diffs, and **inline review comments on diffs**. Keep the UX close to the official extension's MR GUI (the full source of the extension is on `reference-src` directory of the same workspace), but intentionally remove the official extension's larger platform surface: no issues, pipelines, current-branch widgets, OAuth, multi-repository selection, or account switching.

The comment system allows users to:
- View existing diff discussions as VS Code comment threads on the correct lines
- Create new diff comments on changed lines (new discussions)
- Reply to existing comment threads
- Edit their own comments
- Delete their own comments
- Resolve/unresolve discussion threads

The implementation should reuse the official extension's product shape, not its full architecture and not its source tree wholesale. In practice that means preserving the tree structure `query group -> merge request -> overview + changed files`, preserving diff behavior via a custom review URI content provider, preserving a dedicated MR detail panel, and preserving the comment controller pattern for inline discussions. Use this repository as a behavior reference and API-shape reference only; re-implement the minimal required logic in the new project's own file layout.

---

## Current Logic In The Official Extension

This is the exact code path for the existing MR GUI in this repository. Use it as the reference surface to copy behavior from, then deliberately simplify.

- Manifest and activation:
  - `desktop.package.json`
    - contributes the activity bar container `gitlab-workflow`
    - contributes sidebar views `issuesAndMrs` and `currentBranchInfo`
    - contributes the MR file command `gl.openMrFile`
  - `src/desktop/extension.ts`
    - `registerSidebarTreeDataProviders()` registers `issuesAndMrs` with `issuableDataProvider`
    - `registerCommands()` binds `gl.showRichContent` to `issuableController.open`
    - `registerCommands()` binds `gl.openMrFile` to `openMrFile`
    - `activate()` registers the `REVIEW_URI_SCHEME` content provider with `GitContentProvider`

- Sidebar MR list:
  - `src/desktop/tree_view/issuable_data_provider.ts`
    - `IssuableDataProvider.getChildren()` builds top-level project nodes
  - `src/desktop/tree_view/items/project_item_model.ts`
    - `ProjectItemModel.getChildren()` creates custom-query nodes
  - `src/desktop/tree_view/items/custom_query_item_model.ts`
    - `CustomQueryItemModel.getProjectIssues()` fetches query results from GitLab and wraps merge requests as `MrItemModel`

- MR node behavior:
  - `src/desktop/tree_view/items/mr_item_model.ts`
    - `getTreeItem()` creates the MR node label and avatar
    - `overviewItem` creates the `Overview` child and routes it to `gl.showRichContent`
    - `getChildren()` loads the latest MR diff and returns `[Overview, ...changedFiles]`
    - `getChildren()` also preloads MR discussions and creates VS Code comment threads

- MR overview panel:
  - `src/desktop/issuable_controller.ts`
    - `IssuableController.open()` reuses or creates one panel per MR per repository root
    - `create()` loads the `issuable` webview and posts `issuableFetch` data into it
  - `webviews/vue/issuable/src/App.vue`
    - renders the details and discussions UI after the panel receives `issuableFetch`

- MR changed-file diffs:
  - `src/desktop/tree_view/items/changed_file_item.ts`
    - constructor builds base/head review URIs and wires `vscode.diff`
  - `src/desktop/tree_view/items/changed_folder_item.ts`
    - groups changed files into a collapsible folder tree
  - `src/desktop/review/review_uri.ts`
    - `toReviewUri()` and `fromReviewUri()` encode repository root, project id, MR id, path, and commit into a URI
  - `src/desktop/review/git_content_provider.ts`
    - `provideTextDocumentContent()` tries local git content first
  - `src/desktop/review/api_content_provider.ts`
    - `provideTextDocumentContent()` falls back to GitLab raw-file API when local git cannot serve the file
  - `src/desktop/commands/open_mr_file.ts`
    - opens the working tree version of a file from a diff editor or MR tree item

- Explicitly out of scope for the new feature-only extension:
  - `src/desktop/current_branch_data_provider.ts` and `src/desktop/current_branch_refresher.ts`
    - these power the current-branch MR/pipeline view and should not be ported
  - `src/desktop/commands/openers.ts`
    - browser-open commands are not part of the new extension surface

- MR inline comments (TO BE PORTED):
  - `src/desktop/review/comment_controller_provider.ts`
    - `CommentControllerProvider.borrowCommentController()` creates one comment controller per MR; assigns `commentingRangeProvider` immediately after creation
  - `src/desktop/review/gitlab_comment_thread.ts`
    - `GitLabCommentThread` wraps a VS Code comment thread around a GitLab discussion
    - `toggleResolved()` resolves/unresolves discussions via GraphQL `discussionToggleResolve`
    - `deleteComment()` calls GraphQL `destroyNote`
    - `startEdit()`/`cancelEdit()`/`submitEdit()` manage in-place editing with optimistic lock check
    - `reply()` calls `createNote` with `replyId`
  - `src/desktop/review/gitlab_comment.ts`
    - `GitLabComment` maps a `GqlTextDiffNote` to a VS Code `Comment` object
    - handles `contextValue` for permission-gated actions (`canAdmin`)
    - renders suggestion blocks as Markdown
  - `src/desktop/review/commenting_range_provider.ts`
    - `CommentingRangeProvider.provideCommentingRanges()` restricts comment placement:
      - old side: full file range
      - new side: only added lines (computed from diff hunks)
  - `src/desktop/review/gql_position_parser.ts`
    - `pathFromPosition()`, `commitFromPosition()`, `commentRangeFromPosition()` translate GitLab note positions to VS Code ranges/URIs
  - `src/desktop/commands/mr_discussion_commands.ts`
    - `createComment()` dispatches new comment vs reply based on thread state
    - `createNewComment()` builds a `DiffPositionInput` from the thread URI + line number and calls `createDiffNote`
    - `toggleResolved()`, `deleteComment()`, `editComment()`, `cancelEdit()`, `submitEdit()`, `cancelFailedComment()`, `retryFailedComment()` delegate to `GitLabCommentThread`/`GitLabComment`
  - `src/desktop/git/diff_line_count.ts`
    - `getAddedLinesForFile()` computes which lines on the new side are commentable
    - `getNewLineForOldUnchangedLine()` maps old-side line numbers to new-side for unchanged lines
  - `src/desktop/tree_view/items/mr_item_model.ts`
    - `MrItemModel.getChildren()` loads discussions via `getDiscussions()`, creates a comment controller, and populates VS Code comment threads
    - `addAllCommentsToVsCode()` iterates discussions, creates `commentController.createCommentThread()` at the correct URI and range
  - `src/desktop/gitlab/gitlab_service.ts`
    - `getDiscussions()` paginated GraphQL query for all discussions on an MR
    - `createNote()` GraphQL mutation to add a note (general or reply)
    - `createDiffNote()` GraphQL mutation to create a new diff discussion with position
    - `deleteNote()` GraphQL mutation to destroy a note
    - `updateNoteBody()` GraphQL mutation with optimistic lock (fetches latest note first)
    - `setResolved()` GraphQL mutation to toggle discussion resolved state
    - `canUserCommentOnMr()` GraphQL query for MR permissions (`createNote`)

---

## Scope

**Included**
- Single configured local Git repository.
- Single configured GitLab project identified by `namespace/project` path.
- Personal Access Token authentication stored in VS Code SecretStorage.
- Sidebar view with fixed merge request query groups.
- Expandable MR items with:
  - `Overview` child item.
  - changed-file tree grouped by folders.
- Read-only MR overview panel showing metadata, description, notes, and label events.
- Read-only changed-file diffs using a custom text document content provider.
- **Inline comment threads on diff files:**
  - Display existing discussions at the correct line positions.
  - Create new diff comments on commentable lines (added lines on new side, all lines on old side).
  - Reply to existing threads.
  - Edit own comments (with optimistic locking check).
  - Delete own comments (with confirmation).
  - Resolve/unresolve discussion threads.
  - Retry failed comments.
  - Comment-has-comments indicator on changed-file tree items.
- Refresh command and initial setup/configuration command.

**Excluded**
- Issues, pipelines, snippets, epics, vulnerabilities, and status bar entries.
- Current-branch auto-detection view.
- Multiple repositories, project-selection workflows, and account switching.
- OAuth and VS Code authentication provider integration.
- MR checkout, open-in-browser, copy-link, or local-file-open convenience commands.
- Webview build tooling such as Vue or Vite.
- Image-position comments (only text diff positions are supported).

---

## Steps

### Phase 1: Create The Minimal Extension Shell

1. Define the extension manifest and activation surface.
   - Depends on: none
   - Parallelizable: no
   - Files:
     - `package.json`
       - contributes command `gitlabMrView.configureConnection`
       - contributes command `gitlabMrView.refresh`
       - contributes internal command `gitlabMrView.openOverview`
       - contributes internal command `gitlabMrView.showUnsupportedImageDiff`
       - contributes command `gitlabMrView.createComment`
       - contributes command `gitlabMrView.resolveThread`
       - contributes command `gitlabMrView.unresolveThread`
       - contributes command `gitlabMrView.deleteComment`
       - contributes command `gitlabMrView.editComment`
       - contributes command `gitlabMrView.cancelEditComment`
       - contributes command `gitlabMrView.submitEditComment`
       - contributes command `gitlabMrView.cancelFailedComment`
       - contributes command `gitlabMrView.retryFailedComment`
       - contributes activity bar container `gitlabMrView`
       - contributes tree view `gitlabMrView.mergeRequests`
       - contributes view/title refresh menu item
       - contributes `comments/comment/title` menu (edit + delete, gated on `canAdmin`)
       - contributes `comments/comment/context` menu (save edit + cancel edit, retry + cancel failed)
       - contributes `comments/commentThread/title` menu (resolve + unresolve)
       - contributes `comments/commentThread/context` menu (create comment)
       - contributes configuration keys `gitlabMrView.instanceUrl`, `gitlabMrView.projectPath`, `gitlabMrView.repositoryRoot`
   - Details:
     - Use activation events `onView:gitlabMrView.mergeRequests`, `onCommand:gitlabMrView.configureConnection`, and `onCommand:gitlabMrView.refresh`.
     - Comment commands must be hidden from the command palette with `"when": "false"`.
     - Comment menu `when` clauses must gate on `commentController =~ /^gitlab-mr-view-/`.
     - `comments/comment/title` shows edit/delete only when `comment =~ /canAdmin/`.
     - `comments/comment/context` shows save/cancel when `comment =~ /synced-comment/` and retry/cancel when `comment =~ /failed-comment/`.
     - `comments/commentThread/title` shows resolve when `commentThread == unresolved` and unresolve when `commentThread == resolved`.
     - `comments/commentThread/context` shows create comment always.
     - Do not contribute commands unrelated to MR viewing.
     - Do not add menus for issues, pipelines, or browser links.

2. Create the extension entrypoint and service wiring.
   - Depends on: Step 1
   - Parallelizable: no
   - Files:
     - `src/extension.ts`
       - function `activate(context: vscode.ExtensionContext)`
       - function `registerCommands(context: vscode.ExtensionContext, deps: ExtensionDependencies)`
       - function `registerCommentCommands(context: vscode.ExtensionContext, deps: ExtensionDependencies)`
       - function `registerProviders(context: vscode.ExtensionContext, deps: ExtensionDependencies)`
       - type `ExtensionDependencies`
   - Details:
     - Instantiate one `ConnectionStore`, one `GitLabClient`, one `MergeRequestService`, one `MrTreeProvider`, one `MrOverviewPanel`, one `ReviewContentProvider`, and one `CommentControllerProvider`.
     - Register the tree data provider for `gitlabMrView.mergeRequests`.
     - Register the custom review URI scheme content provider.
     - Hook `gitlabMrView.refresh` to invalidate the tree provider cache.
     - Hook `gitlabMrView.configureConnection` to collect settings and token, then refresh the tree.
     - Hook `gitlabMrView.openOverview` to open the overview panel for the chosen MR.
     - Hook `gitlabMrView.createComment` to `discussionCommands.createComment`.
     - Hook `gitlabMrView.resolveThread` to `discussionCommands.toggleResolved`.
     - Hook `gitlabMrView.unresolveThread` to `discussionCommands.toggleResolved`.
     - Hook `gitlabMrView.deleteComment` to `discussionCommands.deleteComment`.
     - Hook `gitlabMrView.editComment` to `discussionCommands.editComment`.
     - Hook `gitlabMrView.cancelEditComment` to `discussionCommands.cancelEdit`.
     - Hook `gitlabMrView.submitEditComment` to `discussionCommands.submitEdit`.
     - Hook `gitlabMrView.cancelFailedComment` to `discussionCommands.cancelFailedComment`.
     - Hook `gitlabMrView.retryFailedComment` to `discussionCommands.retryFailedComment`.

### Phase 2: Implement Configuration And Single-Repo Context Resolution

3. Create settings helpers for instance, project, and repository root.
   - Depends on: Step 2
   - Parallelizable: yes
   - Files:
     - `src/config/settings.ts`
       - function `getExtensionSettings(): ExtensionSettings`
       - function `validateExtensionSettings(settings: ExtensionSettings): ValidationResult`
       - function `updateExtensionSettings(input: ConnectionSettingsInput): Promise<void>`
       - type `ExtensionSettings`
       - type `ConnectionSettingsInput`
   - Details:
     - `instanceUrl` must be normalized without a trailing slash.
     - `projectPath` must remain exactly the GitLab namespace path, for example `gitlab-org/gitlab`.
     - `repositoryRoot` is optional; when omitted, the extension must require exactly one workspace folder.
     - Validation must not silently guess among multiple workspace folders.

4. Create secret storage for the Personal Access Token and the setup command flow.
   - Depends on: Step 2
   - Parallelizable: yes
   - Files:
     - `src/auth/connectionStore.ts`
       - class `ConnectionStore`
         - method `getToken(): Promise<string | undefined>`
         - method `setToken(token: string): Promise<void>`
         - method `hasConnection(settings: ExtensionSettings): Promise<boolean>`
       - function `configureConnection(context: vscode.ExtensionContext): Promise<void>`
   - Details:
     - Store the token only in `context.secrets`; do not write the token to settings.
     - `configureConnection()` must prompt in this exact order: instance URL, project path, optional repository root, PAT.
     - If the user cancels any prompt, abort without partially updating secrets or settings.

5. Resolve the active repository and the target GitLab project for the simplified extension.
   - Depends on: Steps 3-4
   - Parallelizable: no
   - Files:
     - `src/context/workspaceContext.ts`
       - class `WorkspaceContext`
         - method `resolveRepositoryRoot(settings: ExtensionSettings): Promise<string>`
         - method `resolveProjectContext(): Promise<ProjectContext>`
         - method `clearCache(): void`
       - type `ProjectContext`
   - Details:
     - `resolveRepositoryRoot()` must:
       - return `settings.repositoryRoot` when provided and valid
       - otherwise require exactly one workspace folder and use its filesystem path
       - reject when there is no workspace folder or multiple folders without `repositoryRoot`
     - `resolveProjectContext()` must return repository root, instance URL, project path, resolved project id, and current username.
     - Cache the resolved project id and current username until refresh.

### Phase 3: Implement The Minimal GitLab API Surface

6. Define GitLab data types used by the feature-only extension.
   - Depends on: Steps 3-5
   - Parallelizable: yes
   - Files:
     - `src/gitlab/types.ts`
       - type `GitLabProject`
       - type `GitLabUser`
       - type `MergeRequestSummary`
       - type `MergeRequestDetails`
       - type `MergeRequestNote`
       - type `MergeRequestLabelEvent`
       - type `MergeRequestVersion`
       - type `MergeRequestDiffFile`
       - type `MergeRequestQueryDefinition`
       - type `OverviewTimelineEvent`
       - type `DiffPositionInput`
       - type `TextDiffNote`
       - type `TextDiffDiscussion`
       - type `NotePermissions`
       - type `DiffPosition`
       - type `DiffRefs`
   - Details:
     - Separate summary and detail MR types so the tree can fetch light data first.
     - `OverviewTimelineEvent` must normalize notes and label events into one renderable sequence.
     - `DiffPositionInput` must include `baseSha`, `headSha`, `startSha`, `paths` (`oldPath`, `newPath`), optional `oldLine`, optional `newLine`.
     - `TextDiffNote` must include `id`, `author`, `createdAt`, `body`, `bodyHtml`, `url`, `userPermissions` (`resolveNote`, `adminNote`, `createNote`), and `position` (`positionType`, `oldLine`, `newLine`, `oldPath`, `newPath`, `diffRefs`).
     - `TextDiffDiscussion` must include `replyId`, `createdAt`, `resolved`, `resolvable`, and `notes` array of `TextDiffNote`.
     - `NotePermissions` must include `resolveNote`, `adminNote`, `createNote`.

7. Implement the HTTP client and raw API calls.
   - Depends on: Steps 4-6
   - Parallelizable: no
   - Files:
     - `src/gitlab/gitlabClient.ts`
       - class `GitLabClient`
         - method `requestJson<T>(path: string, init?: RequestInit): Promise<T>`
         - method `requestText(path: string, init?: RequestInit): Promise<string>`
         - method `graphqlRequest<T>(query: string, variables?: Record<string, unknown>): Promise<T>`
         - method `getCurrentUser(): Promise<GitLabUser>`
         - method `getProjectByPath(projectPath: string): Promise<GitLabProject>`
         - method `listMergeRequests(projectId: number, query: Record<string, string>): Promise<MergeRequestSummary[]>`
         - method `getMergeRequest(projectId: number, iid: number): Promise<MergeRequestDetails>`
         - method `listMergeRequestNotes(projectId: number, iid: number): Promise<MergeRequestNote[]>`
         - method `listMergeRequestLabelEvents(projectId: number, iid: number): Promise<MergeRequestLabelEvent[]>`
         - method `listMergeRequestVersions(projectId: number, iid: number): Promise<MergeRequestVersion[]>`
         - method `getMergeRequestVersion(projectId: number, iid: number, versionId: number): Promise<MergeRequestVersion>`
         - method `getRepositoryFileRaw(projectId: number, path: string, ref: string): Promise<string>`
         - method `getDiscussions(projectPath: string, mrIid: number): Promise<TextDiffDiscussion[]>`
         - method `createDiffNote(mrGqlId: string, body: string, position: DiffPositionInput): Promise<TextDiffDiscussion>`
         - method `createNote(mrGqlId: string, body: string, replyId?: string): Promise<TextDiffNote>`
         - method `deleteNote(noteGqlId: string): Promise<void>`
         - method `updateNoteBody(noteGqlId: string, body: string): Promise<void>`
         - method `setDiscussionResolved(replyId: string, resolved: boolean): Promise<void>`
         - method `getMrPermissions(projectPath: string, mrIid: number): Promise<{ createNote: boolean }>`
         - method `getMrNote(projectId: number, mrIid: number, noteId: number): Promise<{ body: string }>`
   - Details:
     - Always send the PAT via `PRIVATE-TOKEN` header for REST calls.
     - For GraphQL calls, send `Authorization: Bearer <token>` header.
     - GraphQL endpoint is `<instanceUrl>/api/graphql`.
     - Normalize non-2xx responses into user-facing error messages that include the failing path and status code.
     - `getProjectByPath()` must call `GET /projects/:url_encoded_path`.
     - `listMergeRequestNotes()` and `listMergeRequestLabelEvents()` must request ascending sort order.
     - `getDiscussions()` must use the paginated GraphQL query matching the official extension's `getMrDiscussionsQuery` shape.
     - `createDiffNote()` must use the `CreateDiffNote` GraphQL mutation with `DiffPositionInput`.
     - `createNote()` must use the `CreateNote` GraphQL mutation with optional `replyId` (for replies) and `mergeRequestDiffHeadSha`.
     - `deleteNote()` must use the `DestroyNote` GraphQL mutation.
     - `updateNoteBody()` must use the `UpdateNote` GraphQL mutation.
     - `setDiscussionResolved()` must use the `DiscussionToggleResolve` GraphQL mutation.
     - `getMrPermissions()` must query `project.mergeRequest.userPermissions.createNote`.
     - `getMrNote()` must use REST `GET /projects/:id/merge_requests/:iid/notes/:noteId` for optimistic lock checking.

8. Build the MR service layer that removes GitLab API details from the UI layer.
   - Depends on: Steps 5-7
   - Parallelizable: no
   - Files:
     - `src/gitlab/mergeRequestService.ts`
       - class `MergeRequestService`
         - method `getProjectContext(): Promise<ProjectContext>`
         - method `listGroupMergeRequests(group: MergeRequestQueryDefinition): Promise<MergeRequestSummary[]>`
         - method `getOverviewPayload(mr: MergeRequestSummary): Promise<OverviewPayload>`
         - method `getLatestDiffVersion(mr: MergeRequestSummary): Promise<MergeRequestVersion>`
         - method `getReviewFileContent(reviewRequest: ReviewFileRequest): Promise<string>`
         - method `getDiscussions(mr: MergeRequestSummary): Promise<TextDiffDiscussion[]>`
         - method `canUserComment(mr: MergeRequestSummary): Promise<boolean>`
         - method `createDiffNote(mrId: number, body: string, position: DiffPositionInput): Promise<TextDiffDiscussion>`
         - method `createNote(mrId: number, body: string, replyId?: string, headSha?: string): Promise<TextDiffNote>`
         - method `deleteNote(noteGqlId: string): Promise<void>`
         - method `updateNoteBody(noteGqlId: string, newBody: string, originalBody: string, mr: MergeRequestSummary): Promise<void>`
         - method `setDiscussionResolved(replyId: string, resolved: boolean): Promise<void>`
         - method `getCachedMrVersion(mrId: number): MergeRequestVersion | undefined`
         - method `clearCache(): void`
       - type `OverviewPayload`
       - type `ReviewFileRequest`
   - Details:
     - `listGroupMergeRequests()` must expand `<current_user>` reviewer placeholders using `getCurrentUser()`.
     - `getOverviewPayload()` must combine MR details, notes, and label events into a single sorted timeline.
     - `getLatestDiffVersion()` must read the first element from `listMergeRequestVersions()` and then fetch the full version object.
     - Cache the latest MR version by MR id to avoid refetching the diff on every changed-file click.
     - `getDiscussions()` must filter to text-position discussions only (exclude image and overview notes).
     - `canUserComment()` must delegate to `getMrPermissions()`.
     - `createDiffNote()` must build the `gid://gitlab/MergeRequest/<id>` from the MR id.
     - `updateNoteBody()` must first fetch the latest note body via REST (`getMrNote`) and reject the update if the body has changed (optimistic lock).
     - `getCachedMrVersion()` allows the comment system to access the cached MR version without refetching.

### Phase 4: Implement The Sidebar Model And Tree View

9. Define the fixed MR query groups.
   - Depends on: Steps 6-8
   - Parallelizable: yes
   - Files:
     - `src/sidebar/queryDefinitions.ts`
       - constant `DEFAULT_QUERY_GROUPS`
       - function `buildReviewerQuery(username: string): Record<string, string>`
   - Details:
     - Use these four groups and no others in the first version:
       - `Assigned to me` -> `scope=assigned_to_me&state=opened`
       - `Review requested` -> `reviewer_username=<current_user>&state=opened`
       - `Created by me` -> `scope=created_by_me&state=opened`
       - `All open merge requests` -> `scope=all&state=opened`
     - Do not implement arbitrary custom queries.

10. Implement the tree item classes for query groups, MRs, changed folders, and changed files.
   - Depends on: Steps 8-9
   - Parallelizable: no
   - Files:
     - `src/sidebar/treeItems.ts`
       - class `SetupActionItem`
       - class `MessageItem`
       - class `MrQueryGroupItem`
         - method `getTreeItem(): vscode.TreeItem`
         - method `getChildren(service: MergeRequestService): Promise<vscode.TreeItem[]>`
       - class `MergeRequestItem`
         - method `getTreeItem(): vscode.TreeItem`
         - method `getChildren(service: MergeRequestService, commentControllerProvider: CommentControllerProvider): Promise<vscode.TreeItem[]>`
         - method `createOverviewItem(): vscode.TreeItem`
         - method `createChangedFileItems(version: MergeRequestVersion, urisWithComments: string[]): vscode.TreeItem[]`
         - method `initializeComments(version: MergeRequestVersion, commentControllerProvider: CommentControllerProvider, service: MergeRequestService): Promise<string[]>`
       - class `ChangedFolderItem`
         - constructor `(folderName: string, files: FolderTreeItem[], folderPath?: string)`
         - method `getChildren(): vscode.TreeItem[]`
       - class `ChangedFileItem`
         - constructor `(mr: MergeRequestSummary, version: MergeRequestVersion, file: MergeRequestDiffFile, repositoryRoot: string, hasComments: boolean)`
       - type `FolderTreeItem`
   - Details:
     - `MergeRequestItem.getChildren()` must:
       1. Fetch the latest diff version.
       2. Load discussions and create VS Code comment threads (via `initializeComments`).
       3. Return the `Overview` item first, followed by changed files.
     - `MergeRequestItem.initializeComments()` must:
       1. Call `service.getDiscussions(mr)`.
       2. Check `service.canUserComment(mr)` to decide whether to add a `CommentingRangeProvider`.
       3. Borrow a comment controller from `commentControllerProvider`.
       4. For each text-diff discussion, create a VS Code `CommentThread` at the correct URI and range.
       5. Return a list of URI strings that have comments (for the file-has-comments indicator).
     - `ChangedFileItem` must build `vscode.diff` arguments with base/head review URIs.
     - `ChangedFileItem` must show a comment indicator icon when `hasComments` is true.
     - For added files, use an empty-file review URI on the base side.
     - For deleted files, use an empty-file review URI on the head side.
     - Detect common image extensions and route them to `gitlabMrView.showUnsupportedImageDiff` instead of `vscode.diff`.

11. Implement the tree data provider and its refresh behavior.
   - Depends on: Step 10
   - Parallelizable: no
   - Files:
     - `src/sidebar/mrTreeProvider.ts`
       - class `MrTreeProvider`
         - method `getChildren(item?: MrTreeNode): Promise<MrTreeNode[]>`
         - method `getTreeItem(item: MrTreeNode): vscode.TreeItem`
         - method `refresh(): void`
         - method `resetCaches(): Promise<void>`
       - type `MrTreeNode`
   - Details:
     - When configuration is incomplete, top-level children must be:
       - one `SetupActionItem`
       - one `MessageItem` explaining what is missing
     - When configuration is valid, top-level children must be the four query groups and no project wrapper node.
     - `refresh()` must invalidate tree state and also clear `WorkspaceContext` and `MergeRequestService` caches.

### Phase 5: Implement The Read-Only Overview Panel

12. Implement the overview panel controller.
   - Depends on: Steps 8 and 10
   - Parallelizable: no
   - Files:
     - `src/webview/mrOverviewPanel.ts`
       - class `MrOverviewPanel`
         - method `show(mr: MergeRequestSummary): Promise<void>`
         - method `getPanelKey(mr: MergeRequestSummary): string`
         - method `createOrRevealPanel(mr: MergeRequestSummary): vscode.WebviewPanel`
         - method `render(panel: vscode.WebviewPanel, payload: OverviewPayload): Promise<void>`
   - Details:
     - Reuse one panel per MR id, mirroring the official extension's one-panel-per-issuable behavior.
     - Fetch data before rendering the HTML.
     - The panel is read-only; do not register any `onDidReceiveMessage` handler.

13. Implement HTML generation for the overview panel.
   - Depends on: Step 12
   - Parallelizable: yes
   - Files:
     - `src/webview/overviewHtml.ts`
       - function `buildMrOverviewHtml(webview: vscode.Webview, extensionUri: vscode.Uri, payload: OverviewPayload): string`
       - function `renderMarkdown(markdown: string): string`
       - function `renderTimeline(events: OverviewTimelineEvent[]): string`
     - `media/overview.css`
   - Details:
     - Use `markdown-it` in the extension host, not in the webview, with `html: false` and `linkify: true`.
     - The HTML must render these sections in order:
       - title and MR state
       - source and target branches
       - author and assignees/reviewers
       - labels
       - description
       - timeline of notes and label events
     - CSS must rely on VS Code theme variables.
     - Keep the HTML static; no bundled JavaScript and no client-side framework.

### Phase 6: Implement The Diff URI And Content Provider

14. Implement review URI encoding and decoding.
   - Depends on: Steps 8 and 10
   - Parallelizable: yes
   - Files:
     - `src/review/reviewUri.ts`
       - constant `REVIEW_URI_SCHEME`
       - function `toReviewUri(params: ReviewUriParams): vscode.Uri`
       - function `fromReviewUri(uri: vscode.Uri): ReviewUriParams`
       - function `isEmptyReviewUri(uri: vscode.Uri): boolean`
       - type `ReviewUriParams`
   - Details:
     - Encode `repositoryRoot`, `projectId`, `mrId`, `path`, and `commit` into the URI query.
     - Preserve the official extension's empty-file URI concept for added and deleted files.

15. Implement local-git-first file retrieval for diff editors.
   - Depends on: Steps 5, 8, and 14
   - Parallelizable: yes
   - Files:
     - `src/git/localGit.ts`
       - function `readFileAtCommit(repositoryRoot: string, relativePath: string, commitSha: string): Promise<string | undefined>`
   - Details:
     - Use `git -C <repositoryRoot> show <commitSha>:<relativePath>` via `child_process.execFile`.
     - Return `undefined` on missing object or missing path instead of throwing for common fallback scenarios.
     - Throw only for unexpected execution failures such as missing git executable.

16. Implement the review content provider with API fallback.
   - Depends on: Steps 8, 14, and 15
   - Parallelizable: no
   - Files:
     - `src/review/reviewContentProvider.ts`
       - class `ReviewContentProvider`
         - method `provideTextDocumentContent(uri: vscode.Uri): Promise<string>`
   - Details:
     - If `isEmptyReviewUri(uri)` is true, return `''`.
     - Try `readFileAtCommit()` first.
     - If local git returns `undefined`, call `MergeRequestService.getReviewFileContent()` which must use the GitLab raw-file endpoint.

### Phase 7: Implement The Inline Comment System

17. Implement the comment controller provider.
   - Depends on: Steps 10 and 14
   - Parallelizable: yes
   - Files:
     - `src/comments/commentControllerProvider.ts`
       - class `CommentControllerProvider`
         - field `controllers: Record<string, vscode.CommentController | undefined>`
         - method `borrowCommentController(mrReference: string, title: string, commentingRangeProvider?: vscode.CommentingRangeProvider): vscode.CommentController`
         - method `disposeAll(): void`
   - Details:
     - `borrowCommentController()` must dispose any existing controller for the same `mrReference` before creating a new one.
     - Controller ID format: `gitlab-mr-view-${mrReference}`.
     - Assign `commentingRangeProvider` immediately after creating the controller (VS Code bug workaround: async delay causes commenting ranges to not appear).
     - `disposeAll()` is called on tree refresh to clean up stale controllers.

18. Implement the commenting range provider.
   - Depends on: Steps 14 and 15
   - Parallelizable: yes
   - Files:
     - `src/comments/commentingRangeProvider.ts`
       - class `CommentingRangeProvider`
         - constructor `(mrId: number, projectId: number, mrVersion: MergeRequestVersion)`
         - method `provideCommentingRanges(document: vscode.TextDocument): vscode.Range[]`
   - Details:
     - Return empty array if the document URI scheme does not match `REVIEW_URI_SCHEME`.
     - Return empty array if the URI's `mrId` or `projectId` do not match.
     - If the document is the **old side** (commit === `base_commit_sha`): allow commenting on all lines (full file range, excluding trailing empty line).
     - If the document is the **new side**: allow commenting only on **added lines** (parsed from diff hunks using `getAddedLinesForFile()`).

19. Implement diff line parsing utilities for the comment system.
   - Depends on: Step 6
   - Parallelizable: yes
   - Files:
     - `src/comments/diffLineCount.ts`
       - function `getAddedLinesForFile(mrVersion: MergeRequestVersion, newPath: string): number[]`
       - function `getNewLineForOldUnchangedLine(mrVersion: MergeRequestVersion, oldPath: string, oldLine: number): number | undefined`
       - function `parseHunks(diffText: string): HunkLine[]`
       - type `HunkLine`
   - Details:
     - Parse `@@ -oldStart,count +newStart,count @@` headers from unified diff text.
     - Classify each line as `ADDED`, `REMOVED`, or `UNCHANGED` based on prefix (`+`, `-`, ` `).
     - `getAddedLinesForFile()` must find the diff for `newPath` in the MR version's diffs, parse all hunks, and return line numbers of added lines.
     - `getNewLineForOldUnchangedLine()` must compute the new-side line number corresponding to an old-side unchanged line. This is needed when creating comments on unchanged lines on the old side.
     - Return `undefined` when the old line cannot be mapped (beyond known hunk range).

20. Implement the GitLab comment thread wrapper.
   - Depends on: Steps 8 and 17
   - Parallelizable: no
   - Files:
     - `src/comments/gitlabCommentThread.ts`
       - class `GitLabCommentThread`
         - constructor `(vsThread: vscode.CommentThread, discussion: TextDiffDiscussion, service: MergeRequestService, mr: MergeRequestSummary)`
         - method `toggleResolved(): Promise<void>`
         - method `deleteComment(comment: GitLabComment): Promise<void>`
         - method `startEdit(comment: GitLabComment): void`
         - method `cancelEdit(comment: GitLabComment): void`
         - method `submitEdit(comment: GitLabComment): Promise<void>`
         - method `reply(text: string): Promise<void>`
   - Details:
     - Constructor must populate `vsThread.comments` with `GitLabComment` instances mapped from `discussion.notes`.
     - Set `vsThread.collapsibleState` to `Expanded`.
     - Set `vsThread.canReply` based on the first note's `userPermissions.createNote`.
     - Set `vsThread.contextValue` to `resolved` or `unresolved` (only if `resolvable` and user has `resolveNote` permission).
     - `toggleResolved()` must call `service.setDiscussionResolved()` and update thread context.
     - `deleteComment()` must call `service.deleteNote()`, remove the comment from the thread, and dispose the thread if empty.
     - `submitEdit()` must call `service.updateNoteBody()` with optimistic lock parameters.
     - `reply()` must call `service.createNote()` with the discussion's `replyId` and append the new `GitLabComment`.

21. Implement the GitLab comment model.
   - Depends on: Step 20
   - Parallelizable: yes
   - Files:
     - `src/comments/gitlabComment.ts`
       - class `GitLabComment` implements `vscode.Comment`
         - field `gqlNote: TextDiffNote`
         - field `thread: GitLabCommentThread`
         - field `mode: vscode.CommentMode`
         - field `body: string | vscode.MarkdownString`
         - getter `id: string`
         - getter `contextValue: string`
         - getter `author: vscode.CommentAuthorInformation`
         - method `renderBody(): GitLabComment`
         - method `setOriginalBody(): GitLabComment`
         - method `getBodyAsText(): string`
         - method `markBodyAsSubmitted(): GitLabComment`
         - method `withMode(mode: vscode.CommentMode): GitLabComment`
         - static method `fromGqlNote(note: TextDiffNote, thread: GitLabCommentThread): GitLabComment`
       - constant `SYNCED_COMMENT_CONTEXT`
       - constant `FAILED_COMMENT_CONTEXT`
   - Details:
     - `contextValue` must encode `synced-comment` base context plus `;canAdmin` suffix when `userPermissions.adminNote` is true.
     - `renderBody()` must replace suggestion blocks (`\`\`\`suggestion:-N+M ... \`\`\``) with readable Markdown diffs and a "open suggestion on the web" link.
     - `author` must include `name` and `iconPath` (parsed from avatar URL).
     - `fromGqlNote()` must create a comment in `Preview` mode with rendered body.

22. Implement the discussion command handlers.
   - Depends on: Steps 19-21
   - Parallelizable: no
   - Files:
     - `src/comments/discussionCommands.ts`
       - function `createComment(args: { text: string; thread: vscode.CommentThread }): Promise<void>`
       - function `toggleResolved(thread: vscode.CommentThread): Promise<void>`
       - function `deleteComment(comment: GitLabComment): Promise<void>`
       - function `editComment(comment: GitLabComment): void`
       - function `cancelEdit(comment: GitLabComment): void`
       - function `submitEdit(comment: GitLabComment): Promise<void>`
       - function `cancelFailedComment(comment: CommentWithThread): void`
       - function `retryFailedComment(comment: CommentWithThread): Promise<void>`
       - type `CommentWithThread`
   - Details:
     - `createComment()` must determine whether this is a new discussion or a reply:
       - If the thread has no existing comments (or only a failed comment), this is a **new discussion**:
         1. Decode the review URI from `thread.uri` to get `repositoryRoot`, `projectId`, `mrId`, `path`, `commit`.
         2. Look up the cached MR version from `MergeRequestService.getCachedMrVersion()`.
         3. Determine whether the comment is on the old side (`commit === mrVersion.base_commit_sha`) or new side.
         4. Find the matching diff file from the MR version.
         5. Build `DiffPositionInput`:
            - `baseSha`: `mrVersion.base_commit_sha`
            - `headSha`: `mrVersion.head_commit_sha`
            - `startSha`: `mrVersion.start_commit_sha`
            - `paths`: `{ oldPath: diff.old_path, newPath: diff.new_path }`
            - If old side: set `oldLine` from thread line + 1, compute `newLine` via `getNewLineForOldUnchangedLine()`.
            - If new side: set `newLine` from thread line + 1.
         6. Call `service.createDiffNote()`.
         7. Wrap the returned discussion in a new `GitLabCommentThread`.
       - If the thread already has a synced comment, this is a **reply**:
         1. Get the `GitLabCommentThread` from the first comment.
         2. Call `thread.reply(text)`.
     - On failure of new comment creation, show a "failed comment" in-place (editable, with retry/cancel).
     - `toggleResolved()` must get the `GitLabCommentThread` from the first comment and call `toggleResolved()`.
     - `deleteComment()` must show a confirmation dialog before proceeding.
     - `editComment()` calls `thread.startEdit(comment)`.
     - `cancelEdit()` calls `thread.cancelEdit(comment)`.
     - `submitEdit()` calls `thread.submitEdit(comment)`.
     - `cancelFailedComment()` disposes the thread.
     - `retryFailedComment()` retries `createComment()` with the failed comment's body.

23. Implement the position parser utilities.
   - Depends on: Step 6
   - Parallelizable: yes
   - Files:
     - `src/comments/positionParser.ts`
       - function `pathFromPosition(position: DiffPosition): string`
       - function `commitFromPosition(position: DiffPosition): string`
       - function `commentRangeFromPosition(position: DiffPosition): vscode.Range`
   - Details:
     - `pathFromPosition()`: if `oldLine` is set (not null), return `oldPath`; else return `newPath`.
     - `commitFromPosition()`: if `oldLine` is set (not null), return `diffRefs.baseSha`; else return `diffRefs.headSha`.
     - `commentRangeFromPosition()`: convert GitLab 1-based line to VS Code 0-based `Position`, return single-line `Range`.

### Phase 8: Add Tests And Verification Gates

24. Add unit tests for service, tree, URI, diff, and comment behavior.
   - Depends on: Steps 7-23
   - Parallelizable: yes
   - Files:
     - `src/gitlab/mergeRequestService.test.ts`
       - test `expands_current_user_for_review_requested_query`
       - test `merges_notes_and_label_events_in_ascending_order`
       - test `loads_latest_diff_version_from_versions_endpoint`
     - `src/sidebar/mrTreeProvider.test.ts`
       - test `shows_setup_item_when_connection_is_incomplete`
       - test `returns_fixed_query_groups_when_connection_is_valid`
       - test `returns_overview_then_changed_files_for_merge_request_item`
       - test `initializes_comment_threads_when_expanding_mr`
     - `src/review/reviewUri.test.ts`
       - test `round_trips_review_uri`
       - test `treats_missing_path_or_commit_as_empty_file_uri`
     - `src/review/reviewContentProvider.test.ts`
       - test `returns_empty_string_for_empty_review_uri`
       - test `uses_local_git_content_before_api_fallback`
       - test `falls_back_to_gitlab_raw_file_api_when_local_git_misses`
     - `src/webview/mrOverviewPanel.test.ts`
       - test `reuses_panel_for_same_merge_request`
       - test `renders_title_description_and_timeline_sections`
     - `src/comments/gitlabCommentThread.test.ts`
       - test `populates_vs_thread_with_comments_from_discussion`
       - test `toggleResolved_calls_service_and_updates_context`
       - test `deleteComment_removes_comment_and_disposes_empty_thread`
       - test `reply_appends_new_comment_to_thread`
       - test `submitEdit_rejects_when_body_changed_since_last_view`
     - `src/comments/gitlabComment.test.ts`
       - test `contextValue_includes_canAdmin_when_user_has_permission`
       - test `renderBody_converts_suggestion_blocks_to_markdown_diff`
     - `src/comments/discussionCommands.test.ts`
       - test `createComment_creates_new_discussion_with_correct_position`
       - test `createComment_replies_to_existing_thread`
       - test `createComment_shows_failed_comment_on_api_error`
       - test `deleteComment_shows_confirmation_and_delegates`
     - `src/comments/commentingRangeProvider.test.ts`
       - test `returns_full_range_for_old_side_document`
       - test `returns_only_added_lines_for_new_side_document`
       - test `returns_empty_for_non_review_uri_scheme`
     - `src/comments/diffLineCount.test.ts`
       - test `getAddedLinesForFile_returns_added_line_numbers`
       - test `getNewLineForOldUnchangedLine_maps_correctly`
       - test `getNewLineForOldUnchangedLine_returns_undefined_beyond_hunk`
   - Details:
     - Mock VS Code APIs rather than requiring a live Extension Development Host for unit coverage.
     - Mock GitLab REST/GraphQL responses with deterministic fixtures for MR list, notes, label events, versions, discussions, and raw file contents.
     - For comment tests, mock the `MergeRequestService` to avoid real API calls.
     - For `discussionCommands` tests, mock the VS Code `CommentThread` interface.

25. Add a narrow integration test for the end-to-end tree-to-diff-to-comment flow.
   - Depends on: Steps 10-23
   - Parallelizable: no
   - Files:
     - `test/integration/mr_view_flow.test.ts`
       - test `expands_query_group_opens_overview_and_opens_diff`
       - test `creates_comment_on_new_side_and_verifies_thread_creation`
   - Details:
     - Cover this exact sequence for tree-to-diff:
       - expand `Assigned to me`
       - expand one MR
       - assert first child is `Overview`
       - execute the overview command and assert panel creation
       - execute the changed-file command and assert `vscode.diff` receives the expected URIs and title
     - Cover this sequence for comments:
       - expand an MR and assert comment threads are created at correct URIs
       - simulate `createComment` command with mock text and thread
       - assert `createDiffNote` was called with correct `DiffPositionInput`
       - assert the thread is populated with the returned `GitLabCommentThread`

---

## Implementation Mapping (CRITICAL)

- `package.json`

  **Role**
  - Declares the entire public extension surface.

  **Change Type**
  - create

  **Exact Targets**
  - Commands:
    - `gitlabMrView.configureConnection`
      - required change: prompt-driven setup entrypoint.
    - `gitlabMrView.refresh`
      - required change: clear service and tree caches, then refresh the sidebar.
    - `gitlabMrView.openOverview`
      - required change: internal command used by `Overview` tree items.
    - `gitlabMrView.showUnsupportedImageDiff`
      - required change: show a user-facing info message for image diffs.
    - `gitlabMrView.createComment`
      - required change: create a new comment or reply on a diff thread.
    - `gitlabMrView.resolveThread`
      - required change: resolve a discussion thread.
    - `gitlabMrView.unresolveThread`
      - required change: unresolve a discussion thread.
    - `gitlabMrView.deleteComment`
      - required change: delete user's own comment with confirmation.
    - `gitlabMrView.editComment`
      - required change: switch comment to editing mode.
    - `gitlabMrView.cancelEditComment`
      - required change: cancel in-place editing.
    - `gitlabMrView.submitEditComment`
      - required change: save edited comment body.
    - `gitlabMrView.cancelFailedComment`
      - required change: dispose failed comment thread.
    - `gitlabMrView.retryFailedComment`
      - required change: retry sending a previously failed comment.
  - Views:
    - `gitlabMrView.mergeRequests`
      - required change: single sidebar view for all MR browsing.
  - Menus:
    - `comments/comment/title`
      - edit button: when `commentController =~ /^gitlab-mr-view-/` and `comment =~ /canAdmin/`
      - delete button: when `commentController =~ /^gitlab-mr-view-/` and `comment =~ /canAdmin/`
    - `comments/comment/context`
      - save edit: when `comment =~ /synced-comment/`
      - cancel edit: when `comment =~ /synced-comment/`
      - retry: when `comment =~ /failed-comment/`
      - cancel failed: when `comment =~ /failed-comment/`
    - `comments/commentThread/title`
      - resolve: when `commentThread == unresolved`
      - unresolve: when `commentThread == resolved`
    - `comments/commentThread/context`
      - create comment: always when `commentController =~ /^gitlab-mr-view-/`
  - Configuration:
    - `gitlabMrView.instanceUrl`
    - `gitlabMrView.projectPath`
    - `gitlabMrView.repositoryRoot`

  **Dependencies**
  - activates `src/extension.ts`

  **Edge Cases**
  - Missing configuration must not crash activation; the tree must still render setup items.

- `src/extension.ts`

  **Role**
  - Top-level composition root for the extension.

  **Change Type**
  - create

  **Exact Targets**
  - Functions:
    - `activate`
      - required change: instantiate dependencies once, register commands, tree provider, review content provider, and comment controller provider.
    - `registerCommands`
      - required change: bind commands to `configureConnection`, `refresh`, overview panel open, and unsupported-image message.
    - `registerCommentCommands`
      - required change: bind all 8 comment commands to their handlers in `discussionCommands`.
    - `registerProviders`
      - required change: register tree provider and `REVIEW_URI_SCHEME` content provider.

  **Dependencies**
  - calls `configureConnection` from `src/auth/connectionStore.ts`
  - calls `MrTreeProvider.refresh` from `src/sidebar/mrTreeProvider.ts`
  - calls `MrOverviewPanel.show` from `src/webview/mrOverviewPanel.ts`
  - instantiates `ReviewContentProvider` from `src/review/reviewContentProvider.ts`
  - instantiates `CommentControllerProvider` from `src/comments/commentControllerProvider.ts`
  - imports all handlers from `src/comments/discussionCommands.ts`

  **Edge Cases**
  - Activation must succeed even before configuration exists.

- `src/config/settings.ts`

  **Role**
  - Read and validate user/workspace settings.

  **Change Type**
  - create

  **Exact Targets**
  - Functions:
    - `getExtensionSettings`
      - required change: load all three settings keys.
    - `validateExtensionSettings`
      - required change: return missing/invalid fields without side effects.
    - `updateExtensionSettings`
      - required change: write normalized settings atomically.

  **Dependencies**
  - used by `ConnectionStore` and `WorkspaceContext`

  **Edge Cases**
  - Strip trailing slash from `instanceUrl`.
  - Reject blank `projectPath`.

- `src/auth/connectionStore.ts`

  **Role**
  - Own PAT persistence and user-driven setup.

  **Change Type**
  - create

  **Exact Targets**
  - Class:
    - `ConnectionStore`
      - fields: secret key constant for PAT
      - methods:
        - `getToken`
        - `setToken`
        - `hasConnection`
  - Functions:
    - `configureConnection`
      - required change: collect setup inputs, persist settings, then persist PAT.

  **Dependencies**
  - uses `updateExtensionSettings` from `src/config/settings.ts`

  **Edge Cases**
  - User cancellation must leave prior settings and token untouched.

- `src/context/workspaceContext.ts`

  **Role**
  - Resolve the single-repo context and cache the resolved project/user metadata.

  **Change Type**
  - create

  **Exact Targets**
  - Class:
    - `WorkspaceContext`
      - methods:
        - `resolveRepositoryRoot`
          - current behavior: none
          - required change: choose configured root or the only workspace folder.
        - `resolveProjectContext`
          - current behavior: none
          - required change: combine repository root, project id, and current username into one context object.
        - `clearCache`
          - required change: invalidate resolved project/user state.

  **Dependencies**
  - calls `GitLabClient.getProjectByPath`
  - calls `GitLabClient.getCurrentUser`

  **Edge Cases**
  - Multiple workspace folders without `repositoryRoot` -> return a user-facing error item, not an arbitrary folder.

- `src/gitlab/types.ts`

  **Role**
  - Shared domain types for the MR feature.

  **Change Type**
  - create

  **Exact Targets**
  - Types:
    - `MergeRequestSummary`
    - `MergeRequestDetails`
    - `MergeRequestVersion`
    - `MergeRequestDiffFile`
    - `OverviewTimelineEvent`
    - `MergeRequestQueryDefinition`
    - `DiffPositionInput`
    - `TextDiffNote`
    - `TextDiffDiscussion`
    - `NotePermissions`
    - `DiffPosition`
    - `DiffRefs`

  **Dependencies**
  - imported by service, tree, review, comment, and webview modules

  **Edge Cases**
  - Preserve `old_path`, `new_path`, `new_file`, `deleted_file`, and `renamed_file` for diff handling.
  - `TextDiffNote.position` must include `positionType: 'text'` discriminator.
  - `DiffPosition` must support both old-line and new-line variants (one is null, one has a value).

- `src/gitlab/gitlabClient.ts`

  **Role**
  - Low-level REST and GraphQL client for GitLab.

  **Change Type**
  - create

  **Exact Targets**
  - Class:
    - `GitLabClient`
      - `requestJson`
        - required change: shared authenticated JSON request path.
      - `requestText`
        - required change: shared authenticated text request path.
      - `graphqlRequest`
        - required change: shared authenticated GraphQL request path (POST to `/api/graphql` with Bearer token).
      - `getCurrentUser`
      - `getProjectByPath`
      - `listMergeRequests`
      - `getMergeRequest`
      - `listMergeRequestNotes`
      - `listMergeRequestLabelEvents`
      - `listMergeRequestVersions`
      - `getMergeRequestVersion`
      - `getRepositoryFileRaw`
      - `getDiscussions`
        - required change: paginated GraphQL query that returns `TextDiffDiscussion[]`, filtering to `positionType === 'text'`.
      - `createDiffNote`
        - required change: GraphQL `CreateDiffNote` mutation with `DiffPositionInput`.
      - `createNote`
        - required change: GraphQL `CreateNote` mutation with optional `replyId` and `mergeRequestDiffHeadSha`.
      - `deleteNote`
        - required change: GraphQL `DestroyNote` mutation.
      - `updateNoteBody`
        - required change: GraphQL `UpdateNote` mutation.
      - `setDiscussionResolved`
        - required change: GraphQL `DiscussionToggleResolve` mutation.
      - `getMrPermissions`
        - required change: GraphQL query for `project.mergeRequest.userPermissions.createNote`.
      - `getMrNote`
        - required change: REST endpoint for fetching a single note (used for optimistic lock).

  **Dependencies**
  - depends on `ConnectionStore` and `getExtensionSettings`

  **Edge Cases**
  - 401/403 -> explicit authentication error
  - 404 project -> explicit project-path error
  - 404 raw file -> allow upstream fallback handling
  - GraphQL errors array -> throw with joined error messages

- `src/gitlab/mergeRequestService.ts`

  **Role**
  - Feature-specific service layer.

  **Change Type**
  - create

  **Exact Targets**
  - Class:
    - `MergeRequestService`
      - `getProjectContext`
        - required change: return cached `ProjectContext` from `WorkspaceContext`.
      - `listGroupMergeRequests`
        - required change: expand the selected query group to concrete GitLab REST parameters.
      - `getOverviewPayload`
        - required change: fetch details, notes, label events, merge them, sort ascending, and return one payload object.
      - `getLatestDiffVersion`
        - required change: fetch and cache the latest full diff version for an MR.
      - `getReviewFileContent`
        - required change: fetch raw file content from GitLab for the requested commit/path.
      - `getDiscussions`
        - required change: delegate to `GitLabClient.getDiscussions()`, filter to text diff discussions only.
      - `canUserComment`
        - required change: delegate to `GitLabClient.getMrPermissions()`.
      - `createDiffNote`
        - required change: build MR GQL ID (`gid://gitlab/MergeRequest/<id>`) and delegate to `GitLabClient.createDiffNote()`.
      - `createNote`
        - required change: build MR GQL ID and delegate to `GitLabClient.createNote()`.
      - `deleteNote`
        - required change: delegate to `GitLabClient.deleteNote()`.
      - `updateNoteBody`
        - required change: fetch latest note body via `GitLabClient.getMrNote()`, compare with `originalBody`, reject if mismatched (optimistic lock), then call `GitLabClient.updateNoteBody()`.
      - `setDiscussionResolved`
        - required change: delegate to `GitLabClient.setDiscussionResolved()`.
      - `getCachedMrVersion`
        - required change: return cached MR version by MR id without refetching.
      - `clearCache`
        - required change: clear MR-version cache and upstream context cache.

  **Dependencies**
  - calls `WorkspaceContext`
  - calls `GitLabClient`

  **Edge Cases**
  - Empty MR version list -> return a user-facing error item rather than crashing tree expansion.
  - `updateNoteBody` with stale `originalBody` -> throw user-friendly error explaining the concurrent edit.

- `src/sidebar/queryDefinitions.ts`

  **Role**
  - Fixed query definitions for the sidebar.

  **Change Type**
  - create

  **Exact Targets**
  - Constant:
    - `DEFAULT_QUERY_GROUPS`
      - required change: store exactly four MR query groups.
  - Function:
    - `buildReviewerQuery`
      - required change: resolve `<current_user>` to the authenticated username.

  **Dependencies**
  - used by `MergeRequestService.listGroupMergeRequests`

  **Edge Cases**
  - Reviewer query must not send `<current_user>` verbatim to GitLab.

- `src/sidebar/treeItems.ts`

  **Role**
  - Own the tree node hierarchy and node-specific behavior.

  **Change Type**
  - create

  **Exact Targets**
  - Classes:
    - `SetupActionItem`
      - required change: clickable setup node bound to `gitlabMrView.configureConnection`.
    - `MessageItem`
      - required change: inert tree item for configuration and API errors.
    - `MrQueryGroupItem`
      - `getChildren`
        - required change: fetch query results and wrap them as `MergeRequestItem` nodes.
    - `MergeRequestItem`
      - `getTreeItem`
        - required change: label format `!iid · title`, avatar icon when present.
      - `createOverviewItem`
        - required change: child item titled `Overview` bound to `gitlabMrView.openOverview`.
      - `getChildren`
        - required change: fetch latest diff version, initialize comment threads, and return overview first, then changed-file items.
      - `initializeComments`
        - required change: load discussions, check permissions, borrow comment controller, create VS Code comment threads with `GitLabCommentThread`, return list of URIs with comments.
      - `createChangedFileItems`
        - required change: choose folder-tree or flat-file structure using `ChangedFolderItem`; pass `hasComments` to each item.
    - `ChangedFolderItem`
      - required change: collapse single-child folder chains exactly once per level.
    - `ChangedFileItem`
      - required change: build diff command arguments using review URIs and readable titles; show comment indicator when `hasComments` is true.

  **Dependencies**
  - calls `toReviewUri` from `src/review/reviewUri.ts`
  - calls `MergeRequestService.getLatestDiffVersion`
  - calls `MergeRequestService.getDiscussions`
  - calls `MergeRequestService.canUserComment`
  - calls `CommentControllerProvider.borrowCommentController` from `src/comments/commentControllerProvider.ts`
  - instantiates `GitLabCommentThread` from `src/comments/gitlabCommentThread.ts`
  - instantiates `CommentingRangeProvider` from `src/comments/commentingRangeProvider.ts`
  - calls `pathFromPosition`, `commitFromPosition`, `commentRangeFromPosition` from `src/comments/positionParser.ts`

  **Edge Cases**
  - Added file -> empty base URI
  - Deleted file -> empty head URI
  - Renamed file -> use `old_path` and `new_path`
  - Image diff -> unsupported-image command, not `vscode.diff`
  - Discussion on file that was subsequently deleted or renamed -> skip or show warning
  - MR with no discussions -> no comment controller created (but user can still comment if they have permission)

- `src/sidebar/mrTreeProvider.ts`

  **Role**
  - Bridge between VS Code's tree API and the MR tree item model.

  **Change Type**
  - create

  **Exact Targets**
  - Class:
    - `MrTreeProvider`
      - `getChildren`
        - required change: return setup nodes when configuration is missing, else return fixed query-group nodes.
      - `getTreeItem`
        - required change: unwrap tree nodes to VS Code tree items.
      - `refresh`
        - required change: fire the event emitter.
      - `resetCaches`
        - required change: clear service/context caches before refresh.

  **Dependencies**
  - uses `MergeRequestService`
  - uses tree items from `src/sidebar/treeItems.ts`

  **Edge Cases**
  - Authentication failure must render a message item rather than rejecting the whole tree.

- `src/webview/mrOverviewPanel.ts`

  **Role**
  - Manage MR overview panel lifecycle.

  **Change Type**
  - create

  **Exact Targets**
  - Class:
    - `MrOverviewPanel`
      - `show`
        - required change: reveal an existing MR panel or create a new one.
      - `getPanelKey`
        - required change: key panels by repository root + MR id.
      - `createOrRevealPanel`
        - required change: create a webview panel with scripts disabled.
      - `render`
        - required change: call `buildMrOverviewHtml()` with the fetched overview payload.

  **Dependencies**
  - calls `MergeRequestService.getOverviewPayload`
  - calls `buildMrOverviewHtml`

  **Edge Cases**
  - If the MR was deleted between tree load and overview open, show a clear error message and avoid leaving a blank panel.

- `src/webview/overviewHtml.ts`

  **Role**
  - Convert overview payload data into safe themed HTML.

  **Change Type**
  - create

  **Exact Targets**
  - Functions:
    - `buildMrOverviewHtml`
      - required change: inject CSS URI and render all sections.
    - `renderMarkdown`
      - required change: render markdown safely via `markdown-it`.
    - `renderTimeline`
      - required change: render notes and label events in ascending chronological order.

  **Dependencies**
  - depends on `markdown-it`
  - reads `media/overview.css`

  **Edge Cases**
  - Empty description -> render an explicit empty state instead of blank space.
  - No notes/label events -> render `No activity yet.`

- `media/overview.css`

  **Role**
  - Theme-aware styling for the overview panel.

  **Change Type**
  - create

  **Exact Targets**
  - CSS blocks:
    - `.header`
    - `.meta-grid`
    - `.labels`
    - `.description`
    - `.timeline`
    - `.timeline-item`

  **Dependencies**
  - loaded by `buildMrOverviewHtml`

  **Edge Cases**
  - Must use VS Code theme variables only.

- `src/review/reviewUri.ts`

  **Role**
  - Encode diff-file identity into URIs that VS Code can diff.

  **Change Type**
  - create

  **Exact Targets**
  - Constant:
    - `REVIEW_URI_SCHEME`
  - Functions:
    - `toReviewUri`
    - `fromReviewUri`
    - `isEmptyReviewUri`

  **Dependencies**
  - used by `ChangedFileItem` and `ReviewContentProvider`

  **Edge Cases**
  - Empty-file URIs must survive a round trip through `fromReviewUri()`.

- `src/git/localGit.ts`

  **Role**
  - Read blob content from local git for diff rendering.

  **Change Type**
  - create

  **Exact Targets**
  - Function:
    - `readFileAtCommit`
      - required change: return the file text at a specific commit and relative path.

  **Dependencies**
  - used by `ReviewContentProvider`

  **Edge Cases**
  - Missing blob or path should return `undefined`, not throw.

- `src/review/reviewContentProvider.ts`

  **Role**
  - Feed text documents for MR diffs.

  **Change Type**
  - create

  **Exact Targets**
  - Class:
    - `ReviewContentProvider`
      - `provideTextDocumentContent`
        - required change: decode review URI, short-circuit empty files, try local git, then fall back to GitLab API.

  **Dependencies**
  - calls `fromReviewUri` and `isEmptyReviewUri`
  - calls `readFileAtCommit`
  - calls `MergeRequestService.getReviewFileContent`

  **Edge Cases**
  - Binary files are filtered earlier and should not reach this provider.

- `src/gitlab/mergeRequestService.test.ts`

  **Role**
  - Verify service-level API composition.

  **Change Type**
  - create

  **Exact Targets**
  - Tests:
    - `expands_current_user_for_review_requested_query`
    - `merges_notes_and_label_events_in_ascending_order`
    - `loads_latest_diff_version_from_versions_endpoint`

  **Dependencies**
  - tests `MergeRequestService`

  **Edge Cases**
  - Reviewer placeholder expansion and empty note arrays.

- `src/sidebar/mrTreeProvider.test.ts`

  **Role**
  - Verify tree shape and configuration states.

  **Change Type**
  - create

  **Exact Targets**
  - Tests:
    - `shows_setup_item_when_connection_is_incomplete`
    - `returns_fixed_query_groups_when_connection_is_valid`
    - `returns_overview_then_changed_files_for_merge_request_item`

  **Dependencies**
  - tests `MrTreeProvider` and `MergeRequestItem`

  **Edge Cases**
  - MR with no changed files still returns `Overview`.

- `src/review/reviewUri.test.ts`

  **Role**
  - Verify URI round-trip correctness.

  **Change Type**
  - create

  **Exact Targets**
  - Tests:
    - `round_trips_review_uri`
    - `treats_missing_path_or_commit_as_empty_file_uri`

  **Dependencies**
  - tests `src/review/reviewUri.ts`

  **Edge Cases**
  - Added-file and deleted-file empty-side URIs.

- `src/review/reviewContentProvider.test.ts`

  **Role**
  - Verify diff content resolution order.

  **Change Type**
  - create

  **Exact Targets**
  - Tests:
    - `returns_empty_string_for_empty_review_uri`
    - `uses_local_git_content_before_api_fallback`
    - `falls_back_to_gitlab_raw_file_api_when_local_git_misses`

  **Dependencies**
  - tests `ReviewContentProvider`

  **Edge Cases**
  - API fallback after local miss.

- `src/webview/mrOverviewPanel.test.ts`

  **Role**
  - Verify overview panel lifecycle and rendering.

  **Change Type**
  - create

  **Exact Targets**
  - Tests:
    - `reuses_panel_for_same_merge_request`
    - `renders_title_description_and_timeline_sections`

  **Dependencies**
  - tests `MrOverviewPanel` and `buildMrOverviewHtml`

  **Edge Cases**
  - MR with no description or no timeline events.

- `test/integration/mr_view_flow.test.ts`

  **Role**
  - Guard the narrowest end-to-end MR browsing and commenting flow.

  **Change Type**
  - create

  **Exact Targets**
  - Tests:
    - `expands_query_group_opens_overview_and_opens_diff`
    - `creates_comment_on_new_side_and_verifies_thread_creation`

  **Dependencies**
  - exercises tree provider, overview command, diff command, and comment system together

  **Edge Cases**
  - Ensure the diff title includes the MR iid.
  - Ensure comment thread is created at correct line position.

- `src/comments/commentControllerProvider.ts`

  **Role**
  - Manage lifecycle of VS Code comment controllers (one per MR).

  **Change Type**
  - create

  **Exact Targets**
  - Class:
    - `CommentControllerProvider`
      - `borrowCommentController`
        - required change: dispose existing controller for same MR reference, create new one with ID `gitlab-mr-view-${mrReference}`, assign `commentingRangeProvider` immediately.
      - `disposeAll`
        - required change: dispose all active controllers on tree refresh.

  **Dependencies**
  - used by `MergeRequestItem.initializeComments`

  **Edge Cases**
  - Opening same MR twice must not produce duplicate comment controllers.

- `src/comments/commentingRangeProvider.ts`

  **Role**
  - Define which lines are commentable in diff editors.

  **Change Type**
  - create

  **Exact Targets**
  - Class:
    - `CommentingRangeProvider`
      - `provideCommentingRanges`
        - required change: for old side, return full file range; for new side, return only added lines computed from diff hunks.

  **Dependencies**
  - uses `fromReviewUri` from `src/review/reviewUri.ts`
  - uses `getAddedLinesForFile` from `src/comments/diffLineCount.ts`

  **Edge Cases**
  - Non-review-URI documents -> empty ranges.
  - URI for different MR -> empty ranges.
  - Document with trailing empty line -> exclude from old-side range.

- `src/comments/diffLineCount.ts`

  **Role**
  - Parse unified diff hunks to identify commentable lines.

  **Change Type**
  - create

  **Exact Targets**
  - Functions:
    - `getAddedLinesForFile`
      - required change: parse diff hunks from MR version, return line numbers of added lines.
    - `getNewLineForOldUnchangedLine`
      - required change: compute new-side line number for unchanged lines on old side (needed for creating comments on unchanged lines).
    - `parseHunks`
      - required change: parse `@@ -a,b +c,d @@` headers and classify lines by prefix.

  **Dependencies**
  - used by `CommentingRangeProvider` and `discussionCommands.createComment`

  **Edge Cases**
  - Diff with multiple hunks must connect inter-hunk gaps as unchanged lines.
  - File with no diff hunks -> empty result.
  - `getNewLineForOldUnchangedLine` for lines beyond hunk range -> return `undefined`.

- `src/comments/gitlabCommentThread.ts`

  **Role**
  - Bridge between VS Code comment thread and GitLab discussion state.

  **Change Type**
  - create

  **Exact Targets**
  - Class:
    - `GitLabCommentThread`
      - constructor:
        - required change: populate `vsThread.comments` with `GitLabComment` instances, set `collapsibleState`, `canReply`, and `contextValue`.
      - `toggleResolved`
        - required change: call `service.setDiscussionResolved()`, flip internal state, update thread context.
      - `deleteComment`
        - required change: call `service.deleteNote()`, remove from thread, dispose if empty.
      - `startEdit`
        - required change: switch comment to `Editing` mode, set body to plain text.
      - `cancelEdit`
        - required change: switch comment back to `Preview` mode, re-render body.
      - `submitEdit`
        - required change: call `service.updateNoteBody()` with optimistic lock params, mark body as submitted.
      - `reply`
        - required change: call `service.createNote()` with `replyId`, append new `GitLabComment`.

  **Dependencies**
  - calls `MergeRequestService.setDiscussionResolved`
  - calls `MergeRequestService.deleteNote`
  - calls `MergeRequestService.updateNoteBody`
  - calls `MergeRequestService.createNote`
  - creates `GitLabComment` instances

  **Edge Cases**
  - User without `resolveNote` permission -> no resolve/unresolve context value set.
  - User without `createNote` permission -> `canReply = false`.
  - Deleting last comment in thread -> dispose thread.
  - Optimistic lock failure on edit -> throw user-friendly error preserving the draft.

- `src/comments/gitlabComment.ts`

  **Role**
  - Map a GitLab diff note to a VS Code Comment object.

  **Change Type**
  - create

  **Exact Targets**
  - Class:
    - `GitLabComment`
      - `contextValue`
        - required change: return `synced-comment;canAdmin` when user has `adminNote` permission, else `synced-comment`.
      - `author`
        - required change: return author name and avatar URI.
      - `renderBody`
        - required change: convert suggestion blocks to Markdown diff format.
      - `fromGqlNote`
        - required change: static factory creating a Preview-mode comment with rendered body.
  - Constants:
    - `SYNCED_COMMENT_CONTEXT = 'synced-comment'`
    - `FAILED_COMMENT_CONTEXT = 'failed-comment'`

  **Dependencies**
  - used by `GitLabCommentThread`

  **Edge Cases**
  - Note with no avatar URL -> `iconPath` is undefined.
  - Suggestion block regex must handle multi-line suggestions.

- `src/comments/discussionCommands.ts`

  **Role**
  - Command handlers for all comment interactions.

  **Change Type**
  - create

  **Exact Targets**
  - Functions:
    - `createComment`
      - required change: dispatch to `createNewComment` (new discussion) or `thread.reply()` (existing thread) based on thread state.
    - `toggleResolved`
      - required change: get `GitLabCommentThread` from first comment and call `toggleResolved()`.
    - `deleteComment`
      - required change: show modal confirmation, then call `thread.deleteComment()`.
    - `editComment`
      - required change: call `thread.startEdit()`.
    - `cancelEdit`
      - required change: call `thread.cancelEdit()`.
    - `submitEdit`
      - required change: call `thread.submitEdit()`.
    - `cancelFailedComment`
      - required change: dispose the thread.
    - `retryFailedComment`
      - required change: extract body from failed comment and call `createComment()`.

  **Dependencies**
  - calls `MergeRequestService.createDiffNote`
  - calls `MergeRequestService.getCachedMrVersion`
  - calls `fromReviewUri` from `src/review/reviewUri.ts`
  - calls `getNewLineForOldUnchangedLine` from `src/comments/diffLineCount.ts`
  - uses `GitLabCommentThread` and `GitLabComment`

  **Edge Cases**
  - New comment on old-side unchanged line must compute the `newLine` via `getNewLineForOldUnchangedLine`.
  - Diff file with empty `diff` text (too large) -> throw user-friendly error.
  - API failure during new comment creation -> show failed comment in-place with retry/cancel.
  - User cancels delete confirmation -> no action.

- `src/comments/positionParser.ts`

  **Role**
  - Convert GitLab note position objects to VS Code URIs and ranges.

  **Change Type**
  - create

  **Exact Targets**
  - Functions:
    - `pathFromPosition`
      - required change: return `oldPath` when `oldLine` is set, else `newPath`.
    - `commitFromPosition`
      - required change: return `diffRefs.baseSha` when `oldLine` is set, else `diffRefs.headSha`.
    - `commentRangeFromPosition`
      - required change: convert 1-based GitLab line to 0-based VS Code Position, return single-line Range.

  **Dependencies**
  - used by `MergeRequestItem.initializeComments`

  **Edge Cases**
  - Position with `oldLine: null` and `newLine: number` -> new-side position.
  - Position with `oldLine: number` and `newLine: null` -> old-side position.

- `src/comments/gitlabCommentThread.test.ts`

  **Role**
  - Verify comment thread lifecycle and API interactions.

  **Change Type**
  - create

  **Exact Targets**
  - Tests:
    - `populates_vs_thread_with_comments_from_discussion`
    - `toggleResolved_calls_service_and_updates_context`
    - `deleteComment_removes_comment_and_disposes_empty_thread`
    - `reply_appends_new_comment_to_thread`
    - `submitEdit_rejects_when_body_changed_since_last_view`

  **Dependencies**
  - tests `GitLabCommentThread`

  **Edge Cases**
  - Thread with single comment, deleted -> disposed.

- `src/comments/gitlabComment.test.ts`

  **Role**
  - Verify comment model behavior.

  **Change Type**
  - create

  **Exact Targets**
  - Tests:
    - `contextValue_includes_canAdmin_when_user_has_permission`
    - `renderBody_converts_suggestion_blocks_to_markdown_diff`

  **Dependencies**
  - tests `GitLabComment`

  **Edge Cases**
  - Suggestion with multiple lines.

- `src/comments/discussionCommands.test.ts`

  **Role**
  - Verify command handler dispatch logic.

  **Change Type**
  - create

  **Exact Targets**
  - Tests:
    - `createComment_creates_new_discussion_with_correct_position`
    - `createComment_replies_to_existing_thread`
    - `createComment_shows_failed_comment_on_api_error`
    - `deleteComment_shows_confirmation_and_delegates`

  **Dependencies**
  - tests `discussionCommands`

  **Edge Cases**
  - Failed comment retry scenario.

- `src/comments/commentingRangeProvider.test.ts`

  **Role**
  - Verify commenting range computation.

  **Change Type**
  - create

  **Exact Targets**
  - Tests:
    - `returns_full_range_for_old_side_document`
    - `returns_only_added_lines_for_new_side_document`
    - `returns_empty_for_non_review_uri_scheme`

  **Dependencies**
  - tests `CommentingRangeProvider`

  **Edge Cases**
  - Document with no added lines.

- `src/comments/diffLineCount.test.ts`

  **Role**
  - Verify diff hunk parsing.

  **Change Type**
  - create

  **Exact Targets**
  - Tests:
    - `getAddedLinesForFile_returns_added_line_numbers`
    - `getNewLineForOldUnchangedLine_maps_correctly`
    - `getNewLineForOldUnchangedLine_returns_undefined_beyond_hunk`

  **Dependencies**
  - tests `diffLineCount`

  **Edge Cases**
  - Multi-hunk diffs, empty diffs.

---

## Pseudo-Implementation (TypeScript Guidance)

```ts
// src/sidebar/mrTreeProvider.ts

export class MrTreeProvider implements vscode.TreeDataProvider<MrTreeNode> {
  public constructor(
    private readonly connectionStore: ConnectionStore,
    private readonly mergeRequestService: MergeRequestService,
    private readonly commentControllerProvider: CommentControllerProvider,
  ) {}

  public async getChildren(item?: MrTreeNode): Promise<MrTreeNode[]> {
    const settings = getExtensionSettings();
    const validation = validateExtensionSettings(settings);
    const token = await this.connectionStore.getToken();

    if (!validation.ok || !token) {
      return [
        new SetupActionItem(),
        new MessageItem('Configure instance URL, project path, and PAT.'),
      ];
    }

    if (!item) {
      return DEFAULT_QUERY_GROUPS.map(group => new MrQueryGroupItem(group));
    }

    if (item instanceof MrQueryGroupItem) {
      const mergeRequests = await this.mergeRequestService.listGroupMergeRequests(item.group);
      return mergeRequests.map(mr => new MergeRequestItem(mr));
    }

    if (item instanceof MergeRequestItem) {
      const version = await this.mergeRequestService.getLatestDiffVersion(item.mr);
      const urisWithComments = await item.initializeComments(
        version,
        this.commentControllerProvider,
        this.mergeRequestService,
      );
      const changedItems = item.createChangedFileItems(version, urisWithComments);
      return [item.createOverviewItem(), ...changedItems];
    }

    return [];
  }
}
```

```ts
// src/comments/gitlabCommentThread.ts

export class GitLabCommentThread {
  #resolved: boolean;
  #vsThread: vscode.CommentThread;
  #discussion: TextDiffDiscussion;
  #service: MergeRequestService;
  #mr: MergeRequestSummary;

  constructor(
    vsThread: vscode.CommentThread,
    discussion: TextDiffDiscussion,
    service: MergeRequestService,
    mr: MergeRequestSummary,
  ) {
    this.#vsThread = vsThread;
    this.#discussion = discussion;
    this.#service = service;
    this.#mr = mr;

    // Populate comments
    this.#vsThread.comments = discussion.notes.map(note =>
      GitLabComment.fromGqlNote(note, this),
    );
    this.#vsThread.collapsibleState = vscode.CommentThreadCollapsibleState.Expanded;
    this.#vsThread.canReply = discussion.notes[0]?.userPermissions.createNote ?? false;
    this.#resolved = discussion.resolved;
    this.updateThreadContext();
  }

  async toggleResolved(): Promise<void> {
    await this.#service.setDiscussionResolved(this.#discussion.replyId, !this.#resolved);
    this.#resolved = !this.#resolved;
    this.updateThreadContext();
  }

  async deleteComment(comment: GitLabComment): Promise<void> {
    await this.#service.deleteNote(comment.id);
    this.#vsThread.comments = this.#vsThread.comments.filter(c =>
      c instanceof GitLabComment ? c.id !== comment.id : true,
    );
    if (this.#vsThread.comments.length === 0) {
      this.#vsThread.dispose();
    }
  }

  async submitEdit(comment: GitLabComment): Promise<void> {
    await this.#service.updateNoteBody(
      comment.id,
      comment.getBodyAsText(),
      comment.gqlNote.body,
      this.#mr,
    );
    this.changeOneComment(comment.id, c =>
      c.markBodyAsSubmitted().withMode(vscode.CommentMode.Preview),
    );
  }

  async reply(text: string): Promise<void> {
    const note = await this.#service.createNote(
      this.#mr.id,
      text,
      this.#discussion.replyId,
    );
    this.#vsThread.comments = [
      ...this.#vsThread.comments,
      GitLabComment.fromGqlNote(note, this),
    ];
  }

  private updateThreadContext(): void {
    const firstNote = this.#discussion.notes[0];
    if (this.#discussion.resolvable && firstNote?.userPermissions.resolveNote) {
      this.#vsThread.contextValue = this.#resolved ? 'resolved' : 'unresolved';
    }
  }

  private changeOneComment(id: string, fn: (c: GitLabComment) => GitLabComment): void {
    this.#vsThread.comments = this.#vsThread.comments.map(c =>
      c instanceof GitLabComment && c.id === id ? fn(c) : c,
    );
  }
}
```

```ts
// src/comments/discussionCommands.ts

const createNewComment = async (
  text: string,
  thread: vscode.CommentThread,
  service: MergeRequestService,
): Promise<GitLabCommentThread> => {
  const { path, commit, repositoryRoot, mrId, projectId } = fromReviewUri(thread.uri);
  const mrVersion = service.getCachedMrVersion(mrId);
  assert(mrVersion, 'MR version must be cached before commenting');

  const isOld = commit === mrVersion.base_commit_sha;
  const diff = findFileInDiffs(mrVersion.diffs, isOld ? { oldPath: path } : { newPath: path });
  assert(diff, 'Could not find diff file for comment');

  if (diff.diff === '') {
    throw new Error('Cannot comment: diff is too large');
  }

  const lineNumber = thread.range.start.line + 1; // VS Code 0-based -> GitLab 1-based
  const positionFragment = isOld
    ? {
        oldLine: lineNumber,
        newLine: getNewLineForOldUnchangedLine(mrVersion, path!, lineNumber),
      }
    : { newLine: lineNumber };

  const discussion = await service.createDiffNote(mrId, text, {
    baseSha: mrVersion.base_commit_sha,
    headSha: mrVersion.head_commit_sha,
    startSha: mrVersion.start_commit_sha,
    paths: { oldPath: diff.old_path, newPath: diff.new_path },
    ...positionFragment,
  });

  // Get the MR summary from service context
  const mr = { id: mrId, project_id: projectId } as MergeRequestSummary;
  return new GitLabCommentThread(thread, discussion, service, mr);
};

export const createComment = async ({
  text,
  thread,
}: { text: string; thread: vscode.CommentThread }): Promise<void> => {
  const firstComment = thread.comments[0];

  if (!firstComment || firstComment.contextValue?.match(FAILED_COMMENT_CONTEXT)) {
    try {
      await createNewComment(text, thread, service);
    } catch (e) {
      // Show failed comment in-place for retry
      thread.comments = [createFailedComment(text, thread)];
      thread.canReply = false;
      throw e;
    }
    return;
  }

  // Reply to existing thread
  assert(firstComment instanceof GitLabComment);
  await firstComment.thread.reply(text);
};
```

```ts
// src/comments/commentingRangeProvider.ts

export class CommentingRangeProvider implements vscode.CommentingRangeProvider {
  constructor(
    private mrId: number,
    private projectId: number,
    private mrVersion: MergeRequestVersion,
  ) {}

  provideCommentingRanges(document: vscode.TextDocument): vscode.Range[] {
    const { uri } = document;
    if (uri.scheme !== REVIEW_URI_SCHEME) return [];

    const params = fromReviewUri(uri);
    if (params.mrId !== this.mrId || params.projectId !== this.projectId || !params.path) {
      return [];
    }

    const isOldSide = params.commit === this.mrVersion.base_commit_sha;
    if (isOldSide) {
      // Allow commenting on any line on the old side
      const endLine = document.lineAt(document.lineCount - 1).isEmptyOrWhitespace
        ? document.lineCount - 2
        : document.lineCount - 1;
      return [new vscode.Range(0, 0, endLine, 0)];
    }

    // New side: only added lines
    const addedLines = getAddedLinesForFile(this.mrVersion, params.path);
    return addedLines.map(l =>
      new vscode.Range(l - 1, 0, l - 1, 0),
    );
  }
}
```

```ts
// src/review/reviewContentProvider.ts

export class ReviewContentProvider implements vscode.TextDocumentContentProvider {
  public constructor(
    private readonly mergeRequestService: MergeRequestService,
  ) {}

  public async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    const params = fromReviewUri(uri);

    if (isEmptyReviewUri(uri)) {
      return '';
    }

    const local = await readFileAtCommit(
      params.repositoryRoot,
      params.path!,
      params.commit!,
    );

    if (local !== undefined) {
      return local;
    }

    return this.mergeRequestService.getReviewFileContent({
      projectId: params.projectId,
      path: params.path!,
      commit: params.commit!,
    });
  }
}
```

```ts
// src/webview/mrOverviewPanel.ts

export class MrOverviewPanel {
  private readonly openPanels = new Map<string, vscode.WebviewPanel>();

  public constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly mergeRequestService: MergeRequestService,
  ) {}

  public async show(mr: MergeRequestSummary): Promise<void> {
    const panelKey = this.getPanelKey(mr);
    const existingPanel = this.openPanels.get(panelKey);

    if (existingPanel) {
      existingPanel.reveal(vscode.ViewColumn.One);
      return;
    }

    const payload = await this.mergeRequestService.getOverviewPayload(mr);
    const panel = this.createOrRevealPanel(mr);

    panel.html = buildMrOverviewHtml(panel.webview, this.extensionUri, payload);
    panel.onDidDispose(() => this.openPanels.delete(panelKey));

    this.openPanels.set(panelKey, panel);
  }

  private getPanelKey(mr: MergeRequestSummary): string {
    return `${mr.projectId}:${mr.id}`;
  }
}
```

---

## Verification

### Automated

- Test file: `src/gitlab/mergeRequestService.test.ts`
  - Add test `expands_current_user_for_review_requested_query` -> expected result: outgoing query uses the real username, not `<current_user>`.
- Test file: `src/sidebar/mrTreeProvider.test.ts`
  - Add test `returns_overview_then_changed_files_for_merge_request_item` -> expected result: child 0 is `Overview`, remaining children are diff items.
  - Add test `initializes_comment_threads_when_expanding_mr` -> expected result: comment threads are created at correct URIs with correct ranges.
- Test file: `src/review/reviewContentProvider.test.ts`
  - Add test `uses_local_git_content_before_api_fallback` -> expected result: GitLab raw-file API is not called when local git succeeds.
- Test file: `src/webview/mrOverviewPanel.test.ts`
  - Add test `reuses_panel_for_same_merge_request` -> expected result: `createWebviewPanel` is called once for repeated opens of the same MR.
- Test file: `src/comments/gitlabCommentThread.test.ts`
  - Add test `populates_vs_thread_with_comments_from_discussion` -> expected result: thread.comments matches discussion notes count.
  - Add test `toggleResolved_calls_service_and_updates_context` -> expected result: service method called with negated resolved state.
  - Add test `reply_appends_new_comment_to_thread` -> expected result: thread.comments length increases by 1.
  - Add test `submitEdit_rejects_when_body_changed_since_last_view` -> expected result: throws user-friendly error.
- Test file: `src/comments/discussionCommands.test.ts`
  - Add test `createComment_creates_new_discussion_with_correct_position` -> expected result: `createDiffNote` called with correct `baseSha`, `headSha`, `startSha`, `paths`, and line numbers.
  - Add test `createComment_replies_to_existing_thread` -> expected result: `reply()` called on existing `GitLabCommentThread`.
  - Add test `createComment_shows_failed_comment_on_api_error` -> expected result: thread.comments[0].contextValue matches `failed-comment`.
- Test file: `src/comments/commentingRangeProvider.test.ts`
  - Add test `returns_full_range_for_old_side_document` -> expected result: single range spanning entire file.
  - Add test `returns_only_added_lines_for_new_side_document` -> expected result: ranges match parsed added lines.
- Test file: `src/comments/diffLineCount.test.ts`
  - Add test `getAddedLinesForFile_returns_added_line_numbers` -> expected result: correct line numbers extracted from hunk.
  - Add test `getNewLineForOldUnchangedLine_maps_correctly` -> expected result: mapped line matches expected offset.
- Test file: `test/integration/mr_view_flow.test.ts`
  - Add test `expands_query_group_opens_overview_and_opens_diff` -> expected result: one overview panel and one `vscode.diff` call with correctly encoded review URIs.
  - Add test `creates_comment_on_new_side_and_verifies_thread_creation` -> expected result: `createDiffNote` called and `GitLabCommentThread` instantiated.

### Manual

- Command:
  ```bash
  npm install
  npm run compile
  npm test
  ```
  - Expected result:
    - TypeScript compiles without errors.
    - Unit and integration tests pass.

- Command:
  ```bash
  curl --header "PRIVATE-TOKEN: <token>" "<instance-url>/api/v4/projects/<url-encoded-project-path>/merge_requests?scope=assigned_to_me&state=opened"
  ```
  - Expected result:
    - Returns MR list JSON for the configured project.

- Command:
  ```bash
  curl --header "PRIVATE-TOKEN: <token>" "<instance-url>/api/v4/projects/<project-id>/merge_requests/<mr-iid>/versions"
  ```
  - Expected result:
    - Returns at least one version object for MRs with diffs.

- GraphQL verification:
  ```bash
  curl --header "Authorization: Bearer <token>" \
       --header "Content-Type: application/json" \
       --data '{"query":"query { project(fullPath: \"<namespace/project>\") { mergeRequest(iid: \"<iid>\") { discussions { nodes { replyId resolved notes { nodes { id body position { positionType oldLine newLine } } } } } } } }"}' \
       "<instance-url>/api/graphql"
  ```
  - Expected result:
    - Returns discussions with notes, positions, and reply IDs.

- Manual VS Code flow:
  - Run the extension in an Extension Development Host.
  - Execute `GitLab MR View: Configure Connection`.
  - Open the `GitLab MR View` activity bar container.
  - Expand `Assigned to me`.
  - Expand one MR.
  - Click `Overview`.
  - Click one changed file.
  - Expected result:
    - Overview panel renders title, metadata, description, and timeline.
    - Diff editor opens with the correct title `<filename> (!<iid>)`.
    - Existing comments appear as inline comment threads at correct line positions.
    - Comment gutter indicators appear on lines with existing comments.
    - Clicking the "+" icon on an added line opens the comment input.
    - Typing and submitting creates a new discussion visible in the diff.
    - Replying to an existing thread appends the reply.
    - Edit/delete buttons appear on own comments.
    - Resolve/unresolve buttons appear on resolvable threads.

### Regression

- Ensure added files render with an empty base side in the diff editor.
- Ensure deleted files render with an empty head side in the diff editor.
- Ensure renamed files use `old_path` and `new_path` correctly.
- Ensure image diffs do not attempt to open `vscode.diff`.
- Ensure multi-root workspaces without `repositoryRoot` do not pick a repository silently.
- Ensure comment threads do not duplicate when expanding the same MR twice.
- Ensure deleting the last comment in a thread disposes the thread.
- Ensure editing a comment that was concurrently modified shows an error but preserves the user's draft.
- Ensure users without `createNote` permission see comments but cannot reply or create new ones.
- Ensure comment commands are hidden from the command palette.

---

## Options Considered

- Option A - Port the official extension's MR stack almost verbatim.
  - Pros:
    - Closest feature parity.
    - Easier one-to-one mapping from the current repository.
  - Cons:
    - Pulls in account management, project selection, and more API surfaces than requested.
    - Much larger implementation and test burden.

- Option B - Build a single-repo, PAT-based MR browser with inline comments that preserves the official UX shape.
  - Pros:
    - Matches the desired feature slice: sidebar list + overview + changed-file diff + inline comments.
    - Removes OAuth, multi-repo, and project-selection complexity.
    - Uses the same comment controller pattern as the official extension (proven UX).
  - Cons:
    - Not full feature-parity with the official extension.
    - Uses fixed query groups instead of fully configurable custom queries.
    - Requires both REST and GraphQL (comments use GraphQL mutations).

---

## Chosen Option

- Option B - Build a single-repo, PAT-based MR browser with inline comments that preserves the official UX shape.
  - Reason:
    - This matches the selected scope: sidebar list + overview + changed-file diff + inline comments, without the weight of the full official extension.

---

## Decisions

- Build this as a brand new standalone extension project; do not depend on this repository's source tree at runtime.
- Use this repository only as a behavior reference and API/reference-implementation guide, not as a copy-paste baseline.
- Use a single configured repo/project instead of the official extension's multi-repo/project-selection system.
- Store the PAT in SecretStorage, not in settings.
- Keep the tree shape `query group -> merge request -> overview + changed files`.
- Keep the diff implementation based on a custom review URI scheme.
- Use REST for list/detail operations and GraphQL for comment mutations (matching the official extension's pattern).
- Render overview HTML in the extension host with `markdown-it`; do not add a webview framework.
- Port the comment controller pattern: one controller per MR, commenting ranges restricted to diff lines, comment threads positioned at review URIs.
- Use the same optimistic locking pattern for comment edits (fetch latest note body before update).
- Comment commands are hidden from the command palette and only appear in comment menus.
- Only support text-position comments; image-position comments are excluded from the first version.
- The `graphql-request` library or plain `fetch` with POST to `/api/graphql` is acceptable for GraphQL calls.

---

## Further Considerations

1. If users later ask for a command-palette shortcut to the current branch's MR, add it as a thin command over `MergeRequestService` without reintroducing the official extension's current-branch provider.
2. If users later ask for configurable MR query groups, add a constrained settings-based query definition format instead of porting the official extension's full custom-query system.
3. If users later ask for image-position comments, add them as a separate phase by extending the position parser and comment system.
4. If users ask for suggestion application (applying code suggestions directly), consider adding a command that patches the working tree file, but this requires write access to the local repo.
5. Consider adding a "mark as viewed" indicator on changed files that the user has already reviewed, stored in extension global state.