/* =========================================================
   PHANTOM HEARTBEATS — ADMIN CMS
   Supabase + Cloudflare R2
   Synced Lyrics / LRC Support
   MOURNING Page Integration
========================================================= */

const SUPABASE_URL =
    "https://wayjatvqnbqyzmwnbabp.supabase.co";

const SUPABASE_ANON_KEY =
    "sb_publishable_UUx-z6V2gMIaEsedYj4ZBA_Q750jG2_";

const WORKER_URL =
    "https://phantom-heartbeats-api.3huvelyk.workers.dev";

const supabaseClient = supabase.createClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY
);


// ============================================================
// DOM
// ============================================================

const loginScreen = document.getElementById("login-screen");
const adminScreen = document.getElementById("admin-screen");
const loginForm = document.getElementById("login-form");
const loginEmail = document.getElementById("email");
const loginPassword = document.getElementById("password");
const loginError = document.getElementById("login-error");
const logoutButton = document.getElementById("logout-button");

const releasesList = document.getElementById("release-list");
const releaseSearch = document.getElementById("release-search");
const filterTabs = document.querySelectorAll(".filter-tab");
const newReleaseButton = document.getElementById("new-release-button");

const editor = document.getElementById("editor");
const editorTitle = document.getElementById("editor-title");
const editorEyebrow = document.getElementById("editor-eyebrow");
const releaseForm = document.getElementById("release-form");

const releaseIdInput = document.getElementById("release-id");
const releaseType = document.getElementById("release-type");
const releaseTitle = document.getElementById("release-title");
const releaseArtists = document.getElementById("release-artists");
const releaseDate = document.getElementById("release-date");
const releasePublished = document.getElementById("release-published");
const releaseMPage = document.getElementById("release-m-page");
const defaultDiscInput = document.getElementById("default-disc-number");

const coverFile = document.getElementById("cover-file");
const coverCurrent = document.getElementById("cover-current");

const tracksContainer = document.getElementById("track-editor-list");
const addTrackButton = document.getElementById("add-track-button");

const videosContainer = document.getElementById("video-editor-list");
const addVideoButton = document.getElementById("add-video-button");

const cancelButton = document.getElementById("cancel-button");
const closeEditorButton = document.getElementById("close-editor");
const saveMessage = document.getElementById("save-message");
const deleteReleaseButton = document.getElementById("delete-release-button");

coverFile.addEventListener("change", () => {
    const file = coverFile.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
        showSaveMessage("Please choose an image file for the cover.", true);
        coverFile.value = "";
        return;
    }
    const reader = new FileReader();
    reader.onload = () => updateCoverPreview(String(reader.result || ""));
    reader.readAsDataURL(file);
    coverCurrent.textContent = `New artwork selected: ${file.name}`;
});


// ============================================================
// STATE
// ============================================================

let currentRelease = null;
let releases = [];
let activeReleaseFilter = "all";
let editorDirty = false;
let editorLoading = false;

function setEditorDirty(dirty = true) {
    if (editorLoading) return;
    editorDirty = dirty;
    const state = document.getElementById("editor-save-state");
    if (state) {
        state.textContent = dirty ? "● Unsaved changes" : "● All changes saved";
        state.classList.toggle("unsaved", dirty);
    }
}

function updateCatalogStats() {
    const total = releases.length;
    const published = releases.filter(item => item.published).length;
    const mourning = releases.filter(item => item.is_m_page).length;
    document.getElementById("stat-total")?.replaceChildren(String(total));
    document.getElementById("stat-published")?.replaceChildren(String(published));
    document.getElementById("stat-drafts")?.replaceChildren(String(total - published));
    document.getElementById("stat-mourning")?.replaceChildren(String(mourning));
}


// ============================================================
// HELPERS
// ============================================================

function formatReleaseType(type) {
    switch (String(type || "").toLowerCase()) {
        case "album":
            return "Album";
        case "ep":
            return "EP";
        case "single":
            return "Single";
        case "featured":
            return "Featured";
        default:
            return String(type || "");
    }
}

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function escapeAttribute(value) {
    return escapeHtml(value);
}

function formatDate(dateString) {
    if (!dateString) return "";

    const date = new Date(`${dateString}T00:00:00`);

    return date.toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric"
    });
}

function showSaveMessage(message, isError = false) {
    if (!saveMessage) return;

    saveMessage.textContent = message;
    saveMessage.classList.toggle("error", isError);
}

function getDefaultDisc() {
    return Math.max(
        1,
        parseInt(defaultDiscInput?.value, 10) || 1
    );
}


// ============================================================
// AUTH
// ============================================================

async function verifyAdmin(session) {
    if (!session?.user?.id) {
        return {
            authorized: false,
            error: new Error("No authenticated user was found.")
        };
    }

    const { data, error } = await supabaseClient
        .from("admin_users")
        .select("user_id")
        .eq("user_id", session.user.id)
        .maybeSingle();

    if (error) {
        console.error("Admin verification error:", error);

        return {
            authorized: false,
            error
        };
    }

    return {
        authorized: !!data,
        error: null
    };
}


async function checkSession() {
    try {
        const {
            data: { session },
            error
        } = await supabaseClient.auth.getSession();

        if (error) {
            throw error;
        }

        if (!session) {
            showLogin();
            return;
        }

        const result = await verifyAdmin(session);

        if (result.error) {
            showLogin();

            loginError.textContent =
                `Could not verify admin access: ${result.error.message}`;

            return;
        }

        if (!result.authorized) {
            await supabaseClient.auth.signOut();

            showLogin();

            loginError.textContent =
                "This account is not listed as an administrator.";

            return;
        }

        showAdmin();
        await loadReleases();

    } catch (error) {
        console.error("Session check error:", error);

        showLogin();

        loginError.textContent =
            `Session error: ${error.message}`;
    }
}


async function getAccessToken() {
    const {
        data: { session },
        error
    } = await supabaseClient.auth.getSession();

    if (error) throw error;

    if (!session) {
        throw new Error("Not logged in.");
    }

    return session.access_token;
}


// ============================================================
// LOGIN
// ============================================================

loginForm.addEventListener("submit", async event => {
    event.preventDefault();

    loginError.textContent = "";

    const email = loginEmail.value.trim();
    const password = loginPassword.value;

    if (!email || !password) {
        loginError.textContent =
            "Enter your email and password.";
        return;
    }

    loginForm.classList.add("loading");

    const submitButton =
        loginForm.querySelector('button[type="submit"]');

    if (submitButton) {
        submitButton.disabled = true;
    }

    try {
        const { data, error } = await supabaseClient.auth
            .signInWithPassword({
                email,
                password
            });

        if (error) {
            throw error;
        }

        if (!data.session) {
            throw new Error(
                "Login succeeded, but no session was created."
            );
        }

        const result = await verifyAdmin(data.session);

        if (result.error) {
            loginError.textContent =
                `Login succeeded, but admin verification failed: ${result.error.message}`;

            return;
        }

        if (!result.authorized) {
            await supabaseClient.auth.signOut();

            loginError.textContent =
                "Your login details are correct, but this account is not registered in admin_users.";

            return;
        }

        showAdmin();
        await loadReleases();

    } catch (error) {
        console.error("Login error:", error);

        loginError.textContent =
            `Login failed: ${error.message}`;

    } finally {
        loginForm.classList.remove("loading");

        if (submitButton) {
            submitButton.disabled = false;
        }
    }
});


// ============================================================
// LOGOUT
// ============================================================

logoutButton.addEventListener("click", async () => {
    await supabaseClient.auth.signOut();

    currentRelease = null;

    editor.classList.add("hidden");

    showLogin();
});


// ============================================================
// UI
// ============================================================

function showLogin() {
    loginScreen.classList.remove("hidden");
    adminScreen.classList.add("hidden");
}

