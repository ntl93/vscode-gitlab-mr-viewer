import * as vscode from 'vscode';
import { MergeRequestVersion } from '../gitlab/types';
import { REVIEW_URI_SCHEME, fromReviewUri } from '../review/reviewUri';
import { getCommentableLinesForNewFile } from './diffLineCount';

export class CommentingRangeProvider implements vscode.CommentingRangeProvider {
  constructor(
    private readonly mrId: number,
    private readonly projectId: number,
    private readonly mrVersion: MergeRequestVersion,
  ) { }

  provideCommentingRanges(document: vscode.TextDocument): vscode.Range[] {
    if (document.uri.scheme !== REVIEW_URI_SCHEME) {
      return [];
    }

    const params = fromReviewUri(document.uri);
    if (params.mrId !== this.mrId || params.projectId !== this.projectId || !params.path) {
      return [];
    }

    if (document.lineCount === 0) {
      return [];
    }

    if (params.commit === this.mrVersion.base_commit_sha) {
      const lastLine = document.lineAt(document.lineCount - 1);
      const endLine = lastLine.isEmptyOrWhitespace ? Math.max(document.lineCount - 2, 0) : document.lineCount - 1;
      return [new vscode.Range(new vscode.Position(0, 0), new vscode.Position(endLine, 0))];
    }

    return getCommentableLinesForNewFile(this.mrVersion, params.path).map(line => {
      const point = new vscode.Position(line - 1, 0);
      return new vscode.Range(point, point);
    });
  }
}
