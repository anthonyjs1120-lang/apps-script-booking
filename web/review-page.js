import { mountReview } from "./review.js";

const query = new URLSearchParams(location.search);
mountReview(document.querySelector("#review"), {
  endpoint: document.querySelector('meta[name="booking-endpoint"]').content,
  id: query.get("id") || "",
  k: query.get("k") || "",
});
