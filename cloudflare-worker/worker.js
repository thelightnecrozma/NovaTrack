/**
 * NovaTrack AI Car Design Cloudflare Worker (standalone — NOT loaded by the game)
 *
 * Setup in Cloudflare Workers:
 *   Option A (Preferred when set — Gemini API secret):
 *     Set a Worker secret named `GEMINI_API_KEY` (`wrangler secret put GEMINI_API_KEY`).
 *     When `GEMINI_API_KEY` is configured, it is prioritized over Workers AI (`X-AI-Provider: gemini`).
 *
 *   Option B (Fallback — Cloudflare Workers AI, no external API key needed):
 *     Add an AI binding named `AI` in your Worker settings / wrangler.toml:
 *       [ai]
 *       binding = "AI"
 *     Returns `X-AI-Provider: workers-ai`.
 *
 * Response JSON schema:
 * {
 *   "name": "Sunset GT",
 *   "description": "Burnt tangerine race body with crisp ivory stripes, obsidian chassis, and champagne gold rims.",
 *   "colors": {
 *     "primary": "#D94E2A",
 *     "secondary": "#F4EFE6",
 *     "frame": "#18181B",
 *     "rims": "#C9A85C"
 *   },
 *   "pattern": 3,
 *   "rimStyle": 5,
 *   "exhaust": 3
 * }
 */

const MAX_PROMPT_LENGTH = 120;
const ALLOWED_ORIGIN_EXACT = "https://thelightnecrozma.github.io";

const PATTERN_LIST = [
    "0: Stripe (classic single center racing stripe)",
    "1: Stripe 2 (wide motorsport stripe)",
    "2: Stripe 3 (triple racing stripes)",
    "3: Double Stripe (twin GT stripes)",
    "4: Edge (sleek trim edge accents)",
    "5: Half (two-tone split livery)",
    "6: Arrow (aggressive aero chevron)",
    "7: Circle (vintage racing roundel)",
    "8: Horseshoe (classic nose accent)",
    "9: Needle (sharp spear stripe)",
    "10: Triangle (geometric track graphics)",
    "11: Diamonds (modern geometric pattern)",
    "12: Zigzag (bold drift/street graphic)",
    "13: Circles (playful retro dots)",
    "14: Gradient (smooth color fade)",
    "15: Outline (clean minimal body outline)",
];
const MAX_PATTERN_INDEX = 15; // 0..15
const MAX_RIMS_INDEX = 11; // 0..11
const MAX_EXHAUST_INDEX = 7; // 0..7

function getAllowedOrigin(origin) {
    if (!origin) return null;
    const normalized = origin.trim().replace(/\/+$/, "");
    if (normalized === ALLOWED_ORIGIN_EXACT) return normalized;
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized)) return normalized;
    return null;
}

function corsHeaders(allowedOrigin, includeContentType = true, provider = null) {
    const headers = {
        "Access-Control-Allow-Origin": allowedOrigin || ALLOWED_ORIGIN_EXACT,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Expose-Headers": "X-AI-Provider",
        "Access-Control-Max-Age": "86400",
        "Vary": "Origin",
    };
    if (includeContentType) {
        headers["Content-Type"] = "application/json; charset=utf-8";
    }
    if (provider) {
        headers["X-AI-Provider"] = provider;
    }
    return headers;
}

function jsonResponse(body, status, allowedOrigin, provider = null) {
    return new Response(JSON.stringify(body), {
        status,
        headers: corsHeaders(allowedOrigin, true, provider),
    });
}

