// NovaTrack In-Track FPS Counter Docking & Performance Mode Presets
(() => {
    const SHOW_FPS_KEY = "nt_show_fps";
    const PERF_MODE_KEY = "nt_perf_mode";
    const SAVED_GFX_KEY = "nt_perf_saved_graphics";

    const PERF_PRESETS = [
        { id: "auto", label: "Auto" },
        { id: "balanced", label: "Balanced" },
        { id: "high", label: "High FPS" },
        { id: "ultra", label: "Ultra FPS" },
    ];

    function getSavedPerfMode() {
        try {
            const v = localStorage.getItem(PERF_MODE_KEY);
            if (PERF_PRESETS.some((p) => p.id === v)) return v;
        } catch {}
        return "auto";
    }

    function getSavedShowFps() {
        try {
            return localStorage.getItem(SHOW_FPS_KEY) === "true";
        } catch {
            return false;
        }
    }

    function applyPerfAttribute(mode) {
        if (mode === "auto") {
            document.documentElement.removeAttribute("data-perf");
        } else {
            document.documentElement.setAttribute("data-perf", mode);
        }
    }

    // Apply CSS performance attribute immediately to prevent flash
    let currentPerfMode = getSavedPerfMode();
    applyPerfAttribute(currentPerfMode);

    function snapshotCurrentGraphics(settingsManager, ST) {
        const keys = [
            "ShadowQuality",
            "CloudsEnabled",
            "ParticlesEnabled",
            "SkidmarksEnabled",
            "FogEnabled",
            "RenderScale",
            "ScreenPixelDensity",
        ];
        const snap = {};
        for (const k of keys) {
            if (ST[k] != null) {
                snap[k] = settingsManager.getSetting(ST[k]);
            }
        }
        try {
            localStorage.setItem(SAVED_GFX_KEY, JSON.stringify(snap));
        } catch {}
    }

    function loadSavedGraphicsSnapshot() {
        try {
            const raw = localStorage.getItem(SAVED_GFX_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === "object" ? parsed : null;
        } catch {
            return null;
        }
    }

    function updatePerfModeUI() {
        const perfRow = document.getElementById("nt-settings-perf-row");
        if (!perfRow) return;
        perfRow.querySelectorAll("button[data-perf-mode]").forEach((btn) => {
            btn.classList.toggle("selected", btn.dataset.perfMode === currentPerfMode);
        });
    }

    function updateShowFpsUI() {
        const fpsRow = document.getElementById("nt-settings-fps-row");
        if (!fpsRow) return;
        const enabled = window.__ntPerfDeps?.fpsCounter
            ? window.__ntPerfDeps.fpsCounter.isVisible()
            : getSavedShowFps();
        fpsRow.querySelectorAll("button[data-fps-val]").forEach((btn) => {
            const isOn = btn.dataset.fpsVal === "true";
            btn.classList.toggle("selected", isOn === enabled);
        });
    }

    function applyPerformanceMode(mode, fromUserClick = false) {
        const prevMode = currentPerfMode;
        currentPerfMode = PERF_PRESETS.some((p) => p.id === mode) ? mode : "auto";
        try {
            localStorage.setItem(PERF_MODE_KEY, currentPerfMode);
        } catch {}
        applyPerfAttribute(currentPerfMode);
        // Update Performance Mode UI state immediately regardless of anything else
        updatePerfModeUI();

        const deps = window.__ntPerfDeps;
        if (!deps || !deps.settingsManager || !deps.settingTypes) {
            return;
        }

        const { settingsManager, settingTypes: ST, track } = deps;

        try {
            // Snapshot normal graphics settings before overriding from "auto"
            if (fromUserClick && prevMode === "auto" && currentPerfMode !== "auto") {
                snapshotCurrentGraphics(settingsManager, ST);
            }

            const applyMap = (map) => {
                const pairs = [];
                for (const [key, val] of Object.entries(map)) {
                    if (ST[key] != null && val != null) {
                        pairs.push([ST[key], String(val)]);
                    }
                }
                if (pairs.length > 0 && typeof settingsManager.updateSettings === "function") {
                    settingsManager.updateSettings(pairs);
                    if (typeof settingsManager.saveSettings === "function") {
                        settingsManager.saveSettings();
                    }
                }
            };

            if (currentPerfMode === "auto") {
                if (fromUserClick) {
                    const snap = loadSavedGraphicsSnapshot() || {
                        ShadowQuality: "2",
                        CloudsEnabled: "true",
                        ParticlesEnabled: "true",
                        SkidmarksEnabled: "true",
                        FogEnabled: "true",
                        RenderScale: "1",
                        ScreenPixelDensity: "true",
                    };
                    applyMap(snap);
                }
            } else if (currentPerfMode === "balanced") {
                applyMap({
                    ScreenPixelDensity: "false",
                    RenderScale: "1",
                    ShadowQuality: "1",
                    CloudsEnabled: "false",
                    ParticlesEnabled: "true",
                    SkidmarksEnabled: "true",
                    FogEnabled: "true",
                });
            } else if (currentPerfMode === "high") {
                applyMap({
                    ScreenPixelDensity: "false",
                    RenderScale: "1",
                    ShadowQuality: "0",
                    CloudsEnabled: "false",
                    ParticlesEnabled: "false",
                    SkidmarksEnabled: "false",
                    FogEnabled: "false",
                });
            } else if (currentPerfMode === "ultra") {
                applyMap({
                    ScreenPixelDensity: "false",
                    RenderScale: "0.75",
                    ShadowQuality: "0",
                    CloudsEnabled: "false",
                    ParticlesEnabled: "false",
                    SkidmarksEnabled: "false",
                    FogEnabled: "false",
                });
            }
        } catch (err) {
            console.warn("NovaTrack Performance Mode update warning:", err);
        }

        try {
            if (track && typeof track.generateMeshes === "function") {
                track.generateMeshes();
            }
        } catch {
            // Track may not be loaded yet
        }

        try {
            window.dispatchEvent(new Event("resize"));
        } catch {}

        updatePerfModeUI();
    }

    function setShowFps(enabled) {
        const want = Boolean(enabled);
        try {
            localStorage.setItem(SHOW_FPS_KEY, want ? "true" : "false");
        } catch {}

        const fpsCounter = window.__ntPerfDeps?.fpsCounter;
        if (fpsCounter) {
            if (want) {
                fpsCounter.show();
            } else {
                fpsCounter.hide();
            }
        }
        syncFpsPlacement();
        updateShowFpsUI();
    }

    function syncFpsPlacement() {
        const ui = document.getElementById("ui");
        if (!ui) return;
        const fpsEl = ui.querySelector(".debug-ui");
        if (!fpsEl) return;

        // Keep .debug-ui directly under #ui so it never alters .game-toolbar-ui's slanted right edge
        if (fpsEl.parentNode !== ui) {
            ui.appendChild(fpsEl);
        }

        // .speedometer-ui is mounted ONLY while actively driving (both normal tracks AND Editor Test mode)
        // and is removed on homescreen, Map Chooser, Garage, Editor build view, and Settings.
        const speedo = ui.querySelector(".speedometer-ui");
        if (speedo) {
            const speedoAtTop = speedo.classList.contains("up") && !speedo.classList.contains("hidden");
            fpsEl.classList.remove("nt-fps-hidden");
            fpsEl.classList.add("nt-fps-hud");
            fpsEl.classList.toggle("nt-fps-top", speedoAtTop);
            fpsEl.classList.toggle("nt-fps-bottom", !speedoAtTop);
        } else {
            fpsEl.classList.add("nt-fps-hidden");
            fpsEl.classList.remove("nt-fps-hud", "nt-fps-top", "nt-fps-bottom");
        }
    }

    function ensureSettingsControls() {
        const container = document.querySelector(".settings-menu-ui > .container");
        if (!container || container.querySelector("#nt-settings-perf-row")) return;

        // Find the Graphics heading so Performance Mode & Show FPS sit right under Graphics
        const headings = Array.from(container.querySelectorAll(":scope > h2"));
        const gfxHeading = headings.find((h) => h.textContent.trim().toLowerCase() === "graphics");
        if (!gfxHeading) return;

        // 1. Performance Mode selector row (completely independent of Show FPS)
        const perfRow = document.createElement("div");
        perfRow.id = "nt-settings-perf-row";
        perfRow.className = "setting";

        const perfLabel = document.createElement("p");
        perfLabel.textContent = "Performance Mode";
        perfRow.appendChild(perfLabel);

        const perfWrap = document.createElement("div");
        perfWrap.className = "button-wrapper nt-perf-btn-wrapper";
        for (const preset of PERF_PRESETS) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "button nt-perf-btn";
            btn.dataset.perfMode = preset.id;
            btn.textContent = preset.label;
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                applyPerformanceMode(preset.id, true);
            });
            perfWrap.appendChild(btn);
        }
        perfRow.appendChild(perfWrap);

        // 2. Show FPS (In-Track) toggle row (completely independent of Performance Mode)
        const fpsRow = document.createElement("div");
        fpsRow.id = "nt-settings-fps-row";
        fpsRow.className = "setting";

        const fpsLabel = document.createElement("p");
        fpsLabel.textContent = "Show FPS";
        fpsRow.appendChild(fpsLabel);

        const fpsWrap = document.createElement("div");
        fpsWrap.className = "button-wrapper nt-perf-btn-wrapper";
        for (const [label, val] of [
            ["Off", "false"],
            ["On", "true"],
        ]) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "button nt-perf-btn";
            btn.dataset.fpsVal = val;
            btn.textContent = label;
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                setShowFps(val === "true");
            });
            fpsWrap.appendChild(btn);
        }
        fpsRow.appendChild(fpsWrap);

        // Insert right after the "Graphics" heading
        const insertRef = gfxHeading.nextSibling;
        container.insertBefore(perfRow, insertRef);
        container.insertBefore(fpsRow, insertRef);

        updatePerfModeUI();
        updateShowFpsUI();
    }

    let initializedDeps = false;
    function tryInitDeps() {
        if (initializedDeps || !window.__ntPerfDeps) return;
        initializedDeps = true;

        if (currentPerfMode !== "auto") {
            applyPerformanceMode(currentPerfMode, false);
        }
        if (getSavedShowFps()) {
            window.__ntPerfDeps.fpsCounter.show();
        }
        syncFpsPlacement();
        updatePerfModeUI();
        updateShowFpsUI();
    }

    function onDomMutation() {
        try {
            tryInitDeps();
            syncFpsPlacement();
            ensureSettingsControls();
        } catch {
            // Keep observer resilient
        }
    }

    function start() {
        onDomMutation();
        // Poll briefly only until main.bundle.js initializes window.__ntPerfDeps (usually < 200ms)
        let checks = 0;
        const waitDeps = setInterval(() => {
            tryInitDeps();
            if (initializedDeps || ++checks > 40) {
                clearInterval(waitDeps);
            }
        }, 100);

        const target = document.getElementById("ui") || document.body;
        if (target) {
            const observer = new MutationObserver(onDomMutation);
            observer.observe(target, { childList: true, subtree: true });
        }

        window.addEventListener("nt-fps-changed", () => {
            syncFpsPlacement();
            updateShowFpsUI();
        });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", start);
    } else {
        start();
    }
})();
