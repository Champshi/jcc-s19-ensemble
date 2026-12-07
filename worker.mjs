import { solve } from "./solver.mjs";

self.addEventListener("message", ({ data }) => {
  try {
    self.postMessage({ request: data.request, result: solve(data.options) });
  } catch (error) {
    self.postMessage({ request: data.request, error: error.message });
  }
});