function normalizeHex(val) {
    if (typeof val !== "string") return null;
    const m = val.trim().match(/^#?([0-9a-fA-F]{6})$/);
    return m ? "#" + m[1].toUpperCase() : null;
}

function clampInt(val, min, max, fallback) {
    if (typeof val === "number" && Number.isFinite(val)) {
        const n = Math.round(val);
        if (n >= min && n <= max) return n;
    } else if (typeof val === "string" && /^\d+$/.test(val.trim())) {
        const n = parseInt(val.trim(), 10);
        if (n >= min && n <= max) return n;
    }
    return fallback;
}

function extractJsonObject(raw) {
    if (raw && typeof raw === "object") return raw;
    if (typeof raw !== "string") return null;
    const cleaned = raw
        .replace(/```json\s*/gi, "")
        .replace(/```\s*/g, "")
        .trim();
    try {
        return JSON.parse(cleaned);
    } catch {
        const start = cleaned.indexOf("{");
        const end = cleaned.lastIndexOf("}");
        if (start >= 0 && end > start) {
            try {
                return JSON.parse(cleaned.slice(start, end + 1));
            } catch {
                return null;
            }
        }
        return null;
    }
}

function sanitizeAvoidList(rawAvoid) {
    if (!Array.isArray(rawAvoid)) return [];
    return rawAvoid.slice(-6).map((item) => {
        if (!item || typeof item !== "object") return null;
        return {
            name: typeof item.name === "string" ? item.name.trim().slice(0, 40) : "",
            primary: normalizeHex(item.primary) || "",
            secondary: normalizeHex(item.secondary) || "",
            frame: normalizeHex(item.frame) || "",
            rims: normalizeHex(item.rims) || "",
            pattern: clampInt(item.pattern, 0, MAX_PATTERN_INDEX, null),
            rimStyle: clampInt(item.rimStyle, 0, MAX_RIMS_INDEX, null),
            exhaust: clampInt(item.exhaust, 0, MAX_EXHAUST_INDEX, null),
        };
    }).filter(Boolean);
}

function validateDesign(obj) {
    if (!obj || typeof obj !== "object") return null;
    const c = obj.colors && typeof obj.colors === "object" ? obj.colors : obj;
    const primary = normalizeHex(c.primary);
    const secondary = normalizeHex(c.secondary);
    const frame = normalizeHex(c.frame);
    const rims = normalizeHex(c.rims);
    if (!primary || !secondary || !frame || !rims) return null;

    const name =
        typeof obj.name === "string" && obj.name.trim()
            ? obj.name.trim().slice(0, 40)
            : "Nova Custom";
    const description =
        typeof obj.description === "string" && obj.description.trim()
            ? obj.description.trim().slice(0, 140)
            : "Custom AI-generated motorsport livery.";

    const pattern = clampInt(obj.pattern, 0, MAX_PATTERN_INDEX, 0);
    const rimStyle = clampInt(
        obj.rimStyle ?? (typeof obj.rims === "number" ? obj.rims : null),
        0,
        MAX_RIMS_INDEX,
        0
    );
    const exhaust = clampInt(obj.exhaust, 0, MAX_EXHAUST_INDEX, 0);

    return {
        name,
        description,
        colors: { primary, secondary, frame, rims },
        pattern,
        rimStyle,
        exhaust,
    };
}

function ensureDistinctDesign(design, avoidList) {
    if (!avoidList || avoidList.length === 0) return design;
    const exactMatch = avoidList.some(
        (prev) =>
            prev.primary === design.colors.primary &&
            prev.secondary === design.colors.secondary &&
            prev.frame === design.colors.frame &&
            prev.rims === design.colors.rims &&
            prev.pattern === design.pattern &&
            prev.rimStyle === design.rimStyle &&
            prev.exhaust === design.exhaust
    );
    if (!exactMatch) return design;

    const usedPatterns = new Set(avoidList.map((a) => a.pattern).filter((n) => n != null));
    const usedRims = new Set(avoidList.map((a) => a.rimStyle).filter((n) => n != null));
    const usedExhausts = new Set(avoidList.map((a) => a.exhaust).filter((n) => n != null));

    const pickNext = (current, max, used) => {
        for (let step = 1; step <= max + 1; step++) {
            const candidate = (current + step) % (max + 1);
            if (!used.has(candidate)) return candidate;
        }
        return (current + 1) % (max + 1);
    };

    return {
        ...design,
        pattern: pickNext(design.pattern, MAX_PATTERN_INDEX, usedPatterns),
        rimStyle: pickNext(design.rimStyle, MAX_RIMS_INDEX, usedRims),
        exhaust: pickNext(design.exhaust, MAX_EXHAUST_INDEX, usedExhausts),
    };
}

const SYSTEM_PROMPT = [
    "You are an elite automotive & motorsport livery designer for a low-poly arcade racing game.",
    "Given a short vibe or theme prompt, return ONLY a single valid JSON object with NO markdown, commentary, or extra text.",
    "",
    "Exact JSON schema:",
    '{"name":"2-3 word livery name","description":"One crisp sentence describing the finish and contrast","colors":{"primary":"#RRGGBB","secondary":"#RRGGBB","frame":"#RRGGBB","rims":"#RRGGBB"},"pattern":0,"rimStyle":0,"exhaust":0}',
    "",
    "Cohesive 60/30/10 Livery Rules:",
    "- colors.primary (60%): Main car body paint. Rich, deliberate automotive hue (avoid muddy or clashing neon-on-neon combos).",
    "- colors.secondary (30%): Complementary accent/stripe that harmonizes with primary and has clear visual contrast.",
    "- colors.frame (10%): Chassis / roll-cage / trim. ALWAYS use a dark neutral like #18181B, #22252A, #1E1C1A, or #2A2622 unless the prompt explicitly asks for a colored or white frame.",
    "- colors.rims: Wheel rim finish. ALWAYS use a realistic metallic or clean neutral — brushed silver (#D4D7DD), gunmetal (#4B525C), bronze (#9A7B4F), champagne gold (#C9A85C), satin black (#1F2024), or dark alloy (#3A3F47) — unless the prompt clearly asks for brightly colored rims.",
    `- pattern (integer 0-15): Match the vibe (${PATTERN_LIST.join("; ")}). Use sleek/minimal patterns (4, 15, 0) for luxury/stealth, bold stripes/chevrons (1, 2, 3, 6, 9) for motorsport/GT racing, and expressive graphics (5, 11, 12, 14) for drift/street.`,
    "- rimStyle (integer 0-11): Choose a wheel rim model index suited to the car's vibe.",
    "- exhaust (integer 0-7): Choose an exhaust model index suited to the car's vibe.",
    "- Every hex color MUST be a valid 6-digit uppercase string starting with #.",
    "",
    "Few-shot examples of cohesive liveries:",
    'Prompt: "sunset racing" -> {"name":"Sunset GT","description":"Burnt tangerine race body with crisp ivory twin stripes, obsidian frame, and champagne gold rims.","colors":{"primary":"#D94E2A","secondary":"#F4EFE6","frame":"#18181B","rims":"#C9A85C"},"pattern":3,"rimStyle":5,"exhaust":3}',
    'Prompt: "stealth matte gold" -> {"name":"Obsidian Sovereign","description":"Satin carbon body edged in warm brushed gold with a dark chassis and bronze alloys.","colors":{"primary":"#1C1D21","secondary":"#E5B84B","frame":"#141417","rims":"#9A7B4F"},"pattern":4,"rimStyle":8,"exhaust":1}',
    'Prompt: "arctic ice" -> {"name":"Glacier Apex","description":"Crisp alpine white bodywork paired with deep glacier blue aero graphics, charcoal frame, and silver rims.","colors":{"primary":"#EAF2F8","secondary":"#2563EB","frame":"#22252A","rims":"#D4D7DD"},"pattern":6,"rimStyle":2,"exhaust":4}',
].join("\n");

function buildUserPrompt(prompt, variation, avoidList) {
    const lines = [`Car vibe: ${prompt}`];
    if (variation > 1) {
        lines.push(`Variation #${variation}: create a fresh, distinctly different cohesive motorsport interpretation.`);
    }
    if (avoidList.length > 0) {
        const summary = avoidList
            .map((a, idx) => {
                const bits = [];
                if (a.name) bits.push(`"${a.name}"`);
                if (a.primary) bits.push(`colors ${a.primary}/${a.secondary}/${a.frame}/${a.rims}`);
                if (a.pattern != null) bits.push(`pattern=${a.pattern}`);
                if (a.rimStyle != null) bits.push(`rimStyle=${a.rimStyle}`);
                if (a.exhaust != null) bits.push(`exhaust=${a.exhaust}`);
                return `${idx + 1}) ${bits.join(", ")}`;
            })
            .join("; ");
        lines.push(
            `Do NOT repeat or closely copy these previous designs — use a new name, fresh harmonious hex colors, and different pattern/rimStyle/exhaust: ${summary}`
        );
    }
    return lines.join("\n");
}

async function generateWithWorkersAI(env, userPrompt) {
    const response = await env.AI.run("@cf/meta/llama-3.1-8b-instruct-fast", {
        messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: userPrompt },
        ],
        temperature: 0.9,
        max_tokens: 240,
    });
    const raw =
        typeof response === "string"
            ? response
            : response?.response ?? response?.choices?.[0]?.message?.content ?? "";
    return extractJsonObject(raw);
}

