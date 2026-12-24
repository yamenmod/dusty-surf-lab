const RECIPIENT_EMAIL = "dustysurfboards@gmail.com";
const MAX_FILE_BYTES = 1.5 * 1024 * 1024;
const MAX_TOTAL_FILE_BYTES = 2.5 * 1024 * 1024;
const MAX_REQUEST_BYTES = 4.2 * 1024 * 1024;
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const RATE_LIMIT_COUNT = 3;
const RATE_LIMIT_SECONDS = 1800;

function doPost(event) {
  if (!event || !event.postData || typeof event.postData.contents !== "string"
      || event.postData.contents.length > MAX_REQUEST_BYTES) {
    return jsonResponse({ ok: false, error: "Submission is missing or too large." });
  }

  var request;
  try {
    request = JSON.parse(event.postData.contents);
  } catch (error) {
    return jsonResponse({ ok: false, error: "Submission must be valid JSON." });
  }
  if (!request || typeof request !== "object" || Array.isArray(request)) {
    return jsonResponse({ ok: false, error: "Submission is incomplete." });
  }

  var expectedSecret = PropertiesService.getScriptProperties().getProperty("DING_SHARED_SECRET");
  if (!expectedSecret || !/^[a-f0-9]{64}$/i.test(expectedSecret)
      || !constantTimeEquals(String(request.secret || ""), expectedSecret)) {
    return jsonResponse({ ok: false, error: "Unauthorized submission." });
  }
  if (typeof request.name !== "string" || typeof request.phone !== "string"
      || typeof request.email !== "string" || typeof request.brand !== "string"
      || typeof request.model !== "string" || typeof request.damage !== "string"
      || !["yes", "no"].includes(request.pickup)
      || (typeof request.companyWebsite === "string" && request.companyWebsite.trim())) {
    return jsonResponse({ ok: false, error: "Submission is incomplete." });
  }

  var name = request.name.trim();
  var phone = request.phone.trim();
  var email = request.email.trim();
  var brand = request.brand.trim();
  var model = request.model.trim();
  var damage = request.damage.trim().replace(/\r\n?/g, "\n");
  if (!validText(name, 120, false) || !validText(phone, 40, false)
      || !/^[0-9+().\s-]{6,40}$/.test(phone) || (phone.match(/\d/g) || []).length < 6
      || !validText(email, 254, false) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      || !validText(brand, 100, false) || !validText(model, 100, false)
      || !validText(damage, 2500, true) || damage.length < 10) {
    return jsonResponse({ ok: false, error: "Check the required fields and try again." });
  }

  var photos;
  try {
    photos = validatePhotos(request.photos);
  } catch (error) {
    return jsonResponse({ ok: false, error: "One or more photos are invalid or too large." });
  }

  if (!allowSubmission(request.ip)) {
    return jsonResponse({ ok: false, error: "Rate limit exceeded." });
  }

  var safeName = escapeHtml(name);
  var safeEmail = escapeHtml(email);
  var safePhone = escapeHtml(phone);
  var safeBrand = escapeHtml(brand);
  var safeModel = escapeHtml(model);
  var safeDamage = escapeHtml(damage).replace(/\n/g, "<br>");
  var photoNames = photos.length
    ? "<ul>" + photos.map(function(photo) { return "<li>" + escapeHtml(photo.name) + "</li>"; }).join("") + "</ul>"
    : "<p>No photos attached.</p>";
  var pickupText = request.pickup === "yes" ? "Yes — please contact me about pickup." : "No pickup needed.";
  var subject = "Repair request: " + brand + " " + model;
  var plainBody = [
    "New surfboard repair request",
    "",
    "Name: " + name,
    "Phone: " + phone,
    "Email: " + email,
    "Board: " + brand + " " + model,
    "Pickup requested: " + (request.pickup === "yes" ? "Yes" : "No"),
    "",
    "Damage description:",
    damage,
    "",
    "Attached photos: " + (photos.length ? photos.map(function(photo) { return photo.name; }).join(", ") : "None"),
  ].join("\n");
  var htmlBody = [
    '<div style="max-width:640px;margin:auto;font-family:Arial,sans-serif;color:#222;line-height:1.55">',
    '<h2 style="margin:0 0 18px;padding:0 0 12px;border-bottom:3px solid #314cf5">New surfboard repair request</h2>',
    '<table style="width:100%;border-collapse:collapse">',
    emailRow("Customer", safeName),
    emailRow("Phone", safePhone),
    emailRow("Email", '<a href="mailto:' + safeEmail + '">' + safeEmail + "</a>"),
    emailRow("Surfboard", safeBrand + " " + safeModel),
    emailRow("Pickup", escapeHtml(pickupText)),
    '</table><h3 style="margin:24px 0 8px">Damage description</h3>',
    '<p style="padding:14px;background:#f4f4f2">' + safeDamage + "</p>",
    '<h3 style="margin:24px 0 8px">Attached damage photos (' + photos.length + ")</h3>",
    photoNames,
    '<p style="margin-top:28px;color:#666;font-size:12px">Sent from the Dusty Surf Lab repair form.</p></div>',
  ].join("");

  var attachments = photos.map(function(photo) {
    return Utilities.newBlob(photo.bytes, photo.type, photo.name);
  });
  try {
    GmailApp.sendEmail(RECIPIENT_EMAIL, subject, plainBody, {
      htmlBody: htmlBody,
      replyTo: email,
      name: "Dusty Surf Lab",
      attachments: attachments,
    });
  } catch (error) {
    return jsonResponse({ ok: false, error: "Email delivery failed. Please try again later." });
  }
  return jsonResponse({ ok: true });
}