function showAdmin() {
    loginScreen.classList.add("hidden");
    adminScreen.classList.remove("hidden");
}


// ============================================================
// RELEASES
// ============================================================

async function loadReleases() {
    releasesList.innerHTML = `
        <div class="loading">LOADING...</div>
    `;

    const { data, error } = await supabaseClient
        .from("releases")
        .select("*")
        .order("release_date", {
            ascending: false,
            nullsFirst: false
        })
        .order("created_at", {
            ascending: false
        });

    if (error) {
        console.error("Load releases error:", error);

        releasesList.innerHTML = `
            <div class="error">
                FAILED TO LOAD RELEASES: ${escapeHtml(error.message)}
            </div>
        `;

        return;
    }

    releases = data || [];
    updateCatalogStats();
    renderReleases();
}


function renderReleases() {
    const query = (releaseSearch?.value || "").trim().toLowerCase();
    const filtered = releases.filter(release => {
        const matchesQuery = [release.title, release.artists, release.type]
            .some(value => String(value || "").toLowerCase().includes(query));
        const matchesFilter = activeReleaseFilter === "all" ||
            (activeReleaseFilter === "published" && release.published) ||
            (activeReleaseFilter === "draft" && !release.published) ||
            (activeReleaseFilter === "mourning" && release.is_m_page);
        return matchesQuery && matchesFilter;
    });

    const count = document.getElementById("catalog-count");
    if (count) count.textContent = `${filtered.length} / ${releases.length} RELEASE${releases.length === 1 ? "" : "S"}`;

    if (!filtered.length) {
        releasesList.innerHTML = `<div class="empty-state">${releases.length ? "NO RELEASES MATCH YOUR SEARCH." : "YOUR CATALOG IS EMPTY. CREATE YOUR FIRST RELEASE."}</div>`;
        return;
    }

    releasesList.innerHTML = "";
    filtered.forEach(release => {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "release-item";
        const cover = release.cover_url
            ? `<img class="release-cover-thumb" src="${escapeAttribute(release.cover_url)}" alt="${escapeAttribute(release.title)} cover" loading="lazy">`
            : `<div class="release-cover-thumb release-cover-fallback">PH.</div>`;
        item.innerHTML = `
            ${cover}
            <div class="release-item-main">
                <div class="release-item-title">${escapeHtml(release.title || "Untitled release")}</div>
                <div class="release-item-meta">${escapeHtml(release.artists || "Unknown artist")} · ${escapeHtml(formatReleaseType(release.type))}${release.release_date ? ` · ${escapeHtml(formatDate(release.release_date))}` : ""}${release.is_m_page ? " · MOURNING PAGE" : ""}</div>
            </div>
            <div class="release-item-status ${release.published ? "published" : "draft"}">${release.published ? "PUBLISHED" : "DRAFT"}</div>
            <span class="release-item-arrow">↗</span>`;
        item.addEventListener("click", () => openRelease(release.id));
        releasesList.appendChild(item);
    });
}

function updateCoverPreview(url) {
    const preview = document.getElementById("cover-preview");
    if (!preview) return;
    preview.innerHTML = url
        ? `<img src="${escapeAttribute(url)}" alt="Release artwork preview">`
        : `<div class="cover-placeholder"><span>PH</span><small>ARTWORK PREVIEW</small></div>`;
}

function updateEditorCounts() {
    const tracks = tracksContainer?.querySelectorAll(".track-row").length || 0;
    const videos = videosContainer?.querySelectorAll(".video-row").length || 0;
    const trackCount = document.getElementById("track-count");
    const videoCount = document.getElementById("video-count");
    if (trackCount) trackCount.textContent = String(tracks).padStart(2, "0");
    if (videoCount) videoCount.textContent = String(videos).padStart(2, "0");
}

if (releaseSearch) releaseSearch.addEventListener("input", renderReleases);
filterTabs.forEach(tab => tab.addEventListener("click", () => {
    activeReleaseFilter = tab.dataset.filter || "all";
    filterTabs.forEach(item => item.classList.toggle("active", item === tab));
    renderReleases();
}));

// Track edits without interfering with the existing lyric editor controls.
editor.addEventListener("input", event => {
    if (event.target.closest("#release-form")) setEditorDirty(true);
});
editor.addEventListener("change", event => {
    if (event.target.closest("#release-form")) setEditorDirty(true);
});
window.addEventListener("beforeunload", event => {
    if (editorDirty && !editor.classList.contains("hidden")) {
        event.preventDefault();
        event.returnValue = "";
    }
});

// ============================================================
// NEW RELEASE
// ============================================================

newReleaseButton.addEventListener("click", () => {
    editorLoading = true;
    currentRelease = null;
    editorDirty = false;

    releaseIdInput.value = "";

    editorEyebrow.textContent = "NEW RELEASE";
    editorTitle.textContent = "CREATE RELEASE";

    releaseType.value = "album";
    releaseTitle.value = "";
    releaseArtists.value = "Phantom Heartbeats";
    releaseDate.value = "";

    releasePublished.checked = false;
    releaseMPage.checked = false;

    if (defaultDiscInput) {
        defaultDiscInput.value = "1";
    }

    coverFile.value = "";
    coverCurrent.textContent = "No cover uploaded.";

    tracksContainer.innerHTML = `
        <div class="empty-tracks">NO TRACKS YET</div>
    `;

    addTrack();

    if (videosContainer) {
        videosContainer.innerHTML = `
            <div class="empty-videos">NO VIDEOS ADDED</div>
        `;
    }

    if (deleteReleaseButton) {
        deleteReleaseButton.disabled = true;
    }

    editor.classList.remove("hidden");
    updateCoverPreview(null);
    updateEditorCounts();
    document.getElementById("editor-status-pill").textContent = "DRAFT";
    document.getElementById("editor-status-pill").className = "status-pill draft";
    editorLoading = false;
    setEditorDirty(false);
    editor.scrollIntoView({ behavior: "smooth", block: "start" });
    releaseTitle.focus();
});


// ============================================================
// OPEN RELEASE
// ============================================================

async function openRelease(releaseId) {
    editorLoading = true;
    const release = releases.find(item => item.id === releaseId);

    if (!release) return;

    currentRelease = release;

    releaseIdInput.value = release.id;

    editorEyebrow.textContent = "EDIT RELEASE";
    editorTitle.textContent = "EDIT RELEASE";

    releaseType.value = release.type || "album";
    releaseTitle.value = release.title || "";
    releaseArtists.value = release.artists || "Phantom Heartbeats";
    releaseDate.value = release.release_date || "";

    releasePublished.checked = !!release.published;
    releaseMPage.checked = !!release.is_m_page;

    coverFile.value = "";

    coverCurrent.textContent = release.cover_url
        ? "Current artwork is uploaded. Choose a file to replace it."
        : "No cover uploaded.";
    updateCoverPreview(release.cover_url || null);

    if (defaultDiscInput) {
        defaultDiscInput.value = "1";
    }

    if (deleteReleaseButton) {
        deleteReleaseButton.disabled = false;
    }

    tracksContainer.innerHTML = `
        <div class="loading">LOADING TRACKS...</div>
    `;

    editor.classList.remove("hidden");
    editor.scrollIntoView({ behavior: "smooth", block: "start" });

    const { data: tracks, error } = await supabaseClient
        .from("tracks")
        .select("*")
        .eq("release_id", release.id)
        .order("disc_number", { ascending: true })
        .order("track_number", { ascending: true });

    if (error) {
        console.error("Load tracks error:", error);

        tracksContainer.innerHTML = `
            <div class="error">
                FAILED TO LOAD TRACKS: ${escapeHtml(error.message)}
            </div>
        `;
        editorLoading = false;
        return;
    }

    tracksContainer.innerHTML = "";

    if (!tracks?.length) {
        addTrack();
    } else {
        tracks.forEach(track => addTrack(track));
    }

    await loadReleaseVideos(release.id);
    editorLoading = false;
    updateEditorCounts();
    setEditorDirty(false);
    document.getElementById("editor-status-pill").textContent = release.published ? "PUBLISHED" : "DRAFT";
    document.getElementById("editor-status-pill").className = `status-pill ${release.published ? "published" : "draft"}`;
}


