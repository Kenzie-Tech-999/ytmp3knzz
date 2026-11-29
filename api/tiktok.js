const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { StreamableHTTPClientTransport } = require("@modelcontextprotocol/sdk/client/streamableHttp.js");

function parsePayload(result) {
  const payloads = [];
  if (result?.structuredContent && typeof result.structuredContent === "object") {
    payloads.push(result.structuredContent);
  }

  for (const item of result?.content || []) {
    if (item.type !== "text" || typeof item.text !== "string") continue;
    const text = item.text.trim();
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) payloads.push(parsed);
      continue;
    } catch {}

    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(text.slice(start, end + 1));
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) payloads.push(parsed);
      } catch {}
    }
  }

  if (!payloads.length) return null;

  const merged = Object.assign({}, ...payloads);
  const profilePayload = payloads.find(item =>
    typeof item.username === "string" || (item.stats && typeof item.stats === "object")
  );
  if (profilePayload) {
    merged.profile = {
      ...(merged.profile && typeof merged.profile === "object" ? merged.profile : {}),
      ...profilePayload
    };
  }
  return merged;
}

function isSafeTikTokUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && [
      "tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"
    ].includes(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ success: false, error: "Method not allowed." });
  }

  const url = typeof req.body?.url === "string" ? req.body.url.trim() : "";
  if (!isSafeTikTokUrl(url)) {
    return res.status(400).json({ success: false, error: "A valid public TikTok post URL is required." });
  }

  const apiKey = process.env.RAPIDAPI_MCP_KEY;
  const apiHost = "tiktok-video-downloader-api.p.rapidapi.com";
  if (!apiKey) {
    return res.status(500).json({ success: false, error: "TikTok API key is not configured. Add RAPIDAPI_MCP_KEY in Vercel." });
  }

  let client;
  try {
    client = new Client({ name: "tiktok-downloader", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(
      new URL("https://mcp.rapidapi.com"),
      { requestInit: { headers: { "x-api-host": apiHost, "x-api-key": apiKey } } }
    );
    await client.connect(transport);
    const listed = await client.listTools();
    const availableTools = (listed.tools || []).filter(item => typeof item?.name === "string").map(item => ({ name: item.name, description: item.description || "", inputSchema: item.inputSchema || null }));
    const tool = (listed.tools || []).find(item =>
      typeof item?.name === "string" && /download.*watermark/i.test(item.name)
    );
    if (!tool) {
      console.error("RapidAPI MCP exposed tools:", availableTools);
      return res.status(502).json({
        success: false,
        error: "RapidAPI MCP did not expose a recognized TikTok download tool.",
        availableTools
      });
    }

    console.log("RapidAPI MCP selected TikTok tool schema:", { name: tool.name, description: tool.description || "", inputSchema: tool.inputSchema || null });
    const result = await client.callTool({ name: tool.name, arguments: { url } });
    if (result.isError) {
      const detail = (result.content || []).filter(item => item.type === "text")
        .map(item => item.text).join(" ").slice(0, 400);
      return res.status(502).json({ success: false, error: detail || "TikTok API request failed." });
    }

    const data = parsePayload(result);
    const links = data?.links || {};
    if (data?.success !== true || ![links.hd, links.sd, links.audio].some(Boolean)) {
      return res.status(502).json({ success: false, error: data?.message || "TikTok API did not return download links." });
    }

    for (const link of [links.hd, links.sd, links.audio].filter(Boolean)) {
      let parsed;
      try { parsed = new URL(link); } catch {}
      if (!parsed || parsed.protocol !== "https:") {
        return res.status(502).json({ success: false, error: "TikTok API returned an invalid download URL." });
      }
    }

    const rawProfile = data.profile || data.user || (typeof data.username === "string" ? data : null);
    const profile = rawProfile && typeof rawProfile === "object" ? {
      id: typeof rawProfile.id === "string" ? rawProfile.id : "",
      username: typeof rawProfile.username === "string" ? rawProfile.username : "",
      nickname: typeof rawProfile.nickname === "string" ? rawProfile.nickname : "",
      avatar: typeof rawProfile.avatar === "string" && rawProfile.avatar.startsWith("https://") ? rawProfile.avatar : "",
      verified: rawProfile.verified === true,
      language: typeof rawProfile.language === "string" ? rawProfile.language : "",
      region: typeof rawProfile.region === "string" ? rawProfile.region : "",
      bio: typeof rawProfile.bio === "string" ? rawProfile.bio : "",
      stats: {
        following: Number.isFinite(rawProfile.stats?.following) ? rawProfile.stats.following : 0,
        followers: Number.isFinite(rawProfile.stats?.followers) ? rawProfile.stats.followers : 0,
        likes: Number.isFinite(rawProfile.stats?.likes) ? rawProfile.stats.likes : 0,
        videos: Number.isFinite(rawProfile.stats?.videos) ? rawProfile.stats.videos : 0,
        friends: Number.isFinite(rawProfile.stats?.friends) ? rawProfile.stats.friends : 0
      }
    } : null;

    return res.status(200).json({
      success: true,
      source: "TikTok",
      title: typeof data.title === "string" ? data.title : "TikTok video",
      author: typeof data.author === "string" ? data.author : "",
      thumbnail: typeof data.thumbnail === "string" && data.thumbnail.startsWith("https://") ? data.thumbnail : "",
      profile,
      links: {
        hd: typeof links.hd === "string" ? links.hd : "",
        sd: typeof links.sd === "string" ? links.sd : "",
        audio: typeof links.audio === "string" ? links.audio : ""
      }
    });
  } catch (error) {
    console.error("TikTok MCP error:", error);
    return res.status(502).json({ success: false, error: "TikTok download failed. Check the RapidAPI configuration and try again." });
  } finally {
    if (client) await client.close().catch(() => {});
  }
};

module.exports.config = { maxDuration: 60 };