function validText(value, maxLength, allowNewlines) {
  if (typeof value !== "string" || !value || value.length > maxLength) return false;
  return allowNewlines
    ? !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)
    : !/[\u0000-\u001f\u007f]/.test(value);
}

function validatePhotos(photos) {
  if (!Array.isArray(photos) || photos.length > 5) throw new Error("Invalid photo count.");
  var totalBytes = 0;
  return photos.map(function(photo) {
    if (!photo || typeof photo !== "object" || typeof photo.data !== "string"
        || ALLOWED_TYPES.indexOf(photo.type) === -1
        || photo.data.length > Math.ceil(MAX_FILE_BYTES * 4 / 3) + 4
        || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(photo.data)) {
      throw new Error("Invalid photo.");
    }
    var bytes = Utilities.base64Decode(photo.data);
    if (!bytes.length || bytes.length > MAX_FILE_BYTES) throw new Error("Photo is too large.");
    totalBytes += bytes.length;
    if (totalBytes > MAX_TOTAL_FILE_BYTES || !hasImageSignature(bytes, photo.type)) {
      throw new Error("Invalid photo content.");
    }
    var name = typeof photo.name === "string" ? photo.name : "damage-photo";
    name = name.replace(/[^a-zA-Z0-9._-]/g, "_").substring(0, 100) || "damage-photo";
    return { name: name, type: photo.type, bytes: bytes };
  });
}

function hasImageSignature(bytes, type) {
  if (type === "image/jpeg") return bytes.length >= 3 && (bytes[0] & 255) === 255 && (bytes[1] & 255) === 216 && (bytes[2] & 255) === 255;
  if (type === "image/png") {
    return bytes.length >= 8
      && [137, 80, 78, 71, 13, 10, 26, 10].every(function(value, index) {
        return (bytes[index] & 255) === value;
      });
  }
  return type === "image/webp" && bytes.length >= 12
    && bytes.slice(0, 4).map(function(value) { return String.fromCharCode(value & 255); }).join("") === "RIFF"
    && bytes.slice(8, 12).map(function(value) { return String.fromCharCode(value & 255); }).join("") === "WEBP";
}

function allowSubmission(ip) {
  if (typeof ip !== "string" || !ip || ip.length > 64) return false;
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, ip, Utilities.Charset.UTF_8)
    .map(function(value) { return ("0" + ((value + 256) % 256).toString(16)).slice(-2); }).join("");
  var cache = CacheService.getScriptCache();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return false;
  try {
    var key = "ding-rate-" + digest;
    var count = Number(cache.get(key) || 0);
    if (count >= RATE_LIMIT_COUNT) return false;
    cache.put(key, String(count + 1), RATE_LIMIT_SECONDS);
    return true;
  } finally {
    lock.releaseLock();
  }
}

function constantTimeEquals(left, right) {
  if (left.length !== right.length) return false;
  var difference = 0;
  for (var index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

function emailRow(label, value) {
  return '<tr><th style="padding:9px 12px;text-align:left;border-bottom:1px solid #ddd">' + label
    + '</th><td style="padding:9px 12px;border-bottom:1px solid #ddd">' + value + "</td></tr>";
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, function(character) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character];
  });
}

function jsonResponse(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
