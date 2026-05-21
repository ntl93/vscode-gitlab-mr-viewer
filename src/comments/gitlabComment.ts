import * as vscode from 'vscode';
import { TextDiffNote } from '../gitlab/types';
import { GitLabCommentThread } from './gitlabCommentThread';

export const SYNCED_COMMENT_CONTEXT = 'synced-comment';
export const FAILED_COMMENT_CONTEXT = 'failed-comment';

type CommentOptions = {
  mode?: vscode.CommentMode;
  body?: string | vscode.MarkdownString;
  note?: TextDiffNote;
};

const renderSuggestions = (body: string, noteUrl: string): string =>
  body.replace(/```suggestion:-\d+\+\d+\n([\s\S]*?)\n```/g, (_, suggestion) => {
    const diff = String(suggestion)
      .split('\n')
      .map((line: string) => `+ ${line}`)
      .join('\n');
    return `---\n\nSuggestion:\n\n\
\`\`\`diff\n${diff}\n\`\`\`\n\n[open suggestion on the web](${noteUrl})\n\n---`;
  });

export class GitLabComment implements vscode.Comment {
  readonly gqlNote: TextDiffNote;

  readonly thread: GitLabCommentThread;

  mode: vscode.CommentMode;

  body: string | vscode.MarkdownString;

  private constructor(
    gqlNote: TextDiffNote,
    mode: vscode.CommentMode,
    thread: GitLabCommentThread,
    body: string | vscode.MarkdownString,
  ) {
    this.gqlNote = gqlNote;
    this.mode = mode;
    this.thread = thread;
    this.body = body;
  }

  get id(): string {
    return this.gqlNote.id;
  }

  get contextValue(): string {
    return `${SYNCED_COMMENT_CONTEXT}${this.gqlNote.userPermissions.adminNote ? ';canAdmin' : ''}`;
  }

  get author(): vscode.CommentAuthorInformation {
    return {
      name: this.gqlNote.author.name,
      iconPath: this.gqlNote.author.avatarUrl ? vscode.Uri.parse(this.gqlNote.author.avatarUrl) : undefined,
    };
  }

  renderBody(): GitLabComment {
    const body = new vscode.MarkdownString(renderSuggestions(this.gqlNote.body, this.gqlNote.url));
    body.isTrusted = true;
    return this.copyWith({ body });
  }

  setOriginalBody(): GitLabComment {
    return this.copyWith({ body: this.gqlNote.body });
  }

  getBodyAsText(): string {
    return this.body instanceof vscode.MarkdownString ? this.body.value : this.body;
  }

  markBodyAsSubmitted(): GitLabComment {
    return this.copyWith({
      note: {
        ...this.gqlNote,
        body: this.getBodyAsText(),
      },
    }).renderBody();
  }

  withMode(mode: vscode.CommentMode): GitLabComment {
    return this.copyWith({ mode });
  }

  private copyWith({ mode, body, note }: CommentOptions): GitLabComment {
    return new GitLabComment(note ?? this.gqlNote, mode ?? this.mode, this.thread, body ?? this.body);
  }

  static fromGqlNote(note: TextDiffNote, thread: GitLabCommentThread): GitLabComment {
    return new GitLabComment(note, vscode.CommentMode.Preview, thread, note.body).renderBody();
  }
}
