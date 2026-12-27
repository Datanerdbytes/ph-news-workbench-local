import { decryptToken } from '@/lib/facebook-token';
import { sql } from '@/lib/db';
import {
  createImageMediaContainer,
  fetchInstagramAccount,
  fetchMediaPermalink,
  getContainerStatus,
  InstagramAccount,
  InstagramApiError,
  publishMediaContainer,
  REQUIRED_INSTAGRAM_SCOPES,
} from '@/lib/instagram';

export type InstagramPublishResult = {
  id: string;
  permalink: string | null;
};

export type InstagramAccountResolution =
  | { ok: true; account: InstagramAccount; accessToken: string; scopes: string[]; pageId: string }
  | {
      ok: false;
      reason: 'not_connected' | 'scope_missing' | 'no_ig_account' | 'probe_failed';
      detail: string | null;
    };

type ConnectionRow = {
  page_id: string;
  page_name: string;
  access_token: string;
  scopes: string | null;
};

type PageCandidateRow = {
  page_id: string;
  page_name: string;
  access_token: string;
};

/**
 * Instagram has no connection table of its own — the professional account
 * hangs off any Facebook Page the workspace manages, so resolution reads the
 * stored Facebook grant for scopes and probes every managed Page until one
 * reports a linked Instagram account. Callers surface `reason` as the
 * composer gate.
 */
export async function resolveInstagramAccount(
  workspaceId: string
): Promise<InstagramAccountResolution> {
  let rows: ConnectionRow[];
  try {
    rows = (await sql`
      SELECT page_id, page_name, access_token, scopes
      FROM facebook_connections
      WHERE workspace_id = ${workspaceId}
    `) as unknown as ConnectionRow[];
  } catch {
    return { ok: false, reason: 'not_connected', detail: null };
  }

  const row = rows[0];
  if (!row) {
    return { ok: false, reason: 'not_connected', detail: null };
  }

  const scopes = (row.scopes ?? '').split(/[,\s]+/).filter(Boolean);
  const missing = REQUIRED_INSTAGRAM_SCOPES.filter((scope) => !scopes.includes(scope));
  if (missing.length) {
    return { ok: false, reason: 'scope_missing', detail: missing.join(' + ') };
  }

  let candidates: PageCandidateRow[];
  try {
    const managed = (await sql`
      SELECT page_id, page_name, access_token
      FROM facebook_pages
      WHERE workspace_id = ${workspaceId}
      ORDER BY is_primary DESC, page_name ASC
    `) as unknown as PageCandidateRow[];
    candidates = managed.length
      ? managed
      : [
          {
            page_id: row.page_id,
            page_name: row.page_name,
            access_token: row.access_token,
          },
        ];
  } catch {
    // Fall back to the primary connection row when the look-aside table is
    // unavailable; probing one Page still beats failing the gate outright.
    candidates = [
      {
        page_id: row.page_id,
        page_name: row.page_name,
        access_token: row.access_token,
      },
    ];
  }

  const probeErrors: string[] = [];
  for (const candidate of candidates) {
    let pageToken: string;
    try {
      pageToken = decryptToken(candidate.access_token);
    } catch {
      probeErrors.push('stored token unreadable');
      continue;
    }

    let account: InstagramAccount | null;
    try {
      account = await fetchInstagramAccount(candidate.page_id, pageToken);
    } catch (error) {
      probeErrors.push(
        error instanceof Error ? error.message : 'Instagram probe failed'
      );
      continue;
    }

    if (account) {
      return {
        ok: true,
        account,
        accessToken: pageToken,
        scopes,
        pageId: candidate.page_id,
      };
    }
  }

  if (probeErrors.length) {
    return { ok: false, reason: 'probe_failed', detail: probeErrors[0] };
  }

  return {
    ok: false,
    reason: 'no_ig_account',
    detail:
      'No connected Facebook Page has a professional Instagram account linked. Link one in Instagram, then try again.',
  };
}

/**
 * Image post, end to end: container → status polling → publish → permalink.
 * Media processing is asynchronous; the poll gives an average container up
 * to 90 seconds before surfacing a retry hint.
 */
export async function publishInstagramImagePost({
  account,
  accessToken,
  imageUrl,
  caption,
  deadlineMs = 90_000,
  pollMs = 2000,
  beforePublish,
}: {
  account: InstagramAccount;
  accessToken: string;
  imageUrl: string;
  caption: string;
  /** Injected only by tests to keep them off real wait loops. */
  deadlineMs?: number;
  pollMs?: number;
  beforePublish?: () => Promise<void>;
}): Promise<InstagramPublishResult> {
  const containerId = await createImageMediaContainer({
    igUserId: account.id,
    imageToken: accessToken,
    imageUrl,
    caption,
  });

  const deadline = Date.now() + deadlineMs;
  let lastStatus: string | null = null;
  let lastMessage: string | null = null;

  while (Date.now() < deadline) {
    const status = await getContainerStatus(account.id, containerId, accessToken);
    lastStatus = status.statusCode;
    lastMessage = status.statusMessage;

    if (status.statusCode === 'FINISHED') {
      await beforePublish?.();
      const mediaId = await publishMediaContainer({
        igUserId: account.id,
        accessToken,
        containerId,
      });
      const permalink = await fetchMediaPermalink(mediaId, accessToken).catch(
        () => null
      );
      return { id: mediaId, permalink };
    }

    if (
      status.statusCode === 'ERROR' ||
      status.statusCode === 'EXPIRED'
    ) {
      throw new InstagramApiError(
        lastMessage || 'Instagram could not process the image.'
      );
    }

    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }

  throw new InstagramApiError(
    lastMessage
      ? `Instagram is still processing the image (${lastStatus}). Retry shortly.`
      : 'Instagram is still processing the image. Retry shortly.'
  );
}