async function generateWithGemini(env, userPrompt) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
        env.GEMINI_API_KEY
    )}`;
    const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
            contents: [{ role: "user", parts: [{ text: userPrompt }] }],
            generationConfig: {
                responseMimeType: "application/json",
                temperature: 0.9,
                maxOutputTokens: 240,
            },
        }),
    });
    if (!res.ok) {
        let errDetail = "";
        try {
            const errJson = await res.json();
            errDetail = errJson?.error?.message ? `: ${errJson.error.message}` : "";
        } catch {
            // ignore non-JSON error body
        }
        throw new Error(`Gemini API error (HTTP ${res.status})${errDetail}`);
    }
    const payload = await res.json();
    const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    return extractJsonObject(text);
}

const PASTE_MAX_BYTES = 512 * 1024; // 512 KB limit
const PASTE_TIMEOUT_MS = 8000;
const PASTE_USER_AGENT = "NovaTrack (https://github.com/thelightnecrozma/NovaTrack)";

async function handleFetchPaste(reqUrl, allowedOrigin) {
    const rawTarget = (reqUrl.searchParams.get("url") || "").trim();
    if (!rawTarget) {
        return jsonResponse({ error: "Missing url query parameter" }, 400, allowedOrigin);
    }

    let parsedUrl;
    try {
        parsedUrl = new URL(rawTarget.startsWith("http") ? rawTarget : `https://${rawTarget}`);
    } catch {
        return jsonResponse({ error: "Invalid pastes.dev URL" }, 400, allowedOrigin);
    }

    const host = parsedUrl.hostname.toLowerCase();
    if (host !== "pastes.dev" && host !== "api.pastes.dev") {
        return jsonResponse({ error: "Only pastes.dev links are allowed" }, 403, allowedOrigin);
    }

    const key = parsedUrl.pathname.replace(/^\/+|\/+$/g, "").split("/")[0];
    if (!key || !/^[A-Za-z0-9_-]{3,64}$/.test(key)) {
        return jsonResponse({ error: "Invalid pastes.dev paste ID" }, 400, allowedOrigin);
    }

    const apiUrl = `https://api.pastes.dev/${encodeURIComponent(key)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PASTE_TIMEOUT_MS);

    try {
        const upstream = await fetch(apiUrl, {
            method: "GET",
            headers: {
                "User-Agent": PASTE_USER_AGENT,
                "Accept": "text/plain, */*",
            },
            signal: controller.signal,
        });

        if (upstream.status === 404) {
            return jsonResponse({ error: `Paste "${key}" was not found on pastes.dev` }, 404, allowedOrigin);
        }
        if (!upstream.ok) {
            return jsonResponse(
                { error: `pastes.dev returned HTTP ${upstream.status}` },
                502,
                allowedOrigin
            );
        }

        const contentLen = Number(upstream.headers.get("Content-Length") || 0);
        if (contentLen > PASTE_MAX_BYTES) {
            return jsonResponse(
                { error: "Paste is too large (max 512 KB)" },
                413,
                allowedOrigin
            );
        }

        const buf = await upstream.arrayBuffer();
        if (buf.byteLength > PASTE_MAX_BYTES) {
            return jsonResponse(
                { error: "Paste is too large (max 512 KB)" },
                413,
                allowedOrigin
            );
        }

        const text = new TextDecoder("utf-8").decode(buf);
        return jsonResponse({ key, text, bytes: buf.byteLength }, 200, allowedOrigin);
    } catch (err) {
        if (err && err.name === "AbortError") {
            return jsonResponse({ error: "Timed out fetching paste from pastes.dev" }, 504, allowedOrigin);
        }
        return jsonResponse(
            { error: err?.message || "Failed to fetch paste from pastes.dev" },
            502,
            allowedOrigin
        );
    } finally {
        clearTimeout(timer);
    }
}

const ADAPT_MAX_CODE_BYTES = 48 * 1024; // 48 KB max mod source
const ADAPT_MAX_DIAG_CHARS = 4000;

const ADAPT_SYSTEM_PROMPT = [
    "You are an expert JavaScript mod adapter for NovaTrack (running PolyTrack 0.6.1 in the browser).",
    "Refactor the provided PolyModLoader / PolyTrack mod so it actually works in-game on NovaTrack's clean-room compatibility shim.",
    "Important NovaTrack 0.6.1 runtime facts:",
    "- PolyTrack 0.6.1's `main.bundle.js` is a closed webpack bundle: internal classes/methods (like `Speedometer.prototype.update`, HUD, Car, Game) are NOT exposed on `window`, and source-token mixins (INSERT, REPLACEBETWEEN, REMOVEBETWEEN, CLASSINSERT, CLASSREPLACE, CLASSREMOVE) cannot patch bundle text.",
    "- Specifically, PolyTrack 0.6.2's minified `We.prototype.update` is `Speedometer.prototype.update` in NovaTrack 0.6.1 (module-scoped, NOT on `window`), and NovaTrack 0.6.1's `Speedometer` already has a built-in `this.speedometerDecimalPlaces` setting (`SpeedometerDecimalPlaces`). Never leave 0.6.2 targets like `We.prototype.update` untouched.",
    "- `registerClassMixin`, `registerFuncMixin`, and `registerGlobalMixin` ONLY match functions reachable on `window`; calling them on internal PolyTrack class names will miss and do nothing.",
    "- Available globals: `PolyMod`, `SettingType` (`BOOL`, `SLIDER`, `CUSTOM`), `MixinType`, `polyModLoader`, and `globalThis.ActivePolyModLoader` (`registerSettingCategory`, `registerSetting`, `getSetting`, `setSetting`, `registerKeybind`, `showToast`, `showPopup`).",
    "- Real PolyTrack 0.6.1 HUD/UI DOM selectors you CAN hook directly with `document`, `MutationObserver`, and `requestAnimationFrame`: `.speedometer-ui > .box > .container > span:first-of-type` (speed digits), `.speedometer-ui > .box` (speed box), `.timer-ui > .center > .time` (race timer), `#ui` (main UI root), `.settings-menu-ui > .container` (Settings), `.menu` (homescreen).",
    "Strict rules:",
    "- NEVER strip out the mod's actual UI/HUD/speedometer/gameplay-display feature into an empty stub or unused no-op mixin calls. Implement UI/HUD behavior directly using DOM/MutationObserver/requestAnimationFrame hooks and `polyModLoader.registerSetting`/`getSetting` whenever possible.",
    "- When adapting HUD/speedometer mods (such as X Decimal Speedometer), ALWAYS check that any queried DOM node (like `speedElement`) exists before accessing `.textContent`, `.innerText`, `.innerHTML`, or `.style` (e.g., `if (!speedElement) return;`). Never dereference `document.querySelector(...)` without a null check inside `init()`, observer callbacks, or `requestAnimationFrame` loops.",
    "- Whenever using `MutationObserver`, ALWAYS guard every `observer.observe(target, ...)` call with `if (target instanceof Node)`. HUD elements like `.speedometer-ui` are NOT mounted on the main menu during `init()`, so observe `const root = document.getElementById('ui') || document.body; if (root instanceof Node) observer.observe(root, ...);` (deferring to `DOMContentLoaded` if needed) rather than calling `observer.observe(document.querySelector('.speedometer-ui'), ...)` on null.",
    "- NEVER assume a single hardcoded DOM selector or a 0.6.2 minified class name like `We.prototype` exists without null/existence checks. Use safe fallback selectors with null checks and verify any class/prototype exists before touching it.",
    "- If a feature depends on unexposed internal physics/bundle values that cannot be read from the DOM (for example, sub-integer float speed when the DOM only renders integer km/h), state that clearly in `warnings` rather than silently emitting a no-op.",
    "- NEVER include WASM physics patches (PATCH_I32, registerSimWorker*, polytrack_physics.wasm, WebAssembly.instantiate). Only mention removing them in warnings if the original mod source actually contained them.",
    "- Declare and export `polyMod` ONLY ONCE (e.g. `export const polyMod = new MyMod();` or `const polyMod = new MyMod(); export { polyMod };`). Never declare `polyMod` twice.",
    "- Return ONLY a single valid JSON object with NO markdown fences or extra commentary (use an empty array [] for warnings if none apply):",
    '{"adaptedCode":"full refactored JS source","changesSummary":"Concise 1-2 sentence human-readable summary","warnings":[]}',
].join("\n");

