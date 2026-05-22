import * as vscode from 'vscode';
import { MergeRequestService } from '../gitlab/mergeRequestService';
import { MergeRequestSummary, TextDiffDiscussion } from '../gitlab/types';
import { GitLabComment } from './gitlabComment';
import { log } from '../log';
import { inspectGitLabReferences } from './renderGitLabReferences';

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
    this.resolved = discussion.resolved;
    this.refreshReplyCapability();
    const referenceSummary = discussion.notes.reduce(
      (summary, note) => {
        const references = inspectGitLabReferences(note.body);
        summary.mentions += references.mentions.length;
        summary.labels += references.labels.length;
        return summary;
      },
      { mentions: 0, labels: 0 },
    );
    log.info(
      'Hydrating discussion replyId=%s for MR !%d: notes=%d, canReply=%s, resolved=%s, mentions=%d, labels=%d',
      discussion.replyId,
      this.mr.iid,
      discussion.notes.length,
      this.vsThread.canReply,
      this.resolved,
      referenceSummary.mentions,
      referenceSummary.labels,
    );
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
    this.refreshReplyCapability();
  }

  cancelEdit(comment: GitLabComment): void {
    this.changeOneComment(comment.id, existing =>
      existing.withMode(vscode.CommentMode.Preview).renderBody(),
    );
    this.refreshReplyCapability();
  }

  updateEditDraft(comment: GitLabComment, body: string): void {
    this.changeOneComment(comment.id, existing =>
      existing.withMode(vscode.CommentMode.Editing).withBody(body),
    );
    this.refreshReplyCapability();
  }

  async submitEdit(comment: GitLabComment): Promise<void> {
    const references = inspectGitLabReferences(comment.getBodyAsText());
    log.info(
      'submitEdit: noteId=%s, mrId=%d, textLength=%d, mentions=%d, labels=%d',
      comment.id,
      this.mr.id,
      comment.getBodyAsText().length,
      references.mentions.length,
      references.labels.length,
    );
    await this.service.updateNoteBody(comment.id, comment.getBodyAsText(), comment.gqlNote.body, this.mr);
    this.changeOneComment(comment.id, existing =>
      existing.markBodyAsSubmitted().withMode(vscode.CommentMode.Preview),
    );
    this.refreshReplyCapability();
  }

  async reply(text: string): Promise<void> {
    const references = inspectGitLabReferences(text);
    log.info(
      'reply: mrId=%d, discussionReplyId=%s, sha=%s, textLength=%d, mentions=%d [%s], labels=%d [%s]',
      this.mr.id,
      this.discussion.replyId,
      this.mr.sha,
      text.length,
      references.mentions.length,
      references.mentions.join(', '),
      references.labels.length,
      references.labels.join(', '),
    );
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

  private refreshReplyCapability(): void {
    const canCreateNote = firstNoteFrom(this.discussion).userPermissions.createNote;
    const hasEditingComment = this.vsThread.comments.some(comment => {
      return comment instanceof GitLabComment && comment.mode === vscode.CommentMode.Editing;
    });
    this.vsThread.canReply = canCreateNote && !hasEditingComment;
  }

  private updateThreadContext(): void {
    if (this.discussion.resolvable && this.allowedToResolve()) {
      this.vsThread.contextValue = this.resolved ? 'resolved' : 'unresolved';
      return;
    }
    this.vsThread.contextValue = undefined;
  }
}
