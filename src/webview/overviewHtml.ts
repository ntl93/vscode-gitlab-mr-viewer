import * as vscode from 'vscode';
import MarkdownIt from 'markdown-it';
import { OverviewPayload } from '../gitlab/mergeRequestService';
import { OverviewTimelineEvent } from '../gitlab/types';
import { renderGitLabReferencesHtml } from '../comments/renderGitLabReferences';

const markdown = new MarkdownIt({ html: true, linkify: true });

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const formatDate = (value?: string): string => {
  if (!value) {
    return 'Unknown';
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
};

const normalizeHexColor = (value: string): string | undefined => {
  const normalized = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(normalized)) {
    return normalized;
  }
  if (/^#[0-9a-f]{3}$/i.test(normalized)) {
    return `#${normalized[1]}${normalized[1]}${normalized[2]}${normalized[2]}${normalized[3]}${normalized[3]}`;
  }
  return undefined;
};

const getContrastTextColor = (backgroundColor: string): string => {
  const normalized = normalizeHexColor(backgroundColor);
  if (!normalized) {
    return 'var(--vscode-editor-background)';
  }

  const red = Number.parseInt(normalized.slice(1, 3), 16);
  const green = Number.parseInt(normalized.slice(3, 5), 16);
  const blue = Number.parseInt(normalized.slice(5, 7), 16);
  const luminance = (red * 299 + green * 587 + blue * 114) / 1000;
  return luminance >= 160 ? '#1f1f1f' : '#ffffff';
};

const getInitials = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() || '')
    .join('') || '?';

const renderAvatar = (name: string, avatarUrl?: string | null, size = 'md'): string => {
  const initials = escapeHtml(getInitials(name));
  const avatarClass = `avatar avatar-${size}`;
  if (avatarUrl) {
    return `<img class="${avatarClass}" src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(name)}" />`;
  }

  return `<span class="${avatarClass} avatar-fallback" aria-hidden="true">${initials}</span>`;
};

const renderPersonList = (
  title: string,
  people: Array<{ name: string; username: string; avatar_url?: string | null }> | undefined,
): string => {
  if (!people?.length) {
    return `
      <section class="stack-card">
        <div class="section-heading-row">
          <h3>${escapeHtml(title)}</h3>
          <span class="count-pill">0</span>
        </div>
        <p class="empty-state">None assigned</p>
      </section>
    `;
  }

  return `
    <section class="stack-card">
      <div class="section-heading-row">
        <h3>${escapeHtml(title)}</h3>
        <span class="count-pill">${people.length}</span>
      </div>
      <div class="person-list">
        ${people
      .map(person => `
            <div class="person-chip">
              ${renderAvatar(person.name, person.avatar_url, 'sm')}
              <div>
                <div class="person-name">${escapeHtml(person.name)}</div>
                <div class="person-handle">@${escapeHtml(person.username)}</div>
              </div>
            </div>
          `)
      .join('')}
      </div>
    </section>
  `;
};

const renderLabels = (labels: string[]): string => {
  if (!labels.length) {
    return '<p class="empty-state">No labels</p>';
  }

  return labels.map(label => `<span class="label-chip">${escapeHtml(label)}</span>`).join('');
};

const renderDescription = (description?: string, baseUrl?: string): string => {
  if (!description?.trim()) {
    return '<p class="empty-state">No description provided.</p>';
  }

  return renderMarkdown(description, baseUrl);
};

const renderLabelEventPill = (name: string, color: string): string => {
  const textColor = getContrastTextColor(color);
  return `<span class="event-label-pill" style="background:${escapeHtml(color)};color:${textColor}">${escapeHtml(name)}</span>`;
};

export function renderMarkdown(input: string, baseUrl?: string): string {
  let html = markdown.render(renderGitLabReferencesHtml(input || ''));
  if (baseUrl) {
    html = resolveRelativeLinks(html, baseUrl);
  }
  return html;
}

const resolveRelativeLinks = (html: string, baseUrl: string): string =>
  html.replace(/(<a\s[^>]*href=")(\/?[^"http][^"]*")/gi, (match, prefix, path) => {
    const href = path.slice(0, -1); // remove trailing "
    try {
      const resolved = new URL(href, baseUrl.replace(/\/?$/, '/')).toString();
      return `${prefix}${resolved}" target="_blank"`;
    } catch {
      return match;
    }
  });

const renderComment = (event: Extract<OverviewTimelineEvent, { type: 'note' }>, baseUrl?: string): string => {
  const fileContext = event.filePath
    ? ` commented on <code>${escapeHtml(event.filePath)}</code>`
    : ' commented';

  return `
  <article class="comment-item">
    <div class="comment-header">
      <div class="comment-author-row">
        ${renderAvatar(event.authorName, event.authorAvatarUrl, 'sm')}
        <div>
          <strong>${escapeHtml(event.authorName)}</strong><span class="muted">${fileContext}</span>
          <div class="muted">${escapeHtml(formatDate(event.createdAt))}</div>
        </div>
      </div>
    </div>
    <div class="comment-body markdown-body">${renderMarkdown(event.body, baseUrl)}</div>
  </article>
`;
};