// ============================================================
// YOUTUBE VIDEO EDITOR
// ============================================================

if (addVideoButton) {
    addVideoButton.addEventListener("click", () => addVideo());
}


function extractYouTubeVideoId(value) {
    const input = String(value || "").trim();

    if (!input) return null;

    if (/^[A-Za-z0-9_-]{11}$/.test(input)) {
        return input;
    }

    try {
        const url = new URL(input);
        const host = url.hostname.replace(/^www\./, "").toLowerCase();

        if (host === "youtu.be") {
            const id = url.pathname.split("/").filter(Boolean)[0];

            return /^[A-Za-z0-9_-]{11}$/.test(id || "")
                ? id
                : null;
        }

        if (
            host === "youtube.com" ||
            host === "m.youtube.com" ||
            host === "music.youtube.com"
        ) {
            const path = url.pathname.split("/").filter(Boolean);
            let id = url.searchParams.get("v");

            if (!id && ["embed", "shorts", "live"].includes(path[0])) {
                id = path[1];
            }

            return /^[A-Za-z0-9_-]{11}$/.test(id || "")
                ? id
                : null;
        }

    } catch {
        return null;
    }

    return null;
}


async function loadReleaseVideos(releaseId) {
    if (!videosContainer) return;

    videosContainer.innerHTML = `
        <div class="loading">LOADING VIDEOS...</div>
    `;

    const { data, error } = await supabaseClient
        .from("release_videos")
        .select("*")
        .eq("release_id", releaseId)
        .order("sort_order", { ascending: true });

    if (error) {
        console.error("Load release videos error:", error);

        videosContainer.innerHTML = `
            <div class="error">
                FAILED TO LOAD VIDEOS: ${escapeHtml(error.message)}
            </div>
        `;

        return;
    }

    videosContainer.innerHTML = "";

    if (!data?.length) {
        videosContainer.innerHTML = `
            <div class="empty-videos">NO VIDEOS ADDED</div>
        `;
        return;
    }

    data.forEach(video => addVideo(video));

    renumberVideos();
}


function addVideo(video = null) {
    if (!videosContainer) return;

    videosContainer.querySelector(".empty-videos")?.remove();

    const row = document.createElement("div");
    row.className = "video-row";

    if (video?.id) {
        row.dataset.videoId = video.id;
    }

    const initialUrl = video?.youtube_url || "";

    row.innerHTML = `
        <div class="video-row-top">

            <div class="video-number">1</div>

            <div class="video-fields">

                <div class="form-group">
                    <label>VIDEO TITLE</label>
                    <input
                        type="text"
                        class="video-title"
                        value="${escapeAttribute(video?.title || "")}"
                        placeholder="Official Music Video"
                    >
                </div>

                <div class="form-group">
                    <label>YOUTUBE URL</label>
                    <input
                        type="url"
                        class="video-url"
                        value="${escapeAttribute(initialUrl)}"
                        placeholder="https://www.youtube.com/watch?v=..."
                    >
                    <div class="field-note video-status">
                        Paste a YouTube link.
                    </div>
                </div>

                <div class="form-group">
                    <label>VIDEO CATEGORY</label>
                    <select class="video-type">
                        <option value="music_video">Music video</option>
                        <option value="visualizer">Visualizer</option>
                        <option value="live">Live performance</option>
                        <option value="lyric_video">Lyric video</option>
                        <option value="other">Other</option>
                    </select>
                </div>

                <label class="checkbox-label video-active-label">
                    <input type="checkbox" class="video-active" checked>
                    <span>VISIBLE ON WEBSITE</span>
                </label>

                <div class="video-preview">
                    <img class="video-thumbnail" alt="YouTube video thumbnail">
                    <span class="video-preview-empty">THUMBNAIL PREVIEW</span>
                </div>

            </div>
        </div>

        <div class="video-row-actions">
            <button type="button" class="video-up secondary-button">↑</button>
            <button type="button" class="video-down secondary-button">↓</button>
            <button type="button" class="remove-video danger-button">REMOVE VIDEO</button>
        </div>
    `;

    const typeSelect = row.querySelector(".video-type");

    const allowedTypes = [
        "music_video",
        "visualizer",
        "live",
        "lyric_video",
        "other"
    ];

    typeSelect.value = allowedTypes.includes(video?.video_type)
        ? video.video_type
        : "music_video";

    row.querySelector(".video-active").checked =
        video?.is_active !== false;

    const urlInput = row.querySelector(".video-url");
    const thumbnail = row.querySelector(".video-thumbnail");
    const previewEmpty = row.querySelector(".video-preview-empty");
    const status = row.querySelector(".video-status");

    function updateVideoPreview() {
        const id = extractYouTubeVideoId(urlInput.value);

        if (!id) {
            thumbnail.hidden = true;
            previewEmpty.hidden = false;

            status.textContent = urlInput.value.trim()
                ? "That doesn't look like a valid YouTube video URL."
                : "Paste a YouTube link.";

            return;
        }

        thumbnail.src =
            `https://img.youtube.com/vi/${id}/mqdefault.jpg`;

        thumbnail.hidden = false;
        previewEmpty.hidden = true;

        status.textContent = `YouTube video detected · ID: ${id}`;
    }

    urlInput.addEventListener("input", updateVideoPreview);

    row.querySelector(".remove-video").addEventListener("click", () => {
        row.remove();
        renumberVideos();
        updateEditorCounts();

        if (!videosContainer.querySelector(".video-row")) {
            videosContainer.innerHTML = `
                <div class="empty-videos">NO VIDEOS ADDED</div>
            `;
        }
        updateEditorCounts();
    });

    row.querySelector(".video-up").addEventListener("click", () => {
        const previous = row.previousElementSibling;

        if (previous?.classList.contains("video-row")) {
            videosContainer.insertBefore(row, previous);
            renumberVideos();
        }
    });

    row.querySelector(".video-down").addEventListener("click", () => {
        const next = row.nextElementSibling;

        if (next?.classList.contains("video-row")) {
            videosContainer.insertBefore(next, row);
            renumberVideos();
        }
    });

    videosContainer.appendChild(row);

    updateVideoPreview();
    renumberVideos();
    updateEditorCounts();
}


function renumberVideos() {
    if (!videosContainer) return;

    const rows = videosContainer.querySelectorAll(".video-row");

    rows.forEach((row, index) => {
        const number = row.querySelector(".video-number");

        if (number) {
            number.textContent = String(index + 1).padStart(2, "0");
        }

        const up = row.querySelector(".video-up");
        const down = row.querySelector(".video-down");

        if (up) up.disabled = index === 0;
        if (down) down.disabled = index === rows.length - 1;
    });
}