const DEFAULT_ADAPT_SUMMARY = "Adapted mod for NovaTrack's PolyMod compatibility shim.";
const ORIGINAL_WASM_TOKEN_RE =
    /\b(?:PATCH_I32|PATCH_F32|registerPhysicsMixin|registerSimWorker\w*|registerWasm\w*)\b|polytrack_physics\.wasm|\bWebAssembly\.(?:instantiate|compile)/i;
const FALSE_WASM_WARNING_RE =
    /\b(?:wasm|patch_i32|patch_f32|registersimworker\w*|registerphysicsmixin|polytrack_physics|webassembly|physics\s+patch)/i;

function stripCodeFences(str) {
    if (typeof str !== "string") return "";
    let s = str.trim();
    const fenceMatch = s.match(/^```(?:js|javascript|mjs|ts|json)?\s*\r?\n([\s\S]*?)\r?\n?```$/i);
    if (fenceMatch) return fenceMatch[1].trim();
    if (/^```(?:js|javascript|mjs|ts|json)?\s*\r?\n/i.test(s)) {
        s = s.replace(/^```(?:js|javascript|mjs|ts|json)?\s*\r?\n/i, "");
    }
    s = s.replace(/\r?\n?```\s*$/, "");
    return s.trim();
}

function decodeJsonStringLiteral(escaped) {
    try {
        return JSON.parse(`"${escaped}"`);
    } catch {
        return escaped
            .replace(/\\n/g, "\n")
            .replace(/\\r/g, "\r")
            .replace(/\\t/g, "\t")
            .replace(/\\"/g, '"')
            .replace(/\\\\/g, "\\");
    }
}

function extractPartialJsonFields(raw) {
    const cleaned = stripCodeFences(raw);
    const codeMatch = cleaned.match(/"adaptedCode"\s*:\s*"((?:[^"\\]|\\[\s\S])*)"/);
    if (!codeMatch) return null;

    const adaptedCode = decodeJsonStringLiteral(codeMatch[1]);
    const summaryMatch = cleaned.match(/"changesSummary"\s*:\s*"((?:[^"\\]|\\[\s\S])*)"/);
    const changesSummary = summaryMatch ? decodeJsonStringLiteral(summaryMatch[1]) : "";

    let warnings = [];
    const warnMatch = cleaned.match(/"warnings"\s*:\s*(\[[\s\S]*?\])/);
    if (warnMatch) {
        try {
            const arr = JSON.parse(warnMatch[1]);
            if (Array.isArray(arr)) warnings = arr;
        } catch {}
    }

    return { adaptedCode, changesSummary, warnings };
}

function sanitizeChangesSummary(rawSummary) {
    if (typeof rawSummary !== "string") return DEFAULT_ADAPT_SUMMARY;
    let s = rawSummary.replace(/```[\s\S]*?```/g, "").replace(/```[^\n]*/g, "").trim();
    if (!s) return DEFAULT_ADAPT_SUMMARY;

    // Never allow raw JSON or escaped code to leak into Changes Summary
    if (
        /^\s*[\{\[]/.test(s) ||
        /"adaptedCode"\s*:/.test(s) ||
        /"changesSummary"\s*:/.test(s) ||
        /\\n|\\t|\\"/.test(s)
    ) {
        const inner = s.match(/"changesSummary"\s*:\s*"((?:[^"\\]|\\[\s\S])*)"/);
        if (inner) {
            const decoded = decodeJsonStringLiteral(inner[1]).trim();
            if (decoded && !/^\s*[\{\[]/.test(decoded) && !/"adaptedCode"\s*:/.test(decoded)) {
                return decoded.slice(0, 600);
            }
        }
        return DEFAULT_ADAPT_SUMMARY;
    }

    s = s.replace(/\s+/g, " ").trim();
    return s ? s.slice(0, 600) : DEFAULT_ADAPT_SUMMARY;
}

function sanitizeWarnings(warnings, originalCode) {
    if (!Array.isArray(warnings)) return [];
    const originalHadWasm = ORIGINAL_WASM_TOKEN_RE.test(String(originalCode || ""));
    const cleaned = [];
    for (const item of warnings) {
        if (typeof item !== "string") continue;
        const w = item.trim().slice(0, 240);
        if (!w) continue;
        if (/omitted closing code fence/i.test(w)) continue;
        if (!originalHadWasm && FALSE_WASM_WARNING_RE.test(w)) continue;
        if (!cleaned.includes(w)) cleaned.push(w);
        if (cleaned.length >= 8) break;
    }
    return cleaned;
}

function validateAdaptedJs(code) {
    const cleaned = stripCodeFences(code);
    if (!cleaned) {
        return { ok: false, reason: "AI returned empty code" };
    }
    if (cleaned.length < 20) {
        return { ok: false, reason: "adapted code is too short" };
    }
    const hasExportOrCode =
        /\bexport\s+(?:const|let|var)\s+polyMod\b/.test(cleaned) ||
        /\bexport\s*\{[^}]*\bpolyMod\b[^}]*\}/.test(cleaned) ||
        /\bexport\s+default\b/.test(cleaned) ||
        /\bexport\s+(?:class|function|const|let|var)\b/.test(cleaned) ||
        /\bextends\s+PolyMod\b/.test(cleaned) ||
        /\bnew\s+PolyMod\b/.test(cleaned) ||
        /\bpolyModLoader\b/.test(cleaned) ||
        /\b(?:class|function)\s+[A-Za-z_$]/.test(cleaned) ||
        /^\s*(?:const|let|var|\(\s*(?:function|\())/m.test(cleaned);
    if (!hasExportOrCode) {
        return { ok: false, reason: "output does not contain recognizable JavaScript mod code" };
    }
    const openBraces = (cleaned.match(/\{/g) || []).length;
    const closeBraces = (cleaned.match(/\}/g) || []).length;
    if (openBraces - closeBraces > 3) {
        return { ok: false, reason: "output appears truncated (unclosed braces)" };
    }
    return { ok: true, code: cleaned };
}

function parseAdaptedModOutput(raw, originalCode = "") {
    if (typeof raw !== "string" || !raw.trim()) {
        return { ok: false, reason: "AI returned empty output" };
    }

    let lastReason = "response was not valid JSON or JavaScript code";

    // 1. Standard JSON response (including JSON wrapped in ```json ... ``` or unclosed ```json)
    const unfenced = stripCodeFences(raw);
    const jsonObj = extractJsonObject(unfenced) || extractJsonObject(raw) || extractPartialJsonFields(raw);
    if (jsonObj && typeof jsonObj.adaptedCode === "string" && jsonObj.adaptedCode.trim()) {
        const check = validateAdaptedJs(jsonObj.adaptedCode);
        if (check.ok) {
            return {
                ok: true,
                adaptedCode: check.code,
                changesSummary: sanitizeChangesSummary(jsonObj.changesSummary),
                warnings: sanitizeWarnings(jsonObj.warnings, originalCode),
            };
        }
        lastReason = check.reason;
    }

    // 2. Fenced JavaScript code block(s) with optional surrounding prose
    const fenceRe = /```(?:js|javascript|mjs|ts)?\s*\r?\n([\s\S]*?)```/gi;
    let bestBlock = "";
    let m;
    while ((m = fenceRe.exec(raw)) !== null) {
        const block = (m[1] || "").trim();
        if (block.length > bestBlock.length) bestBlock = block;
    }
    if (bestBlock) {
        const check = validateAdaptedJs(bestBlock);
        if (check.ok) {
            const prose = raw.replace(fenceRe, "").trim();
            return {
                ok: true,
                adaptedCode: check.code,
                changesSummary: sanitizeChangesSummary(prose),
                warnings: [],
            };
        }
        lastReason = check.reason;
    }

    // 3. Unclosed markdown code fence — auto-close & strip silently before validating
    const openFence = raw.match(/```(?:js|javascript|mjs|ts)?\s*\r?\n([\s\S]+)$/i);
    if (openFence) {
        const check = validateAdaptedJs(openFence[1]);
        if (check.ok) {
            const leadingProse = raw.slice(0, openFence.index).trim();
            return {
                ok: true,
                adaptedCode: check.code,
                changesSummary: sanitizeChangesSummary(leadingProse),
                warnings: [],
            };
        }
        lastReason = check.reason;
    }

    // 4. Raw JS with possible leading/trailing explanation text
    const lines = raw.split(/\r?\n/);
    const startIdx = lines.findIndex((line) =>
        /^\s*(?:import\b|export\b|class\b|function\b|const\b|let\b|var\b|\/\/|\/\*|\(\s*(?:function|\())/.test(line)
    );
    if (startIdx >= 0) {
        let endIdx = lines.length - 1;
        while (endIdx > startIdx && !/[;})'"`]\s*$/.test(lines[endIdx])) {
            endIdx--;
        }
        const candidate = lines.slice(startIdx, endIdx + 1).join("\n").trim();
        const check = validateAdaptedJs(candidate);
        if (check.ok) {
            const leadingProse = lines.slice(0, startIdx).join(" ").trim();
            return {
                ok: true,
                adaptedCode: check.code,
                changesSummary: sanitizeChangesSummary(leadingProse),
                warnings: [],
            };
        }
        lastReason = check.reason;
    }

    return { ok: false, reason: lastReason };
}

