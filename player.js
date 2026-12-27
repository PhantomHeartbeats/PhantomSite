/* =========================================================
   PHANTOM HEARTBEATS — MUSIC PLAYER
   Dynamic Supabase / R2 version
   TRUE GAPLESS WEB AUDIO PLAYBACK
   SYNCED LRC LYRICS
========================================================= */

let tracks = [];
let currentTrack = 0;
let currentReleaseId = null;
let isAutoContinuing = false;
let shuffleEnabled = false;

/* ===== WEB AUDIO STATE ===== */
let audioContext = null;
let masterGain = null;
let currentSource = null;
let scheduledNext = null;
let currentStartTime = 0;
let currentOffset = 0;
let isPlaying = false;
let playbackToken = 0;
let progressFrame = null;
let scheduledTrackTimer = null;
const decodedBuffers = new Map();
const bufferPromises = new Map();

/* ===== ARTWORK COLOR STATE ===== */
let currentCoverColor1 = [255, 181, 60];
let currentCoverColor2 = [255, 145, 0];
let currentCoverColor3 = [255, 210, 90];
let coverColorAnimationFrame = null;

/* ===== LYRICS STATE ===== */
let parsedLyrics = [];
let activeLyricIndex = -1;
let lyricsContainer = null;
let lyricsEnabled = true;

/* ===== DOM ===== */
const byId = id => document.getElementById(id);
const audio = byId("audio");
const trackList = byId("tracks");
const playerTitle = byId("player-title");
const playerArtist = byId("player-artist");
const playerArtwork = byId("player-artwork");
const playButton = byId("play-button");
const previousButton = byId("previous-button");
const nextButton = byId("next-button");
const shuffleButton = byId("shuffle-button");
const progress = byId("progress");
const currentTime = byId("current-time");
const duration = byId("duration");
const volume = byId("volume");
const volumeValue = byId("volume-value");
const volumeIcon = byId("volume-icon");
const musicPlayer = byId("music-player");
const fullscreenLyrics = byId("fullscreen-lyrics");
const fullscreenToggle = byId("fullscreen-toggle");

function setText(element, text) {
    if (element) element.textContent = text;
}

function setButtonLabel(button, label, title = label) {
    button.setAttribute("aria-label", label);
    button.setAttribute("title", title);
}

/* ===== LYRICS CONTAINER AND STYLES ===== */
lyricsContainer = byId("lyrics") || byId("lyrics-container") || byId("synced-lyrics");

function createLyricsContainer() {
    if (lyricsContainer) return lyricsContainer;
    lyricsContainer = document.createElement("div");
    lyricsContainer.id = "lyrics-container";
    lyricsContainer.className = "lyrics-container";
    (musicPlayer || document.body).appendChild(lyricsContainer);
    return lyricsContainer;
}

createLyricsContainer();

function createLyricsStyles() {
    if (byId("phantom-heartbeats-lyrics-styles")) return;
    const style = document.createElement("style");
    style.id = "phantom-heartbeats-lyrics-styles";
    style.textContent = `
        #lyrics-container, .lyrics-container {
            width: 100%; max-height: 420px; overflow-y: auto; overflow-x: hidden;
            padding: 32px 20px; box-sizing: border-box; text-align: center;
            scrollbar-width: none; scroll-behavior: smooth;
        }
        #lyrics-container::-webkit-scrollbar, .lyrics-container::-webkit-scrollbar { display: none; }
        .lyrics-line {
            margin: 12px 0; opacity: 0.35; transform: scale(0.98);
            transition: opacity 220ms ease, transform 220ms ease, filter 220ms ease;
            font-size: 1.05rem; line-height: 1.55; font-weight: 500; filter: blur(0.1px);
        }
        .lyrics-line.past { opacity: 0.48; }
        .lyrics-line.active { opacity: 1; transform: scale(1); font-weight: 700; filter: none; }
        .lyrics-empty { opacity: 0.45; padding: 30px 20px; text-align: center; }
    `;
    document.head.appendChild(style);
}

createLyricsStyles();

