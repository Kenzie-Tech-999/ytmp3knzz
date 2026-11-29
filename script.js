const form = document.getElementById("convert-form");
const userUrl = document.getElementById("user-url");
const pasteButton = document.getElementById("paste-button");
const themeToggle = document.getElementById("theme-toggle");
const toast = document.getElementById("toast");
const processing = document.getElementById("processing");
const resultPanel = document.getElementById("result-panel");
let toastTimer;
let activeDownloadUrl = null;

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
}

function getVideoId(value) {
  try {
    const url = new URL(value.trim());
    const host = url.hostname.replace(/^www\./, "");
    if (host === "youtu.be") return url.pathname.split("/").filter(Boolean)[0] || null;
    if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
      if (url.pathname === "/watch") return url.searchParams.get("v");
      const parts = url.pathname.split("/").filter(Boolean);
      if (["shorts", "embed", "live"].includes(parts[0])) return parts[1] || null;
    }
  } catch {}
  return null;
}

function downloadAudio(blob, filename) {
  if (activeDownloadUrl) URL.revokeObjectURL(activeDownloadUrl);
  activeDownloadUrl = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = activeDownloadUrl;
  link.download = filename || "audio.mp3";
  link.className = "primary-button download-button";
  link.textContent = "Download MP3";
  resultPanel.appendChild(link);
}

pasteButton.addEventListener("click", async () => {
  try {
    const value = await navigator.clipboard.readText();
    if (!value) return showToast("Clipboard is empty.");
    userUrl.value = value.trim();
    userUrl.focus();
    showToast("Link pasted.");
  } catch {
    userUrl.focus();
    showToast("Clipboard access is unavailable. Paste with Ctrl + V.");
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const value = userUrl.value.trim();
  if (!value) {
    userUrl.focus();
    return showToast("Paste a link first.");
  }

  const videoId = getVideoId(value);
  if (!videoId) {
    userUrl.focus();
    return showToast("That link doesn't look like a supported YouTube URL.");
  }

  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  processing.hidden = false;
  resultPanel.hidden = true;
  resultPanel.replaceChildren();
  processing.querySelector(".loader-ring").style.display = "";
  document.getElementById("status-title").textContent = "Converting to MP3";
  document.getElementById("status-copy").textContent = "Preparing and encoding your audio…";

  try {
    const response = await fetch("/api/convert", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ videoId })
    });

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || "Conversion failed. Please try again.");
    }

    const blob = await response.blob();
    if (!blob.size || blob.type && !blob.type.toLowerCase().includes("audio")) {
      throw new Error("The converter did not return a valid MP3 file.");
    }

    const encodedFilename = response.headers.get("X-Audio-Filename");
    let filename = "audio.mp3";
    if (encodedFilename) {
      try {
        filename = decodeURIComponent(encodedFilename);
      } catch {}
    }

    processing.hidden = true;
    const title = document.createElement("strong");
    title.textContent = filename.replace(/\.mp3$/i, "");
    const copy = document.createElement("p");
    copy.textContent = "Your MP3 is ready. Press the button below to download it.";
    resultPanel.append(title, copy);
    downloadAudio(blob, filename);
    resultPanel.hidden = false;
    showToast("Your MP3 is ready to download.");
  } catch (error) {
    processing.hidden = true;
    showToast(error.message || "Something went wrong.");
  } finally {
    submitButton.disabled = false;
  }
});

themeToggle.addEventListener("click", () => {
  const root = document.documentElement;
  const next = root.dataset.theme === "dark" ? "light" : "dark";
  root.dataset.theme = next;
  document.querySelector('meta[name="theme-color"]').content = next === "dark" ? "#141218" : "#f5f2fa";
  themeToggle.setAttribute("aria-label", next === "dark" ? "Switch to light theme" : "Switch to dark theme");
});
\n
const tiktokForm = document.getElementById("tiktok-form");
const tiktokUrl = document.getElementById("tiktok-url");
const tiktokPaste = document.getElementById("tiktok-paste");
const tiktokProcessing = document.getElementById("tiktok-processing");
const tiktokResult = document.getElementById("tiktok-result");

tiktokPaste.addEventListener("click", async () => {
  try {
    const value = await navigator.clipboard.readText();
    if (!value) return showToast("Clipboard is empty.");
    tiktokUrl.value = value.trim();
    tiktokUrl.focus();
    showToast("TikTok link pasted.");
  } catch {
    tiktokUrl.focus();
    showToast("Paste the TikTok link with Ctrl + V.");
  }
});

function isPublicTikTokUrl(value) {
  try {
    const url = new URL(value);
    return ["tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"].includes(url.hostname.toLowerCase()) && url.protocol === "https:";
  } catch {
    return false;
  }
}