const renderSystemNote = (event: Extract<OverviewTimelineEvent, { type: 'note' }>, baseUrl?: string): string => `
  <article class="timeline-row">
    <div class="timeline-rail">
      ${renderAvatar(event.authorName, event.authorAvatarUrl, 'sm')}
    </div>
    <div class="timeline-row-content">
      <div class="event-header">
        <div class="system-note-heading">
          <strong>${escapeHtml(event.authorName)}</strong>
          <span class="muted">${escapeHtml(formatDate(event.createdAt))}</span>
        </div>
      </div>
      <div class="system-note-body markdown-body">${renderMarkdown(event.body, baseUrl)}</div>
    </div>
  </article>
`;

const renderLabelEvent = (event: Extract<OverviewTimelineEvent, { type: 'label' }>): string => `
  <article class="timeline-row">
    <div class="timeline-rail">
      <span class="timeline-marker timeline-marker-label" aria-hidden="true">#</span>
    </div>
    <div class="timeline-row-content">
      <div class="event-header">
        <div>
          <strong>${escapeHtml(event.authorName)}</strong>
          <span class="muted"> ${escapeHtml(event.action === 'add' ? 'added' : 'removed')} label</span>
        </div>
        <span class="muted">${escapeHtml(formatDate(event.createdAt))}</span>
      </div>
      <p class="system-note-row">${renderLabelEventPill(event.labelName, event.labelColor)}</p>
    </div>
  </article>
`;

export function renderActivity(events: OverviewTimelineEvent[], baseUrl?: string): string {
  if (!events.length) {
    return '<div class="empty-panel">No activity yet.</div>';
  }

  return events
    .map(event => {
      if (event.type === 'note' && !event.system) {
        return renderComment(event, baseUrl);
      }
      if (event.type === 'note' && event.system) {
        return renderSystemNote(event, baseUrl);
      }
      return renderLabelEvent(event as Extract<OverviewTimelineEvent, { type: 'label' }>);
    })
    .join('');
}

export function buildMrOverviewHtml(
  webview: vscode.Webview,
  extensionUri: vscode.Uri,
  payload: OverviewPayload,
): string {
  const cssUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'overview.css'));
  let baseUrl: string | undefined;
  try {
    baseUrl = new URL(payload.mr.web_url).origin;
  } catch { /* leave undefined */ }

  return `<!DOCTYPE html>
  <html lang="en">
    <head>
      <meta charset="UTF-8" />
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; img-src ${webview.cspSource} https: data:; font-src ${webview.cspSource};" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <link rel="stylesheet" href="${cssUri}" />
      <title>${escapeHtml(payload.mr.title)}</title>
    </head>
    <body>
      <main class="page-shell">
        <section class="hero-panel">
          <div class="hero-copy">
            <div class="hero-kicker-row">
              <span class="state-badge state-${escapeHtml(payload.mr.state)}">${escapeHtml(payload.mr.state)}</span>
              <span class="kicker-text">Merge request !${payload.mr.iid}</span>
            </div>
            <h1>${escapeHtml(payload.mr.title)}</h1>
            <div class="hero-meta">
              <span>Created ${escapeHtml(formatDate(payload.mr.created_at))}</span>
              <span>Updated ${escapeHtml(formatDate(payload.mr.updated_at))}</span>
              <span>by ${escapeHtml(payload.mr.author.name)}</span>
            </div>
          </div>
          <a class="hero-link" href="${escapeHtml(payload.mr.web_url)}">Open in GitLab</a>
        </section>

        <section class="detail-grid">
          <div class="detail-stack">
            <section class="summary-card description-card">
              <div class="section-heading-row">
                <h2>Description</h2>
              </div>
              <div class="markdown-body">${renderDescription(payload.mr.description, baseUrl)}</div>
            </section>

            <section class="summary-card activity-card">
              <div class="section-heading-row">
                <h2>Activity</h2>
              </div>
              <div class="activity-list">${renderActivity(payload.timeline, baseUrl)}</div>
            </section>
          </div>

          <aside class="side-stack">
            <section class="summary-card author-card">
              <div class="section-heading-row">
                <h2>Author</h2>
              </div>
              <div class="person-chip person-chip-lead">
                ${renderAvatar(payload.mr.author.name, payload.mr.author.avatar_url, 'lg')}
                <div>
                  <div class="person-name">${escapeHtml(payload.mr.author.name)}</div>
                  <div class="person-handle">@${escapeHtml(payload.mr.author.username)}</div>
                </div>
              </div>
            </section>

            <section class="summary-card labels-card">
              <div class="section-heading-row">
                <h2>Labels</h2>
                <span class="count-pill">${payload.mr.labels.length}</span>
              </div>
              <div class="label-list">${renderLabels(payload.mr.labels)}</div>
            </section>

            ${renderPersonList('Assignees', payload.mr.assignees)}
            ${renderPersonList('Reviewers', payload.mr.reviewers)}
          </aside>
        </section>
      </main>
    </body>
  </html>`;
}
