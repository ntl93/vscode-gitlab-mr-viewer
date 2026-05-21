import * as vscode from 'vscode';
import MarkdownIt from 'markdown-it';
import { OverviewPayload } from '../gitlab/mergeRequestService';
import { OverviewTimelineEvent } from '../gitlab/types';

const markdown = new MarkdownIt({ html: false, linkify: true });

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

const renderDescription = (description?: string): string => {
  if (!description?.trim()) {
    return '<p class="empty-state">No description provided.</p>';
  }

  return renderMarkdown(description);
};

const renderTimelineIcon = (event: OverviewTimelineEvent): string => {
  if (event.type === 'label') {
    return '<span class="timeline-marker timeline-marker-label" aria-hidden="true">#</span>';
  }

  return renderAvatar(event.authorName, event.authorAvatarUrl, 'sm');
};

const renderLabelEventPill = (name: string, color: string): string => {
  const textColor = getContrastTextColor(color);
  return `<span class="event-label-pill" style="background:${escapeHtml(color)};color:${textColor}">${escapeHtml(name)}</span>`;
};

export function renderMarkdown(input: string): string {
  return markdown.render(input || '');
}

const renderComment = (event: Extract<OverviewTimelineEvent, { type: 'note' }>): string => `
  <article class="comment-item">
    <div class="comment-header">
      <div class="comment-author-row">
        ${renderAvatar(event.authorName, event.authorAvatarUrl, 'sm')}
        <div>
          <strong>${escapeHtml(event.authorName)}</strong>
          <div class="muted">${escapeHtml(formatDate(event.createdAt))}</div>
        </div>
      </div>
    </div>
    <div class="comment-body markdown-body">${renderMarkdown(event.body)}</div>
  </article>
`;

export function renderComments(events: OverviewTimelineEvent[]): string {
  const notes = events.filter(
    (event): event is Extract<OverviewTimelineEvent, { type: 'note' }> => event.type === 'note',
  );

  if (!notes.length) {
    return '<div class="empty-panel">No comments yet.</div>';
  }

  return notes.map(renderComment).join('');
}

export function renderTimeline(events: OverviewTimelineEvent[]): string {
  const timelineEvents = events.filter(
    (event): event is Extract<OverviewTimelineEvent, { type: 'label' }> => event.type !== 'note',
  );

  if (!timelineEvents.length) {
    return '<div class="empty-panel">No timeline events yet.</div>';
  }

  return timelineEvents
    .map(event => `
      <article class="timeline-row">
        <div class="timeline-rail">
          ${renderTimelineIcon(event)}
        </div>
        <div class="timeline-row-content">
          <div class="event-header">
            <div>
              <strong>${escapeHtml(event.authorName)}</strong>
              <span class="muted"> ${escapeHtml(event.action === 'add' ? 'added' : 'removed')} a label</span>
            </div>
            <span class="muted">${escapeHtml(formatDate(event.createdAt))}</span>
          </div>
          <p class="system-note-row">${renderLabelEventPill(event.labelName, event.labelColor)}</p>
        </div>
      </article>
    `)
    .join('');
}

export function buildMrOverviewHtml(
  webview: vscode.Webview,
  extensionUri: vscode.Uri,
  payload: OverviewPayload,
): string {
  const cssUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'overview.css'));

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
              <div class="markdown-body">${renderDescription(payload.mr.description)}</div>
            </section>

            <section class="summary-card comments-card">
              <div class="section-heading-row">
                <h2>Comments</h2>
              </div>
              <div class="comment-list">${renderComments(payload.timeline)}</div>
            </section>

            <section class="timeline-section">
              <div class="section-heading-row">
                <h2>Timeline</h2>
              </div>
              <div class="timeline-list">
                ${renderTimeline(payload.timeline)}
              </div>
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
