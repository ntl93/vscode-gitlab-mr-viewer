import * as vscode from 'vscode';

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
    this.controllers[mrReference] = controller;
    return controller;
  }

  disposeAll(): void {
    Object.values(this.controllers).forEach(controller => controller?.dispose());
    this.controllers = {};
  }
}