function updateLyricsToggle() {
    document.querySelectorAll("#lyrics-toggle").forEach(button => {
        setButtonLabel(button, lyricsEnabled ? "Turn lyrics off" : "Turn lyrics on");
        button.classList.toggle("active", lyricsEnabled);
    });
}

document.addEventListener("click", event => {
    if (!event.target.closest("#lyrics-toggle")) return;
    event.preventDefault();
    lyricsEnabled = !lyricsEnabled;
    updateLyricsToggle();
    if (!lyricsEnabled) {
        parsedLyrics = [];
        activeLyricIndex = -1;
        if (lyricsContainer) {
            lyricsContainer.innerHTML = "";
            lyricsContainer.hidden = true;
        }
        return;
    }
    const track = tracks[currentTrack];
    if (track) {
        renderLyrics(track);
        updateLyrics(getCurrentTime());
    }
});

updateLyricsToggle();

/* ===== LRC PARSER ===== */
function parseLRC(lyrics) {
    if (!lyrics || typeof lyrics !== "string") return [];
    const result = [];
    const timestampRegex = /\[(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?\]/g;
    for (const rawLine of lyrics.split(/\r?\n/)) {
        const matches = [...rawLine.matchAll(timestampRegex)];
        if (!matches.length) continue;
        const text = rawLine.replace(timestampRegex, "").trim();
        if (!text) continue;
        for (const match of matches) {
            const fraction = match[3] || "0";
            const milliseconds = Number(fraction.padEnd(3, "0"));
            const time = Number(match[1]) * 60 + Number(match[2]) + milliseconds / 1000;
            result.push({ time, text });
        }
    }
    return result.sort((a, b) => a.time - b.time);
}

/* ===== RENDER / CLEAR / UPDATE LYRICS ===== */
function resetLyricContainers(hidden) {
    [lyricsContainer, fullscreenLyrics].forEach(container => {
        if (!container) return;
        container.innerHTML = "";
        container.hidden = hidden;
    });
}

function renderLyrics(track) {
    if (!lyricsEnabled) return;
    activeLyricIndex = -1;
    parsedLyrics = parseLRC(track?.lyricsLrc || track?.lyrics_lrc || "");
    resetLyricContainers(!parsedLyrics.length);
    parsedLyrics.forEach((lyric, index) => {
        [lyricsContainer, fullscreenLyrics].forEach(container => {
            if (!container) return;
            const element = document.createElement("div");
            element.className = "lyrics-line";
            element.dataset.index = index;
            element.dataset.time = lyric.time;
            element.textContent = lyric.text;
            element.addEventListener("click", () => seekTo(lyric.time));
            element.style.cursor = "pointer";
            container.appendChild(element);
        });
    });
}

function clearLyrics() {
    parsedLyrics = [];
    activeLyricIndex = -1;
    resetLyricContainers(true);
}

function updateLyrics(position = getCurrentTime()) {
    if (!lyricsEnabled || !parsedLyrics.length) return;
    let newIndex = -1;
    for (let i = 0; i < parsedLyrics.length; i++) {
        if (parsedLyrics[i].time <= position) newIndex = i;
        else break;
    }
    if (newIndex === activeLyricIndex) return;
    activeLyricIndex = newIndex;
    [lyricsContainer, fullscreenLyrics].forEach(container => {
        if (!container) return;
        container.querySelectorAll(".lyrics-line").forEach((element, index) => {
            element.classList.toggle("past", index < activeLyricIndex);
            element.classList.toggle("active", index === activeLyricIndex);
        });
    });
    // Scroll only the currently visible lyrics
    const activeContainer = document.fullscreenElement === musicPlayer ? fullscreenLyrics : lyricsContainer;
    if (activeContainer && activeLyricIndex >= 0) {
        activeContainer
            .querySelector(`.lyrics-line[data-index="${activeLyricIndex}"]`)
            ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
}

/* ===== AUDIO CONTEXT ===== */
function ensureAudioContext() {
    if (audioContext) return audioContext;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) throw new Error("Web Audio API is not supported by this browser.");
    audioContext = new AudioContextClass();
    masterGain = audioContext.createGain();
    masterGain.gain.value = Number(volume?.value || 1);
    masterGain.connect(audioContext.destination);
    return audioContext;
}

async function resumeAudioContext() {
    const context = ensureAudioContext();
    if (context.state === "suspended") await context.resume();
}

/* ===== BUFFER LOADING ===== */
async function loadTrackBuffer(track) {
    if (!track || !track.file) throw new Error("Track has no audio file.");
    const url = track.file;
    if (decodedBuffers.has(url)) return decodedBuffers.get(url);
    if (bufferPromises.has(url)) return bufferPromises.get(url);
    const promise = (async () => {
        const context = ensureAudioContext();
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Audio download failed: ${response.status}`);
        const buffer = await context.decodeAudioData(await response.arrayBuffer());
        decodedBuffers.set(url, buffer);
        return buffer;
    })();
    bufferPromises.set(url, promise);
    try {
        return await promise;
    } catch (error) {
        bufferPromises.delete(url);
        throw error;
    }
}

function getCurrentBuffer() {
    const track = tracks[currentTrack];
    if (!track) return null;
    return decodedBuffers.get(track.file) || null;
}

function getCurrentTime() {
    const buffer = getCurrentBuffer();
    if (!buffer) return 0;
    const position = !isPlaying || !audioContext ? currentOffset : audioContext.currentTime - currentStartTime;
    return Math.min(Math.max(position, 0), buffer.duration);
}

/* ===== SOURCE CONTROL ===== */
function stopSource(source) {
    if (!source) return;
    try {
        source.onended = null;
        source.stop();
    } catch {
        /* Source may already be stopped. */
    }
}

function clearTrackTimer() {
    if (scheduledTrackTimer) {
        clearTimeout(scheduledTrackTimer);
        scheduledTrackTimer = null;
    }
}

function clearScheduledNext() {
    clearTrackTimer();
    if (scheduledNext?.source) stopSource(scheduledNext.source);
    scheduledNext = null;
}

function resetPlayback() {
    playbackToken++;
    clearTrackTimer();
    if (currentSource) stopSource(currentSource);
    clearScheduledNext();
    currentSource = null;
    isPlaying = false;
    currentStartTime = 0;
    currentOffset = 0;
    stopProgressAnimation();
    setPlayState(false);
    updateActiveTrack();
    updateProgressDisplay();
}

function stopPlayback() {
    resetPlayback();
    currentOffset = 0;
    updateProgressDisplay();
    updateLyrics(0);
}

function createSource(buffer, startTime, offset, onEnded) {
    const source = ensureAudioContext().createBufferSource();
    source.buffer = buffer;
    source.connect(masterGain);
    source.onended = onEnded;
    source.start(startTime, offset);
    return source;
}

/* ===== GAPLESS SCHEDULING ===== */
async function scheduleNextTrack() {
    if (!isPlaying || scheduledNext) return;
    const nextIndex = currentTrack + 1;
    if (nextIndex >= tracks.length) return;
    const nextTrack = tracks[nextIndex];
    if (!nextTrack?.file) return;
    const currentBuffer = getCurrentBuffer();
    if (!currentBuffer) return;
    const context = ensureAudioContext();
    const startTime = currentStartTime + currentBuffer.duration;
    try {
        const nextBuffer = await loadTrackBuffer(nextTrack);
        if (!isPlaying || currentTrack + 1 !== nextIndex) return;
        const source = createSource(nextBuffer, startTime, 0, () => handleScheduledTrackEnded(source, nextIndex));
        scheduledNext = { source, trackIndex: nextIndex, startTime };
        const delay = Math.max((startTime - context.currentTime) * 1000, 0);
        scheduledTrackTimer = setTimeout(() => {
            scheduledTrackTimer = null;
            commitScheduledTrack(source, nextIndex);
        }, delay);
    } catch (error) {
        console.warn("Could not prepare next track:", error);
    }
}

function commitScheduledTrack(source, trackIndex) {
    if (!scheduledNext || scheduledNext.source !== source || !isPlaying) return;
    currentSource = source;
    currentTrack = trackIndex;
    currentReleaseId = tracks[currentTrack]?.releaseId || currentReleaseId;
    currentStartTime = scheduledNext.startTime;
    currentOffset = 0;
    scheduledNext = null;
    updatePlayerDisplay();
    updateMediaSession();
    updateActiveTrack();
    updateProgressDisplay();
    preloadNextTrack();
}

function handleScheduledTrackEnded(source, trackIndex) {
    if (currentSource !== source || currentTrack !== trackIndex) return;
    if (scheduledNext) return;
    continueAfterTrack();
}

function preloadNextTrack() {
    if (!tracks.length) return;
    const nextIndex = currentTrack + 1;
    if (nextIndex >= tracks.length) return;
    const nextTrack = tracks[nextIndex];
    if (!nextTrack?.file) return;
    loadTrackBuffer(nextTrack)
        .then(() => {
            if (isPlaying && currentTrack + 1 === nextIndex) scheduleNextTrack();
        })
        .catch(error => console.warn("Could not preload next track:", error));
}

/* ===== LOADING AND PLAYBACK ===== */
window.setPlayerTracks = function (newTracks) {
    resetPlayback();
    tracks = Array.isArray(newTracks) ? newTracks : [];
    currentTrack = 0;
    currentReleaseId = tracks[0]?.releaseId || null;
    if (!tracks.length) {
        setText(playerTitle, "Select a track");
        setText(playerArtist, "Phantom Heartbeats");
        if (playerArtwork) playerArtwork.removeAttribute("src");
        clearLyrics();
        if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
        return;
    }
    createTrackList();
    loadTrack(0, false);
};

async function loadTrack(index, autoplay = false, forceLoad = false) {
    if (index < 0 || index >= tracks.length) return;
    const track = tracks[index];
    currentTrack = index;
    currentReleaseId = track.releaseId || currentReleaseId || null;
    updatePlayerDisplay();
    updateMediaSession();
    if (progress) {
        progress.value = 0;
        progress.style.setProperty("--progress", "0%");
    }
    setText(currentTime, "0:00");
    setText(duration, "0:00");
    updateLyrics(0);
    try {
        const buffer = await loadTrackBuffer(track);
        if (currentTrack !== index) return;
        setText(duration, formatTime(buffer.duration));
        setText(byId(`duration-${index}`), formatTime(buffer.duration));
        preloadNextTrack();
        if (autoplay) await startCurrentTrack(0);
    } catch (error) {
        console.error("Could not load track:", error);
    }
}

async function startCurrentTrack(offset = 0) {
    if (!tracks.length) return;
    const track = tracks[currentTrack];
    if (!track) return;
    const token = ++playbackToken;
    try {
        await resumeAudioContext();
        const buffer = await loadTrackBuffer(track);
        if (token !== playbackToken) return;
        clearScheduledNext();
        if (currentSource) {
            stopSource(currentSource);
            currentSource = null;
        }
        const context = ensureAudioContext();
        const safeOffset = Math.min(Math.max(Number(offset) || 0, 0), Math.max(buffer.duration - 0.0001, 0));
        const startTime = context.currentTime + 0.02;
        currentStartTime = startTime - safeOffset;
        currentOffset = safeOffset;
        const source = createSource(buffer, startTime, safeOffset, () => handleCurrentSourceEnded(source));
        currentSource = source;
        isPlaying = true;
        updatePlayerDisplay();
        updateMediaSession();
        setPlayState(true);
        updateActiveTrack();
        startProgressAnimation();
        preloadNextTrack();
    } catch (error) {
        console.error("Could not start track:", error);
        isPlaying = false;
        setPlayState(false);
        updateActiveTrack();
    }
}

function handleCurrentSourceEnded(source) {
    if (currentSource !== source || scheduledNext) return;
    currentSource = null;
    if (isPlaying) continueAfterTrack();
}

function playTrack(index) {
    if (index < 0 || index >= tracks.length) return;
    const switchingTracks = currentTrack !== index;
    if (switchingTracks) currentOffset = 0;
    currentTrack = index;
    currentReleaseId = tracks[index]?.releaseId || currentReleaseId;
    startCurrentTrack(switchingTracks ? 0 : currentOffset);
}

async function togglePlay() {
    if (!tracks.length) return;
    if (isPlaying) {
        pausePlayback();
        return;
    }
    await startCurrentTrack(currentOffset);
}

function pausePlayback() {
    if (!isPlaying) return;
    const position = getCurrentTime();
    playbackToken++;
    clearTrackTimer();
    if (currentSource) {
        stopSource(currentSource);
        currentSource = null;
    }
    clearScheduledNext();
    isPlaying = false;
    currentStartTime = 0;
    currentOffset = position;
    stopProgressAnimation();
    setPlayState(false);
    updateActiveTrack();
    updateProgressDisplay();
    updateLyrics(position);
}

async function continueAfterTrack() {
    if (isAutoContinuing) return;
    // Final track: continueIntoRandomRelease handles its own lock
    if (currentTrack >= tracks.length - 1) {
        await continueIntoRandomRelease();
        return;
    }
    isAutoContinuing = true;
    try {
        currentTrack = currentTrack + 1;
        currentOffset = 0;
        await startCurrentTrack(0);
    } finally {
        isAutoContinuing = false;
    }
}

function nextTrack() {
    if (!tracks.length) return;
    if (currentTrack < tracks.length - 1) {
        playTrack(currentTrack + 1);
        return;
    }
    continueIntoRandomRelease();
}

function previousTrack() {
    if (!tracks.length) return;
    if (getCurrentTime() > 3) {
        seekTo(0);
        return;
    }
    if (currentTrack > 0) {
        playTrack(currentTrack - 1);
        return;
    }
    if (typeof releases === "undefined" || typeof releaseTracks === "undefined") return;
    const releaseIndex = releases.findIndex(release => release.id === currentReleaseId);
    if (releaseIndex <= 0) return;
    for (let i = releaseIndex - 1; i >= 0; i--) {
        const previousRelease = releases[i];
        const previousTracks = buildReleasePlayerTracks(previousRelease);
        if (!previousTracks.length) continue;
        tracks = previousTracks;
        currentTrack = tracks.length - 1;
        currentReleaseId = previousRelease.id;
        createTrackList();
        currentOffset = 0;
        startCurrentTrack(0);
        return;
    }
}

/* ===== RELEASES ===== */
function buildReleasePlayerTracks(release) {
    if (!release || typeof releaseTracks === "undefined") return [];
    return (releaseTracks[release.id] || [])
        .filter(track => !!track.audio_url)
        .sort((a, b) => Number(a.track_number || 0) - Number(b.track_number || 0))
        .map(track => ({
            id: track.id,
            releaseId: release.id,
            releaseTitle: release.title,
            title: track.title,
            artists: track.artists || release.artists || "Phantom Heartbeats",
            file: track.audio_url,
            artwork: release.cover_url || "",
            duration: Number(track.duration_seconds) || 0,
            lyricsLrc: track.lyrics_lrc || ""
        }));
}

function getRandomNextRelease() {
    if (typeof releases === "undefined" || typeof releaseTracks === "undefined") return null;
    const candidates = releases.filter(release =>
        release &&
        release.id !== currentReleaseId &&
        (releaseTracks[release.id] || []).some(track => !!track.audio_url)
    );
    if (!candidates.length) return null;
    return candidates[Math.floor(Math.random() * candidates.length)];
}

async function continueIntoRandomRelease() {
    if (isAutoContinuing) return;
    isAutoContinuing = true;
    try {
        const nextRelease = getRandomNextRelease();
        const nextTracks = nextRelease ? buildReleasePlayerTracks(nextRelease) : [];
        if (!nextTracks.length) {
            stopPlayback();
            return;
        }
        resetPlayback();
        tracks = nextTracks;
        currentTrack = 0;
        currentReleaseId = nextRelease.id;
        createTrackList();
        await loadTrack(0, true, true);
    } catch (error) {
        console.error("Could not automatically continue to another release:", error);
        stopPlayback();
    } finally {
        isAutoContinuing = false;
    }
}

/* ===== TRACKLIST AND DISPLAY ===== */
function createTrackList() {
    if (!trackList) return;
    trackList.innerHTML = "";
    tracks.forEach((track, index) => {
        const trackElement = document.createElement("div");
        trackElement.className = "track";
        trackElement.dataset.index = index;
        trackElement.innerHTML = `
            <div class="track-number">${String(index + 1).padStart(2, "0")}</div>
            <div class="track-name">${escapeHtml(track.title)}</div>
            <div class="track-duration" id="duration-${index}">${track.duration ? formatTime(track.duration) : "--:--"}</div>
        `;
        trackElement.addEventListener("click", () => playTrack(index));
        trackList.appendChild(trackElement);
    });
}

function updateActiveTrack() {
    document.querySelectorAll(".track").forEach(element => {
        element.classList.toggle("active", Number(element.dataset.index) === currentTrack && isPlaying);
    });
}

function updatePlayerDisplay() {
    const track = tracks[currentTrack];
    if (!track) {
        clearLyrics();
        return;
    }
    setText(playerTitle, track.title || "Unknown track");
    setText(playerArtist, track.artists || "Phantom Heartbeats");
    renderLyrics(track);
    if (playerArtwork) {
        playerArtwork.classList.add("changing");
        setTimeout(() => {
            playerArtwork.src = track.artwork || "";
            playerArtwork.alt = track.title || "";
            playerArtwork.classList.remove("changing");
        }, 120);
    }
    updatePlayerColors(track.artwork);
}

function setPlayState(playing) {
    if (!playButton) return;
    const icon = playButton.querySelector(".control-icon");
    if (!icon) return;
    icon.textContent = playing ? "❚❚" : "▶";
    setButtonLabel(playButton, playing ? "Pause" : "Play");
    playButton.classList.toggle("playing", playing);
    if ("mediaSession" in navigator) {
        try {
            navigator.mediaSession.playbackState = playing ? "playing" : "paused";
        } catch {
            /* Ignore unsupported states. */
        }
    }
}

/* ===== PROGRESS ===== */
function updateProgressDisplay() {
    const buffer = getCurrentBuffer();
    if (!buffer) {
        if (progress) {
            progress.value = 0;
            progress.style.setProperty("--progress", "0%");
        }
        setText(currentTime, "0:00");
        updateLyrics(0);
        return;
    }
    const position = getCurrentTime();
    const percentage = buffer.duration > 0 ? (position / buffer.duration) * 100 : 0;
    if (progress) {
        progress.value = percentage;
        progress.style.setProperty("--progress", `${percentage}%`);
    }
    setText(currentTime, formatTime(position));
    setText(duration, formatTime(buffer.duration));
    setText(byId(`duration-${currentTrack}`), formatTime(buffer.duration));
    updateLyrics(position);
}

function startProgressAnimation() {
    stopProgressAnimation();
    function update() {
        if (!isPlaying) return;
        updateProgressDisplay();
        updateMediaSessionPosition();
        progressFrame = requestAnimationFrame(update);
    }
    progressFrame = requestAnimationFrame(update);
}

function stopProgressAnimation() {
    if (progressFrame) {
        cancelAnimationFrame(progressFrame);
        progressFrame = null;
    }
}

/* ===== SEEK ===== */
function seekTo(seconds) {
    const buffer = getCurrentBuffer();
    if (!buffer) return;
    const target = Math.min(Math.max(Number(seconds) || 0, 0), buffer.duration);
    const wasPlaying = isPlaying;
    currentOffset = target;
    updateLyrics(target);
    if (wasPlaying) startCurrentTrack(target);
    else updateProgressDisplay();
}

if (progress) {
    progress.addEventListener("input", () => {
        const buffer = getCurrentBuffer();
        if (!buffer) return;
        const percentage = Number(progress.value);
        const target = (percentage / 100) * buffer.duration;
        currentOffset = target;
        setText(currentTime, formatTime(target));
        progress.style.setProperty("--progress", `${percentage}%`);
        updateLyrics(target);
        if (isPlaying) seekTo(target);
    });
}

/* ===== MEDIA SESSION ===== */
function updateMediaSession() {
    if (!("mediaSession" in navigator) || !tracks.length) return;
    const track = tracks[currentTrack];
    if (!track) return;
    try {
        navigator.mediaSession.metadata = new MediaMetadata({
            title: track.title || "Unknown track",
            artist: track.artists || "Phantom Heartbeats",
            album: track.releaseTitle || "Phantom Heartbeats",
            artwork: track.artwork ? [{ src: track.artwork }] : []
        });
    } catch (error) {
        console.warn("Could not update Media Session metadata:", error);
    }
}

function updateMediaSessionPosition() {
    if (!("mediaSession" in navigator) || !("setPositionState" in navigator.mediaSession)) return;
    const buffer = getCurrentBuffer();
    if (!buffer) return;
    try {
        navigator.mediaSession.setPositionState({
            duration: buffer.duration,
            playbackRate: 1,
            position: Math.min(getCurrentTime(), buffer.duration)
        });
    } catch {
        /* Ignore invalid Media Session position states. */
    }
}

if ("mediaSession" in navigator) {
    try {
        const handlers = {
            play: () => togglePlay(),
            pause: () => pausePlayback(),
            nexttrack: () => nextTrack(),
            previoustrack: () => previousTrack(),
            seekbackward: details => seekTo(getCurrentTime() - (details.seekOffset || 10)),
            seekforward: details => seekTo(getCurrentTime() + (details.seekOffset || 10)),
            stop: () => stopPlayback()
        };
        for (const [action, handler] of Object.entries(handlers)) {
            navigator.mediaSession.setActionHandler(action, handler);
        }
    } catch (error) {
        console.warn("Could not initialize Media Session:", error);
    }
}

/* ===== SHUFFLE ===== */
function updateShuffleButton() {
    if (!shuffleButton) return;
    const icon = shuffleButton.querySelector(".control-icon");
    if (!icon) return;
    icon.textContent = shuffleEnabled ? "🔄" : "🔀";
    setButtonLabel(shuffleButton, shuffleEnabled ? "Shuffle on" : "Shuffle off");
    shuffleButton.classList.toggle("active", shuffleEnabled);
}

function shuffleTracks() {
    if (tracks.length <= 1) return;
    const current = tracks[currentTrack];
    const remaining = tracks.filter((track, index) => index !== currentTrack);
    for (let i = remaining.length - 1; i > 0; i--) {
        const randomIndex = Math.floor(Math.random() * (i + 1));
        [remaining[i], remaining[randomIndex]] = [remaining[randomIndex], remaining[i]];
    }
    tracks = [current, ...remaining];
    currentTrack = 0;
    createTrackList();
    updateActiveTrack();
    preloadNextTrack();
    updateMediaSession();
    updatePlayerDisplay();
}

if (shuffleButton) {
    shuffleButton.addEventListener("click", () => {
        shuffleEnabled = !shuffleEnabled;
        updateShuffleButton();
        if (shuffleEnabled) shuffleTracks();
    });
}

/* ===== VOLUME AND BUTTONS ===== */
if (audio) audio.volume = 1;

if (volume) {
    volume.style.setProperty("--volume", "100%");
    volume.addEventListener("input", () => {
        const value = Number(volume.value);
        if (masterGain) masterGain.gain.value = value;
        const percentage = Math.round(value * 100);
        setText(volumeValue, percentage + "%");
        volume.style.setProperty("--volume", `${percentage}%`);
        setText(volumeIcon, percentage === 0 ? "🔇" : percentage < 50 ? "🔉" : "🔊");
    });
}

if (previousButton) previousButton.addEventListener("click", previousTrack);
if (nextButton) nextButton.addEventListener("click", nextTrack);

/* ===== ARTWORK COLORS ===== */
function colorToString(color) {
    return color.map(Math.round).join(", ");
}

function animateCoverColors(targetColor1, targetColor2, targetColor3) {
    if (coverColorAnimationFrame) cancelAnimationFrame(coverColorAnimationFrame);
    const startColors = [[...currentCoverColor1], [...currentCoverColor2], [...currentCoverColor3]];
    const targets = [targetColor1, targetColor2, targetColor3];
    const startTime = performance.now();
    const transitionDuration = 1800;
    function animate(now) {
        const raw = Math.min((now - startTime) / transitionDuration, 1);
        const eased = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2;
        const [one, two, three] = startColors.map((color, c) =>
            colorToString(color.map((start, i) => start + (targets[c][i] - start) * eased))
        );
        if (musicPlayer) {
            musicPlayer.style.setProperty("--cover-color-1", one);
            musicPlayer.style.setProperty("--cover-color-2", two);
        }
        document.body.style.setProperty("--cover-color-1", one);
        document.body.style.setProperty("--cover-color-2", two);
        document.body.style.setProperty("--cover-color-3", three);
        if (raw < 1) {
            coverColorAnimationFrame = requestAnimationFrame(animate);
        } else {
            currentCoverColor1 = [...targetColor1];
            currentCoverColor2 = [...targetColor2];
            currentCoverColor3 = [...targetColor3];
            coverColorAnimationFrame = null;
        }
    }
    coverColorAnimationFrame = requestAnimationFrame(animate);
}

function updatePlayerColors(imageSource) {
    if (!musicPlayer || !imageSource) return;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) return;
        canvas.width = 80;
        canvas.height = 80;
        context.drawImage(image, 0, 0, 80, 80);
        let imageData;
        try {
            imageData = context.getImageData(0, 0, 80, 80).data;
        } catch (error) {
            console.warn("Could not sample artwork colors:", error);
            return;
        }
        const colors = [];
        for (let i = 0; i < imageData.length; i += 16) {
            const r = imageData[i], g = imageData[i + 1], b = imageData[i + 2];
            const brightness = (r + g + b) / 3;
            const saturation = Math.max(r, g, b) - Math.min(r, g, b);
            if (brightness < 20 || (r > 235 && g > 235 && b > 235)) continue;
            colors.push({ r, g, b, saturation, brightness });
        }
        colors.sort((a, b) => b.saturation - a.saturation);
        const colorOne = colors[0] || { r: 255, g: 255, b: 255 };
        const distance = color =>
            Math.abs(color.r - colorOne.r) + Math.abs(color.g - colorOne.g) + Math.abs(color.b - colorOne.b);
        const colorTwo = colors.find(color => distance(color) > 80) || colorOne;
        const colorThree =
            colors.find(color => color !== colorOne && color !== colorTwo && distance(color) > 40) || colorTwo;
        animateCoverColors(...[colorOne, colorTwo, colorThree].map(c => [c.r, c.g, c.b]));
    };
    image.onerror = () => {
        const fallback = [255, 255, 255];
        animateCoverColors(fallback, fallback, fallback);
    };
    image.src = imageSource;
}

/* ===== HELPERS ===== */
function formatTime(seconds) {
    if (!Number.isFinite(Number(seconds)) || Number(seconds) < 0) return "0:00";
    const total = Math.floor(Number(seconds));
    return Math.floor(total / 60) + ":" + String(total % 60).padStart(2, "0");
}

function escapeHtml(value) {
    const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" };
    return String(value ?? "").replace(/[&<>"']/g, character => entities[character]);
}

/* ===== FULLSCREEN ===== */
function updateFullscreenButton() {
    if (!fullscreenToggle) return;
    const isFullscreen = document.fullscreenElement === musicPlayer;
    setText(fullscreenToggle.querySelector(".control-icon"), isFullscreen ? "×" : "⛶");
    setButtonLabel(
        fullscreenToggle,
        isFullscreen ? "Exit fullscreen player" : "Open fullscreen player",
        isFullscreen ? "Exit fullscreen" : "Fullscreen player"
    );
}

async function togglePlayerFullscreen() {
    if (!musicPlayer) return;
    try {
        if (document.fullscreenElement === musicPlayer) await document.exitFullscreen();
        else await musicPlayer.requestFullscreen();
    } catch (error) {
        console.error("Could not toggle fullscreen:", error);
    }
}

if (fullscreenToggle) fullscreenToggle.addEventListener("click", togglePlayerFullscreen);

document.addEventListener("fullscreenchange", () => {
    const isFullscreen = document.fullscreenElement === musicPlayer;
    document.body.classList.toggle("player-fullscreen-open", isFullscreen);
    updateFullscreenButton();
    if (isFullscreen && tracks[currentTrack]) {
        renderLyrics(tracks[currentTrack]);
        updateLyrics(getCurrentTime());
    }
});

/* ===== INITIAL STATE ===== */
updateShuffleButton();
setPlayState(false);
clearLyrics();
updateLyricsToggle();
updateFullscreenButton();
