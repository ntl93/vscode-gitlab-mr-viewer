import * as vscode from 'vscode';
import { log } from '../log';

export class CommentControllerProvider {
  controllers: Record<string, vscode.CommentController | undefined> = {};

  borrowCommentController(
    mrReference: string,
    title: string,
    commentingRangeProvider?: vscode.CommentingRangeProvider,
  ): vscode.CommentController {
    const existing = this.controllers[mrReference];
    if (existing) {
      existing.dispose();
    }

    const controller = vscode.comments.createCommentController(
      `gitlab-mr-view-${mrReference}`,
      title,
    );
    controller.commentingRangeProvider = commentingRangeProvider;
    controller.options = {
      prompt: 'Submit comment',
      placeHolder: 'Type a comment. Use Insert Defect Label for ~"..." tokens; GitLab-style rendering is applied after submit.',
    };
    log.info(
      'Comment controller ready for %s: canCreateDraft=%s. VS Code native comment input does not expose @/~ keystrokes to extensions; logs start when you submit.',
      mrReference,
      Boolean(commentingRangeProvider),
    );
    this.controllers[mrReference] = controller;
    return controller;
  }

  disposeAll(): void {
    Object.values(this.controllers).forEach(controller => controller?.dispose());
    this.controllers = {};
  }
}