async function saveReleaseVideos(releaseId) {
    if (!videosContainer) return;

    const { data: existingVideos, error: loadError } =
        await supabaseClient
            .from("release_videos")
            .select("id")
            .eq("release_id", releaseId);

    if (loadError) throw loadError;

    const keptIds = new Set();

    const rows = Array.from(
        videosContainer.querySelectorAll(".video-row")
    );

    const occupiedPositions = new Set();
    for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const disc = Math.max(1, parseInt(row.querySelector(".track-disc")?.value, 10) || 1);
        const number = parseInt(row.querySelector(".track-number-input")?.value, 10);
        if (!Number.isInteger(number) || number < 1) {
            throw new Error(`Track ${i + 1} needs a valid track number (1 or higher).`);
        }
        const key = `${disc}:${number}`;
        if (occupiedPositions.has(key)) {
            throw new Error(`Disc ${disc} has track number ${number} more than once.`);
        }
        occupiedPositions.add(key);
    }

    for (let index = 0; index < rows.length; index++) {
        const row = rows[index];

        const title = row.querySelector(".video-title").value.trim();
        const youtubeUrl = row.querySelector(".video-url").value.trim();
        const videoId = extractYouTubeVideoId(youtubeUrl);
        const videoType = row.querySelector(".video-type").value;
        const isActive = row.querySelector(".video-active").checked;

        if (!title) {
            throw new Error(
                `YouTube video ${index + 1} needs a title.`
            );
        }

        if (!videoId) {
            throw new Error(
                `YouTube video ${index + 1} needs a valid YouTube URL.`
            );
        }

        const payload = {
            release_id: releaseId,
            title,
            youtube_url: youtubeUrl,
            video_id: videoId,
            video_type: videoType,
            sort_order: index + 1,
            is_active: isActive
        };

        const existingId = row.dataset.videoId;

        if (existingId) {
            const { error } = await supabaseClient
                .from("release_videos")
                .update(payload)
                .eq("id", existingId);

            if (error) throw error;

            keptIds.add(existingId);

        } else {
            const { data, error } = await supabaseClient
                .from("release_videos")
                .insert(payload)
                .select("id")
                .single();

            if (error) throw error;

            row.dataset.videoId = data.id;
            keptIds.add(data.id);
        }
    }

    for (const existing of existingVideos || []) {
        if (!keptIds.has(existing.id)) {
            const { error } = await supabaseClient
                .from("release_videos")
                .delete()
                .eq("id", existing.id);

            if (error) throw error;
        }
    }
}


// ============================================================
// TRACK EDITOR
// ============================================================

addTrackButton.addEventListener("click", () => {
    addTrack();
});


function addTrack(track = null) {
    const existingRows = tracksContainer.querySelectorAll(".track-row");
    const index = existingRows.length;
    tracksContainer.querySelector(".empty-tracks")?.remove();

    const row = document.createElement("article");
    const startsExpanded = !track;
    row.className = startsExpanded ? "track-row" : "track-row is-collapsed";
    row.draggable = true;

    if (track?.id) row.dataset.trackId = track.id;
    if (track?.audio_url) row.dataset.audioUrl = track.audio_url;

    const startingDisc = track?.disc_number ?? getDefaultDisc();
    const startingTitle = track?.title || "";

    row.innerHTML = `
        <div class="track-card-head">
            <span class="track-drag-handle" aria-label="Drag to reorder" title="Drag to reorder">⠿</span>
            <div class="track-number-wrap">
                <input type="number" class="track-number-input" min="1" step="1" style="width:58px;min-width:58px;text-align:center" value="${escapeAttribute(track?.track_number ?? index + 1)}" aria-label="Track number">
                <span class="track-disc-label">DISC ${escapeHtml(startingDisc)}</span>
            </div>
            <div class="track-card-identity">
                <strong class="track-card-title">${escapeHtml(startingTitle || "Untitled track")}</strong>
                <span class="track-card-meta">${track?.audio_url ? "AUDIO UPLOADED" : "NO AUDIO FILE"}</span>
            </div>
            <div class="track-card-actions">
                <button type="button" class="track-move-up" title="Move up" aria-label="Move track up">↑</button>
                <button type="button" class="track-move-down" title="Move down" aria-label="Move track down">↓</button>
                <button type="button" class="track-expand" aria-expanded="${startsExpanded}">${startsExpanded ? 'CLOSE <span>−</span>' : 'EDIT <span>＋</span>'}</button>
                <button type="button" class="remove-track" aria-label="Remove track">×</button>
            </div>
        </div>

        <div class="track-fields">
            <div class="track-fields-heading">
                <span>TRACK DETAILS</span>
                <span class="track-existing-id">${track?.id ? "SAVED TRACK" : "NEW TRACK"}</span>
            </div>
            <div class="form-group">
                <label>DISC NUMBER</label>
                <input type="number" class="track-disc" min="1" step="1" value="${escapeAttribute(startingDisc)}">
            </div>
            <div class="form-group">
                <label>TRACK TITLE</label>
                <input type="text" class="track-title" value="${escapeAttribute(startingTitle)}" placeholder="Track title">
            </div>
            <div class="form-group">
                <label>ARTISTS</label>
                <input type="text" class="track-artists" value="${escapeAttribute(track?.artists || "Phantom Heartbeats")}" placeholder="Phantom Heartbeats">
            </div>
            <div class="form-group full">
                <label>AUDIO FILE</label>
                <input type="file" class="track-audio" accept="audio/flac,audio/*,.flac,.wav">
                <div class="track-current">${track?.audio_url ? "Current audio uploaded. Choose a file to replace it." : "No audio uploaded yet."}</div>
            </div>
            <div class="form-group full">
                <div class="lyrics-editor">
                    <div class="lyrics-editor-heading">
                        <div><span class="lyrics-eyebrow">LYRICS WORKSPACE</span><h3>SYNCED LYRICS</h3></div>
                        <span class="lyrics-line-count">0 LINES</span>
                    </div>
                    <div class="lyrics-player">
                        <audio class="lyrics-audio" controls preload="metadata"></audio>
                        <div class="lyrics-player-status">${track?.audio_url ? "Audio ready to preview" : "Upload audio to preview and sync lyrics"}</div>
                    </div>
                    <div class="lyrics-toolbar">
                        <button type="button" class="lyrics-add">+ ADD LINE</button>
                        <button type="button" class="lyrics-import">IMPORT LRC</button>
                        <button type="button" class="lyrics-export">EXPORT LRC</button>
                        <input type="file" class="lyrics-import-file" accept=".lrc,text/plain" hidden>
                    </div>
                    <div class="lyrics-shortcuts"><span><kbd>SPACE</kbd> Play / Pause</span><span><kbd>CTRL</kbd> + <kbd>ENTER</kbd> Set timestamp</span></div>
                    <div class="lyrics-line-list"></div>
                    <div class="lyrics-empty">No lyric lines yet. Add a line or import an LRC file.</div>
                    <textarea class="track-lyrics lyrics-source" rows="12" spellcheck="false" aria-label="Raw LRC lyrics">${escapeHtml(track?.lyrics_lrc || "")}</textarea>
                </div>
            </div>
        </div>
    `;

    const titleInput = row.querySelector(".track-title");
    const discInput = row.querySelector(".track-disc");
    const audioInput = row.querySelector(".track-audio");

    row.querySelector(".track-expand").addEventListener("click", () => {
        const opening = row.classList.contains("is-collapsed");
        row.classList.toggle("is-collapsed", !opening);
        row.querySelector(".track-expand").setAttribute("aria-expanded", String(opening));
        row.querySelector(".track-expand").innerHTML = opening ? 'CLOSE <span>−</span>' : 'EDIT <span>＋</span>';
    });

    titleInput.addEventListener("input", () => {
        row.querySelector(".track-card-title").textContent = titleInput.value.trim() || "Untitled track";
    });
    discInput.addEventListener("change", () => {
        renumberTracks();
        updateTrackCardSummary(row);
    });
    audioInput.addEventListener("change", () => {
        const file = audioInput.files?.[0];
        row.querySelector(".track-card-meta").textContent = file ? `NEW FILE · ${file.name}` : (row.dataset.audioUrl ? "AUDIO UPLOADED" : "NO AUDIO FILE");
        row.querySelector(".track-current").textContent = file ? `Selected: ${file.name}` : (row.dataset.audioUrl ? "Current audio uploaded. Choose a file to replace it." : "No audio uploaded yet.");
    });

    row.querySelector(".remove-track").addEventListener("click", async () => removeTrackRow(row));
    row.querySelector(".track-move-up").addEventListener("click", () => moveTrackRow(row, -1));
    row.querySelector(".track-move-down").addEventListener("click", () => moveTrackRow(row, 1));

    row.addEventListener("dragstart", event => {
        if (event.target.closest("input, textarea, button, audio")) {
            event.preventDefault();
            return;
        }
        row.classList.add("is-dragging");
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", "track");
    });
    row.addEventListener("dragend", () => {
        row.classList.remove("is-dragging");
        tracksContainer.querySelectorAll(".track-row").forEach(item => item.classList.remove("drop-before", "drop-after"));
        renumberTracks();
    });
    row.addEventListener("dragover", event => {
        const dragged = tracksContainer.querySelector(".track-row.is-dragging");
        if (!dragged || dragged === row) return;
        event.preventDefault();
        const rect = row.getBoundingClientRect();
        const after = event.clientY > rect.top + rect.height / 2;
        row.classList.toggle("drop-before", !after);
        row.classList.toggle("drop-after", after);
    });
    row.addEventListener("dragleave", event => {
        if (!row.contains(event.relatedTarget)) row.classList.remove("drop-before", "drop-after");
    });
    row.addEventListener("drop", event => {
        event.preventDefault();
        const dragged = tracksContainer.querySelector(".track-row.is-dragging");
        if (!dragged || dragged === row) return;
        const after = row.classList.contains("drop-after");
        tracksContainer.insertBefore(dragged, after ? row.nextSibling : row);
        row.classList.remove("drop-before", "drop-after");
        renumberTracks();
        updateEditorCounts();
        setEditorDirty(true);
    });

    tracksContainer.appendChild(row);
    initializeLyricsEditor(row);
    renumberTracks();
    updateEditorCounts();
    updateTrackCardSummary(row);
}

