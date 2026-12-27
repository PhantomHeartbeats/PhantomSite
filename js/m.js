/* =========================================================
   M — CONFIGURATION
   ========================================================= */

const RELEASE_AT = "2027-01-15T20:00:00+01:00";

const PREVIEW_RELEASED = false;

const ALBUM_ARTWORK = "";

const STREAMING_LINKS = [];


/* =========================================================
   COUNTDOWN + AMBIENT SOUND CONFIGURATION
   ========================================================= */

const COUNTDOWN_SOUND = "./audio/mourning/second.m4a";
const AMBIENT_SOUND = "./audio/mourning/ambient.wav";

const SOUND_VOLUME = 1;
const AMBIENT_VOLUME = 0.90;

const SOUND_SETTINGS = {
  enabled: true
};


/* =========================================================
   SUPABASE CONFIGURATION
   ========================================================= */

const SUPABASE_URL =
  "https://wayjatvqnbqyzmwnbabp.supabase.co";

const SUPABASE_ANON_KEY =
  "sb_publishable_UUx-z6V2gMIaEsedYj4ZBA_Q750jG2_";

let supabaseClient = null;


/* =========================================================
   ELEMENTS
   ========================================================= */

const elements = {
  days: document.getElementById("days"),
  hours: document.getElementById("hours"),
  minutes: document.getElementById("minutes"),
  seconds: document.getElementById("seconds"),
  status: document.getElementById("countdown-status"),

  countdownSection: document.getElementById("countdown-section"),
  albumSection: document.getElementById("album-section"),

  tracklist: document.getElementById("tracklist"),
  tracklistPlaceholder: document.getElementById("tracklist-placeholder"),
  albumLinks: document.getElementById("album-links"),
  albumArtwork: document.getElementById("album-artwork"),

  entrance: document.getElementById("mourning-entrance"),
  enterButton: document.getElementById("enter-mourning"),

  clockSoundToggle: document.getElementById("clock-sound-toggle"),
  ambientSoundToggle: document.getElementById("ambient-sound-toggle")
};

let countdownInterval = null;
let releasedPageShown = false;
let loadedRelease = null;


/* =========================================================
   AUDIO SYSTEM
   CLOCK: HTML AUDIO
   AMBIENT: WEB AUDIO WITH LOCAL-FILE FALLBACK
   ========================================================= */

