import * as vscode from 'vscode';
import {
  ConnectionSettingsInput,
  ExtensionSettings,
  updateExtensionSettings,
  validateExtensionSettings,
} from '../config/settings';

const TOKEN_SECRET_KEY = 'gitlabMrView.personalAccessToken';

export class ConnectionStore {
  constructor(private readonly context: vscode.ExtensionContext) {}

  async getToken(): Promise<string | undefined> {
    return this.context.secrets.get(TOKEN_SECRET_KEY);
  }

  async setToken(token: string): Promise<void> {
    await this.context.secrets.store(TOKEN_SECRET_KEY, token);
  }

  async hasConnection(settings: ExtensionSettings): Promise<boolean> {
    return validateExtensionSettings(settings).isValid && Boolean(await this.getToken());
  }
}

async function promptValue(options: vscode.InputBoxOptions): Promise<string | undefined> {
  const result = await vscode.window.showInputBox({ ignoreFocusOut: true, ...options });
  const trimmed = result?.trim();
  return trimmed ? trimmed : undefined;
}

export async function configureConnection(context: vscode.ExtensionContext): Promise<void> {
  const instanceUrl = await promptValue({
    prompt: 'GitLab instance URL',
    placeHolder: 'https://gitlab.com',
  });
  if (!instanceUrl) return;

  const projectPath = await promptValue({
    prompt: 'GitLab project path',
    placeHolder: 'group/project',
  });
  if (!projectPath) return;

  const repositoryRootInput = await vscode.window.showInputBox({
    prompt: 'Optional repository root',
    placeHolder: '/path/to/local/repository',
    ignoreFocusOut: true,
  });
  if (repositoryRootInput === undefined) return;

  const token = await promptValue({
    prompt: 'GitLab Personal Access Token',
    password: true,
    ignoreFocusOut: true,
  });
  if (!token) return;

  const input: ConnectionSettingsInput = {
    instanceUrl,
    projectPath,
    repositoryRoot: repositoryRootInput.trim() || undefined,
  };

  await updateExtensionSettings(input);
  await new ConnectionStore(context).setToken(token);
}