function updateTrackCardSummary(row) {
    if (!row) return;
    const disc = Math.max(1, parseInt(row.querySelector(".track-disc")?.value, 10) || 1);
    const discLabel = row.querySelector(".track-disc-label");
    if (discLabel) discLabel.textContent = `DISC ${disc}`;
}

function moveTrackRow(row, direction) {
    if (!row) return;
    const rows = Array.from(tracksContainer.querySelectorAll(".track-row"));
    const index = rows.indexOf(row);
    const target = rows[index + direction];
    if (!target) return;
    if (direction < 0) tracksContainer.insertBefore(row, target);
    else tracksContainer.insertBefore(target, row);
    renumberTracks();
    updateEditorCounts();
    setEditorDirty(true);
}


// ============================================================
// LYRICS EDITOR
// ============================================================

function parseLrc(lyrics) {
    const result = [];

    const timestampPattern =
        /\[(\d{1,3}):([0-5]\d)(?:\.(\d{1,3}))?\]/g;

    String(lyrics || "").split(/\r?\n/).forEach(line => {
        const matches = [...line.matchAll(timestampPattern)];

        if (!matches.length) return;

        const text = line.replace(timestampPattern, "").trim();

        matches.forEach(match => {
            const minutes = Number(match[1]);
            const seconds = Number(match[2]);

            const fraction = Number(
                (match[3] || "0").padEnd(3, "0")
            );

            result.push({
                time: minutes * 60 + seconds + fraction / 1000,
                text
            });
        });
    });

    return result.sort((a, b) => a.time - b.time);
}


function formatLrcTime(seconds) {
    const safeTime = Math.max(0, Number(seconds) || 0);

    const totalCentiseconds = Math.round(safeTime * 100);
    const minutes = Math.floor(totalCentiseconds / 6000);
    const remaining = totalCentiseconds % 6000;

    const wholeSeconds = Math.floor(remaining / 100);
    const centiseconds = remaining % 100;

    return (
        `[${String(minutes).padStart(2, "0")}:` +
        `${String(wholeSeconds).padStart(2, "0")}.` +
        `${String(centiseconds).padStart(2, "0")}]`
    );
}


