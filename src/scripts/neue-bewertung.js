// Custom submit handler for the "Neue Bewertung" (review) form.
// Submits via fetch to the automations webhook and toggles success/error states.
//
// Double-submit guard (same pattern as anfrage.js): the Worker sends the
// notification mail and commits to GitHub before it answers, so a submit takes
// a few seconds. Without feedback, and with the non-2xx branch doing nothing,
// the page looked dead and one reviewer submitted 12 times (2026-12-07).
import { trackEvent } from "./analytics.js";

const form = document.querySelector("form[data-name='form']");
const successEl = document.querySelector("[data-name='success']");
const errorEl = document.querySelector("[data-name='error']");
const submitButton = form.querySelector("[type='submit']");
const requestUrl = form.action;

let isSubmitting = false;

function setSubmitPending(pending) {
  isSubmitting = pending;
  submitButton.classList.toggle("is-submitting", pending);
  submitButton.setAttribute("aria-busy", pending ? "true" : "false");
  if (pending) {
    submitButton.dataset.labelBeforeSubmit = submitButton.value;
    submitButton.value = submitButton.dataset.wait || "Wird gesendet...";
  } else if (submitButton.dataset.labelBeforeSubmit) {
    submitButton.value = submitButton.dataset.labelBeforeSubmit;
  }
}

function showError() {
  setSubmitPending(false);
  successEl.style.display = "none";
  errorEl.style.display = "block";
}

form.addEventListener("submit", function (event) {
  event.preventDefault();
  if (isSubmitting) return;
  setSubmitPending(true);
  errorEl.style.display = "none";

  fetch(requestUrl, {
    method: "POST",
    body: new FormData(form),
    redirect: "follow",
  })
    .then(function (response) {
      if (!response.ok) {
        // Non-2xx previously did nothing at all, leaving the page unchanged —
        // which is exactly what invited the repeated clicks.
        console.error("Review submit failed:", response.status, response.statusText);
        showError();
        return;
      }
      // Success stays latched: the form is hidden, nothing left to resubmit.
      form.style.display = "none";
      errorEl.style.display = "none";
      successEl.style.display = "block";
      // Hiding the form collapses the page, which leaves the success box above
      // the viewport (under the fixed nav) — bring it into view.
      successEl.scrollIntoView({ behavior: "smooth", block: "center" });

      // Engagement signal only — do NOT map this to a Meta/GA ad conversion.
      trackEvent("review_submit");
    })
    .catch(function (error) {
      console.error("Review submit failed:", error);
      showError();
    });
});
