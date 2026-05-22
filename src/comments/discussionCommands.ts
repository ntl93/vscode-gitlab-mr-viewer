import * as vscode from 'vscode';
import { MergeRequestService } from '../gitlab/mergeRequestService';
import { GitLabComment, FAILED_COMMENT_CONTEXT } from './gitlabComment';
import { GitLabCommentThread } from './gitlabCommentThread';
import { fromReviewUri } from '../review/reviewUri';
import { getNewLineForOldUnchangedLine, getOldLineForNewUnchangedLine } from './diffLineCount';
import { log } from '../log';

export interface CommentWithThread extends vscode.Comment {
  thread: vscode.CommentThread;
}

type DiscussionCommandDependencies = {
  service: MergeRequestService;
};

let dependencies: DiscussionCommandDependencies | undefined;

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

export async function createComment(args: { text: string; thread: vscode.CommentThread }): Promise<void> {
  log.info('createComment called: text=%s, threadUri=%s, range=%s', args.text, args.thread.uri.toString(), args.thread.range?.start.line);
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
