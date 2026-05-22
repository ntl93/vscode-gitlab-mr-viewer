import * as vscode from 'vscode';

export type ExtensionSettings = {
  instanceUrl?: string;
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
  instanceUrl?: string;
  repositoryRoot?: string;
};

export type ValidationResult = {
  isValid: boolean;
  errors: string[];
};

const SECTION = 'gitlabMrView';

export const GITLAB_HOST_ENV_VAR = 'GITLAB_HOST';

export const normalizeUrl = (value: string): string => value.trim().replace(/\/+$/, '');

function validateAndNormalizeInstanceUrl(value: string, sourceLabel: string): string {
  const normalized = normalizeUrl(value);

  try {
    const parsed = new URL(normalized);
    if (!parsed.protocol.startsWith('http')) {
      throw new Error(`${sourceLabel} must use HTTP or HTTPS.`);
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('must use HTTP or HTTPS')) {
      throw error;
    }
    throw new Error(`${sourceLabel} is invalid.`);
  }

  return normalized;
}

export function getExtensionSettings(): ExtensionSettings {
  const config = vscode.workspace.getConfiguration(SECTION);
  const repositoryRoot = config.get<string>('repositoryRoot')?.trim();
  const instanceUrl = config.get<string>('instanceUrl')?.trim();
  return {
    instanceUrl: instanceUrl ? normalizeUrl(instanceUrl) : undefined,
    repositoryRoot: repositoryRoot || undefined,
  };
}

export function getPreferredInstanceUrl(settings: ExtensionSettings): string | undefined {
  const envInstanceUrl = process.env[GITLAB_HOST_ENV_VAR]?.trim();
  if (envInstanceUrl) {
    return validateAndNormalizeInstanceUrl(
      envInstanceUrl,
      `Environment variable ${GITLAB_HOST_ENV_VAR}`,
    );
  }

  if (!settings.instanceUrl) {
    return undefined;
  }

  return validateAndNormalizeInstanceUrl(settings.instanceUrl, 'GitLab instance URL');
}

export function validateExtensionSettings(settings: ExtensionSettings): ValidationResult {
  const errors: string[] = [];

  if (settings.instanceUrl) {
    try {
      validateAndNormalizeInstanceUrl(settings.instanceUrl, 'GitLab instance URL');
    } catch (error) {
      errors.push(error instanceof Error ? error.message : 'GitLab instance URL is invalid.');
    }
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
    instanceUrl: input.instanceUrl
      ? validateAndNormalizeInstanceUrl(input.instanceUrl, 'GitLab instance URL')
      : undefined,
    repositoryRoot: input.repositoryRoot?.trim() || undefined,
  };

  const validation = validateExtensionSettings(normalized);
  if (!validation.isValid) {
    throw new Error(validation.errors.join(' '));
  }

  const config = vscode.workspace.getConfiguration(SECTION);
  await Promise.all([
    config.update('instanceUrl', normalized.instanceUrl ?? '', vscode.ConfigurationTarget.Global),
    config.update('projectPath', '', vscode.ConfigurationTarget.Global),
    config.update(
      'repositoryRoot',
      normalized.repositoryRoot ?? '',
      vscode.ConfigurationTarget.Global,
    ),
  ]);
}
