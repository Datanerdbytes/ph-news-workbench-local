import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";

vi.mock("@/lib/db", () => ({ sql: vi.fn() }));
vi.mock("@/lib/instagram", async (importOriginal) => {
  const actual = (await importOriginal<typeof import("@/lib/instagram")>()) as unknown as Record<string, unknown>;
  return {
    ...actual,
    createImageMediaContainer: vi.fn(),
    getContainerStatus: vi.fn(),
    publishMediaContainer: vi.fn(),
    fetchMediaPermalink: vi.fn(),
  };
});
vi.mock("@/lib/facebook-token", () => ({
  decryptToken: vi.fn((payload: string) => `dec:${payload}`),
  decryptYouTubeSecret: vi.fn(),
  decryptTikTokSecret: vi.fn(),
  encryptYouTubeSecret: vi.fn(),
  encryptTikTokSecret: vi.fn(),
}));

import { sql } from "@/lib/db";
import { publishInstagramImagePost, resolveInstagramAccount } from "./instagram";
import {
  createImageMediaContainer,
  fetchMediaPermalink,
  getContainerStatus,
  InstagramApiError,
  publishMediaContainer,
} from "@/lib/instagram";

const sqlMock = sql as unknown as Mock;

const fetchMock = vi.spyOn(globalThis, "fetch");

function expectFailure(result: Awaited<ReturnType<typeof resolveInstagramAccount>>) {
  return result as { ok: false; reason?: string; detail?: string | null };
}
const fetchJson = (body: unknown, ok = true, status = 200) =>
  Promise.resolve({
    ok,
    status,
    json: async () => body,
  } as Response);

beforeEach(() => {
  sqlMock.mockReset();
  fetchMock.mockReset();
  vi.clearAllMocks();
});

