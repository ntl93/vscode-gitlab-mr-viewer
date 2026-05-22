import { execFile } from 'node:child_process';
const REMOTE_OUTPUT_BUFFER = 1024 * 1024;

const execFileAsync = (
  file: string,
  args: string[],
  options: { maxBuffer: number },
): Promise<{ stdout: string; stderr: string }> =>
  new Promise((resolve, reject) => {
    execFile(file, args, options, (error, stdout, stderr) => {
      if (error) {
        Object.assign(error, { stderr });
        reject(error);
        return;
      }

      resolve({ stdout, stderr });
    });
  });

const isMissingContentError = (message: string): boolean =>
  /exists on disk, but not in|path .* does not exist|bad object|fatal: invalid object name/i.test(message);

const isNotGitRepositoryError = (message: string): boolean =>
  /not a git repository|must be run in a work tree/i.test(message);

const getErrorOutput = (error: unknown): string =>
  error instanceof Error && 'stderr' in error ? String(error.stderr ?? '') : '';

const normalizeUrl = (value: string): string => value.trim().replace(/\/+$/, '');

export type GitRemote = {
  name: string;
  url: string;
  direction: 'fetch' | 'push';
};

export type GitLabRemote = {
  host: string;
  namespace: string;
  projectPath: string;
  namespaceWithPath: string;
};

export type ResolvedGitLabRemoteProject = {
  remoteName: string;
  remoteUrl: string;
  instanceUrl: string;
  projectPath: string;
};

const getInstancePath = (instanceUrl: string): string => {
  const { pathname } = new URL(instanceUrl);
  return pathname ? pathname.replace(/\/$/, '') : '';
};

const escapeForRegExp = (value: string): string => value.replace(/[-[\]/{}()*+?.\\^$|]/g, '\\$&');

function normalizeSshRemote(remote: string): string {
  const sshRemoteWithCustomPort = remote.match(/^\[([a-zA-Z0-9_-]+@.*?):\d+\](.*)$/);
  if (sshRemoteWithCustomPort) {
    return `ssh://${sshRemoteWithCustomPort[1]}/${sshRemoteWithCustomPort[2]}`;
  }

  const sshRemoteWithSchemeAndCustomPort = remote.match(/^ssh:\/\/([a-zA-Z0-9_-]+@.*?):\d+(.*)$/);
  if (sshRemoteWithSchemeAndCustomPort) {
    return `ssh://${sshRemoteWithSchemeAndCustomPort[1]}${sshRemoteWithSchemeAndCustomPort[2]}`;
  }

  const sshRemoteWithPath = remote.match(/^([a-zA-Z0-9_-]+@.*?):(.*)$/);
  if (sshRemoteWithPath) {
    return `ssh://${sshRemoteWithPath[1]}/${sshRemoteWithPath[2]}`;
  }

  if (remote.match(/^[a-zA-Z0-9_-]+@/)) {
    return `ssh://${remote}`;
  }

  return remote;
}

export function parseGitLabRemote(remote: string, instanceUrl?: string): GitLabRemote | undefined {
  let parsedUrl: URL;

  try {
    parsedUrl = new URL(normalizeSshRemote(remote));
  } catch {
    return undefined;
  }

  const { host, pathname } = parsedUrl;
  if (!host || !pathname) {
    return undefined;
  }

  const pathRegExp = instanceUrl ? escapeForRegExp(getInstancePath(instanceUrl)) : '';
  const match = pathname.match(new RegExp(`(?:${pathRegExp})?/:?(.+)/([^/]+?)(?:.git)?/?$`));
  if (!match) {
    return undefined;
  }

  const [namespace, projectPath] = match.slice(1, 3);
  return {
    host,
    namespace,
    projectPath,
    namespaceWithPath: `${namespace}/${projectPath}`,
  };
}