function initializeLyricsEditor(row) {
    const audio = row.querySelector(".lyrics-audio");
    const audioInput = row.querySelector(".track-audio");
    const source = row.querySelector(".track-lyrics");
    const list = row.querySelector(".lyrics-line-list");
    const empty = row.querySelector(".lyrics-empty");
    const count = row.querySelector(".lyrics-line-count");
    const status = row.querySelector(".lyrics-player-status");

    let lines = parseLrc(source.value);
    let selectedIndex = -1;
    let previewObjectUrl = null;

    if (row.dataset.audioUrl) {
        audio.src = row.dataset.audioUrl;
    }

    function updateSource() {
        source.value = lines
            .map(line => `${formatLrcTime(line.time)}${line.text}`)
            .join("\n");
    }

    function updateStatus(message) {
        status.textContent = message;
    }

    function renderLines() {
        list.innerHTML = "";

        count.textContent =
            `${lines.length} LINE${lines.length === 1 ? "" : "S"}`;

        empty.hidden = lines.length > 0;

        lines.forEach((line, index) => {
            const item = document.createElement("div");
            item.className = "lyrics-line";

            if (index === selectedIndex) {
                item.classList.add("selected");
            }

            const number = document.createElement("span");
            number.className = "lyrics-line-number";
            number.textContent = String(index + 1).padStart(2, "0");

            const time = document.createElement("input");
            time.type = "text";
            time.className = "lyrics-time";
            time.value = formatLrcTime(line.time).slice(1, -1);
            time.placeholder = "00:00.00";
            time.setAttribute(
                "aria-label",
                `Timestamp for line ${index + 1}`
            );

            const text = document.createElement("input");
            text.type = "text";
            text.className = "lyrics-text";
            text.value = line.text;
            text.placeholder = "Enter lyric line...";
            text.setAttribute(
                "aria-label",
                `Lyrics for line ${index + 1}`
            );

            const actions = document.createElement("div");
            actions.className = "lyrics-line-actions";

            const setTime = document.createElement("button");
            setTime.type = "button";
            setTime.className = "lyrics-set-time";
            setTime.textContent = "SET";
            setTime.title = "Set timestamp to current playback time";

            const up = document.createElement("button");
            up.type = "button";
            up.textContent = "↑";
            up.title = "Move line up";
            up.disabled = index === 0;

            const down = document.createElement("button");
            down.type = "button";
            down.textContent = "↓";
            down.title = "Move line down";
            down.disabled = index === lines.length - 1;

            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "lyrics-delete";
            remove.textContent = "×";
            remove.title = "Delete line";

            actions.append(setTime, up, down, remove);
            item.append(number, time, text, actions);

            function selectLine() {
                selectedIndex = index;

                list.querySelectorAll(".lyrics-line").forEach((lineElement, i) => {
                    lineElement.classList.toggle(
                        "selected",
                        i === selectedIndex
                    );
                });
            }

            item.addEventListener("click", selectLine);
            time.addEventListener("focus", selectLine);
            text.addEventListener("focus", selectLine);

            time.addEventListener("change", () => {
                const match = time.value.trim().match(
                    /^(\d{1,3}):([0-5]\d)(?:\.(\d{1,3}))?$/
                );

                if (!match) {
                    time.value =
                        formatLrcTime(line.time).slice(1, -1);

                    updateStatus("Invalid timestamp. Use MM:SS.xx");
                    return;
                }

                line.time =
                    Number(match[1]) * 60 +
                    Number(match[2]) +
                    Number((match[3] || "0").padEnd(3, "0")) / 1000;

                updateSource();
                updateStatus("Timestamp updated.");
            });

            text.addEventListener("input", () => {
                line.text = text.value;
                updateSource();
            });

            setTime.addEventListener("click", event => {
                event.stopPropagation();

                line.time = audio.currentTime || 0;
                selectedIndex = index;

                updateSource();
                renderLines();

                updateStatus(
                    "Timestamp set from current playback position."
                );
            });

            up.addEventListener("click", event => {
                event.stopPropagation();

                if (index === 0) return;

                [lines[index - 1], lines[index]] =
                    [lines[index], lines[index - 1]];

                selectedIndex = index - 1;

                updateSource();
                renderLines();
            });

            down.addEventListener("click", event => {
                event.stopPropagation();

                if (index >= lines.length - 1) return;

                [lines[index + 1], lines[index]] =
                    [lines[index], lines[index + 1]];

                selectedIndex = index + 1;

                updateSource();
                renderLines();
            });

            remove.addEventListener("click", event => {
                event.stopPropagation();

                lines.splice(index, 1);
                selectedIndex = -1;

                updateSource();
                renderLines();

                updateStatus("Lyric line removed.");
            });

            list.appendChild(item);
        });

        updateSource();
    }

    function addLine() {
        const newLine = {
            time: audio.currentTime || 0,
            text: ""
        };

        lines.push(newLine);
        lines.sort((a, b) => a.time - b.time);

        selectedIndex = lines.indexOf(newLine);

        updateSource();
        renderLines();

        list.querySelector(
            ".lyrics-line.selected .lyrics-text"
        )?.focus();

        updateStatus("New lyric line added.");
    }

    row.querySelector(".lyrics-add").addEventListener("click", addLine);

    row.querySelector(".lyrics-import").addEventListener("click", () => {
        row.querySelector(".lyrics-import-file").click();
    });

    row.querySelector(".lyrics-import-file").addEventListener(
        "change",
        async event => {
            const file = event.target.files?.[0];

            if (!file) return;

            try {
                const content = await file.text();
                const imported = parseLrc(content);

                if (!imported.length) {
                    throw new Error(
                        "No valid timestamped lyrics were found."
                    );
                }

                lines = imported;
                selectedIndex = -1;

                updateSource();
                renderLines();

                updateStatus(
                    `Imported ${lines.length} lyric lines.`
                );

            } catch (error) {
                updateStatus(error.message);
            }

            event.target.value = "";
        }
    );

    row.querySelector(".lyrics-export").addEventListener("click", () => {
        updateSource();

        const blob = new Blob([source.value], {
            type: "text/plain;charset=utf-8"
        });

        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");

        const trackName =
            row.querySelector(".track-title").value.trim() || "lyrics";

        link.href = url;

        link.download =
            `${trackName.replace(/[^\w-]+/g, "_")}.lrc`;

        document.body.appendChild(link);
        link.click();
        link.remove();

        URL.revokeObjectURL(url);

        updateStatus("LRC file exported.");
    });

    audioInput.addEventListener("change", () => {
        const file = audioInput.files?.[0];

        if (!file) return;

        if (previewObjectUrl) {
            URL.revokeObjectURL(previewObjectUrl);
        }

        previewObjectUrl = URL.createObjectURL(file);
        audio.src = previewObjectUrl;

        updateStatus(`Previewing: ${file.name}`);
    });

    audio.addEventListener("loadedmetadata", () => {
        updateStatus(
            `Audio loaded · ${formatLrcTime(audio.duration).slice(1, -1)}`
        );
    });

    audio.addEventListener("error", () => {
        updateStatus("Could not load audio preview.");
    });

    row.addEventListener("keydown", event => {
        const target = event.target;

        const isTyping = target.matches(
            "input, textarea, select, [contenteditable='true']"
        );

        if (
            event.code === "Space" &&
            !isTyping &&
            target.tagName !== "BUTTON" &&
            target.tagName !== "AUDIO"
        ) {
            event.preventDefault();

            if (audio.paused) {
                audio.play().catch(() => {
                    updateStatus("Audio playback could not start.");
                });
            } else {
                audio.pause();
            }
        }

        if (
            event.ctrlKey &&
            event.key === "Enter" &&
            selectedIndex >= 0
        ) {
            event.preventDefault();

            lines[selectedIndex].time = audio.currentTime || 0;

            updateSource();
            renderLines();

            updateStatus("Selected line timestamp updated.");
        }
    });

    renderLines();
}


// ============================================================
// RENUMBER TRACKS
// ============================================================

function renumberTracks() {
    const rows = tracksContainer.querySelectorAll(".track-row");

    const discCounters = {};

    rows.forEach(row => {
        const discInput = row.querySelector(".track-disc");

        const disc = Math.max(
            1,
            parseInt(discInput?.value, 10) || 1
        );

        if (!discCounters[disc]) {
            discCounters[disc] = 0;
        }

        discCounters[disc]++;

        updateTrackCardSummary(row);
        const index = Array.from(rows).indexOf(row);
        const up = row.querySelector(".track-move-up");
        const down = row.querySelector(".track-move-down");
        if (up) up.disabled = index === 0;
        if (down) down.disabled = index === rows.length - 1;
    });
}


// ============================================================
// REMOVE INDIVIDUAL TRACK
// ============================================================

async function removeTrackRow(row) {
    if (!row) return;

    const trackId = row.dataset.trackId || null;
    const audioUrl = row.dataset.audioUrl || null;

    const trackTitle =
        row.querySelector(".track-title")?.value.trim() ||
        "this track";

    if (!trackId) {
        row.remove();

        renumberTracks();
        updateEditorCounts();

        if (!tracksContainer.querySelector(".track-row")) {
            addEmptyTrackMessage();
        }

        return;
    }

    const confirmed = window.confirm(
        `Permanently delete "${trackTitle}"?\n\n` +
        "This removes the track from the database and deletes its audio file from storage."
    );

    if (!confirmed) return;

    removeButtonLoading(row, true);

    try {
        const { error } = await supabaseClient
            .from("tracks")
            .delete()
            .eq("id", trackId);

        if (error) throw error;

        if (audioUrl) {
            await deleteR2FileFromUrl(audioUrl, true);
        }

        row.remove();

        renumberTracks();
        updateEditorCounts();

        if (!tracksContainer.querySelector(".track-row")) {
            addEmptyTrackMessage();
        }

        showSaveMessage(`"${trackTitle}" deleted.`);

    } catch (error) {
        console.error("Track deletion failed:", error);

        showSaveMessage(
            `Could not delete track: ${error.message}`,
            true
        );

        removeButtonLoading(row, false);
    }
}


function addEmptyTrackMessage() {
    if (tracksContainer.querySelector(".track-row")) return;

    tracksContainer.innerHTML = `
        <div class="empty-tracks">NO TRACKS YET</div>
    `;
}


function removeButtonLoading(row, loading) {
    const button = row.querySelector(".remove-track");

    if (!button) return;

    button.disabled = loading;
    button.textContent = loading ? "DELETING..." : "REMOVE";
}


// ============================================================
// DELETE RELEASE
// ============================================================

