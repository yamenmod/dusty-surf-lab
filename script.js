const menuToggle = document.querySelector(".menu-toggle");
const primaryNav = document.querySelector(".primary-nav");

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
fileInput?.addEventListener("change", () => {
  const names = Array.from(fileInput.files || []).map((file) => file.name);
  if (fileList) fileList.textContent = names.length ? names.join(", ") : "No files chosen";
});

const quoteForm = document.querySelector("#quote-form");
quoteForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  const status = quoteForm.querySelector(".form-status");
  if (status) {
    status.textContent = "Thanks. This demo form is ready to connect to your inbox.";
    status.setAttribute("role", "status");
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
