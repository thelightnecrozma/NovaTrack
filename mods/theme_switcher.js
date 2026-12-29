// NovaTrack Color Theme Switcher — lightweight, zero-flash, localStorage-persisted
(() => {
    const STORAGE_KEY = "novatrack_theme";
    const DEFAULT_ACCENT = "#F5C542";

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

    function relativeLuminance(hex) {
        const [r, g, b] = hexToRgb(hex).map((v) => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }

    function loadSavedHex() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            return normalizeHex(raw) || DEFAULT_ACCENT;
        } catch {
            return DEFAULT_ACCENT;
        }
    }

    let currentHex = loadSavedHex();

    function deriveTokens(hex) {
        const [r, g, b] = hexToRgb(hex);
        const hover = hex === DEFAULT_ACCENT ? "#FFD166" : mixHex(hex, "#FFFFFF", 0.24);
        const logoStroke = hex === DEFAULT_ACCENT ? "#5C4300" : mixHex(hex, "#000000", 0.62);
        const surfaceHover = mixHex("#13151A", hex, 0.16);
        const surfaceActive = mixHex("#13151A", hex, 0.26);
        const ink = relativeLuminance(hex) > 0.34 ? "#0A0D12" : "#F5F5F7";
        return {
            accent: hex,
            hover,
            border: `rgba(${r}, ${g}, ${b}, 0.35)`,
            borderStrong: `rgba(${r}, ${g}, ${b}, 0.68)`,
            glow: `rgba(${r}, ${g}, ${b}, 0.42)`,
            glowSoft: `rgba(${r}, ${g}, ${b}, 0.15)`,
            surface: surfaceHover,
            surfaceActive,
            ink,
            logoStroke,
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
                el.style.fill = tokens.hover;
                el.style.stroke = tokens.logoStroke;
            }
        }

        for (const id of ["rect19982-1", "rect19982-1-3"]) {
            const el = doc.getElementById(id);
            if (el) el.style.fill = tokens.accent;
        }

        const carGroup = doc.getElementById("g872");
        if (carGroup) {
            carGroup.style.fill = tokens.hover;
            carGroup.querySelectorAll("rect, path").forEach((node) => {
                node.style.fill = tokens.hover;
            });
        }
    }

    function syncPickerControls(hex) {
        document.querySelectorAll(".nt-theme-btn").forEach((btn) => {
            btn.classList.toggle("selected", btn.dataset.hex === hex);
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
        const tokens = deriveTokens(clean);
        const root = document.documentElement.style;

        root.setProperty("--nt-accent", tokens.accent);
        root.setProperty("--nt-accent-hover", tokens.hover);
        root.setProperty("--nt-accent-border", tokens.border);
        root.setProperty("--nt-accent-border-strong", tokens.borderStrong);
        root.setProperty("--nt-accent-glow", tokens.glow);
        root.setProperty("--nt-accent-glow-soft", tokens.glowSoft);
        root.setProperty("--nt-accent-surface", tokens.surface);
        root.setProperty("--nt-accent-surface-active", tokens.surfaceActive);
        root.setProperty("--nt-accent-ink", tokens.ink);

        const themeMeta = document.querySelector('meta[name="theme-color"]');
        if (themeMeta) {
            themeMeta.setAttribute("content", tokens.accent);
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

        syncPickerControls(clean);
    }

    // Apply immediately before first paint to prevent flash of wrong accent color
    applyTheme(currentHex, false);

    function buildThemeControls() {
        const wrap = document.createElement("div");
        wrap.className = "nt-theme-presets";

        for (const preset of PRESETS) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "button nt-theme-btn";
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
        customLabel.className = "nt-theme-custom-wrap";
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
        const doTint = () => tintLogoSvg(logo, deriveTokens(currentHex));
        logo.addEventListener("load", doTint);
        doTint();
    }

    function ensureSettingsThemeSection() {
        const container = document.querySelector(".settings-menu-ui > .container");
        if (!container || container.querySelector("#nt-theme-settings-heading")) return;

        const heading = document.createElement("h2");
        heading.id = "nt-theme-settings-heading";
        heading.textContent = "Color Theme";

        const controls = buildThemeControls();
        controls.id = "nt-theme-settings-controls";

        const firstChild = container.firstChild;
        container.insertBefore(heading, firstChild);
        container.insertBefore(controls, firstChild);
    }

    function ensureMenuBarThemeButton() {
        const menuUi = document.querySelector(".menu-ui");
        const bar = menuUi?.querySelector(":scope > .button-bar");
        if (!menuUi || !bar || bar.querySelector("#nt-theme-bar-btn")) return;

        // Wait until the game has populated the bar (including .right links) so button order stays consistent
        const firstRight = bar.querySelector(".right");
        if (!firstRight) return;

        const btn = document.createElement("button");
        btn.type = "button";
        btn.id = "nt-theme-bar-btn";
        btn.className = "button nt-theme-bar-btn";
        btn.title = "Switch NovaTrack color theme";

        const dot = document.createElement("span");
        dot.className = "nt-theme-dot nt-theme-bar-dot";
        dot.style.backgroundColor = currentHex;

        btn.appendChild(dot);
        btn.appendChild(document.createTextNode("Theme"));

        const popover = document.createElement("div");
        popover.id = "nt-theme-popover";
        popover.className = "nt-theme-popover hidden";

        const title = document.createElement("div");
        title.className = "nt-theme-popover-title";
        title.textContent = "Color Theme";
        popover.appendChild(title);
        popover.appendChild(buildThemeControls());

        popover.addEventListener("click", (e) => e.stopPropagation());

        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            popover.classList.toggle("hidden");
        });

        bar.insertBefore(btn, firstRight);
        menuUi.appendChild(popover);
    }

    function hookUI() {
        ensureLogoHook();
        ensureSettingsThemeSection();
        ensureMenuBarThemeButton();
    }

    function startObserver() {
        const themeMeta = document.querySelector('meta[name="theme-color"]');
        if (themeMeta) {
            themeMeta.setAttribute("content", currentHex);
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
    };
})();