describe("resolveInstagramAccount", () => {
  type ConnectionFixture = {
    page_id: string;
    page_name: string;
    access_token: string;
    scopes: string | null;
  };
  type PageFixture = {
    page_id: string;
    page_name: string;
    access_token: string;
  };

  function mockDb({
    connections = [],
    pages = [],
  }: {
    connections?: ConnectionFixture[];
    pages?: PageFixture[];
  }) {
    sqlMock.mockImplementation(
      async (strings: TemplateStringsArray) => {
        const text = strings.join(" ");
        if (text.includes("FROM facebook_pages")) return pages;
        if (text.includes("FROM facebook_connections")) return connections;
        throw new Error(`Unexpected query: ${text}`);
      }
    );
  }

  function linked(id: string, username = "neuralverse") {
    return {
      instagram_business_account: {
        id,
        username,
        profile_picture_url: "https://cdn/picture.jpg",
      },
    };
  }

  function mockGraphByPage(
    responses: Record<string, { body: unknown; ok?: boolean; status?: number } | Error>
  ) {
    fetchMock.mockImplementation((input) => {
      const url = input as URL;
      const pageId = Object.keys(responses).find((id) =>
        url.pathname.endsWith(`/${id}`)
      );
      const response = pageId ? responses[pageId] : undefined;
      if (!response) {
        return Promise.reject(new Error(`Unexpected Graph probe: ${url.href}`));
      }
      if (response instanceof Error) return Promise.reject(response);
      return fetchJson(response.body, response.ok ?? true, response.status ?? 200);
    });
  }

  const instagramScopes =
    "pages_manage_posts,instagram_basic,instagram_content_publish";

  it("fails not_connected without a Facebook row", async () => {
    mockDb({});
    const result = expectFailure(await resolveInstagramAccount("ws1"));
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("not_connected");
  });

  it("fails scope_missing listing the missing scopes", async () => {
    mockDb({
      connections: [
        {
          page_id: "p1",
          page_name: "NeuralVerse",
          access_token: "cipher",
          scopes: "pages_manage_posts",
        },
      ],
    });
    const result = await resolveInstagramAccount("ws1");
    expect(result).toMatchObject({
      ok: false,
      reason: "scope_missing",
      detail: "instagram_basic + instagram_content_publish",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("resolves through the Page probe and decrypts the token", async () => {
    mockDb({
      connections: [
        {
          page_id: "p1",
          page_name: "NeuralVerse",
          access_token: "cipher",
          scopes: instagramScopes,
        },
      ],
      pages: [
        {
          page_id: "p1",
          page_name: "NeuralVerse",
          access_token: "cipher",
        },
      ],
    });
    mockGraphByPage({ p1: { body: linked("ig-1") } });

    const result = await resolveInstagramAccount("ws1");
    expect(result).toEqual({
      ok: true,
      account: {
        id: "ig-1",
        username: "neuralverse",
        picture: "https://cdn/picture.jpg",
      },
      accessToken: "dec:cipher",
      scopes: [
        "pages_manage_posts",
        "instagram_basic",
        "instagram_content_publish",
      ],
      pageId: "p1",
    });
  });

  it("probes past the primary Page to a secondary Page with a linked account", async () => {
    mockDb({
      connections: [
        {
          page_id: "p1",
          page_name: "The Daily Buzz",
          access_token: "cipher-p1",
          scopes: instagramScopes,
        },
      ],
      pages: [
        {
          page_id: "p1",
          page_name: "The Daily Buzz",
          access_token: "cipher-p1",
        },
        {
          page_id: "p2",
          page_name: "The Tech Buzz",
          access_token: "cipher-p2",
        },
      ],
    });
    mockGraphByPage({
      p1: { body: { instagram_business_account: null } },
      p2: { body: linked("ig-2", "iamwowie_") },
    });

    const result = await resolveInstagramAccount("ws1");

    expect(result).toMatchObject({
      ok: true,
      account: { id: "ig-2", username: "iamwowie_" },
      accessToken: "dec:cipher-p2",
      pageId: "p2",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("stops at the first linked Page in priority order", async () => {
    mockDb({
      connections: [
        {
          page_id: "p1",
          page_name: "Primary",
          access_token: "cipher-p1",
          scopes: instagramScopes,
        },
      ],
      pages: [
        { page_id: "p1", page_name: "Primary", access_token: "cipher-p1" },
        { page_id: "p2", page_name: "Secondary", access_token: "cipher-p2" },
      ],
    });
    mockGraphByPage({
      p1: { body: linked("ig-1") },
      p2: { body: linked("ig-2") },
    });

    const result = await resolveInstagramAccount("ws1");

    expect(result).toMatchObject({ ok: true, pageId: "p1" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to the connection row when no managed Pages are stored", async () => {
    mockDb({
      connections: [
        {
          page_id: "legacy",
          page_name: "Legacy Page",
          access_token: "cipher-legacy",
          scopes: instagramScopes,
        },
      ],
    });
    mockGraphByPage({ legacy: { body: linked("ig-legacy") } });

    const result = await resolveInstagramAccount("ws1");

    expect(result).toMatchObject({
      ok: true,
      pageId: "legacy",
      accessToken: "dec:cipher-legacy",
    });
  });

  it("flags no_ig_account only when every Page has no linked account", async () => {
    mockDb({
      connections: [
        {
          page_id: "p1",
          page_name: "First",
          access_token: "cipher-p1",
          scopes: instagramScopes,
        },
      ],
      pages: [
        { page_id: "p1", page_name: "First", access_token: "cipher-p1" },
        { page_id: "p2", page_name: "Second", access_token: "cipher-p2" },
      ],
    });
    mockGraphByPage({
      p1: { body: { instagram_business_account: null } },
      p2: { body: { instagram_business_account: null } },
    });

    const result = await resolveInstagramAccount("ws1");

    expect(expectFailure(result)).toMatchObject({ ok: false, reason: "no_ig_account" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("maps probe failures to probe_failed", async () => {
    mockDb({
      connections: [
        {
          page_id: "p1",
          page_name: "NeuralVerse",
          access_token: "cipher",
          scopes: instagramScopes,
        },
      ],
      pages: [
        { page_id: "p1", page_name: "NeuralVerse", access_token: "cipher" },
      ],
    });
    mockGraphByPage({
      p1: { body: { error: { message: "boom" } }, ok: false, status: 400 },
    });
    const result = await resolveInstagramAccount("ws1");
    expect(expectFailure(result)).toMatchObject({
      ok: false,
      reason: "probe_failed",
      detail: "boom",
    });
  });

  it("reports probe_failed instead of no_ig_account when a Page probe errors", async () => {
    mockDb({
      connections: [
        {
          page_id: "p1",
          page_name: "First",
          access_token: "cipher-p1",
          scopes: instagramScopes,
        },
      ],
      pages: [
        { page_id: "p1", page_name: "First", access_token: "cipher-p1" },
        { page_id: "p2", page_name: "Second", access_token: "cipher-p2" },
      ],
    });
    mockGraphByPage({
      p1: { body: { error: { message: "probe blew up" } }, ok: false, status: 500 },
      p2: { body: { instagram_business_account: null } },
    });

    const result = await resolveInstagramAccount("ws1");

    expect(expectFailure(result)).toMatchObject({
      ok: false,
      reason: "probe_failed",
      detail: "probe blew up",
    });
  });
});

describe("publishInstagramImagePost", () => {
  const account = { id: "ig-1", username: "neuralverse", picture: null };
  const base = {
    account,
    accessToken: "tok",
    imageUrl: "https://blob/image.jpg",
    caption: "Hello",
  };

  it("persists the publish marker immediately before media_publish", async () => {
    (createImageMediaContainer as unknown as Mock).mockResolvedValue("c-1");
    (getContainerStatus as unknown as Mock).mockResolvedValue({
      statusCode: "FINISHED",
      statusMessage: null,
    });
    (publishMediaContainer as unknown as Mock).mockResolvedValue("m-9");
    (fetchMediaPermalink as unknown as Mock).mockResolvedValue(null);
    const beforePublish = vi.fn().mockResolvedValue(undefined);

    await publishInstagramImagePost({ ...base, beforePublish });

    expect(beforePublish).toHaveBeenCalledTimes(1);
    expect(beforePublish.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(publishMediaContainer).mock.invocationCallOrder[0]
    );
  });

  it("publishes a finished container and returns the permalink", async () => {
    (createImageMediaContainer as unknown as Mock).mockResolvedValue("c-1");
    (getContainerStatus as unknown as Mock).mockResolvedValue({
      statusCode: "FINISHED",
      statusMessage: null,
    });
    (publishMediaContainer as unknown as Mock).mockResolvedValue("m-9");
    (fetchMediaPermalink as unknown as Mock).mockResolvedValue("https://instagram.com/p/9");

    const result = await publishInstagramImagePost(base);
    expect(result).toEqual({ id: "m-9", permalink: "https://instagram.com/p/9" });
  });

  it("returns the published media when the permalink lookup fails", async () => {
    (createImageMediaContainer as unknown as Mock).mockResolvedValue("c-9");
    (getContainerStatus as unknown as Mock).mockResolvedValue({
      statusCode: "FINISHED",
      statusMessage: null,
    });
    (publishMediaContainer as unknown as Mock).mockResolvedValue("m-11");
    (fetchMediaPermalink as unknown as Mock).mockRejectedValue(
      new InstagramApiError("permalink lookup failed", 100)
    );

    await expect(publishInstagramImagePost(base)).resolves.toEqual({
      id: "m-11",
      permalink: null,
    });
  });

  it("polls IN_PROGRESS before FINISHED", async () => {
    (createImageMediaContainer as unknown as Mock).mockResolvedValue("c-2");
    (getContainerStatus as unknown as Mock)
      .mockResolvedValueOnce({ statusCode: "IN_PROGRESS", statusMessage: null })
      .mockResolvedValueOnce({ statusCode: "FINISHED", statusMessage: null });
    (publishMediaContainer as unknown as Mock).mockResolvedValue("m-10");
    (fetchMediaPermalink as unknown as Mock).mockResolvedValue(null);

    const result = await publishInstagramImagePost({ ...base, pollMs: 1 });
    expect(result.id).toBe("m-10");
    expect(getContainerStatus).toHaveBeenCalledTimes(2);
  });

  it("surfaces ERROR containers with their status message", async () => {
    (createImageMediaContainer as unknown as Mock).mockResolvedValue("c-3");
    (getContainerStatus as unknown as Mock).mockResolvedValue({
      statusCode: "ERROR",
      statusMessage: "URL Exception",
    });

    await expect(publishInstagramImagePost({ ...base, pollMs: 1 })).rejects.toThrow(
      "URL Exception"
    );
  });

  it("times out with a retry hint when processing stalls", async () => {
    (createImageMediaContainer as unknown as Mock).mockResolvedValue("c-4");
    (getContainerStatus as unknown as Mock).mockResolvedValue({
      statusCode: "IN_PROGRESS",
      statusMessage: null,
    });

    await expect(
      publishInstagramImagePost({ ...base, deadlineMs: 1, pollMs: 1 })
    ).rejects.toThrow(/still processing/);
  });
});