const parseRemoteEntries = (stdout: string): GitRemote[] => {
  const remotes = stdout
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const match = line.match(/^(\S+)\s+(\S+)\s+\((fetch|push)\)$/);
      if (!match) {
        return undefined;
      }

      const [, name, url, direction] = match;
      return {
        name,
        url,
        direction: direction as GitRemote['direction'],
      };
    })
    .filter((remote): remote is GitRemote => Boolean(remote));

  const seen = new Set<string>();
  return remotes.filter(remote => {
    const key = `${remote.name}\u0000${remote.url}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
};

export async function listGitRemotes(repositoryRoot: string): Promise<GitRemote[]> {
  try {
    const { stdout } = await execFileAsync('git', ['-C', repositoryRoot, 'remote', '-v'], {
      maxBuffer: REMOTE_OUTPUT_BUFFER,
    });
    return parseRemoteEntries(stdout);
  } catch (error) {
    const stderr = getErrorOutput(error);
    if (isNotGitRepositoryError(stderr)) {
      throw new Error(`Configured repository root is not a Git repository: ${repositoryRoot}`);
    }
    throw error;
  }
}

const pickBestRemote = <T extends GitRemote & { host: string }>(candidates: T[]): T | undefined =>
  [...candidates].sort((left, right) => {
    const leftOriginRank = left.name === 'origin' ? 0 : 1;
    const rightOriginRank = right.name === 'origin' ? 0 : 1;
    if (leftOriginRank !== rightOriginRank) {
      return leftOriginRank - rightOriginRank;
    }

    const leftFetchRank = left.direction === 'fetch' ? 0 : 1;
    const rightFetchRank = right.direction === 'fetch' ? 0 : 1;
    if (leftFetchRank !== rightFetchRank) {
      return leftFetchRank - rightFetchRank;
    }

    const leftGitLabRank = /gitlab/i.test(left.host) ? 0 : 1;
    const rightGitLabRank = /gitlab/i.test(right.host) ? 0 : 1;
    if (leftGitLabRank !== rightGitLabRank) {
      return leftGitLabRank - rightGitLabRank;
    }

    return left.url.localeCompare(right.url);
  })[0];

export async function resolveGitLabProjectFromRemotes(
  repositoryRoot: string,
  preferredInstanceUrl?: string,
): Promise<ResolvedGitLabRemoteProject> {
  const remotes = await listGitRemotes(repositoryRoot);

  if (remotes.length === 0) {
    throw new Error(`No git remotes were found in repository: ${repositoryRoot}`);
  }

  if (preferredInstanceUrl) {
    const normalizedInstanceUrl = normalizeUrl(preferredInstanceUrl);
    const preferredHost = new URL(normalizedInstanceUrl).host;
    const matchingRemotes = remotes
      .map(remote => {
        const parsed = parseGitLabRemote(remote.url, normalizedInstanceUrl);
        if (!parsed || parsed.host !== preferredHost) {
          return undefined;
        }
        return {
          ...remote,
          host: parsed.host,
          instanceUrl: normalizedInstanceUrl,
          projectPath: parsed.namespaceWithPath,
        };
      })
      .filter(
        (
          remote,
        ): remote is GitRemote & { host: string; instanceUrl: string; projectPath: string } =>
          Boolean(remote),
      );

    const match = pickBestRemote(matchingRemotes);
    if (!match) {
      throw new Error(
        `No GitLab remote matching ${normalizedInstanceUrl} was found in repository: ${repositoryRoot}`,
      );
    }

    return {
      remoteName: match.name,
      remoteUrl: match.url,
      instanceUrl: match.instanceUrl,
      projectPath: match.projectPath,
    };
  }

  const inferredRemotes = remotes
    .map(remote => {
      const parsed = parseGitLabRemote(remote.url);
      if (!parsed) {
        return undefined;
      }
      return {
        ...remote,
        host: parsed.host,
        instanceUrl: `https://${parsed.host}`,
        projectPath: parsed.namespaceWithPath,
      };
    })
    .filter(
      (
        remote,
      ): remote is GitRemote & { host: string; instanceUrl: string; projectPath: string } =>
        Boolean(remote),
    );

  const match = pickBestRemote(inferredRemotes);
  if (!match) {
    throw new Error(
      `Unable to infer a GitLab project from repository remotes in: ${repositoryRoot}`,
    );
  }

  return {
    remoteName: match.name,
    remoteUrl: match.url,
    instanceUrl: match.instanceUrl,
    projectPath: match.projectPath,
  };
}

export async function readFileAtCommit(
  repositoryRoot: string,
  relativePath: string,
  commitSha: string,
): Promise<string | undefined> {
  try {
    const { stdout } = await execFileAsync('git', ['-C', repositoryRoot, 'show', `${commitSha}:${relativePath}`], {
      maxBuffer: 10 * 1024 * 1024,
    });
    return stdout;
  } catch (error) {
    const stderr = getErrorOutput(error);
    if (isMissingContentError(stderr)) {
      return undefined;
    }
    throw error;
  }
}