if (deleteReleaseButton) {
    deleteReleaseButton.addEventListener("click", async () => {
        if (!currentRelease?.id) {
            showSaveMessage(
                "No saved release is currently open.",
                true
            );
            return;
        }

        const releaseId = currentRelease.id;

        const title =
            currentRelease.title ||
            releaseTitle.value.trim() ||
            "this release";

        const confirmed = window.confirm(
            `DELETE "${title}"?\n\n` +
            "This will permanently delete:\n" +
            "• the release\n" +
            "• all tracks\n" +
            "• all synced lyrics\n" +
            "• all track audio files\n" +
            "• all release videos\n" +
            "• the cover\n\n" +
            "THIS CANNOT BE UNDONE."
        );

        if (!confirmed) return;

        deleteReleaseButton.disabled = true;
        deleteReleaseButton.textContent = "DELETING...";

        try {
            const { data: tracks, error: tracksError } =
                await supabaseClient
                    .from("tracks")
                    .select("id, audio_url")
                    .eq("release_id", releaseId);

            if (tracksError) throw tracksError;

            const { error: videosDeleteError } =
                await supabaseClient
                    .from("release_videos")
                    .delete()
                    .eq("release_id", releaseId);

            if (videosDeleteError) {
                throw videosDeleteError;
            }

            for (const track of tracks || []) {
                if (track.audio_url) {
                    await deleteR2FileFromUrl(
                        track.audio_url,
                        true
                    );
                }
            }

            if (currentRelease.cover_url) {
                await deleteR2FileFromUrl(
                    currentRelease.cover_url,
                    true
                );
            }

            const { error: releaseError } =
                await supabaseClient
                    .from("releases")
                    .delete()
                    .eq("id", releaseId);

            if (releaseError) throw releaseError;

            currentRelease = null;

            releaseIdInput.value = "";

            editor.classList.add("hidden");

            await loadReleases();

        } catch (error) {
            console.error("Delete release error:", error);

            showSaveMessage(
                `Delete failed: ${error.message}`,
                true
            );

        } finally {
            deleteReleaseButton.disabled = false;
            deleteReleaseButton.textContent = "DELETE RELEASE";
        }
    });
}


// ============================================================
// SAVE FORM
// ============================================================

releaseForm.addEventListener("submit", async event => {
    event.preventDefault();

    saveMessage.textContent = "";

    const saveButton =
        releaseForm.querySelector('button[type="submit"]');

    try {
        saveButton.disabled = true;
        saveButton.textContent = "SAVING...";

        await saveRelease();

        await loadReleases();

        editorDirty = false;
        editor.classList.add("hidden");

    } catch (error) {
        console.error("Save error:", error);

        saveMessage.textContent =
            error.message || "Something went wrong while saving.";

        saveMessage.classList.add("error");

    } finally {
        saveButton.disabled = false;
        saveButton.textContent = "SAVE RELEASE";
    }
});


// ============================================================
// SAVE RELEASE
// ============================================================

async function saveRelease() {
    const title = releaseTitle.value.trim();

    if (!title) {
        throw new Error("Release title is required.");
    }

    const type = releaseType.value;

    const artists =
        releaseArtists.value.trim() || "Phantom Heartbeats";

    const releaseDateValue =
        releaseDate.value || null;

    const published =
        releasePublished.checked;

    const isMPage =
        releaseMPage.checked;

    let releaseId;

    const releasePayload = {
        type,
        title,
        artists,
        release_date: releaseDateValue,
        published,
        is_m_page: isMPage
    };


    // --------------------------------------------------------
    // CREATE / UPDATE RELEASE
    // --------------------------------------------------------

    if (currentRelease) {
        const { error } = await supabaseClient
            .from("releases")
            .update(releasePayload)
            .eq("id", currentRelease.id);

        if (error) throw error;

        releaseId = currentRelease.id;

        currentRelease = {
            ...currentRelease,
            ...releasePayload
        };

    } else {
        const { data, error } = await supabaseClient
            .from("releases")
            .insert(releasePayload)
            .select()
            .single();

        if (error) throw error;

        releaseId = data.id;
        currentRelease = data;
    }


    // --------------------------------------------------------
    // COVER
    // --------------------------------------------------------

    const selectedCover = coverFile.files[0];

    if (selectedCover) {
        const newCoverUrl = await uploadFile(
            selectedCover,
            `covers/${releaseId}`
        );

        const oldCoverUrl = currentRelease.cover_url;

        const { error } = await supabaseClient
            .from("releases")
            .update({
                cover_url: newCoverUrl
            })
            .eq("id", releaseId);

        if (error) throw error;

        if (oldCoverUrl && oldCoverUrl !== newCoverUrl) {
            await deleteR2FileFromUrl(oldCoverUrl);
        }

        currentRelease.cover_url = newCoverUrl;
    }


    // --------------------------------------------------------
    // LOAD EXISTING TRACKS
    // --------------------------------------------------------

    const { data: oldTracks, error: oldTracksError } =
        await supabaseClient
            .from("tracks")
            .select("*")
            .eq("release_id", releaseId);

    if (oldTracksError) throw oldTracksError;

    // Temporarily move saved tracks out of their current positions.
    // This allows manual renumbering and position swaps without hitting
    // the (release_id, disc_number, track_number) unique constraint.
    const maxByDisc = {};
    for (const track of oldTracks || []) {
        const disc = Number(track.disc_number || 1);
        maxByDisc[disc] = Math.max(maxByDisc[disc] || 0, Number(track.track_number) || 0);
    }

    const tempCounters = {};
    for (const track of oldTracks || []) {
        const disc = Number(track.disc_number || 1);
        tempCounters[disc] = (tempCounters[disc] || 0) + 1;
        const { error } = await supabaseClient
            .from("tracks")
            .update({ track_number: (maxByDisc[disc] || 0) + tempCounters[disc] })
            .eq("id", track.id)
            .eq("release_id", releaseId);
        if (error) throw error;
    }

    // --------------------------------------------------------
    // READ TRACK ROWS
    // --------------------------------------------------------

    const rows = Array.from(
        tracksContainer.querySelectorAll(".track-row")
    );

    const keptTrackIds = new Set();



    for (let index = 0; index < rows.length; index++) {
        const row = rows[index];

        const titleInput = row.querySelector(".track-title");
        const artistsInput = row.querySelector(".track-artists");
        const discInput = row.querySelector(".track-disc");
        const audioInput = row.querySelector(".track-audio");
        const lyricsInput = row.querySelector(".track-lyrics");

        const trackTitle = titleInput.value.trim();

        const trackArtists =
            artistsInput.value.trim() || "Phantom Heartbeats";

        const discNumber = Math.max(
            1,
            parseInt(discInput?.value, 10) || 1
        );

        const numberInput = row.querySelector(".track-number-input");
        const trackNumber = parseInt(numberInput?.value, 10);

        if (!Number.isInteger(trackNumber) || trackNumber < 1) {
            throw new Error(`Track ${index + 1} needs a valid track number (1 or higher).`);
        }

        const lyricsLrc =
            lyricsInput?.value.trim() || null;

        if (!trackTitle) {
            throw new Error(
                `Track ${index + 1} needs a title.`
            );
        }

        if (lyricsLrc && !validateLrc(lyricsLrc)) {
            throw new Error(
                `Track ${index + 1} contains invalid synced lyrics.\n\n` +
                "Use timestamps like [00:12.40]Lyric line."
            );
        }

        const trackId = row.dataset.trackId || null;

        let oldTrack = null;

        if (trackId) {
            oldTrack =
                oldTracks?.find(track => track.id === trackId) || null;
        }

        let audioUrl =
            oldTrack?.audio_url ||
            row.dataset.audioUrl ||
            null;

        let durationSeconds =
            oldTrack?.duration_seconds || null;

        const selectedAudio = audioInput.files[0];


        // ----------------------------------------------------
        // REPLACE AUDIO
        // ----------------------------------------------------

        if (selectedAudio) {
            durationSeconds =
                await getAudioDuration(selectedAudio);

            const newAudioUrl = await uploadFile(
                selectedAudio,
                `audio/${releaseId}`
            );

            const oldAudioUrl = audioUrl;

            audioUrl = newAudioUrl;

            if (oldAudioUrl && oldAudioUrl !== newAudioUrl) {
                await deleteR2FileFromUrl(oldAudioUrl);
            }
        }


        // ----------------------------------------------------
        // TRACK PAYLOAD
        // ----------------------------------------------------

        const trackPayload = {
            track_number: trackNumber,
            disc_number: discNumber,
            title: trackTitle,
            artists: trackArtists,
            audio_url: audioUrl,
            duration_seconds: durationSeconds,
            lyrics_lrc: lyricsLrc
        };


        // ----------------------------------------------------
        // UPDATE EXISTING TRACK
        // ----------------------------------------------------

        if (oldTrack) {
            const { error } = await supabaseClient
                .from("tracks")
                .update(trackPayload)
                .eq("id", oldTrack.id);

            if (error) throw error;

            keptTrackIds.add(oldTrack.id);

            row.dataset.trackId = oldTrack.id;

        } else {

            // ------------------------------------------------
            // INSERT NEW TRACK
            // ------------------------------------------------

            const { data: insertedTrack, error } =
                await supabaseClient
                    .from("tracks")
                    .insert({
                        release_id: releaseId,
                        ...trackPayload
                    })
                    .select()
                    .single();

            if (error) throw error;

            keptTrackIds.add(insertedTrack.id);

            row.dataset.trackId = insertedTrack.id;
        }

        if (audioUrl) {
            row.dataset.audioUrl = audioUrl;
        }
    }


    // --------------------------------------------------------
    // DELETE TRACKS REMOVED FROM EDITOR
    // --------------------------------------------------------

    for (const oldTrack of oldTracks || []) {
        if (!keptTrackIds.has(oldTrack.id)) {
            const { error } = await supabaseClient
                .from("tracks")
                .delete()
                .eq("id", oldTrack.id);

            if (error) {
                throw error;
            }

            if (oldTrack.audio_url) {
                await deleteR2FileFromUrl(oldTrack.audio_url);
            }
        }
    }


    // --------------------------------------------------------
    // SAVE YOUTUBE VIDEOS
    // --------------------------------------------------------

    await saveReleaseVideos(releaseId);

    showSaveMessage(
        isMPage
            ? "Release saved and assigned to the MOURNING page."
            : "Release saved successfully."
    );
    editorDirty = false;
    const statusPill = document.getElementById("editor-status-pill");
    if (statusPill) {
        statusPill.textContent = published ? "PUBLISHED" : "DRAFT";
        statusPill.className = `status-pill ${published ? "published" : "draft"}`;
    }
    setEditorDirty(false);
}


