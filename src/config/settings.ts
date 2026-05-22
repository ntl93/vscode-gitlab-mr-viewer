import * as vscode from 'vscode';

export type ExtensionSettings = {
  instanceUrl: string;
  projectPath: string;
  repositoryRoot?: string;
};

export const DEFAULT_DEFECT_LABELS = [
  'CD::Code Readability Problem',
  'CD::Conformance Problem',
  'CD::Data Error',
  'CD::Error Handling Problem',
  'CD::Inconsistent with D/R',
  'CD::Interface Error',
  'CD::Logic Error',
  'CD::Memory Problem',
  'CD::Performance Problem',
  'CD::Re-usability Problem',
  'Conclusion',
  'DC::Incorrect Change Req Mnt',
  'DC::Incorrect CM',
  'DC::Lack of Knowledge',
  'DC::Mis-communication',
  'DC::Misunderstand specification',
  'DC::Omission/Accidental',
  'DC::Others',
  'DD::Ambiguous',
  'DD::Conformance Problem',
  'DD::Data Error',
  'DD::Diagram Notation Error',
  'DD::Error Handling Problem',
  'DD::Formatting Problem',
  'DD::Incomplete',
  'DD::Inconsistent',
  'DD::Interface Error',
  'DD::Logic Error',
  'DD::Memory Problem',
  'DD::Performance Problem',
];

export type ConnectionSettingsInput = {
  instanceUrl: string;
  projectPath: string;
  repositoryRoot?: string;
};

export type ValidationResult = {
  isValid: boolean;
  errors: string[];
};

const SECTION = 'gitlabMrView';

const normalizeUrl = (value: string): string => value.trim().replace(/\/+$/, '');

export function getExtensionSettings(): ExtensionSettings {
  const config = vscode.workspace.getConfiguration(SECTION);
  const repositoryRoot = config.get<string>('repositoryRoot')?.trim();
  return {
    instanceUrl: normalizeUrl(config.get<string>('instanceUrl') ?? ''),
    projectPath: (config.get<string>('projectPath') ?? '').trim(),
    repositoryRoot: repositoryRoot || undefined,
  };
}

export function validateExtensionSettings(settings: ExtensionSettings): ValidationResult {
  const errors: string[] = [];

  if (!settings.instanceUrl) {
    errors.push('Missing GitLab instance URL.');
  } else {
    try {
      const parsed = new URL(settings.instanceUrl);
      if (!parsed.protocol.startsWith('http')) {
        errors.push('GitLab instance URL must use HTTP or HTTPS.');
      }
    } catch {
      errors.push('GitLab instance URL is invalid.');
    }
  }

  if (!settings.projectPath) {
    errors.push('Missing GitLab project path.');
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
}

export function getDefectLabels(): string[] {
  const config = vscode.workspace.getConfiguration(SECTION);
  return (config.get<string[]>('defectLabels') ?? DEFAULT_DEFECT_LABELS)
    .map(label => label.trim())
    .filter(Boolean);
}

export async function updateExtensionSettings(input: ConnectionSettingsInput): Promise<void> {
  const normalized: ExtensionSettings = {
    instanceUrl: normalizeUrl(input.instanceUrl),
    projectPath: input.projectPath.trim(),
    repositoryRoot: input.repositoryRoot?.trim() || undefined,
  };

  const validation = validateExtensionSettings(normalized);
  if (!validation.isValid) {
    throw new Error(validation.errors.join(' '));
  }

  const config = vscode.workspace.getConfiguration(SECTION);
  await Promise.all([
    config.update('instanceUrl', normalized.instanceUrl, vscode.ConfigurationTarget.Global),
    config.update('projectPath', normalized.projectPath, vscode.ConfigurationTarget.Global),
    config.update(
      'repositoryRoot',
      normalized.repositoryRoot ?? '',
      vscode.ConfigurationTarget.Global,
    ),
  ]);
}
