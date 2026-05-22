import * as vscode from 'vscode';
import { getDefectLabels } from '../config/settings';
import { MergeRequestService } from '../gitlab/mergeRequestService';
import { GitLabComment, FAILED_COMMENT_CONTEXT } from './gitlabComment';
import { GitLabCommentThread } from './gitlabCommentThread';
import { fromReviewUri } from '../review/reviewUri';
import { getNewLineForOldUnchangedLine, getOldLineForNewUnchangedLine } from './diffLineCount';
import { log } from '../log';
import { inspectGitLabReferences } from './renderGitLabReferences';

export interface CommentWithThread extends vscode.Comment {
  thread: vscode.CommentThread;
}

export const DRAFT_COMMENT_CONTEXT = 'draft-comment';

type DraftSource = vscode.CommentReply | CommentWithThread | GitLabComment;
type ReplyCapability = vscode.CommentThread['canReply'];

type DiscussionCommandDependencies = {
  service: MergeRequestService;
};

let dependencies: DiscussionCommandDependencies | undefined;
const draftReplyState = new WeakMap<vscode.CommentThread, ReplyCapability>();

export function initializeDiscussionCommands(deps: DiscussionCommandDependencies): void {
  dependencies = deps;
}

const getDeps = (): DiscussionCommandDependencies => {
  if (!dependencies) {
    throw new Error('Discussion commands have not been initialized.');
  }
  return dependencies;
};

const getLineNumber = (thread: vscode.CommentThread): number => {
  if (!thread.range) {
    throw new Error('Comment thread range is unavailable.');
  }
  return thread.range.start.line + 1;
};

const createFailedComment = (body: string, thread: vscode.CommentThread): CommentWithThread => ({
  author: { name: '' },
  body,
  mode: vscode.CommentMode.Editing,
  contextValue: FAILED_COMMENT_CONTEXT,
  thread,
});

const createDraftComment = (body: string, thread: vscode.CommentThread): CommentWithThread => ({
  author: { name: '' },
  body,
  mode: vscode.CommentMode.Editing,
  contextValue: DRAFT_COMMENT_CONTEXT,
  thread,
});

const isCommentReply = (value: DraftSource): value is vscode.CommentReply => 'text' in value;

const isGitLabComment = (value: DraftSource): value is GitLabComment => value instanceof GitLabComment;

const getDraftBody = (value: DraftSource): string => {
  return isCommentReply(value) ? value.text : String(value.body);
};

const getDraftThread = (value: vscode.CommentReply | CommentWithThread): vscode.CommentThread => value.thread;

const getSyncedComments = (thread: vscode.CommentThread): GitLabComment[] => {
  return thread.comments.filter((comment): comment is GitLabComment => comment instanceof GitLabComment);
};

const rememberReplyState = (thread: vscode.CommentThread): void => {
  if (!draftReplyState.has(thread)) {
    draftReplyState.set(thread, thread.canReply);
  }
};

const formatDefectLabelReference = (label: string): string => {
  return `~"${label.replace(/"/g, '\\"')}"`;
};

const appendDefectLabels = (text: string, labelReferences: readonly string[]): string => {
  const uniqueReferences = labelReferences.filter((reference, index) => {
    return labelReferences.indexOf(reference) === index;
  });
  const missingReferences = uniqueReferences.filter(reference => !text.includes(reference));
  const trimmedEnd = text.trimEnd();
  if (missingReferences.length === 0) {
    return text;
  }
  if (!trimmedEnd) {
    return missingReferences.join('\n');
  }
  return `${trimmedEnd}\n\n${missingReferences.join('\n')}`;
};

const enterDraftMode = (thread: vscode.CommentThread, body: string): void => {
  rememberReplyState(thread);
  const syncedComments = getSyncedComments(thread);
  thread.comments = syncedComments.length > 0 ? [...syncedComments, createDraftComment(body, thread)] : [createDraftComment(body, thread)];
  thread.canReply = false;
};

const addFailedCommentToThread = (text: string, thread: vscode.CommentThread): void => {
  thread.comments = [createFailedComment(text, thread)];
  thread.canReply = false;
};

const createNewComment = async (text: string, thread: vscode.CommentThread): Promise<GitLabCommentThread> => {
  const { service } = getDeps();
  const { path, commit, mrId } = fromReviewUri(thread.uri);
  log.info('createNewComment: uri=%s, path=%s, commit=%s, mrId=%d', thread.uri.toString(), path, commit, mrId);
  const mrVersion = service.getCachedMrVersion(mrId);
  const mr = service.getCachedMergeRequest(mrId);
  if (!path || !commit || !mrVersion || !mr) {
    log.error('createNewComment: missing data - path=%s, commit=%s, mrVersion=%s, mr=%s', path, commit, !!mrVersion, !!mr);
    throw new Error('The merge request diff is no longer cached. Refresh the sidebar and try again.');
  }

  const isOldSide = commit === mrVersion.base_commit_sha;
  const diff = mrVersion.diffs.find(file => (isOldSide ? file.old_path === path : file.new_path === path));
  if (!diff) {
    throw new Error('Could not match the selected line to a merge request diff file.');
  }
  if (diff.diff === '') {
    throw new Error('Creating comments is not supported for this truncated diff.');
  }

  const position = {
    baseSha: mrVersion.base_commit_sha,
    headSha: mrVersion.head_commit_sha,
    startSha: mrVersion.start_commit_sha,
    paths: {
      oldPath: diff.old_path,
      newPath: diff.new_path,
    },
    ...(isOldSide
      ? {
        oldLine: getLineNumber(thread),
        newLine: getNewLineForOldUnchangedLine(mrVersion, path, getLineNumber(thread)),
      }
      : {
        newLine: getLineNumber(thread),
        oldLine: getOldLineForNewUnchangedLine(mrVersion, path, getLineNumber(thread)),
      }),
  };

  log.info('createNewComment: position=%s', JSON.stringify(position));
  const discussion = await service.createDiffNote(mrId, text, position);
  return new GitLabCommentThread(thread, discussion, service, mr);
};