const countdownAudio = {
  audio: null,

  // Fallback HTML audio for direct file:// access.
  ambient: null,

  // Web Audio ambient playback.
  ambientContext: null,
  ambientBuffer: null,
  ambientSource: null,
  ambientGain: null,
  ambientLoading: null,

  ambientMode: "none",
  ambientGeneration: 0,

  clockMuted: false,
  ambientMuted: false,

  started: false,

  createAudio(source, volume, label) {
    if (!source) return null;

    const audio = new Audio(source);

    audio.preload = "auto";
    audio.loop = true;
    audio.volume = volume;

    audio.addEventListener("error", () => {
      console.error(
        `MOURNING ${label} could not load:`,
        source
      );
    });

    return audio;
  },

  initialize() {
    this.audio = this.createAudio(
      COUNTDOWN_SOUND,
      SOUND_VOLUME,
      "clock sound"
    );

    this.ambient = this.createAudio(
      AMBIENT_SOUND,
      AMBIENT_VOLUME,
      "ambient fallback"
    );
  },

  ensureAmbientContext() {
    if (this.ambientContext) {
      return this.ambientContext;
    }

    const AudioContextClass =
      window.AudioContext || window.webkitAudioContext;

    if (!AudioContextClass) {
      throw new Error("Web Audio API is not supported.");
    }

    this.ambientContext = new AudioContextClass();

    this.ambientGain = this.ambientContext.createGain();

    this.ambientGain.gain.value = this.ambientMuted
      ? 0
      : AMBIENT_VOLUME;

    this.ambientGain.connect(
      this.ambientContext.destination
    );

    return this.ambientContext;
  },

  async loadAmbientBuffer() {
    if (this.ambientBuffer) {
      return this.ambientBuffer;
    }

    if (this.ambientLoading) {
      return this.ambientLoading;
    }

    this.ambientLoading = (async () => {
      const context = this.ensureAmbientContext();

      const response = await fetch(AMBIENT_SOUND);

      if (!response.ok) {
        throw new Error(
          `Ambient audio download failed: ${response.status}`
        );
      }

      const arrayBuffer = await response.arrayBuffer();

      const decoded = await context.decodeAudioData(arrayBuffer);

      this.ambientBuffer = decoded;

      return decoded;
    })();

    try {
      return await this.ambientLoading;
    } finally {
      this.ambientLoading = null;
    }
  },

  async startAmbientWebAudio(generation) {
    try {
      const context = this.ensureAmbientContext();

      // Resume immediately from the OPEN button interaction.
      if (context.state === "suspended") {
        await context.resume();
      }

      const buffer = await this.loadAmbientBuffer();

      if (
        generation !== this.ambientGeneration ||
        !this.started ||
        this.ambientMuted
      ) {
        return;
      }

      if (this.ambientSource) {
        try {
          this.ambientSource.stop();
        } catch {
          // The previous source may already have stopped.
        }
      }

      const source = context.createBufferSource();

      source.buffer = buffer;
      source.loop = true;

      source.connect(this.ambientGain);

      this.ambientSource = source;
      this.ambientMode = "web";

      source.onended = () => {
        if (this.ambientSource === source) {
          this.ambientSource = null;
        }
      };

      source.start(0);

    } catch (error) {
      console.warn(
        "Gapless ambient playback unavailable. Using fallback audio:",
        error
      );

      if (
        generation !== this.ambientGeneration ||
        !this.started ||
        this.ambientMuted
      ) {
        return;
      }

      this.startAmbientFallback();
    }
  },

  startAmbientFallback() {
    if (!this.ambient || this.ambientMuted || !this.started) {
      return;
    }

    this.ambientMode = "fallback";
    this.ambient.loop = true;
    this.ambient.volume = AMBIENT_VOLUME;

    this.ambient.play().catch(error => {
      console.warn(
        "MOURNING ambient fallback could not start:",
        error
      );
    });
  },

  startAmbient() {
    if (!SOUND_SETTINGS.enabled || this.ambientMuted) {
      return;
    }

    const generation = ++this.ambientGeneration;

    // Try Web Audio first. If fetch is blocked, use HTML audio.
    this.startAmbientWebAudio(generation);
  },

  stopAmbient() {
    this.ambientGeneration++;

    if (this.ambientSource) {
      try {
        this.ambientSource.stop();
      } catch {
        // Source may already have stopped.
      }

      this.ambientSource.disconnect();
      this.ambientSource = null;
    }

    if (this.ambient) {
      this.ambient.pause();
      this.ambient.currentTime = 0;
    }

    this.ambientMode = "none";
  },

  playAudio(audio, label) {
    if (!audio) return;

    audio.loop = true;

    audio.play().catch(error => {
      console.warn(
        `MOURNING ${label} could not start:`,
        error
      );
    });
  },

  start() {
    if (!SOUND_SETTINGS.enabled || this.started) return;

    this.started = true;

    if (!this.clockMuted) {
      this.playAudio(this.audio, "clock sound");
    }

    if (!this.ambientMuted) {
      this.startAmbient();
    }
  },

  toggleClock() {
    this.clockMuted = !this.clockMuted;

    if (!this.audio) return;

    if (this.clockMuted) {
      this.audio.pause();
    } else if (SOUND_SETTINGS.enabled && this.started) {
      this.playAudio(this.audio, "clock sound");
    }
  },

  toggleAmbient() {
    this.ambientMuted = !this.ambientMuted;

    if (this.ambientMuted) {
      this.stopAmbient();
      return;
    }

    if (!SOUND_SETTINGS.enabled || !this.started) {
      return;
    }

    if (
      this.ambientMode === "web" &&
      this.ambientGain &&
      this.ambientContext
    ) {
      this.ambientGain.gain.setTargetAtTime(
        AMBIENT_VOLUME,
        this.ambientContext.currentTime,
        0.025
      );

      return;
    }

    this.startAmbient();
  },

  stop() {
    if (this.audio) {
      this.audio.pause();
      this.audio.currentTime = 0;
    }

    this.stopAmbient();

    this.started = false;
  }
};


