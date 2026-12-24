const menuToggle = document.querySelector(".menu-toggle");
const primaryNav = document.querySelector(".primary-nav");
const boardDialog = document.querySelector("#build-board-dialog");
const boardDialogTrigger = document.querySelector('[aria-controls="build-board-dialog"]');
const boardDialogCloseButton = boardDialog?.querySelector("[data-close-board-dialog]");

menuToggle?.addEventListener("click", () => {
  const isExpanded = menuToggle.getAttribute("aria-expanded") === "true";
  menuToggle.setAttribute("aria-expanded", String(!isExpanded));
  primaryNav?.classList.toggle("is-open", !isExpanded);
});

primaryNav?.querySelectorAll("a").forEach((link) => {
  link.addEventListener("click", () => {
    menuToggle?.setAttribute("aria-expanded", "false");
    primaryNav.classList.remove("is-open");
  });
});

function closeBoardDialog() {
  if (boardDialog?.open) boardDialog.close();
}

boardDialogTrigger?.addEventListener("click", () => {
  if (!boardDialog || boardDialog.open) return;
  boardDialog.showModal();
  boardDialog.getBoundingClientRect();
  boardDialog.classList.add("is-open");
});

boardDialogCloseButton?.addEventListener("click", closeBoardDialog);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && boardDialog?.open) {
    event.preventDefault();
    boardDialog.close();
  }
});
boardDialog?.addEventListener("close", () => {
  boardDialog.classList.remove("is-open");
});
boardDialog?.addEventListener("click", (event) => {
  const bounds = boardDialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right
      || event.clientY < bounds.top || event.clientY > bounds.bottom) {
    closeBoardDialog();
  }
});

const revealElements = document.querySelectorAll(".reveal");
if ("IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
  const revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12 });
  revealElements.forEach((element) => revealObserver.observe(element));
} else {
  revealElements.forEach((element) => element.classList.add("is-visible"));
}

const fileInput = document.querySelector('.upload-field input[type="file"]');
const fileList = document.querySelector(".file-list");
const photoPreviews = document.querySelector(".photo-previews");
const maxPhotoCount = 5;
const maxPhotoBytes = 1.5 * 1024 * 1024;
const maxTotalPhotoBytes = 2.5 * 1024 * 1024;
let previewUrls = [];

function clearPhotoPreviews() {
  previewUrls.forEach((url) => URL.revokeObjectURL(url));
  previewUrls = [];
  photoPreviews?.replaceChildren();
}

fileInput?.addEventListener("change", () => {
  const files = Array.from(fileInput.files || []);
  const totalBytes = files.reduce((total, file) => total + file.size, 0);
  clearPhotoPreviews();

  if (files.length > maxPhotoCount || files.some((file) => file.size > maxPhotoBytes) || totalBytes > maxTotalPhotoBytes) {
    fileInput.value = "";
    if (fileList) fileList.textContent = "Choose up to 5 photos, 1.5 MB each and 2.5 MB total.";
    return;
  }

  if (fileList) fileList.textContent = files.length ? `${files.length} photo${files.length === 1 ? "" : "s"} selected` : "No files chosen (up to 5; 1.5 MB each, 2.5 MB total)";
  files.forEach((file) => {
    const url = URL.createObjectURL(file);
    previewUrls.push(url);
    const image = document.createElement("img");
    image.src = url;
    image.alt = `Preview: ${file.name}`;
    photoPreviews?.append(image);
  });
});

const quoteForm = document.querySelector("#quote-form");
quoteForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const status = quoteForm.querySelector(".form-status");
  const submitButton = quoteForm.querySelector('button[type="submit"]');
  if (!status || !submitButton) return;

  status.textContent = "Sending your repair request…";
  status.dataset.state = "loading";
  submitButton.disabled = true;

  try {
    const formData = new FormData(quoteForm);
    const photos = await Promise.all(Array.from(fileInput?.files || []).map((file) => new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({
        name: file.name,
        type: file.type,
        data: String(reader.result).split(",")[1],
      });
      reader.onerror = () => reject(new Error("A photo could not be read. Please choose it again."));
      reader.readAsDataURL(file);
    })));
    const response = await fetch("/api/repair-submission", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: formData.get("name"),
        phone: formData.get("phone"),
        email: formData.get("email"),
        brand: formData.get("brand"),
        model: formData.get("model"),
        damage: formData.get("damage"),
        pickup: formData.get("pickup"),
        companyWebsite: formData.get("companyWebsite"),
        photos,
      }),
    });
    const result = await response.json();
    if (!response.ok || result.ok !== true) throw new Error(result.error || "We couldn't send that request. Please try again.");
    status.textContent = "Thanks — your repair request was sent. We’ll be in touch.";
    status.dataset.state = "success";
    quoteForm.reset();
    clearPhotoPreviews();
    if (fileList) fileList.textContent = "No files chosen (up to 5; 1.5 MB each, 2.5 MB total)";
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : "Something went wrong. Please try again.";
    status.dataset.state = "error";
  } finally {
    submitButton.disabled = false;
  }
});

const heroImage = document.querySelector(".hero-image");
if (heroImage && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
  let scheduled = false;
  window.addEventListener("scroll", () => {
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(() => {
      heroImage.style.setProperty("--hero-shift", `${Math.min(window.scrollY * 0.12, 72)}px`);
      scheduled = false;
    });
  }, { passive: true });
}