function addTikTokDownload(target, label, url, className = "") {
  if (!url) return;
  const link = document.createElement("a");
  link.className = "tiktok-download-link " + className;
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = label;
  target.appendChild(link);
}

async function handleTikTokDownload() {
  const url = tiktokUrl.value.trim();
  if (!isPublicTikTokUrl(url)) {
    tiktokUrl.focus();
    return showToast("Enter a valid public TikTok post URL.");
  }

  const button = document.getElementById("tiktok-button");
  button.disabled = true;
  tiktokProcessing.hidden = false;
  tiktokResult.hidden = true;
  tiktokResult.replaceChildren();

  try {
    const response = await fetch("/api/tiktok", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) {
      throw new Error(data.error || "TikTok download request failed.");
    }

    const heading = document.createElement("strong");
    heading.className = "tiktok-result-title";
    heading.textContent = data.title || "TikTok video";
    const author = document.createElement("p");
    author.className = "tiktok-result-author";
    author.textContent = data.author ? "@" + data.author.replace(/^@/, "") : "TikTok";
    tiktokResult.append(heading, author);

    const profile = data.profile;
    if (profile && (profile.username || profile.nickname || profile.avatar)) {
      const profileCard = document.createElement("section");
      profileCard.className = "tiktok-profile-card";
      const profileTop = document.createElement("div");
      profileTop.className = "tiktok-profile-top";
      if (profile.avatar) {
        const avatar = document.createElement("img");
        avatar.className = "tiktok-profile-avatar";
        avatar.src = profile.avatar;
        avatar.alt = "TikTok profile avatar";
        avatar.referrerPolicy = "no-referrer";
        profileTop.appendChild(avatar);
      }
      const identity = document.createElement("div");
      identity.className = "tiktok-profile-identity";
      const nickname = document.createElement("strong");
      nickname.textContent = profile.nickname || profile.username || "TikTok creator";
      const username = document.createElement("span");
      username.textContent = profile.username ? "@" + profile.username.replace(/^@/, "") : "";
      identity.append(nickname, username);
      if (profile.verified) {
        const verified = document.createElement("span");
        verified.className = "tiktok-verified";
        verified.textContent = "Verified";
        identity.appendChild(verified);
      }
      profileTop.appendChild(identity);
      profileCard.appendChild(profileTop);

      if (profile.region) {
        const region = document.createElement("span");
        region.className = "tiktok-profile-region";
        region.textContent = profile.region;
        identity.appendChild(region);
      }
      if (profile.bio) {
        const bio = document.createElement("p");
        bio.className = "tiktok-profile-bio";
        bio.textContent = profile.bio;
        profileCard.appendChild(bio);
      }

      const stats = document.createElement("div");
      stats.className = "tiktok-profile-stats";
      const numberFormat = new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 });
      [
        ["Followers", profile.stats?.followers],
        ["Following", profile.stats?.following],
        ["Likes", profile.stats?.likes],
        ["Videos", profile.stats?.videos],
        ["Friends", profile.stats?.friends]
      ].forEach(([label, value]) => {
        if (!Number.isFinite(value)) return;
        const item = document.createElement("div");
        const number = document.createElement("strong");
        number.textContent = numberFormat.format(value);
        const caption = document.createElement("span");
        caption.textContent = label;
        item.append(number, caption);
        stats.appendChild(item);
      });
      if (stats.childElementCount) profileCard.appendChild(stats);
      tiktokResult.appendChild(profileCard);
    }

    if (data.thumbnail) {
      const image = document.createElement("img");
      image.className = "tiktok-thumbnail";
      image.src = data.thumbnail;
      image.alt = "TikTok video thumbnail";
      image.loading = "lazy";
      tiktokResult.appendChild(image);
    }

    const actions = document.createElement("div");
    actions.className = "tiktok-download-actions";
    tiktokResult.appendChild(actions);
    addTikTokDownload(actions, "Download HD", data.links?.hd, "download-hd");
    addTikTokDownload(actions, "Download SD", data.links?.sd, "download-sd");
    addTikTokDownload(actions, "Download MP3", data.links?.audio, "download-audio");
    if (!data.links?.hd && !data.links?.sd && !data.links?.audio) {
      throw new Error("The API did not return any downloadable links.");
    }
    tiktokProcessing.hidden = true;
    tiktokResult.hidden = false;
    showToast("TikTok download links are ready.");
  } catch (error) {
    tiktokProcessing.hidden = true;
    showToast(error.message || "Could not fetch this TikTok post.");
  } finally {
    button.disabled = false;
  }
}

tiktokForm.addEventListener("submit", (event) => {
  event.preventDefault();
  handleTikTokDownload();
});


