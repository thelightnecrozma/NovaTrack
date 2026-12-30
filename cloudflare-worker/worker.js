/**
 * NovaTrack AI Car Design Cloudflare Worker (standalone — NOT loaded by the game)
 *
 * Setup in Cloudflare Workers:
 *   Option A (Recommended — Cloudflare Workers AI, no external API key needed):
 *     Add an AI binding named `AI` in your Worker settings / wrangler.toml:
 *       [ai]
 *       binding = "AI"
 *
 *   Option B (Optional — Gemini API secret):
 *     Set a Worker secret named `GEMINI_API_KEY` (`wrangler secret put GEMINI_API_KEY`).
 *
 * Response JSON schema:
 * {
 *   "name": "Sunset Apex",
 *   "description": "Warm amber body with magenta accents, dark charcoal frame, and gold rims.",
 *   "colors": {
 *     "primary": "#FF6B35",
 *     "secondary": "#D946EF",
 *     "frame": "#1E1B24",
 *     "rims": "#F5C542"
 *   },
 *   "pattern": 14,
 *   "rimStyle": 5,
 *   "exhaust": 3
 * }
 */

const MAX_PROMPT_LENGTH = 120;
const ALLOWED_ORIGIN_EXACT = "https://thelightnecrozma.github.io";

const PATTERN_LIST = [
    "0: Stripe",
    "1: Stripe 2",
    "2: Stripe 3",
    "3: Double Stripe",
    "4: Edge",
    "5: Half",
    "6: Arrow",
    "7: Circle",
    "8: Horseshoe",
    "9: Needle",
    "10: Triangle",
    "11: Diamonds",
    "12: Zigzag",
    "13: Circles",
    "14: Gradient",
    "15: Outline",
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

function corsHeaders(allowedOrigin, includeContentType = true) {
    const headers = {
        "Access-Control-Allow-Origin": allowedOrigin || ALLOWED_ORIGIN_EXACT,
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "86400",
        "Vary": "Origin",
    };
    if (includeContentType) {
        headers["Content-Type"] = "application/json; charset=utf-8";
    }
    return headers;
}

function jsonResponse(body, status, allowedOrigin) {
    return new Response(JSON.stringify(body), {
        status,
        headers: corsHeaders(allowedOrigin, true),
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
            : "Custom AI-generated racing livery.";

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
    "You are a racing car livery & parts designer for a low-poly arcade racing game.",
    "Given a short vibe or theme prompt, return ONLY a single valid JSON object with NO markdown or extra text.",
    "Exact JSON schema:",
    '{"name":"Short 2-3 word livery name","description":"One short sentence describing the livery","colors":{"primary":"#RRGGBB","secondary":"#RRGGBB","frame":"#RRGGBB","rims":"#RRGGBB"},"pattern":0,"rimStyle":0,"exhaust":0}',
    "Rules:",
    "- colors.primary: main car body color (#RRGGBB uppercase)",
    "- colors.secondary: pattern / stripe accent color with strong contrast (#RRGGBB uppercase)",
    "- colors.frame: chassis / roll-cage / metal frame color (#RRGGBB uppercase)",
    "- colors.rims: wheel rim paint color (#RRGGBB uppercase)",
    `- pattern: integer 0-15 (${PATTERN_LIST.join(", ")})`,
    "- rimStyle: integer 0-11 (wheel rim model index)",
    "- exhaust: integer 0-7 (exhaust model index)",
    "- Be creative and make the palette, pattern, rimStyle, and exhaust fit the prompt vibe.",
].join("\n");

function buildUserPrompt(prompt, variation, avoidList) {
    const lines = [`Car vibe: ${prompt}`];
    if (variation > 1) {
        lines.push(`Variation #${variation}: create a fresh, distinctly different interpretation.`);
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
            `Do NOT repeat or closely copy these previous designs — use a new name, fresh hex colors, and different pattern/rimStyle/exhaust: ${summary}`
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
        temperature: 0.92,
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
                temperature: 0.92,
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
            if (env?.AI) {
                parsed = await generateWithWorkersAI(env, userPrompt);
            } else if (env?.GEMINI_API_KEY) {
                parsed = await generateWithGemini(env, userPrompt);
            } else {
                return jsonResponse(
                    { error: "Worker not configured: bind Workers AI (AI) or set GEMINI_API_KEY secret." },
                    500,
                    allowedOrigin
                );
            }

            const design = validateDesign(parsed);
            if (!design) {
                return jsonResponse(
                    { error: "AI returned an invalid car design. Please try again." },
                    502,
                    allowedOrigin
                );
            }

            const distinctDesign = ensureDistinctDesign(design, avoidList);
            return jsonResponse(distinctDesign, 200, allowedOrigin);
        } catch (err) {
            return jsonResponse(
                { error: err?.message || "Failed to generate car design" },
                500,
                allowedOrigin
            );
        }
    },
};