/* =========================================================
   ENTRANCE + SOUND CONTROLS
   ========================================================= */

function enterMourning() {
  countdownAudio.start();

  if (elements.entrance) {
    elements.entrance.classList.add("is-leaving");
    elements.entrance.setAttribute("aria-hidden", "true");
  }

  if (elements.clockSoundToggle) {
    elements.clockSoundToggle.hidden = false;
  }

  if (elements.ambientSoundToggle) {
    elements.ambientSoundToggle.hidden = false;
  }

  updateSoundToggles();

  window.setTimeout(() => {
    if (elements.entrance) {
      elements.entrance.hidden = true;
    }
  }, 420);
}


function updateSingleSoundToggle(button, muted, soundName) {
  if (!button) return;

  const label = button.querySelector(".sound-toggle-label");

  button.classList.toggle("is-muted", muted);

  button.setAttribute(
    "aria-pressed",
    String(muted)
  );

  button.setAttribute(
    "aria-label",
    muted
      ? `Unmute ${soundName}`
      : `Mute ${soundName}`
  );

  if (label) {
    label.textContent = muted ? "OFF" : "ON";
  }
}


function updateSoundToggles() {
  updateSingleSoundToggle(
    elements.clockSoundToggle,
    countdownAudio.clockMuted,
    "clock sound"
  );

  updateSingleSoundToggle(
    elements.ambientSoundToggle,
    countdownAudio.ambientMuted,
    "ambient sound"
  );
}


function toggleClockSound() {
  countdownAudio.toggleClock();
  updateSoundToggles();
}


function toggleAmbientSound() {
  countdownAudio.toggleAmbient();
  updateSoundToggles();
}


/* =========================================================
   SUPABASE INITIALIZATION
   ========================================================= */

function loadSupabaseLibrary() {
  return new Promise((resolve, reject) => {
    if (window.supabase?.createClient) {
      resolve();
      return;
    }

    const existingScript = document.querySelector(
      'script[data-supabase-library]'
    );

    if (existingScript) {
      existingScript.addEventListener("load", resolve, { once: true });

      existingScript.addEventListener(
        "error",
        () => reject(new Error("Could not load Supabase.")),
        { once: true }
      );

      return;
    }

    const script = document.createElement("script");

    script.src =
      "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";

    script.dataset.supabaseLibrary = "true";

    script.onload = resolve;

    script.onerror = () => {
      reject(new Error("Could not load the Supabase library."));
    };

    document.head.appendChild(script);
  });
}


async function initializeSupabase() {
  await loadSupabaseLibrary();

  if (!window.supabase?.createClient) {
    throw new Error("Supabase library is unavailable.");
  }

  supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY
  );
}


/* =========================================================
   COUNTDOWN
   ========================================================= */

function padNumber(value) {
  return String(value).padStart(2, "0");
}


