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
