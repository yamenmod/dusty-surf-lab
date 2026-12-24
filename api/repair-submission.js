const { isIP } = require("node:net");

const MAX_FILE_BYTES = 1.5 * 1024 * 1024;
const MAX_TOTAL_FILE_BYTES = 2.5 * 1024 * 1024;
const MAX_REQUEST_BYTES = 4.2 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

function configurationFailure(res, reason, message) {
  console.error("repair_submission_configuration_error", reason);
  return sendJson(res, 503, { ok: false, error: message });
}

function isText(value, maxLength, allowNewlines) {
  if (typeof value !== "string") return false;
  const text = value.trim();
  if (!text || text.length > maxLength) return false;
  return allowNewlines
    ? !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)
    : !/[\u0000-\u001f\u007f]/.test(text);
}

function hasValidImageSignature(buffer, type) {
  if (type === "image/jpeg") return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (type === "image/png") return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  return type === "image/webp"
    && buffer.length >= 12
    && buffer.toString("ascii", 0, 4) === "RIFF"
    && buffer.toString("ascii", 8, 12) === "WEBP";
}

function validatePhotos(photos) {
  if (!Array.isArray(photos) || photos.length > 5) throw new Error("Choose no more than 5 photos.");
  let totalBytes = 0;
  return photos.map((photo) => {
    if (!photo || typeof photo !== "object" || typeof photo.data !== "string" || !ALLOWED_TYPES.has(photo.type)) {
      throw new Error("Use JPEG, PNG or WebP photos.");
    }

    const bytes = Buffer.from(photo.data, "base64");
    if (!bytes.length || bytes.toString("base64") !== photo.data || bytes.length > MAX_FILE_BYTES) {
      throw new Error("Each photo must be 1.5 MB or smaller.");
    }
    totalBytes += bytes.length;
    if (totalBytes > MAX_TOTAL_FILE_BYTES) throw new Error("Photos must total 2.5 MB or less.");
    if (!hasValidImageSignature(bytes, photo.type)) throw new Error("A selected photo does not match its file type.");

    const name = typeof photo.name === "string" ? photo.name : "damage-photo";
    return {
      name: name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100) || "damage-photo",
      type: photo.type,
      data: bytes.toString("base64"),
    };
  });
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }

  const origin = req.headers.origin;
  const host = req.headers.host;
  if (origin) {
    try {
      if (!host || new URL(origin).host !== host) {
        return sendJson(res, 403, { ok: false, error: "Request origin was not accepted." });
      }
    } catch {
      return sendJson(res, 403, { ok: false, error: "Request origin was not accepted." });
    }
  }
  if (!String(req.headers["content-type"] || "").toLowerCase().includes("application/json")) {
    return sendJson(res, 415, { ok: false, error: "Expected a JSON form submission." });
  }

  const gasUrl = process.env.DING_GAS_URL;
  const sharedSecret = process.env.DING_GAS_SECRET;
  if (!gasUrl) return configurationFailure(res, "missing_ding_gas_url", "Repair submissions are not configured yet.");
  if (!sharedSecret) return configurationFailure(res, "missing_ding_gas_secret", "Repair submissions are not configured yet.");
  if (!/^[a-f0-9]{64}$/i.test(sharedSecret)) {
    return configurationFailure(res, "invalid_ding_gas_secret_format", "Repair submissions are not configured yet.");
  }

  let endpoint;
  try {
    endpoint = new URL(gasUrl);
  } catch {
    return configurationFailure(res, "invalid_ding_gas_url_syntax", "Repair submissions are not configured correctly.");
  }
  if (endpoint.protocol !== "https:") {
    return configurationFailure(res, "invalid_ding_gas_url_protocol", "Repair submissions are not configured correctly.");
  }
  if (endpoint.hostname !== "script.google.com") {
    return configurationFailure(res, "invalid_ding_gas_url_host", "Repair submissions are not configured correctly.");
  }
  if (!/^\/macros\/s\/[^/]+\/exec$/.test(endpoint.pathname)) {
    return configurationFailure(res, "invalid_ding_gas_url_path", "Repair submissions are not configured correctly.");
  }
  if (endpoint.search) {
    return configurationFailure(res, "unexpected_ding_gas_url_query", "Repair submissions are not configured correctly.");
  }
  if (endpoint.hash) {
    return configurationFailure(res, "unexpected_ding_gas_url_fragment", "Repair submissions are not configured correctly.");
  }

  let body = req.body;
  if (typeof body === "string" || Buffer.isBuffer(body)) {
    if (Buffer.byteLength(body) > MAX_REQUEST_BYTES) return sendJson(res, 413, { ok: false, error: "Submission is too large." });
    try {
      body = JSON.parse(body.toString());
    } catch {
      return sendJson(res, 400, { ok: false, error: "Submission must be valid JSON." });
    }
  } else if (body && Buffer.byteLength(JSON.stringify(body)) > MAX_REQUEST_BYTES) {
    return sendJson(res, 413, { ok: false, error: "Submission is too large." });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return sendJson(res, 400, { ok: false, error: "Submission is incomplete." });
  }
  if (body.companyWebsite !== undefined
      && (typeof body.companyWebsite !== "string" || body.companyWebsite.trim())) {
    return sendJson(res, 400, { ok: false, error: "Submission was not accepted." });
  }

  const { name, phone, email, brand, model, damage, pickup } = body;
  if (!isText(name, 120) || !isText(phone, 40) || !/^[0-9+().\s-]{6,40}$/.test(phone.trim())
      || (phone.match(/\d/g) || []).length < 6
      || !isText(email, 254) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
      || !isText(brand, 100) || !isText(model, 100) || !isText(damage, 2500, true)
      || damage.trim().length < 10 || !["yes", "no"].includes(pickup)) {
    return sendJson(res, 400, { ok: false, error: "Check the required fields and try again." });
  }

  let photos;
  try {
    photos = validatePhotos(body.photos);
  } catch (error) {
    return sendJson(res, 400, { ok: false, error: error.message });
  }

  const forwardedIp = req.headers["x-real-ip"] || String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  const ip = typeof forwardedIp === "string" && isIP(forwardedIp) ? forwardedIp : "";
  if (!ip) return sendJson(res, 400, { ok: false, error: "Unable to verify request source." });
  const payload = {
    secret: sharedSecret,
    name: name.trim(),
    phone: phone.trim(),
    email: email.trim(),
    brand: brand.trim(),
    model: model.trim(),
    damage: damage.trim().replace(/\r\n?/g, "\n"),
    pickup,
    ip,
    photos,
  };

  try {
    const response = await fetch(endpoint.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      redirect: "follow",
      signal: AbortSignal.timeout(20000),
    });
    const result = await response.json();
    if (response.ok && result.ok === true) return sendJson(res, 200, { ok: true });
    if (result.error === "Rate limit exceeded.") {
      return sendJson(res, 429, { ok: false, error: "Too many requests. Please wait a while and try again." });
    }
    if (!response.ok || result.ok !== false) {
      return sendJson(res, 502, { ok: false, error: "Email delivery could not be confirmed. Please try again later." });
    }
    return sendJson(res, 502, { ok: false, error: result.error || "Email delivery could not be confirmed. Please try again later." });
  } catch {
    return sendJson(res, 502, { ok: false, error: "Email delivery could not be confirmed. Please try again later." });
  }
};
