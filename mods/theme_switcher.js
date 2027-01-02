// NovaTrack Color Theme & Dark/Light Mode Switcher — lightweight, zero-flash, localStorage-persisted
(() => {
    const STORAGE_KEY = "novatrack_theme";
    const MODE_STORAGE_KEY = "novatrack_mode";
    const DEFAULT_ACCENT = "#F5C542";
    const DEFAULT_MODE = "dark";

    const PRESETS = [
        { id: "nova-gold", name: "Nova Gold", hex: "#F5C542" },
        { id: "cwc-purple", name: "CWC Purple", hex: "#A855F7" },
        { id: "polytrack-blue", name: "PolyTrack Blue", hex: "#60A5FA" },
        { id: "crimson", name: "Crimson", hex: "#EF4444" },
        { id: "emerald", name: "Emerald", hex: "#34D399" },
        { id: "monochrome", name: "Monochrome", hex: "#E5E7EB" },
    ];

    function normalizeHex(input) {
        if (typeof input !== "string") return null;
        const m = input.trim().match(/^#?([0-9a-fA-F]{6})$/);
        return m ? "#" + m[1].toUpperCase() : null;
    }

    function normalizeMode(input) {
        return input === "light" ? "light" : "dark";
    }

    function hexToRgb(hex) {
        const n = parseInt(hex.slice(1), 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }

    function rgbToHex(r, g, b) {
        const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
        return (
            "#" +
            [clamp(r), clamp(g), clamp(b)]
                .map((v) => v.toString(16).padStart(2, "0"))
                .join("")
                .toUpperCase()
        );
    }

    function mixHex(hexA, hexB, weightB) {
        const [r1, g1, b1] = hexToRgb(hexA);
        const [r2, g2, b2] = hexToRgb(hexB);
        const w = Math.max(0, Math.min(1, weightB));
        return rgbToHex(
            r1 * (1 - w) + r2 * w,
            g1 * (1 - w) + g2 * w,
            b1 * (1 - w) + b2 * w
        );
    }

    function hexToRgba(hex, alpha) {
        const [r, g, b] = hexToRgb(hex);
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }

    function relativeLuminance(hex) {
        const [r, g, b] = hexToRgb(hex).map((v) => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }

    function darkenForLightBg(hex) {
        let candidate = hex;
        for (let step = 0; step < 8 && relativeLuminance(candidate) > 0.2; step++) {
            candidate = mixHex(candidate, "#1A150A", 0.18);
        }
        return candidate;
    }

    function loadSavedHex() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            return normalizeHex(raw) || DEFAULT_ACCENT;
        } catch {
            return DEFAULT_ACCENT;
        }
    }

    function loadSavedMode() {
        try {
            return normalizeMode(localStorage.getItem(MODE_STORAGE_KEY) || DEFAULT_MODE);
        } catch {
            return DEFAULT_MODE;
        }
    }

    let currentHex = loadSavedHex();
    let currentMode = loadSavedMode();

    function deriveTokens(hex, mode) {
        const [r, g, b] = hexToRgb(hex);
        const isLight = mode === "light";
        const isDefaultGold = hex === DEFAULT_ACCENT;
        const isVeryLightAccent = relativeLuminance(hex) > 0.72;
        const ink = relativeLuminance(hex) > 0.34 ? "#1A150A" : "#F5F5F7";

        if (isLight) {
            const bg = isDefaultGold ? "#F6F3EC" : mixHex("#F4F5F7", hex, 0.045);
            const panel = "#FFFFFF";
            const panelAlt = isDefaultGold ? "#FAF7F0" : mixHex("#F8F9FA", hex, 0.04);
            const panelElevated = isDefaultGold ? "#EFE9DC" : mixHex("#EAECEF", hex, 0.075);
            const textAccent = darkenForLightBg(hex);
            const hover = isVeryLightAccent ? "#374151" : mixHex(hex, "#1A150A", 0.12);
            const logoFill = isVeryLightAccent ? "#374151" : hex;
            const logoStroke = isDefaultGold ? "#5C4300" : mixHex(hex, "#111827", 0.65);

            return {
                bg,
                panel,
                panelAlt,
                panelElevated,
                surfaceTransparent: hexToRgba(panelElevated, 0.92),
                overlay: hexToRgba(bg, 0.94),
                overlayTracks: hexToRgba(bg, 0.96),
                overlayModal: "rgba(26, 21, 10, 0.42)",
                accent: hex,
                hover,
                textAccent,
                tint: isVeryLightAccent ? "rgba(17, 24, 39, 0.05)" : `rgba(${r}, ${g}, ${b}, 0.10)`,
                tintHover: isVeryLightAccent ? "rgba(17, 24, 39, 0.11)" : `rgba(${r}, ${g}, ${b}, 0.20)`,
                border: isVeryLightAccent ? "rgba(17, 24, 39, 0.16)" : `rgba(${r}, ${g}, ${b}, 0.30)`,
                borderStrong: isVeryLightAccent ? "rgba(17, 24, 39, 0.42)" : `rgba(${r}, ${g}, ${b}, 0.65)`,
                glow: isVeryLightAccent ? "rgba(17, 24, 39, 0.16)" : `rgba(${r}, ${g}, ${b}, 0.28)`,
                glowSoft: isVeryLightAccent ? "rgba(17, 24, 39, 0.08)" : `rgba(${r}, ${g}, ${b}, 0.22)`,
                surface: isVeryLightAccent ? "#E5E7EB" : mixHex("#FFFFFF", hex, 0.20),
                surfaceActive: isVeryLightAccent ? "#D1D5DB" : mixHex("#FFFFFF", hex, 0.34),
                tabCover: "rgba(20, 17, 12, 0.68)",
                tabCoverBottom: "rgba(20, 17, 12, 0.84)",
                tabCoverSelected: isVeryLightAccent ? "rgba(17, 24, 39, 0.28)" : `rgba(${r}, ${g}, ${b}, 0.26)`,
                ink,
                logoFill,
                logoStroke,
                speedLines: isVeryLightAccent ? "#4B5563" : textAccent,
            };
        }

        // Rich accent-derived warm dark surfaces (exact bronze/amber-charcoal for default Nova Gold)
        const bg = isDefaultGold ? "#17140E" : mixHex("#111114", hex, 0.055);
        const panel = isDefaultGold ? "#221D14" : mixHex("#1A1A1E", hex, 0.085);
        const panelAlt = isDefaultGold ? "#272117" : mixHex("#1F1F24", hex, 0.095);
        const panelElevated = isDefaultGold ? "#2C2518" : mixHex("#24242A", hex, 0.115);
        const hover = isDefaultGold ? "#FFD166" : mixHex(hex, "#FFFFFF", 0.24);
        const logoStroke = isDefaultGold ? "#5C4300" : mixHex(hex, "#000000", 0.62);

        return {
            bg,
            panel,
            panelAlt,
            panelElevated,
            surfaceTransparent: hexToRgba(bg, 0.88),
            overlay: hexToRgba(bg, 0.90),
            overlayTracks: hexToRgba(bg, 0.94),
            overlayModal: hexToRgba(bg, 0.76),
            accent: hex,
            hover,
            textAccent: hover,
            tint: `rgba(${r}, ${g}, ${b}, 0.10)`,
            tintHover: `rgba(${r}, ${g}, ${b}, 0.18)`,
            border: `rgba(${r}, ${g}, ${b}, 0.20)`,
            borderStrong: `rgba(${r}, ${g}, ${b}, 0.50)`,
            glow: `rgba(${r}, ${g}, ${b}, 0.34)`,
            glowSoft: `rgba(${r}, ${g}, ${b}, 0.18)`,
            surface: mixHex(panelElevated, hex, 0.18),
            surfaceActive: mixHex(panelElevated, hex, 0.30),
            tabCover: hexToRgba(bg, 0.78),
            tabCoverBottom: hexToRgba(bg, 0.92),
            tabCoverSelected: `rgba(${r}, ${g}, ${b}, 0.22)`,
            ink,
            logoFill: hover,
            logoStroke,
            speedLines: hex,
        };
    }

    function tintLogoSvg(logoEl, tokens) {
        if (!logoEl) return;
        let doc;
        try {
            doc = logoEl.contentDocument;
        } catch {
            return;
        }
        if (!doc) return;

        const textGroup = doc.getElementById("text382");
        if (textGroup) {
            textGroup.style.fill = tokens.accent;
            textGroup.style.stroke = tokens.logoStroke;
        }

        for (const id of ["path-nova", "path4993"]) {
            const el = doc.getElementById(id);
            if (el) {
                el.style.fill = tokens.logoFill;
                el.style.stroke = tokens.logoStroke;
            }
        }

        for (const id of ["rect19982-1", "rect19982-1-3"]) {
            const el = doc.getElementById(id);
            if (el) el.style.fill = tokens.speedLines;
        }

        const carGroup = doc.getElementById("g872");
        if (carGroup) {
            carGroup.style.fill = tokens.logoFill;
            carGroup.querySelectorAll("rect, path").forEach((node) => {
                node.style.fill = tokens.logoFill;
            });
        }
    }

    function syncPickerControls(hex, mode) {
        document.querySelectorAll(".nt-theme-btn").forEach((btn) => {
            btn.classList.toggle("selected", btn.dataset.hex === hex);
        });
        document.querySelectorAll(".nt-mode-btn").forEach((btn) => {
            btn.classList.toggle("selected", btn.dataset.mode === mode);
        });
        document.querySelectorAll(".nt-theme-color-input").forEach((input) => {
            if (input.value.toUpperCase() !== hex) {
                input.value = hex;
            }
        });
        document.querySelectorAll(".nt-theme-hex").forEach((label) => {
            label.textContent = hex;
        });
        document.querySelectorAll(".nt-theme-bar-dot").forEach((dot) => {
            dot.style.backgroundColor = hex;
        });
    }

    function applyTheme(hex, persist = true) {
        const clean = normalizeHex(hex) || DEFAULT_ACCENT;
        currentHex = clean;
        const tokens = deriveTokens(clean, currentMode);
        const root = document.documentElement;
        const style = root.style;

        root.setAttribute("data-mode", currentMode);
        style.setProperty("--nt-bg", tokens.bg);
        style.setProperty("--nt-panel", tokens.panel);
        style.setProperty("--nt-panel-alt", tokens.panelAlt);
        style.setProperty("--nt-panel-elevated", tokens.panelElevated);
        style.setProperty("--nt-surface-transparent", tokens.surfaceTransparent);
        style.setProperty("--nt-overlay", tokens.overlay);
        style.setProperty("--nt-overlay-tracks", tokens.overlayTracks);
        style.setProperty("--nt-overlay-modal", tokens.overlayModal);

        style.setProperty("--nt-accent", tokens.accent);
        style.setProperty("--nt-accent-hover", tokens.hover);
        style.setProperty("--nt-accent-text", tokens.textAccent);
        style.setProperty("--nt-accent-tint", tokens.tint);
        style.setProperty("--nt-accent-tint-hover", tokens.tintHover);
        style.setProperty("--nt-accent-border", tokens.border);
        style.setProperty("--nt-accent-border-strong", tokens.borderStrong);
        style.setProperty("--nt-accent-glow", tokens.glow);
        style.setProperty("--nt-accent-glow-soft", tokens.glowSoft);
        style.setProperty("--nt-accent-surface", tokens.surface);
        style.setProperty("--nt-accent-surface-active", tokens.surfaceActive);
        style.setProperty("--nt-tab-cover", tokens.tabCover);
        style.setProperty("--nt-tab-cover-bottom", tokens.tabCoverBottom);
        style.setProperty("--nt-tab-cover-selected", tokens.tabCoverSelected);
        style.setProperty("--nt-accent-ink", tokens.ink);

        const themeMeta = document.querySelector('meta[name="theme-color"]');
        if (themeMeta) {
            themeMeta.setAttribute("content", currentMode === "light" ? tokens.bg : tokens.accent);
        }

        if (persist) {
            try {
                localStorage.setItem(STORAGE_KEY, clean);
            } catch {
                // Ignore storage quota / private mode errors
            }
        }

        const logo = document.getElementById("logo");
        if (logo) tintLogoSvg(logo, tokens);

        syncPickerControls(clean, currentMode);
    }

    function applyMode(mode, persist = true) {
        currentMode = normalizeMode(mode);
        if (persist) {
            try {
                localStorage.setItem(MODE_STORAGE_KEY, currentMode);
            } catch {
                // Ignore storage quota / private mode errors
            }
        }
        applyTheme(currentHex, false);
    }

    // Apply both saved mode and accent immediately before first paint (zero flash)
    applyTheme(currentHex, false);

    function buildModeToggle(isNativeSettings = false) {
        const group = document.createElement("div");
        group.className = isNativeSettings ? "button-wrapper nt-settings-mode-wrapper" : "nt-mode-toggle";
        group.setAttribute("role", "group");
        group.setAttribute("aria-label", "Display mode");

        for (const opt of [
            { mode: "dark", label: "Dark" },
            { mode: "light", label: "Light" },
        ]) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = isNativeSettings ? "button nt-mode-btn nt-settings-btn" : "button nt-mode-btn";
            btn.dataset.mode = opt.mode;
            btn.textContent = opt.label;
            if (opt.mode === currentMode) btn.classList.add("selected");
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                applyMode(opt.mode, true);
            });
            group.appendChild(btn);
        }

        return group;
    }

    function buildThemeControls(isNativeSettings = false) {
        const wrap = document.createElement("div");
        wrap.className = isNativeSettings ? "button-wrapper nt-theme-presets nt-settings-presets" : "nt-theme-presets";

        for (const preset of PRESETS) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = isNativeSettings ? "button nt-theme-btn nt-settings-btn" : "button nt-theme-btn";
            btn.dataset.hex = preset.hex;
            if (preset.hex === currentHex) btn.classList.add("selected");

            const dot = document.createElement("span");
            dot.className = "nt-theme-dot";
            dot.style.backgroundColor = preset.hex;

            btn.appendChild(dot);
            btn.appendChild(document.createTextNode(preset.name));
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                applyTheme(preset.hex, true);
            });
            wrap.appendChild(btn);
        }

        const customLabel = document.createElement("label");
        customLabel.className = isNativeSettings
            ? "button nt-theme-custom-wrap nt-settings-btn"
            : "nt-theme-custom-wrap";
        customLabel.title = "Pick a custom accent color";

        const colorInput = document.createElement("input");
        colorInput.type = "color";
        colorInput.className = "nt-theme-color-input";
        colorInput.value = currentHex;
        colorInput.setAttribute("aria-label", "Custom accent color");
        colorInput.addEventListener("input", (e) => {
            applyTheme(e.target.value, true);
        });
        colorInput.addEventListener("click", (e) => e.stopPropagation());

        const customText = document.createElement("span");
        customText.textContent = "Custom";

        const hexSpan = document.createElement("span");
        hexSpan.className = "nt-theme-hex";
        hexSpan.textContent = currentHex;

        customLabel.appendChild(colorInput);
        customLabel.appendChild(customText);
        customLabel.appendChild(hexSpan);
        wrap.appendChild(customLabel);

        return wrap;
    }

    function ensureLogoHook() {
        const logo = document.getElementById("logo");
        if (!logo || logo.dataset.ntThemeBound) return;
        logo.dataset.ntThemeBound = "1";
        const doTint = () => tintLogoSvg(logo, deriveTokens(currentHex, currentMode));
        logo.addEventListener("load", doTint);
        doTint();
    }

    function ensureSettingsThemeSection() {
        const container = document.querySelector(".settings-menu-ui > .container");
        if (!container || container.querySelector("#nt-theme-settings-heading")) return;

        const heading = document.createElement("h2");
        heading.id = "nt-theme-settings-heading";
        heading.textContent = "Color Theme";

        // Native-style setting row for Dark / Light mode (matches Gameplay rows)
        const modeRow = document.createElement("div");
        modeRow.id = "nt-theme-settings-mode";
        modeRow.className = "setting";
        const modeLabel = document.createElement("p");
        modeLabel.textContent = "Appearance";
        modeRow.appendChild(modeLabel);
        modeRow.appendChild(buildModeToggle(true));

        // Native-style wrappable setting row for accent presets + Custom picker (matches Language row)
        const presetsRow = document.createElement("div");
        presetsRow.id = "nt-theme-settings-controls";
        presetsRow.className = "setting wrappable nt-settings-presets-row";
        presetsRow.appendChild(buildThemeControls(true));

        const firstChild = container.firstChild;
        container.insertBefore(heading, firstChild);
        container.insertBefore(modeRow, firstChild);
        container.insertBefore(presetsRow, firstChild);
    }

    function ensureMenuBarThemeButton() {
        const menuUi = document.querySelector(".menu-ui");
        const bar = menuUi?.querySelector(":scope > .button-bar");
        if (!menuUi || !bar || bar.querySelector("#nt-theme-bar-btn")) return;

        const firstRight = bar.querySelector(".right");
        if (!firstRight) return;

        const btn = document.createElement("button");
        btn.type = "button";
        btn.id = "nt-theme-bar-btn";
        btn.className = "button nt-theme-bar-btn";
        btn.title = "Switch NovaTrack color theme & Dark/Light mode";

        const dot = document.createElement("span");
        dot.className = "nt-theme-dot nt-theme-bar-dot";
        dot.style.backgroundColor = currentHex;

        btn.appendChild(dot);
        btn.appendChild(document.createTextNode("Theme"));

        const popover = document.createElement("div");
        popover.id = "nt-theme-popover";
        popover.className = "nt-theme-popover hidden";

        const headerRow = document.createElement("div");
        headerRow.className = "nt-mode-row";

        const title = document.createElement("div");
        title.className = "nt-theme-popover-title";
        title.textContent = "Color Theme";

        headerRow.appendChild(title);
        headerRow.appendChild(buildModeToggle(false));
        popover.appendChild(headerRow);
        popover.appendChild(buildThemeControls(false));

        popover.addEventListener("click", (e) => e.stopPropagation());

        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            popover.classList.toggle("hidden");
        });

        bar.insertBefore(btn, firstRight);
        menuUi.appendChild(popover);
    }

    function ensureMenuBarRestartButton() {
        const menuUi = document.querySelector(".menu-ui");
        const bar = menuUi?.querySelector(":scope > .button-bar");
        if (!menuUi || !bar || bar.querySelector("#nt-restart-bar-btn")) return;

        const firstRight = bar.querySelector(".right");
        if (!firstRight) return;

        const btn = document.createElement("button");
        btn.type = "button";
        btn.id = "nt-restart-bar-btn";
        btn.className = "button nt-restart-bar-btn";
        btn.title = "Reload NovaTrack cleanly";
        btn.innerHTML = '<img class="button-icon" src="images/reset.svg" alt=""> ';
        btn.appendChild(document.createTextNode("Restart"));

        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            try {
                if (document.documentElement) document.documentElement.style.height = "";
                if (document.body) document.body.style.height = "";
                window.scrollTo(0, 0);
            } catch {
                // Ignore cleanup errors before reload
            }
            window.location.reload();
        });

        bar.insertBefore(btn, firstRight);
    }

    const CHANGELOG = [
        {
            version: "v1.5.15",
            latest: true,
            items: [
                "Fixed the oversized Mod URL and Mod Version input boxes inside the Add Mod modal by removing inherited flex-basis height stretching so both render as crisp 46px single-line inputs.",
                "Aligned Mod Version and Auto Update cleanly side-by-side and added flex icon spacing to the 'Or Upload Local .js' button.",
                "Widened the Add Mod modal with overflow-y safety scrolling so the warning banner and Back / Import buttons stay fully visible on iPad viewports.",
            ],
        },
        {
            version: "v1.5.14",
            latest: false,
            items: [
                "Removed the 'Safe Mode' and 'Clear All' buttons from the Mods Manager bottom action bar for a cleaner, more spacious iPad-friendly layout.",
                "Added the full mod CDN / install link (with word-wrapping, scrolling, and a 'Copy Link' button that confirms 'Copied!') to each mod's '?' info drawer, with a 'Local / No install URL' fallback for local uploads.",
            ],
        },
        {
            version: "v1.5.13",
            latest: false,
            items: [
                "Added a 'Copy Error' button (with 'Copied!' feedback) next to 'Close' on the unexpected error overlay and deduplicated repeated errors with occurrence counts like '(x21)'.",
                "Unified all Settings row labels (toggles, sliders, and keybinds) with consistent font-family, font-size, font-weight, font-synthesis: none, and iOS text-size-adjust locking while keeping section headers distinct.",
                "Bridged X Decimal Speedometer (We.prototype.update / speedDecimalPlaces) directly to NovaTrack 0.6.1's native Speedometer.prototype.update (SpeedometerDecimalPlaces) so configured decimal places render live during races.",
            ],
        },
        {
            version: "v1.5.12",
            latest: false,
            items: [
                "Normalized all Settings menu row labels to share identical font-family, font-size, font-weight, and color (disabling iOS text-size-adjust inflation) while keeping section headers distinct.",
                "Added per-mod runtime error guards around MutationObserver, requestAnimationFrame, setInterval, and setTimeout callbacks so null-DOM TypeErrors in adapted mods log a single warning instead of spamming or crashing PolyTrack's error screen.",
            ],
        },
        {
            version: "v1.5.11",
            latest: false,
            items: [
                "Fixed 'Can't find variable: ADAPT_ENDPOINT' ReferenceError when clicking AI Adapt or Re-run AI Adapt in the Mods Manager.",
                "Added a Node-guarded MutationObserver wrapper for loaded/adapted mods and updated the AI Adapt prompt so unmounted HUD targets during init never throw 'MutationObserver.observe must be an instance of Node'.",
                "Expanded the Mods Manager modal, columns, mod cards, icons, badges, '?' info button, and bottom action bar buttons with generous padding and 44px+ iPad-friendly tap targets.",
            ],
        },
        {
            version: "v1.5.10",
            latest: false,
            items: [
                "Exposed globalThis.ActivePolyModLoader with persisted registerSettingCategory, registerSetting (including SettingType.CUSTOM option buttons), and getSetting(id) default fallbacks for PolyModLoader UI mods.",
                "Fixed MixinType.REPLACEBETWEEN when tokenStart === tokenEnd (e.g. 'Math.trunc(t)') so single-token replacements match cleanly.",
                "Added NovaTrack 0.6.1 speedometer mixin diagnostics (documenting module-scoped Speedometer.prototype.update vs 0.6.2's We.prototype.update) and updated the AI Adapt Worker prompt accordingly.",
            ],
        },
        {
            version: "v1.5.9",
            latest: false,
            items: [
                "Fixed adapted-mod persistence on reload by storing adaptedCode, adaptedFor, and cleared warnings in dedicated localStorage (keyed by mod ID/URL) so the loader always executes saved adapted code directly instead of re-fetching remote code.",
                "Added clear console logging ('Loading <name> from ADAPTED code' vs 'from REMOTE code') to verify which code path ran on startup.",
                "Redesigned the Mods Manager into a clean two-column Available / Loaded layout in NovaTrack's warm dark/gold theme with icon/monogram mod cards, expandable '?' details drawers, a dedicated Add Mod dialog (URL, Version, Auto Update toggle), and a streamlined bottom action bar.",
            ],
        },
        {
            version: "v1.5.8",
            latest: false,
            items: [
                "Styled active and cleanly loaded mod badges green (including 'Adapted' and 'Ready'), while showing an amber 'Adapted (unmatched)' badge whenever an adapted mod has unmatched mixin targets.",
                "Added detailed console and Mods Manager mixin diagnostics showing which mods loaded and whether each mixin target matched or missed on NovaTrack 0.6.1.",
                "Updated the AI Adapt Worker prompt with PolyTrack 0.6.1 bundle constraints and real HUD DOM selectors so adapted mods preserve UI/speedometer logic instead of emitting no-op mixins.",
            ],
        },
        {
            version: "v1.5.7",
            latest: false,
            items: [
                "Marked AI-adapted mods as compatible with NovaTrack 0.6.1 (adaptedFor: 0.6.1) so stale version-mismatch warnings no longer persist after adapting.",
                "Cleared pre-adaptation warnings and errors immediately upon saving an adapted mod and on clean reloads, displaying a clean 'Adapted' badge when loaded without errors.",
                "Filtered version-mismatch, code-fence, and false-positive WASM noise from AI Adapt preview warnings and adapted mod status.",
            ],
        },
        {
            version: "v1.5.6",
            latest: false,
            items: [
                "Fixed 'Cannot declare a let variable twice: polyMod' errors in the PolyMod loader by isolating mod evaluation and rewriting duplicate polyMod declarations cleanly.",
                "Fixed raw JSON leaking into the AI Adapt Changes Summary and auto-stripped unclosed markdown code fences silently.",
                "Eliminated false-positive WASM physics patch warnings in AI Adapt unless the original mod actually contained WASM physics tokens.",
            ],
        },
        {
            version: "v1.5.5",
            latest: false,
            items: [
                "Fixed 'Attempted to assign to readonly property' errors in the PolyMod compatibility shim on iPadOS Safari by making all PolyMod fields writable (plus setLoaded) and guarding property writes on external mod instances.",
                "Improved AI Adapt output parsing to strip markdown code fences and surrounding prose, accept export let/const/named polyMod exports, increase token limits, and report specific validation reasons on failure.",
            ],
        },
        {
            version: "v1.5.4",
            latest: false,
            items: [
                "Added missing PolyModLoader mixin and lookup methods to the clean-room shim (registerGlobalMixin, registerClassWideMixin, registerSimWorkerMixin, registerPhysicsLibMixin, registerChunkMixin, applyChunkMixin, registerErrorMixin, getFromPolyTrack) so real PML mods never crash with 'is not a function'.",
                "Hardened the /adapt-mod Worker route matching and surfaced a clear re-deploy prompt if the Cloudflare Worker returns 'Prompt is required'.",
            ],
        },
        {
            version: "v1.5.3",
            latest: false,
            items: [
                "Fixed the homescreen 6-button row so Garage, Editor, Settings, Multiplayer, Play, and Mods stay on a single balanced horizontal row with clean vertical spacing.",
                "Added matching fade-in spawn animation to the Mods homescreen button and smooth open/close transitions to the Mods Manager modal.",
                "Aligned the clean-room PolyMod compatibility shim and base-URL importer with PolyModLoader's 3-step manifest.json → version.json → main.mod.js flow (with version-mismatch warning badges).",
            ],
        },
        {
            version: "v1.5.2",
            latest: false,
            items: [
                "Moved Mods to a main homescreen button matching Play and Garage, and streamlined the Mods Manager into a clean selectable list + action bar.",
                "Added standard PolyModLoader base-URL mod importing (automatically resolves manifest.json / version pointers as well as direct .js links).",
                "Restored the bottom-left Exit / Minimap HUD bar's slanted right edge by positioning the FPS counter cleanly alongside the speedometer.",
                "Enabled the FPS counter during Track Editor Test mode while keeping it hidden in build view and menus.",
            ],
        },
        {
            version: "v1.5.1",
            latest: false,
            items: [
                "Fixed a bug in Settings where Performance Mode (Auto / Balanced / High FPS / Ultra FPS) could not be selected cleanly without toggling Show FPS.",
                "Decoupled Performance Mode and Show FPS UI updates so both apply immediately on the first tap and persist across reloads.",
            ],
        },
        {
            version: "v1.5.0",
            latest: false,
            items: [
                "Added the Mods Manager (accessible from the homescreen bottom bar and Settings) with local .js upload, URL import, enable/disable, load-order priority, and Clear All / Safe Mode (?safemode=1) recovery.",
                "Built a clean-room PolyMod compatibility shim supporting PolyMod lifecycle hooks, Mod Settings, Keybinds, Toasts, safe JS mixins with diagnostics, and automatic WASM physics patch blocking.",
                "Added optional AI Adapt support (/adapt-mod) to refactor incompatible mods with a review confirmation dialog before saving.",
            ],
        },
        {
            version: "v1.4.0",
            latest: false,
            items: [
                "Relocated the FPS counter into the bottom-left in-track HUD bar right after Minimap so it never overlaps Exit or touch controls, and hid it on menus.",
                "Added a Show FPS toggle in Settings (synced with the keyboard shortcut) and throttled FPS text updates to 500ms.",
                "Added Performance Mode presets in Settings (Auto, Balanced, High FPS, Ultra FPS) with pixel-ratio capping, shadow/particle/cloud reduction, and anti-stutter CSS optimizations.",
            ],
        },
        {
            version: "v1.3.0",
            latest: false,
            items: [
                "Added .txt file upload (e.g. Discord message.txt) to the Track Import dialog for single or multi-track codes.",
                "Added pastes.dev link auto-detection and Fetch Link support via the Cloudflare Worker proxy.",
                "Added Track of the Week (TOTW) spotlight to the Map Chooser with one-click Play and synced Personal Best display.",
            ],
        },
        {
            version: "v1.2.4",
            latest: false,
            items: [
                "Formatted the Settings Update Log into clean bullet points.",
                "Matched Update Log text and version labels to native Settings font size and contrast.",
                "Added a one-tap Restart button to the homescreen bottom bar for clean reloads (especially helpful on iPadOS web apps).",
            ],
        },
        {
            version: "v1.2.3",
            latest: false,
            items: [
                "Added automatic personal-best record syncing right after importing an account.",
                "Fetches best times across all official and built-in community tracks in rate-limit-friendly batches with a live progress toast.",
                "Never overwrites faster local times with slower server records.",
            ],
        },
        {
            version: "v1.2.2",
            latest: false,
            items: [
                "Fixed Editor minimap reference image upload so uploaded pictures render clearly behind track dots/grid (with a clear button).",
                "Updated the Garage AI Design top-bar icon to monochrome white and tucked the AI Designer panel into the top-right corner.",
                "Upgraded AI livery prompts for cohesive 60/30/10 motorsport designs.",
                "Updated README credits for cwcinc and Kodub.",
            ],
        },
        {
            version: "v1.2.1",
            latest: false,
            items: [
                "Fixed Editor Saved Schems delete mode — toggling Trash highlights schems red and prompts to confirm deletion.",
                "Resized the oversized Trash & Saved Schems icons in the Editor picker.",
                "Fixed iPadOS Home Screen web app scale shrinking after switching apps.",
                "Refined Garage Account Slot Replace flow and upgraded AI Car Designer to a top-bar button with Pattern, Rims, Exhaust, and anti-duplicate variations.",
            ],
        },
        {
            version: "v1.2.0",
            latest: false,
            items: [
                "Added the in-game Update Log at the bottom of Settings.",
                "Fixed Editor top toolbar truncation with smooth horizontal scrolling and repositioned the minimap to remove overlap.",
                "Tinted the left block toolbar to match the active theme and aligned the Height controls.",
                "Restored the Color Theme Switcher & Dark/Light toggle and standardized Settings font sizes.",
            ],
        },
        {
            version: "v1.1.0",
            latest: false,
            items: [
                "Removed the old CWCTrack background video and heavy unused media.",
                "Introduced the warm gold-forward layered palette and blended Map Picker category banner overlays.",
                "Fixed blank Map Picker thumbnails.",
                "Added the 6-preset Color Theme Switcher with custom hex picker and Dark/Light mode toggle.",
            ],
        },
        {
            version: "v1.0.0",
            latest: false,
            items: [
                "Rebranded CWCTrack to NovaTrack with updated app icons, favicon, manifest, OG preview, and dynamically tinted NovaTrack logo.",
                "Preserved credits to Kodub and cwcinc.",
            ],
        },
    ];

    // Fix iPadOS Home Screen web app scale shrinking after switching apps
    function triggerViewportReflow() {
        const nudge = () => {
            try {
                if (document.documentElement) document.documentElement.style.height = "100%";
                if (document.body) document.body.style.height = "100%";
                void document.documentElement.offsetHeight;
                window.dispatchEvent(new Event("resize"));
            } catch {
                // Ignore reflow errors
            }
        };
        nudge();
        setTimeout(nudge, 100);
        setTimeout(nudge, 350);
    }

    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") {
            triggerViewportReflow();
        }
    });
    window.addEventListener("pageshow", () => {
        triggerViewportReflow();
    });

    function ensureSettingsUpdateLog() {
        const container = document.querySelector(".settings-menu-ui > .container");
        if (!container || container.querySelector("#nt-changelog-heading")) return;
        // Wait until native Settings sections are populated so Update Log sits cleanly at the bottom
        if (container.children.length < 3) return;

        const heading = document.createElement("h2");
        heading.id = "nt-changelog-heading";
        heading.textContent = "Update Log";

        const list = document.createElement("div");
        list.id = "nt-changelog-list";
        list.className = "nt-changelog";

        for (const entry of CHANGELOG) {
            const details = document.createElement("details");
            details.className = "nt-changelog-entry";
            if (entry.latest) details.open = true;

            const summary = document.createElement("summary");
            summary.className = "nt-changelog-summary";

            const ver = document.createElement("span");
            ver.className = "nt-changelog-version";
            ver.textContent = entry.version;
            summary.appendChild(ver);

            if (entry.latest) {
                const badge = document.createElement("span");
                badge.className = "nt-changelog-badge";
                badge.textContent = "Latest";
                summary.appendChild(badge);
            }

            const ul = document.createElement("ul");
            ul.className = "nt-changelog-bullets";
            for (const item of entry.items) {
                const li = document.createElement("li");
                li.textContent = item;
                ul.appendChild(li);
            }

            details.appendChild(summary);
            details.appendChild(ul);
            list.appendChild(details);
        }

        container.appendChild(heading);
        container.appendChild(list);
    }

    function hookUI() {
        try {
            ensureLogoHook();
            ensureSettingsThemeSection();
            ensureSettingsUpdateLog();
            ensureMenuBarThemeButton();
            ensureMenuBarRestartButton();
        } catch {
            // Keep observer alive if DOM is mid-transition
        }
    }

    function startObserver() {
        const themeMeta = document.querySelector('meta[name="theme-color"]');
        if (themeMeta) {
            const tokens = deriveTokens(currentHex, currentMode);
            themeMeta.setAttribute("content", currentMode === "light" ? tokens.bg : tokens.accent);
        }
        hookUI();
        const target = document.getElementById("ui") || document.body;
        if (!target) return;
        const observer = new MutationObserver(() => hookUI());
        observer.observe(target, { childList: true, subtree: true });

        document.addEventListener("click", () => {
            const pop = document.getElementById("nt-theme-popover");
            if (pop && !pop.classList.contains("hidden")) {
                pop.classList.add("hidden");
            }
        });

        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape") {
                const pop = document.getElementById("nt-theme-popover");
                if (pop && !pop.classList.contains("hidden")) {
                    pop.classList.add("hidden");
                }
            }
        });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", startObserver);
    } else {
        startObserver();
    }

    window.NovaTrackTheme = {
        presets: PRESETS,
        get: () => currentHex,
        set: (hex) => applyTheme(hex, true),
        getMode: () => currentMode,
        setMode: (mode) => applyMode(mode, true),
    };
})();
