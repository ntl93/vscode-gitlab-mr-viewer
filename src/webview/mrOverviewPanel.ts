import * as vscode from 'vscode';
import { MergeRequestService, OverviewPayload } from '../gitlab/mergeRequestService';
import { MergeRequestSummary } from '../gitlab/types';
import { buildMrOverviewHtml } from './overviewHtml';

export class MrOverviewPanel {
  private readonly panels = new Map<string, vscode.WebviewPanel>();

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly service: MergeRequestService,
  ) {}

  async show(mr: MergeRequestSummary): Promise<void> {
    const payload = await this.service.getOverviewPayload(mr);
    const panel = this.createOrRevealPanel(mr);
    await this.render(panel, payload);
  }

  getPanelKey(mr: MergeRequestSummary): string {
    return String(mr.id);
  }

  createOrRevealPanel(mr: MergeRequestSummary): vscode.WebviewPanel {
    const key = this.getPanelKey(mr);
    const existing = this.panels.get(key);
    if (existing) {
      existing.reveal(vscode.ViewColumn.Active);
      return existing;
    }

    const panel = vscode.window.createWebviewPanel(
      'gitlabMrView.overview',
      `MR !${mr.iid}`,
      vscode.ViewColumn.Active,
      {
        enableScripts: false,
        localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'media')],
      },
    );

    panel.onDidDispose(() => this.panels.delete(key));
    this.panels.set(key, panel);
    return panel;
  }

  async render(panel: vscode.WebviewPanel, payload: OverviewPayload): Promise<void> {
    panel.title = `MR !${payload.mr.iid}`;
    panel.webview.html = buildMrOverviewHtml(panel.webview, this.extensionUri, payload);
  }
}
