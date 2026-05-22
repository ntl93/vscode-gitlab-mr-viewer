import * as vscode from 'vscode';
import { readFileAtCommit } from '../git/localGit';
import { MergeRequestService } from '../gitlab/mergeRequestService';
import { log } from '../log';
import { fromReviewUri, isEmptyReviewUri } from './reviewUri';

export class ReviewContentProvider implements vscode.TextDocumentContentProvider {
  constructor(private readonly service: MergeRequestService) { }

  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    if (isEmptyReviewUri(uri)) {
      log.info('Review content request received for empty review URI: %s', uri.toString());
      return '';
    }

    const params = fromReviewUri(uri);
    if (!params.path || !params.commit) {
      log.warn('Review content request missing path or commit: %s', uri.toString());
      return '';
    }

    log.info('Loading review content for path=%s at commit=%s', params.path, params.commit);

    const localContent = await readFileAtCommit(params.repositoryRoot, params.path, params.commit);
    if (localContent !== undefined) {
      log.info('Loaded review content from local git for path=%s', params.path);
      return localContent;
    }

    log.info('Local git content unavailable, falling back to GitLab API for path=%s', params.path);
    return this.service.getReviewFileContent({
      projectId: params.projectId,
      path: params.path,
      ref: params.commit,
    });
  }
}