export async function toggleResolved(thread: vscode.CommentThread): Promise<void> {
  const firstComment = thread.comments[0];
  if (!(firstComment instanceof GitLabComment)) {
    throw new Error('Cannot resolve a thread without a synced comment.');
  }
  await firstComment.thread.toggleResolved();
}

export async function deleteComment(comment: GitLabComment): Promise<void> {
  const action = 'Delete';
  const selected = await vscode.window.showWarningMessage('Delete comment?', { modal: true }, action);
  if (selected !== action) {
    return;
  }
  await comment.thread.deleteComment(comment);
}

export function editComment(comment: GitLabComment): void {
  comment.thread.startEdit(comment);
}

export function cancelEdit(comment: GitLabComment): void {
  comment.thread.cancelEdit(comment);
}

export function submitEdit(comment: GitLabComment): Promise<void> {
  return comment.thread.submitEdit(comment);
}

export function cancelFailedComment(comment: CommentWithThread): void {
  comment.thread.dispose();
}

export async function retryFailedComment(comment: CommentWithThread): Promise<void> {
  await createComment({ text: String(comment.body), thread: comment.thread });
}

export async function insertDefectLabel(source: DraftSource): Promise<void> {
  const defectLabels = getDefectLabels();
  if (defectLabels.length === 0) {
    await vscode.window.showInformationMessage('No defect labels are configured for GitLab MR View.');
    return;
  }

  const selected = await vscode.window.showQuickPick(
    defectLabels.map(label => ({
      label,
      detail: formatDefectLabelReference(label),
    })),
    {
      title: 'Insert Defect Label',
      placeHolder: 'Choose one or more defect labels to append to the current inline comment draft',
      canPickMany: true,
      matchOnDescription: true,
    },
  );
  if (!selected || selected.length === 0) {
    return;
  }

  const labelReferences = selected.map(item => formatDefectLabelReference(item.label));
  if (isGitLabComment(source)) {
    const editableBody = source.mode === vscode.CommentMode.Editing ? source.getBodyAsText() : source.gqlNote.body;
    const updatedBody = appendDefectLabels(editableBody, labelReferences);
    source.thread.updateEditDraft(source, updatedBody);
    log.info(
      'insertDefectLabel(edit): noteId=%s, selectedCount=%d, selected=%s, draftLength=%d',
      source.id,
      selected.length,
      selected.map(item => item.label).join(', '),
      updatedBody.length,
    );
    return;
  }

  const thread = getDraftThread(source);
  const updatedBody = appendDefectLabels(getDraftBody(source), labelReferences);
  enterDraftMode(thread, updatedBody);
  log.info(
    'insertDefectLabel(draft): threadUri=%s, selectedCount=%d, selected=%s, draftLength=%d',
    thread.uri.toString(),
    selected.length,
    selected.map(item => item.label).join(', '),
    updatedBody.length,
  );
}

export async function submitDraftComment(comment: CommentWithThread): Promise<void> {
  const thread = comment.thread;
  const text = String(comment.body);
  const syncedComments = getSyncedComments(thread);
  const replyState = draftReplyState.get(thread) ?? true;

  thread.comments = syncedComments;
  thread.canReply = replyState;
  draftReplyState.delete(thread);

  try {
    await createComment({ text, thread });
  } catch (error) {
    if (syncedComments.length > 0 || thread.comments.length === 0) {
      enterDraftMode(thread, text);
    }
    throw error;
  }
}

export function cancelDraftComment(comment: CommentWithThread): void {
  const thread = comment.thread;
  const syncedComments = getSyncedComments(thread);
  const replyState = draftReplyState.get(thread) ?? true;
  draftReplyState.delete(thread);

  if (syncedComments.length === 0) {
    thread.dispose();
    return;
  }

  thread.comments = syncedComments;
  thread.canReply = replyState;
}

export async function createComment(args: { text: string; thread: vscode.CommentThread }): Promise<void> {
  const references = inspectGitLabReferences(args.text);
  log.info(
    'createComment submit: threadUri=%s, line=%s, textLength=%d, mentions=%d [%s], labels=%d [%s]',
    args.thread.uri.toString(),
    args.thread.range?.start.line,
    args.text.length,
    references.mentions.length,
    references.mentions.join(', '),
    references.labels.length,
    references.labels.join(', '),
  );
  const firstComment = args.thread.comments[0];
  if (!firstComment || firstComment.contextValue?.includes(FAILED_COMMENT_CONTEXT)) {
    try {
      await createNewComment(args.text, args.thread);
      return;
    } catch (error) {
      log.error('createComment failed: %s', error instanceof Error ? error.message : String(error));
      addFailedCommentToThread(args.text, args.thread);
      throw error;
    }
  }

  if (!(firstComment instanceof GitLabComment)) {
    throw new Error('Cannot reply to an unknown comment type.');
  }
  await firstComment.thread.reply(args.text);
}