async function handleAdaptMod(request, env, allowedOrigin) {
    let body;
    try {
        body = await request.json();
    } catch {
        return jsonResponse({ error: "Invalid JSON body" }, 400, allowedOrigin);
    }

    const code = typeof body?.code === "string" ? body.code : "";
    const modName = typeof body?.modName === "string" ? body.modName.trim().slice(0, 80) : "Custom Mod";
    const diagnostics =
        typeof body?.diagnostics === "string"
            ? body.diagnostics.trim().slice(0, ADAPT_MAX_DIAG_CHARS)
            : "";

    if (!code.trim()) {
        return jsonResponse({ error: "Mod source code is required" }, 400, allowedOrigin);
    }
    if (new TextEncoder().encode(code).byteLength > ADAPT_MAX_CODE_BYTES) {
        return jsonResponse(
            { error: "Mod source code is too large for AI Adapt (max 48 KB)" },
            413,
            allowedOrigin
        );
    }

    const userPrompt = [
        `Mod Name: ${modName}`,
        diagnostics ? `Compatibility Diagnostics:\n${diagnostics}` : "Compatibility Diagnostics: General compatibility refactor requested.",
        `Original Mod Source:\n${code}`,
    ].join("\n\n");

    let rawOutput = "";
    let provider = null;

    if (env?.GEMINI_API_KEY) {
        provider = "gemini";
        const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
            env.GEMINI_API_KEY
        )}`;
        const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                systemInstruction: { parts: [{ text: ADAPT_SYSTEM_PROMPT }] },
                contents: [{ role: "user", parts: [{ text: userPrompt }] }],
                generationConfig: {
                    responseMimeType: "application/json",
                    temperature: 0.3,
                    maxOutputTokens: 6144,
                },
            }),
        });
        if (!res.ok) {
            let errDetail = "";
            try {
                const errJson = await res.json();
                errDetail = errJson?.error?.message ? `: ${errJson.error.message}` : "";
            } catch {}
            throw new Error(`Gemini API error (HTTP ${res.status})${errDetail}`);
        }
        const payload = await res.json();
        rawOutput = payload?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    } else if (env?.AI) {
        provider = "workers-ai";
        const response = await env.AI.run("@cf/meta/llama-3.1-8b-instruct-fast", {
            messages: [
                { role: "system", content: ADAPT_SYSTEM_PROMPT },
                { role: "user", content: userPrompt },
            ],
            temperature: 0.3,
            max_tokens: 3500,
        });
        rawOutput =
            typeof response === "string"
                ? response
                : response?.response ?? response?.choices?.[0]?.message?.content ?? "";
    } else {
        return jsonResponse(
            { error: "Worker not configured: set GEMINI_API_KEY secret or bind Workers AI (AI)." },
            500,
            allowedOrigin
        );
    }

    const parsed = parseAdaptedModOutput(rawOutput, code);
    if (!parsed.ok) {
        return jsonResponse(
            {
                error: `AI could not produce a valid adapted mod (${parsed.reason}). Try again or simplify the mod.`,
                reason: parsed.reason,
            },
            502,
            allowedOrigin,
            provider
        );
    }

    return jsonResponse(
        {
            adaptedCode: parsed.adaptedCode,
            changesSummary: parsed.changesSummary,
            warnings: parsed.warnings,
        },
        200,
        allowedOrigin,
        provider
    );
}

export default {
    async fetch(request, env) {
        const origin = request.headers.get("Origin");
        const allowedOrigin = getAllowedOrigin(origin);

        try {
            if (request.method === "OPTIONS") {
                if (origin && !allowedOrigin) {
                    return jsonResponse({ error: "Origin not allowed" }, 403, null);
                }
                return new Response(null, {
                    status: 204,
                    headers: corsHeaders(allowedOrigin, false),
                });
            }

            if (origin && !allowedOrigin) {
                return jsonResponse({ error: "Origin not allowed" }, 403, null);
            }

            const reqUrl = new URL(request.url);
            const routePath = reqUrl.pathname.replace(/\/+$/, "") || "/";
            if (request.method === "GET" && routePath === "/fetch-paste") {
                return await handleFetchPaste(reqUrl, allowedOrigin);
            }

            if (request.method === "POST" && routePath === "/adapt-mod") {
                return await handleAdaptMod(request, env, allowedOrigin);
            }

            if (request.method !== "POST") {
                return jsonResponse({ error: "Method not allowed" }, 405, allowedOrigin);
            }

            let body;
            try {
                body = await request.json();
            } catch {
                return jsonResponse({ error: "Invalid JSON body" }, 400, allowedOrigin);
            }

            const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
            if (!prompt) {
                return jsonResponse({ error: "Prompt is required" }, 400, allowedOrigin);
            }
            if (prompt.length > MAX_PROMPT_LENGTH) {
                return jsonResponse(
                    { error: `Prompt must be ${MAX_PROMPT_LENGTH} characters or fewer` },
                    400,
                    allowedOrigin
                );
            }

            const variation = clampInt(body?.variation, 1, 100, 1);
            const avoidList = sanitizeAvoidList(body?.avoid);
            const userPrompt = buildUserPrompt(prompt, variation, avoidList);

            let parsed = null;
            let provider = null;
            if (env?.GEMINI_API_KEY) {
                provider = "gemini";
                parsed = await generateWithGemini(env, userPrompt);
            } else if (env?.AI) {
                provider = "workers-ai";
                parsed = await generateWithWorkersAI(env, userPrompt);
            } else {
                return jsonResponse(
                    { error: "Worker not configured: set GEMINI_API_KEY secret or bind Workers AI (AI)." },
                    500,
                    allowedOrigin
                );
            }

            const design = validateDesign(parsed);
            if (!design) {
                return jsonResponse(
                    { error: "AI returned an invalid car design. Please try again." },
                    502,
                    allowedOrigin,
                    provider
                );
            }

            const distinctDesign = ensureDistinctDesign(design, avoidList);
            return jsonResponse(distinctDesign, 200, allowedOrigin, provider);
        } catch (err) {
            return jsonResponse(
                { error: err?.message || "Failed to generate car design" },
                500,
                allowedOrigin
            );
        }
    },
};
