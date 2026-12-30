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
 *   }
 * }
 */

const MAX_PROMPT_LENGTH = 120;
const ALLOWED_ORIGIN_EXACT = "https://thelightnecrozma.github.io";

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

    return {
        name,
        description,
        colors: { primary, secondary, frame, rims },
    };
}

const SYSTEM_PROMPT = [
    "You are a racing car livery color designer for a low-poly arcade racing game.",
    "Given a short vibe or theme prompt, return ONLY a single valid JSON object with NO markdown or extra text.",
    "Exact JSON schema:",
    '{"name":"Short 2-3 word livery name","description":"One short sentence describing the palette","colors":{"primary":"#RRGGBB","secondary":"#RRGGBB","frame":"#RRGGBB","rims":"#RRGGBB"}}',
    "Rules:",
    "- primary: main car body color",
    "- secondary: racing stripe / pattern accent color (strong contrast with primary)",
    "- frame: chassis / roll-cage / metal frame color",
    "- rims: wheel rim color",
    "- Every color MUST be a valid 6-digit uppercase hex string starting with #.",
].join("\n");

async function generateWithWorkersAI(env, prompt) {
    const response = await env.AI.run("@cf/meta/llama-3.1-8b-instruct-fast", {
        messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: `Car vibe: ${prompt}` },
        ],
        temperature: 0.7,
        max_tokens: 200,
    });
    const raw =
        typeof response === "string"
            ? response
            : response?.response ?? response?.choices?.[0]?.message?.content ?? "";
    return extractJsonObject(raw);
}

async function generateWithGemini(env, prompt) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
        env.GEMINI_API_KEY
    )}`;
    const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
            contents: [{ role: "user", parts: [{ text: `Car vibe: ${prompt}` }] }],
            generationConfig: {
                responseMimeType: "application/json",
                temperature: 0.7,
                maxOutputTokens: 200,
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

            let parsed = null;
            if (env?.AI) {
                parsed = await generateWithWorkersAI(env, prompt);
            } else if (env?.GEMINI_API_KEY) {
                parsed = await generateWithGemini(env, prompt);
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
                    { error: "AI returned an invalid color palette. Please try again." },
                    502,
                    allowedOrigin
                );
            }

            return jsonResponse(design, 200, allowedOrigin);
        } catch (err) {
            return jsonResponse(
                { error: err?.message || "Failed to generate car design" },
                500,
                allowedOrigin
            );
        }
    },
};
