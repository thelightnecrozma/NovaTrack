// NovaTrack AI Car Design Helper — connects to your Cloudflare Worker (no client API keys)
(() => {
    const NOVA_AI_ENDPOINT = "https://novatrack-car-design.thelightnecrozma.workers.dev";
    const MAX_PROMPT_LENGTH = 120;

    function normalizeHex(val) {
        if (typeof val !== "string") return null;
        const m = val.trim().match(/^#?([0-9a-fA-F]{6})$/);
        return m ? "#" + m[1].toUpperCase() : null;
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

    function buildAIDesignerPanel() {
        const panel = document.createElement("div");
        panel.id = "nt-ai-designer";
        panel.className = "nt-ai-designer";

        const header = document.createElement("div");
        header.className = "nt-ai-header";

        const title = document.createElement("span");
        title.className = "nt-ai-title";
        title.textContent = "AI Car Designer";

        const collapseBtn = document.createElement("button");
        collapseBtn.type = "button";
        collapseBtn.className = "nt-ai-toggle";
        collapseBtn.textContent = "−";
        collapseBtn.title = "Collapse / Expand AI Designer";

        header.appendChild(title);
        header.appendChild(collapseBtn);
        panel.appendChild(header);

        const body = document.createElement("div");
        body.className = "nt-ai-body";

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

        panel.appendChild(body);

        collapseBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const collapsed = panel.classList.toggle("collapsed");
            collapseBtn.textContent = collapsed ? "+" : "−";
        });

        // Prevent game keyboard shortcuts from firing while typing in the prompt box
        input.addEventListener("keydown", (e) => {
            e.stopPropagation();
            if (e.key === "Enter") {
                e.preventDefault();
                genBtn.click();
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

            busy = true;
            genBtn.disabled = true;
            genBtn.textContent = "...";
            status.textContent = "Generating car design...";
            status.className = "nt-ai-status loading";
            result.classList.add("hidden");

            try {
                const res = await fetch(NOVA_AI_ENDPOINT, {
                    method: "POST",
                    mode: "cors",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ prompt }),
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

                const designName =
                    typeof data?.name === "string" && data.name.trim()
                        ? data.name.trim()
                        : "Custom AI Design";
                const designDesc =
                    typeof data?.description === "string" && data.description.trim()
                        ? data.description.trim()
                        : "";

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

        return panel;
    }

    function ensureGarageAIDesigner() {
        const garageUi = document.querySelector(".customization-ui");
        if (!garageUi || garageUi.querySelector("#nt-ai-designer")) return;
        garageUi.appendChild(buildAIDesignerPanel());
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