// ============================================================
// LRC VALIDATION
// ============================================================

function validateLrc(lyrics) {
    const lines = lyrics
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean);

    if (!lines.length) return true;

    const timestampPattern =
        /^\[(\d{1,3}):([0-5]\d)(?:\.(\d{1,3}))?\]/;

    for (const line of lines) {
        if (!timestampPattern.test(line)) {
            return false;
        }

        const match = line.match(timestampPattern);

        if (!match) return false;

        const minutes = Number(match[1]);
        const seconds = Number(match[2]);

        if (minutes < 0 || seconds >= 60) {
            return false;
        }
    }

    return true;
}


// ============================================================
// CANCEL / CLOSE
// ============================================================

function closeEditor() {
    if (editorDirty && !window.confirm("You have unsaved changes. Close this release without saving?")) return;
    currentRelease = null;
    editorDirty = false;
    editor.classList.add("hidden");
    showSaveMessage("");
}

cancelButton.addEventListener("click", closeEditor);
closeEditorButton.addEventListener("click", closeEditor);


// ============================================================
// R2 UPLOAD
// ============================================================

async function uploadFile(file, folder) {
    if (!file) {
        throw new Error("No file selected.");
    }

    const token = await getAccessToken();

    const extension = getFileExtension(file);

    const safeName =
        sanitizeFilename(removeExtension(file.name)) || "file";

    const timestamp = Date.now();

    const objectKey =
        `${folder}/${safeName}-${timestamp}.${extension}`;

    const response = await fetch(
        `${WORKER_URL}/upload?key=${encodeURIComponent(objectKey)}`,
        {
            method: "POST",
            headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": file.type || getMimeType(extension)
            },
            body: file
        }
    );

    if (!response.ok) {
        let message = "Upload failed.";

        try {
            const data = await response.json();

            if (data.error) {
                message = data.error;
            }
        } catch {
            // Ignore response parsing error.
        }

        throw new Error(message);
    }

    return (
        `${WORKER_URL}/file?key=` +
        encodeURIComponent(objectKey)
    );
}


// ============================================================
// R2 DELETE
// ============================================================

async function deleteR2FileFromUrl(fileUrl, throwOnError = false) {
    if (!fileUrl) return;

    try {
        const parsed = new URL(fileUrl);

        const objectKey =
            parsed.searchParams.get("key");

        if (!objectKey) return;

        const token = await getAccessToken();

        const response = await fetch(
            `${WORKER_URL}/file?key=${encodeURIComponent(objectKey)}`,
            {
                method: "DELETE",
                headers: {
                    Authorization: `Bearer ${token}`
                }
            }
        );

        if (!response.ok) {
            let message = "Failed to delete R2 object.";

            try {
                const data = await response.json();

                if (data.error) {
                    message = data.error;
                }
            } catch {
                // Ignore response parsing error.
            }

            if (throwOnError) {
                throw new Error(message);
            }

            console.warn(message, objectKey);
        }

    } catch (error) {
        if (throwOnError) {
            throw error;
        }

        console.warn("R2 delete error:", error);
    }
}


// ============================================================
// FILE EXTENSION
// ============================================================

function getFileExtension(file) {
    const filename = file.name || "";
    const parts = filename.split(".");

    if (parts.length > 1) {
        return parts.pop().toLowerCase();
    }

    switch (file.type) {
        case "audio/flac":
            return "flac";

        case "audio/wav":
        case "audio/x-wav":
            return "wav";

        case "audio/mpeg":
            return "mp3";

        case "audio/mp4":
            return "m4a";

        case "image/jpeg":
            return "jpg";

        case "image/png":
            return "png";

        case "image/webp":
            return "webp";

        default:
            return "bin";
    }
}


// ============================================================
// MIME TYPE
// ============================================================

function getMimeType(extension) {
    switch (extension.toLowerCase()) {
        case "flac":
            return "audio/flac";

        case "wav":
            return "audio/wav";

        case "mp3":
            return "audio/mpeg";

        case "m4a":
            return "audio/mp4";

        case "jpg":
        case "jpeg":
            return "image/jpeg";

        case "png":
            return "image/png";

        case "webp":
            return "image/webp";

        default:
            return "application/octet-stream";
    }
}


// ============================================================
// AUDIO DURATION
// ============================================================

function getAudioDuration(file) {
    return new Promise(resolve => {
        const audio = document.createElement("audio");

        const objectUrl = URL.createObjectURL(file);

        audio.preload = "metadata";

        audio.addEventListener("loadedmetadata", () => {
            const duration = Number.isFinite(audio.duration)
                ? Math.round(audio.duration)
                : null;

            URL.revokeObjectURL(objectUrl);

            resolve(duration);
        });

        audio.addEventListener("error", () => {
            URL.revokeObjectURL(objectUrl);

            resolve(null);
        });

        audio.src = objectUrl;
    });
}


// ============================================================
// FILENAME HELPERS
// ============================================================

function removeExtension(filename) {
    const lastDot = filename.lastIndexOf(".");

    if (lastDot <= 0) {
        return filename;
    }

    return filename.slice(0, lastDot);
}


function sanitizeFilename(filename) {
    return filename
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-zA-Z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .toLowerCase();
}


// ============================================================
// INITIALIZE
// ============================================================

showLogin();

if (deleteReleaseButton) {
    deleteReleaseButton.disabled = true;
}

checkSession();

// Keyboard convenience: Escape returns to the catalog (with unsaved-change protection).
document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !editor.classList.contains("hidden")) closeEditor();
});
