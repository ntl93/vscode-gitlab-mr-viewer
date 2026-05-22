# GitLab MR View User Manual

End-user guide for installing, configuring, and using the `GitLab MR View` VS Code extension.

For developer and architecture documentation, see `README.md`.

**What The Extension Does**

`GitLab MR View` lets you work with GitLab merge requests directly in VS Code.

Main features:

- browse merge requests in a sidebar
- open a merge request overview panel
- open changed-file diffs
- read inline review discussions on diff lines
- create new diff comments
- reply to existing threads
- edit or delete your own comments
- resolve or unresolve threads

**Requirements**

- VS Code 1.85 or newer
- access to a GitLab project
- a GitLab Personal Access Token
- a local clone of the repository that matches the GitLab project

Recommended token scope:

- `api`

This is the safest choice if you want both read access and comment write actions.

**Current Scope And Limits**

This extension currently supports:

- one GitLab project at a time
- one local repository at a time
- one stored token at a time
- text diff comments

It currently does not support:

- multiple project switching inside the extension
- issues or pipelines
- image diff review
- browser/open-link helper actions

**Install The Extension**

You can install it one of these ways.

**Option 1: From A VSIX File**

If someone gave you a `.vsix` package:

1. Open VS Code.
2. Open the Extensions view.
3. Open the `...` menu.
4. Choose `Install from VSIX...`.
5. Select the `.vsix` file.

Or from the terminal:

```bash
code --install-extension gitlab-mr-view-0.0.1.vsix
```

**Option 2: From A Published Marketplace Listing**

If the extension has been published, install it from the Visual Studio Marketplace or Open VSX the same way as any normal VS Code extension.

**Open The Right Workspace First**

Before configuring the extension, open the repository you want to review.

Best case:

- open the repository folder directly in VS Code

If you use a multi-root workspace:

- you will usually need to configure `repositoryRoot` explicitly during setup

**First-Time Setup**

1. Open the `GitLab MR View` activity bar section.
2. Click `Configure GitLab Connection`.
3. Enter the values in this order:
   1. optional GitLab instance URL
   2. optional repository root
   3. optional Personal Access Token

Examples:

- instance URL: `https://gitlab.com`
- repository root: `/home/me/work/my-project`

Important notes:

- the extension auto-detects `group/project` from your Git remote
- you can set `GITLAB_HOST` and `GITLAB_TOKEN` in the environment instead of entering them in the extension
- the token is stored in VS Code Secret Storage
- the token is not stored in plain settings
- if you cancel setup, the extension should leave the previous configuration unchanged

**Settings You Can Change Later**

The extension uses these settings:

- `gitlabMrView.instanceUrl`
- `gitlabMrView.repositoryRoot`

You can edit them through VS Code Settings if needed.

**Using The Sidebar**

After setup, the sidebar shows four merge request groups:

- `Assigned to me`
- `Review requested`
- `Created by me`
- `All open merge requests`

Expand a group to load merge requests.

Expand a merge request to see:

- `Overview`
- changed folders and files

**Open A Merge Request Overview**

1. Expand a merge request.
2. Click `Overview`.

The overview panel shows:

- title and state
- source and target branches
- author, assignees, reviewers
- labels
- description
- timeline entries such as notes and label changes

The overview panel is read-only.

**Open Changed Files**

1. Expand a merge request.
2. Open a changed file from the file tree.

The extension opens a VS Code diff editor using the merge request version of the file.

How file content is loaded:

- the extension first tries the local Git repository
- if that content is not available locally, it falls back to GitLab's raw file API

**Work With Inline Comments**

When a merge request is expanded, existing diff discussions are loaded into the diff view as VS Code comment threads.

**Read Existing Threads**

- open a changed file diff
- existing discussions appear on the matching lines

**Create A New Comment**

1. Open a changed file diff.
2. Hover over a commentable line.
3. Use the VS Code comments UI to add a comment.

Comment placement rules:

- on the old side of the diff, the extension allows comments across the file
- on the new side, the extension allows comments only on added lines

**Reply To A Thread**

1. Open an existing thread.
2. Type your reply.
3. Submit it through the comments UI.

**Edit Your Comment**

1. Open the comment actions menu.
2. Choose `Edit Comment`.
3. Update the text.
4. Save the edit.

The extension checks whether the server copy changed since you last saw it. If it did, the edit is rejected to avoid overwriting newer content.

**Delete Your Comment**

1. Open the comment actions menu.
2. Choose `Delete Comment`.
3. Confirm the deletion.

**Resolve Or Unresolve A Thread**

1. Open the thread title actions.
2. Choose `Resolve Thread` or `Unresolve Thread`.

These actions appear only when GitLab reports that the thread is resolvable and your user has permission.

Compatibility note for GitLab `13.9.5-ee`:

- if you resolve the last unresolved diff discussion in a merge request, the GitLab web UI may add the system note `resolved all threads`
- this wording is produced by GitLab for that merge request state change even when the extension resolves only one thread

**Retry A Failed Comment**

If creating a new discussion fails, the extension keeps the draft in the thread area.

You can then:

- retry it
- cancel it

If this happens often, refresh the sidebar and reopen the merge request before trying again.

**Refresh Data**

Use the refresh action in the sidebar title when:

- merge requests are outdated
- comments or diffs look stale
- a comment action failed after the MR had been open for a while

Refresh clears cached MR data and reloads the tree.

**Troubleshooting**

**The Sidebar Only Shows Setup Items**

Check these first:

- `instanceUrl` is set correctly
- `projectPath` is correct
- your PAT is configured

**I Use A Multi-Root Workspace**

Set `gitlabMrView.repositoryRoot` to the exact repository path you want the extension to use.

**No Merge Requests Show Up**

Possible causes:

- wrong project path
- token has insufficient access
- the query groups genuinely have no matching open merge requests

Try `All open merge requests` first.

**Comments Cannot Be Created**

Possible causes:

- your token does not have enough access
- the merge request data cache is stale
- the selected line is not commentable on the new side

Try refreshing the sidebar and reopening the merge request.

**Image Diffs Do Not Open**

This is expected. The extension currently supports text diffs only.

**The Local Repository Is Not Detected Correctly**

If you opened multiple folders or a non-root folder in VS Code, configure `gitlabMrView.repositoryRoot` explicitly.

**Security Notes**

- the extension stores your PAT in VS Code Secret Storage
- normal connection settings are stored in VS Code settings
- if your token is revoked or expired, update it by running the setup flow again

**Quick Start Summary**

1. Install the extension.
2. Open the local repository in VS Code.
3. Run `Configure GitLab Connection`.
4. Enter your GitLab URL, project path, optional repo root, and PAT.
5. Open the `GitLab MR View` sidebar.
6. Expand a merge request and start reviewing.
