import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const isMissingContentError = (message: string): boolean =>
  /exists on disk, but not in|path .* does not exist|bad object|fatal: invalid object name/i.test(message);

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
    const stderr = error instanceof Error && 'stderr' in error ? String(error.stderr ?? '') : '';
    if (isMissingContentError(stderr)) {
      return undefined;
    }
    throw error;
  }
}
