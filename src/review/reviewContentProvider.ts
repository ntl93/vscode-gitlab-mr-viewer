import * as vscode from 'vscode';
import { readFileAtCommit } from '../git/localGit';
import { MergeRequestService } from '../gitlab/mergeRequestService';
import { fromReviewUri, isEmptyReviewUri } from './reviewUri';

export class ReviewContentProvider implements vscode.TextDocumentContentProvider {
  constructor(private readonly service: MergeRequestService) {}

  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    if (isEmptyReviewUri(uri)) {
      return '';
    }

    const params = fromReviewUri(uri);
    if (!params.path || !params.commit) {
      return '';
    }

    const localContent = await readFileAtCommit(params.repositoryRoot, params.path, params.commit);
    if (localContent !== undefined) {
      return localContent;
    }

    return this.service.getReviewFileContent({
      projectId: params.projectId,
      path: params.path,
      ref: params.commit,
    });
  }
}
