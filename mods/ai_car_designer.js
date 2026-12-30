// NovaTrack AI Car Design Helper — connects to your Cloudflare Worker (no client API keys)
(() => {
    const NOVA_AI_ENDPOINT = "https://novatrack-car-design.thelightnecrozma.workers.dev";
    const MAX_PROMPT_LENGTH = 120;
    const HISTORY_STORAGE_KEY = "nt_ai_car_history_v1";
    const MAX_HISTORY_PER_PROMPT = 6;

    const PATTERN_NAMES = [
        "Stripe",
        "Stripe 2",
        "Stripe 3",
        "Double Stripe",
        "Edge",
        "Half",
        "Arrow",
        "Circle",
        "Horseshoe",
        "Needle",
        "Triangle",
        "Diamonds",
        "Zigzag",
        "Circles",
        "Gradient",
        "Outline",
    ];
    const MAX_PATTERN_INDEX = PATTERN_NAMES.length - 1; // 0..15
    const MAX_RIMS_INDEX = 11; // 0..11 (Wheel0..Wheel11)
    const MAX_EXHAUST_INDEX = 7; // 0..7 (Exhaust0..Exhaust7)

    let memoryHistory = loadHistoryMap();

    function loadHistoryMap() {
        try {
            const raw = sessionStorage.getItem(HISTORY_STORAGE_KEY);
            if (!raw) return {};
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === "object" ? parsed : {};
        } catch {
            return {};
        }
    }

    function saveHistoryMap() {
        try {
            sessionStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(memoryHistory));
        } catch {
            // Ignore storage quota errors
        }
    }

    function getPromptHistory(prompt) {
        const key = prompt.trim().toLowerCase();
        const list = memoryHistory[key];
        return Array.isArray(list) ? list : [];
    }

    function recordPromptHistory(prompt, entry) {
        const key = prompt.trim().toLowerCase();
        const list = getPromptHistory(prompt).slice();
        list.push(entry);
        memoryHistory[key] = list.slice(-MAX_HISTORY_PER_PROMPT);
        saveHistoryMap();
    }

    function normalizeHex(val) {
        if (typeof val !== "string") return null;
        const m = val.trim().match(/^#?([0-9a-fA-F]{6})$/);
        return m ? "#" + m[1].toUpperCase() : null;
    }

    function clampInt(val, min, max) {
        if (typeof val === "number" && Number.isFinite(val)) {
            const n = Math.round(val);
            if (n >= min && n <= max) return n;
        } else if (typeof val === "string" && /^\d+$/.test(val.trim())) {
            const n = parseInt(val.trim(), 10);
            if (n >= min && n <= max) return n;
        }
        return null;
    }

    function applyColorsToGarage(colors) {
        const inputs = document.querySelectorAll(
            ".customization-panel-ui > .color-panel .color .input-container > input[type='text']"
        );
        if (inputs.length < 4) return false;

        const ordered = [
            normalizeHex(colors.primary),
            normalizeHex(colors.secondary),
            normalizeHex(colors.frame),
            normalizeHex(colors.rims),
        ];
        if (ordered.some((c) => !c)) return false;

        ordered.forEach((hex, idx) => {
            const input = inputs[idx];
            input.value = hex;
            input.dispatchEvent(new Event("input", { bubbles: true }));
            input.dispatchEvent(new Event("blur", { bubbles: true }));
        });
        return true;
    }

    function applyPartIndex(panelIdx, optionIdx) {
        if (optionIdx == null) return null;
        const panels = document.querySelectorAll(".customization-panel-ui > .panel.options-panel");
        const panel = panels[panelIdx];
        if (!panel) return null;
        const buttons = panel.querySelectorAll("button");
        const btn = buttons[optionIdx];
        if (!btn) return null;
        // Skip locked ad-gated items if present
        if (btn.querySelector(".video-icon")) return null;
        btn.click();
        return optionIdx;
    }

    function buildSparkleIcon() {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("fill", "currentColor");
        svg.setAttribute("aria-hidden", "true");
        svg.classList.add("button-icon", "nt-ai-btn-icon");
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute(
            "d",
            "M12 2l2.35 6.65L21 11l-6.65 2.35L12 20l-2.35-6.65L3 11l6.65-2.35L12 2zm7 13l1.1 2.9L23 19l-2.9 1.1L19 23l-1.1-2.9L15 19l2.9-1.1L19 15zM5 15l.9 2.1L8 18l-2.1.9L5 21l-.9-2.1L2 18l2.1-.9L5 15z"
        );
        svg.appendChild(path);
        return svg;
    }

    function buildAIPopover(toggleBtn) {
        const popover = document.createElement("div");
        popover.id = "nt-ai-popover";
        popover.className = "nt-ai-popover hidden";

        const header = document.createElement("div");
        header.className = "nt-ai-header";

        const title = document.createElement("span");
        title.className = "nt-ai-title";
        title.textContent = "AI Car Designer";

        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "nt-ai-close";
        closeBtn.textContent = "×";
        closeBtn.title = "Close AI Designer";
        closeBtn.setAttribute("aria-label", "Close AI Designer");

        header.appendChild(title);
        header.appendChild(closeBtn);
        popover.appendChild(header);

        const body = document.createElement("div");
        body.className = "nt-ai-body";

        const hint = document.createElement("div");
        hint.className = "nt-ai-hint";
        hint.textContent = "Describe a vibe — AI picks paint, pattern, rims & exhaust.";
        body.appendChild(hint);

        const row = document.createElement("div");
        row.className = "nt-ai-row";

        const input = document.createElement("input");
        input.type = "text";
        input.className = "nt-ai-input";
        input.maxLength = MAX_PROMPT_LENGTH;
        input.placeholder = "e.g. sunset racing, cyberpunk gold...";
        input.setAttribute("aria-label", "Car design vibe prompt");

        const genBtn = document.createElement("button");
        genBtn.type = "button";
        genBtn.className = "button nt-ai-generate";
        genBtn.textContent = "Generate";

        row.appendChild(input);
        row.appendChild(genBtn);
        body.appendChild(row);

        const status = document.createElement("div");
        status.className = "nt-ai-status hidden";
        body.appendChild(status);

        const result = document.createElement("div");
        result.className = "nt-ai-result hidden";
        body.appendChild(result);

        popover.appendChild(body);

        function closePopover() {
            popover.classList.add("hidden");
            toggleBtn.classList.remove("selected");
        }

        closeBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            closePopover();
        });

        // Prevent game keyboard shortcuts from firing while typing
        input.addEventListener("keydown", (e) => {
            e.stopPropagation();
            if (e.key === "Enter") {
                e.preventDefault();
                genBtn.click();
            } else if (e.key === "Escape") {
                e.preventDefault();
                closePopover();
            }
        });
        input.addEventListener("keyup", (e) => e.stopPropagation());

        let busy = false;

        async function runGenerate() {
            if (busy) return;
            const prompt = input.value.trim();
            if (!prompt) {
                status.textContent = "Enter a vibe or color idea first.";
                status.className = "nt-ai-status error";
                return;
            }
            if (prompt.length > MAX_PROMPT_LENGTH) {
                status.textContent = `Keep prompts under ${MAX_PROMPT_LENGTH} characters.`;
                status.className = "nt-ai-status error";
                return;
            }

            const history = getPromptHistory(prompt);
            const variation = history.length + 1;

            busy = true;
            genBtn.disabled = true;
            genBtn.textContent = "...";
            status.textContent = variation > 1 ? "Generating a fresh variation..." : "Generating car design...";
            status.className = "nt-ai-status loading";
            result.classList.add("hidden");

            try {
                const res = await fetch(NOVA_AI_ENDPOINT, {
                    method: "POST",
                    mode: "cors",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        prompt,
                        variation,
                        avoid: history,
                    }),
                });

                const rawText = await res.text();
                let data = null;
                try {
                    data = rawText ? JSON.parse(rawText) : null;
                } catch {
                    data = null;
                }

                if (!res.ok) {
                    const serverErr =
                        (data && typeof data.error === "string" && data.error.trim()) ||
                        (rawText && rawText.trim().slice(0, 140)) ||
                        res.statusText ||
                        "Unknown worker error";
                    throw new Error(`HTTP ${res.status}: ${serverErr}`);
                }

                const colorObj = data?.colors || data;
                const colors = {
                    primary: normalizeHex(colorObj?.primary),
                    secondary: normalizeHex(colorObj?.secondary),
                    frame: normalizeHex(colorObj?.frame),
                    rims: normalizeHex(colorObj?.rims),
                };

                if (!colors.primary || !colors.secondary || !colors.frame || !colors.rims) {
                    throw new Error("Invalid color response from AI worker.");
                }

                if (!applyColorsToGarage(colors)) {
                    throw new Error("Could not locate Garage color controls.");
                }

                const patternIdx = clampInt(data?.pattern, 0, MAX_PATTERN_INDEX);
                const rimStyleIdx = clampInt(
                    data?.rimStyle ?? (typeof data?.rims === "number" ? data.rims : null),
                    0,
                    MAX_RIMS_INDEX
                );
                const exhaustIdx = clampInt(data?.exhaust, 0, MAX_EXHAUST_INDEX);

                const appliedPattern = applyPartIndex(0, patternIdx);
                const appliedRims = applyPartIndex(1, rimStyleIdx);
                const appliedExhaust = applyPartIndex(2, exhaustIdx);

                const designName =
                    typeof data?.name === "string" && data.name.trim()
                        ? data.name.trim()
                        : "Custom AI Design";
                const designDesc =
                    typeof data?.description === "string" && data.description.trim()
                        ? data.description.trim()
                        : "";

                recordPromptHistory(prompt, {
                    name: designName,
                    primary: colors.primary,
                    secondary: colors.secondary,
                    frame: colors.frame,
                    rims: colors.rims,
                    pattern: appliedPattern,
                    rimStyle: appliedRims,
                    exhaust: appliedExhaust,
                });

                result.innerHTML = "";

                const nameEl = document.createElement("div");
                nameEl.className = "nt-ai-result-name";
                nameEl.textContent = designName;
                result.appendChild(nameEl);

                if (designDesc) {
                    const descEl = document.createElement("div");
                    descEl.className = "nt-ai-result-desc";
                    descEl.textContent = designDesc;
                    result.appendChild(descEl);
                }

                const swatches = document.createElement("div");
                swatches.className = "nt-ai-swatches";
                for (const [label, hex] of [
                    ["Primary", colors.primary],
                    ["Secondary", colors.secondary],
                    ["Frame", colors.frame],
                    ["Rims", colors.rims],
                ]) {
                    const chip = document.createElement("span");
                    chip.className = "nt-ai-swatch";
                    chip.title = `${label}: ${hex}`;
                    const dot = document.createElement("span");
                    dot.className = "nt-ai-swatch-dot";
                    dot.style.backgroundColor = hex;
                    chip.appendChild(dot);
                    chip.appendChild(document.createTextNode(label));
                    swatches.appendChild(chip);
                }
                result.appendChild(swatches);

                if (appliedPattern != null || appliedRims != null || appliedExhaust != null) {
                    const partsRow = document.createElement("div");
                    partsRow.className = "nt-ai-parts";
                    if (appliedPattern != null) {
                        const pChip = document.createElement("span");
                        pChip.className = "nt-ai-part";
                        pChip.textContent = `Pattern: ${PATTERN_NAMES[appliedPattern] || `#${appliedPattern + 1}`}`;
                        partsRow.appendChild(pChip);
                    }
                    if (appliedRims != null) {
                        const rChip = document.createElement("span");
                        rChip.className = "nt-ai-part";
                        rChip.textContent = `Rims: #${appliedRims + 1}`;
                        partsRow.appendChild(rChip);
                    }
                    if (appliedExhaust != null) {
                        const eChip = document.createElement("span");
                        eChip.className = "nt-ai-part";
                        eChip.textContent = `Exhaust: #${appliedExhaust + 1}`;
                        partsRow.appendChild(eChip);
                    }
                    result.appendChild(partsRow);
                }

                status.className = "nt-ai-status hidden";
                result.classList.remove("hidden");
            } catch (err) {
                const msg =
                    err && err.message
                        ? err.message
                        : "Could not reach AI Designer worker.";
                status.textContent = msg;
                status.className = "nt-ai-status error";
            } finally {
                busy = false;
                genBtn.disabled = false;
                genBtn.textContent = "Generate";
            }
        }

        genBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            runGenerate();
        });

        return { popover, input, closePopover };
    }

    function ensureGarageAIDesigner() {
        const garageUi = document.querySelector(".customization-ui");
        if (!garageUi) return;
        const topBar = garageUi.querySelector(".top");
        if (!topBar || topBar.querySelector("#nt-ai-top-btn")) return;

        const btn = document.createElement("button");
        btn.id = "nt-ai-top-btn";
        btn.type = "button";
        btn.className = "button nt-ai-top-btn";
        btn.appendChild(buildSparkleIcon());
        btn.appendChild(document.createTextNode(" AI Design"));

        const switchProfileBtn = topBar.querySelector(".button.right");
        if (switchProfileBtn) {
            topBar.insertBefore(btn, switchProfileBtn);
        } else {
            topBar.appendChild(btn);
        }

        const { popover, input, closePopover } = buildAIPopover(btn);
        garageUi.appendChild(popover);

        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const isHidden = popover.classList.toggle("hidden");
            btn.classList.toggle("selected", !isHidden);
            if (!isHidden) {
                setTimeout(() => input.focus(), 0);
            }
        });

        const onOutsideClick = (e) => {
            if (!garageUi.isConnected) {
                document.removeEventListener("mousedown", onOutsideClick);
                return;
            }
            if (popover.classList.contains("hidden")) return;
            if (!popover.contains(e.target) && !btn.contains(e.target)) {
                closePopover();
            }
        };
        document.addEventListener("mousedown", onOutsideClick);
    }

    function startObserver() {
        try {
            ensureGarageAIDesigner();
        } catch {
            // Keep observer resilient
        }
        const target = document.getElementById("ui") || document.body;
        if (!target) return;
        const observer = new MutationObserver(() => {
            try {
                ensureGarageAIDesigner();
            } catch {
                // Keep observer resilient
            }
        });
        observer.observe(target, { childList: true, subtree: true });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", startObserver);
    } else {
        startObserver();
    }
})();
