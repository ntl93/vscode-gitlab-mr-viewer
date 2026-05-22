import * as vscode from 'vscode';
import { MergeRequestService } from '../gitlab/mergeRequestService';
import { MergeRequestSummary, TextDiffDiscussion } from '../gitlab/types';
import { GitLabComment } from './gitlabComment';
import { log } from '../log';

const firstNoteFrom = (discussion: TextDiffDiscussion) => {
  const note = discussion.notes[0];
  if (!note) {
    throw new Error('Discussion should contain at least one note.');
  }
  return note;
};

export class GitLabCommentThread {
  private resolved: boolean;

  constructor(
    private readonly vsThread: vscode.CommentThread,
    private discussion: TextDiffDiscussion,
    private readonly service: MergeRequestService,
    private readonly mr: MergeRequestSummary,
  ) {
    this.vsThread.comments = discussion.notes.map(note => GitLabComment.fromGqlNote(note, this));
    this.vsThread.collapsibleState = vscode.CommentThreadCollapsibleState.Expanded;
    this.vsThread.canReply = firstNoteFrom(discussion).userPermissions.createNote;
    this.resolved = discussion.resolved;
    this.updateThreadContext();
  }

  async toggleResolved(): Promise<void> {
    if (!this.resolved) {
      log.info(
        'Resolving discussion replyId=%s. On GitLab 13.9.x, the web UI may show "resolved all threads" when this closes the last unresolved discussion in the merge request.',
        this.discussion.replyId,
      );
    }
    await this.service.setDiscussionResolved(this.discussion.replyId, !this.resolved);
    this.resolved = !this.resolved;
    this.updateThreadContext();
  }

  async deleteComment(comment: GitLabComment): Promise<void> {
    await this.service.deleteNote(comment.id);
    this.vsThread.comments = this.vsThread.comments.filter(existing => {
      return !(existing instanceof GitLabComment) || existing.id !== comment.id;
    });
    if (this.vsThread.comments.length === 0) {
      this.vsThread.dispose();
    }
  }

  startEdit(comment: GitLabComment): void {
    this.changeOneComment(comment.id, existing =>
      existing.withMode(vscode.CommentMode.Editing).setOriginalBody(),
    );
  }

  cancelEdit(comment: GitLabComment): void {
    this.changeOneComment(comment.id, existing =>
      existing.withMode(vscode.CommentMode.Preview).renderBody(),
    );
  }

  async submitEdit(comment: GitLabComment): Promise<void> {
    await this.service.updateNoteBody(comment.id, comment.getBodyAsText(), comment.gqlNote.body, this.mr);
    this.changeOneComment(comment.id, existing =>
      existing.markBodyAsSubmitted().withMode(vscode.CommentMode.Preview),
    );
  }

  async reply(text: string): Promise<void> {
    log.info('reply: mrId=%d, discussionReplyId=%s, sha=%s', this.mr.id, this.discussion.replyId, this.mr.sha);
    const note = await this.service.createNote(this.mr.id, text, this.discussion.replyId, this.mr.sha);
    this.vsThread.comments = [...this.vsThread.comments, GitLabComment.fromGqlNote(note, this)];
    this.discussion = {
      ...this.discussion,
      notes: [...this.discussion.notes, note],
    };
  }

  private changeOneComment(id: string, changeFn: (comment: GitLabComment) => GitLabComment): void {
    this.vsThread.comments = this.vsThread.comments.map(comment => {
      if (comment instanceof GitLabComment && comment.id === id) {
        return changeFn(comment);
      }
      return comment;
    });
  }

  private allowedToResolve(): boolean {
    return firstNoteFrom(this.discussion).userPermissions.resolveNote;
  }

  private updateThreadContext(): void {
    if (this.discussion.resolvable && this.allowedToResolve()) {
      this.vsThread.contextValue = this.resolved ? 'resolved' : 'unresolved';
      return;
    }
    this.vsThread.contextValue = undefined;
  }
}
