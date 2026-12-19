const GEMINI_ORIGIN = "https://generativelanguage.googleapis.com";

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method !== "POST" || url.pathname !== "/v1beta/interactions") {
      return new Response("Not found", { status: 404 });
    }

    const apiKey = request.headers.get("x-goog-api-key");
    if (!apiKey) return new Response("Unauthorized", { status: 401 });

    const body = await request.arrayBuffer();
    return fetch(new Request(`${GEMINI_ORIGIN}/v1beta/interactions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": apiKey
      },
      body
    }));
  }
};