function updateCountdown() {
  if (!RELEASE_AT) {
    elements.days.textContent = "--";
    elements.hours.textContent = "--";
    elements.minutes.textContent = "--";
    elements.seconds.textContent = "--";

    if (elements.status) {
      elements.status.textContent = "DATE TO BE ANNOUNCED";
    }

    return;
  }

  const releaseTimestamp = new Date(RELEASE_AT).getTime();

  if (Number.isNaN(releaseTimestamp)) {
    if (elements.status) {
      elements.status.textContent = "INVALID RELEASE DATE";
    }

    return;
  }

  const remaining = releaseTimestamp - Date.now();

  if (remaining <= 0) {
    showReleasedPage();
    return;
  }

  const totalSeconds = Math.floor(remaining / 1000);

  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  elements.days.textContent = String(days);
  elements.hours.textContent = padNumber(hours);
  elements.minutes.textContent = padNumber(minutes);
  elements.seconds.textContent = padNumber(seconds);

  if (elements.status) {
    elements.status.textContent = "THE COUNTDOWN HAS BEGUN";
  }
}


/* =========================================================
   DATABASE — FIND MOURNING RELEASE
   ========================================================= */

async function fetchMourningRelease() {
  const { data, error } = await supabaseClient
    .from("releases")
    .select("*")
    .eq("is_m_page", true);

  if (error) {
    throw new Error(
      "Could not load the MOURNING release: " + error.message
    );
  }

  if (!data || data.length === 0) {
    return null;
  }

  data.sort((a, b) => {
    const dateA = new Date(
      a.release_date || a.created_at || 0
    ).getTime();

    const dateB = new Date(
      b.release_date || b.created_at || 0
    ).getTime();

    return dateB - dateA;
  });

  return data[0];
}


/* =========================================================
   DATABASE — LOAD TRACKS
   ========================================================= */

async function fetchReleaseTracks(releaseId) {
  const { data, error } = await supabaseClient
    .from("tracks")
    .select("*")
    .eq("release_id", releaseId);

  if (error) {
    throw new Error(
      "Could not load the album tracks: " + error.message
    );
  }

  const tracks = data || [];

  tracks.sort((a, b) => {
    const discA = Number(a.disc_number || 1);
    const discB = Number(b.disc_number || 1);

    if (discA !== discB) {
      return discA - discB;
    }

    return Number(a.track_number || 0) -
      Number(b.track_number || 0);
  });

  return tracks;
}


/* =========================================================
   TRACKLIST RENDERING
   ========================================================= */

function renderTracklist(tracks) {
  elements.tracklist.replaceChildren();

  if (!tracks || tracks.length === 0) {
    elements.tracklistPlaceholder.hidden = false;
    elements.tracklistPlaceholder.textContent =
      "TRACKLIST COMING SOON.";

    return;
  }

  elements.tracklistPlaceholder.hidden = true;

  const discs = {};

  tracks.forEach((track) => {
    const discNumber = Number(track.disc_number || 1);

    if (!discs[discNumber]) {
      discs[discNumber] = [];
    }

    discs[discNumber].push(track);
  });

  const discNumbers = Object.keys(discs)
    .map(Number)
    .sort((a, b) => a - b);

  const multipleDiscs = discNumbers.length > 1;

  discNumbers.forEach((discNumber) => {
    const discTracks = discs[discNumber];

    if (multipleDiscs) {
      const heading = document.createElement("div");

      heading.className = "track-disc-heading";
      heading.textContent = `DISC ${discNumber}`;

      elements.tracklist.appendChild(heading);
    }

    discTracks.forEach((track, index) => {
      const row = document.createElement("div");
      row.className = "track-row";

      const number = document.createElement("span");
      number.className = "track-number";

      const trackNumber = Number(
        track.track_number || index + 1
      );

      number.textContent = String(trackNumber).padStart(2, "0");

      const title = document.createElement("span");

      title.textContent = track.title || "UNTITLED TRACK";

      row.append(number, title);

      elements.tracklist.appendChild(row);
    });
  });
}


/* =========================================================
   STREAMING LINKS
   ========================================================= */

function renderStreamingLinks() {
  elements.albumLinks.replaceChildren();

  STREAMING_LINKS.forEach((platform) => {
    if (!platform.url) return;

    const link = document.createElement("a");

    link.href = platform.url;
    link.textContent = platform.label || "LISTEN";
    link.target = "_blank";
    link.rel = "noopener noreferrer";

    elements.albumLinks.appendChild(link);
  });
}


/* =========================================================
   ALBUM ARTWORK
   ========================================================= */

function renderArtwork(release) {
  const artworkUrl =
    ALBUM_ARTWORK ||
    release?.cover_url ||
    "";

  if (!artworkUrl) {
    return;
  }

  const image = document.createElement("img");

  image.src = artworkUrl;
  image.alt = "MOURNING album artwork";
  image.loading = "lazy";

  image.onerror = () => {
    image.remove();
  };

  elements.albumArtwork.replaceChildren(image);
}


/* =========================================================
   RELEASE INFORMATION
   ========================================================= */

function renderReleaseInformation(release) {
  if (!release) return;

  const releaseTitle = release.title || "MOURNING";

  const releasedTitle = document.querySelector(".released-title");
  const detailsTitle = document.querySelector(".album-details h3");

  if (releasedTitle) {
    releasedTitle.textContent = releaseTitle;
  }

  if (detailsTitle) {
    detailsTitle.textContent = releaseTitle;
  }

  const description = document.querySelector(".album-description");

  if (description && release.artists) {
    description.textContent = release.artists;
  }

  document.title = `${releaseTitle} — OUT NOW`;
}


/* =========================================================
   LOAD ALBUM CONTENT
   ========================================================= */

async function loadAlbumContent() {
  elements.tracklistPlaceholder.hidden = false;
  elements.tracklistPlaceholder.textContent = "LOADING TRACKLIST...";

  try {
    await initializeSupabase();

    const release = await fetchMourningRelease();

    if (!release) {
      elements.tracklistPlaceholder.hidden = false;
      elements.tracklistPlaceholder.textContent =
        "NO MOURNING RELEASE HAS BEEN SELECTED YET.";

      return;
    }

    loadedRelease = release;

    const tracks = await fetchReleaseTracks(release.id);

    renderReleaseInformation(release);
    renderTracklist(tracks);
    renderArtwork(release);
    renderStreamingLinks();

  } catch (error) {
    console.error("MOURNING page error:", error);

    elements.tracklist.replaceChildren();
    elements.tracklistPlaceholder.hidden = false;
    elements.tracklistPlaceholder.textContent =
      error.message || "COULD NOT LOAD THE ALBUM.";
  }
}


/* =========================================================
   RELEASED STATE
   ========================================================= */

function showReleasedPage() {
  if (releasedPageShown) return;

  releasedPageShown = true;

  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }

  countdownAudio.stop();

  elements.countdownSection.hidden = true;
  elements.albumSection.hidden = false;

  loadAlbumContent();
}


/* =========================================================
   INITIALIZATION
   ========================================================= */

function initializePage() {
  countdownAudio.initialize();

  if (elements.enterButton) {
    elements.enterButton.addEventListener("click", enterMourning);
  }

  if (elements.clockSoundToggle) {
    elements.clockSoundToggle.addEventListener(
      "click",
      toggleClockSound
    );
  }

  if (elements.ambientSoundToggle) {
    elements.ambientSoundToggle.addEventListener(
      "click",
      toggleAmbientSound
    );
  }

  updateSoundToggles();

  if (PREVIEW_RELEASED) {
    showReleasedPage();
    return;
  }

  if (RELEASE_AT) {
    const timestamp = new Date(RELEASE_AT).getTime();

    if (Number.isNaN(timestamp)) {
      if (elements.status) {
        elements.status.textContent = "INVALID RELEASE DATE";
      }

      return;
    }

    if (timestamp <= Date.now()) {
      showReleasedPage();
      return;
    }
  }

  updateCountdown();

  if (RELEASE_AT) {
    countdownInterval = setInterval(updateCountdown, 1000);
  }
}

initializePage();