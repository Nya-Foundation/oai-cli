import { expect, test } from "bun:test";
import { accountId, errorText, finalOutput } from "../src/codex.ts";
import { checkRequest, collectImages, imageSize, type ImageRequest } from "../src/image.ts";
import { outputPaths } from "../src/session.ts";
import { body, collect, render } from "../src/web.ts";

const sse = (...events: unknown[]) => events.map(event => `data: ${JSON.stringify(event)}\n\n`).join("");
const done = (index: number, item: unknown) => ({ type: "response.output_item.done", output_index: index, item });
const message = (text: string, urls: string[] = []) => ({
  type: "message",
  content: [{ type: "output_text", text, annotations: urls.map(url => ({ type: "url_citation", url })) }],
});
const PNG_B64 = "A".repeat(200);

test("item-done events survive an empty terminal snapshot and are ordered by index", () => {
  const { output } = finalOutput(sse(
    done(1, message("second")),
    done(0, { type: "web_search_call" }),
    { type: "response.completed", response: { output: [] } },
  ) + "data: [DONE]\n");
  expect(output.map(item => (item as { type: string }).type)).toEqual(["web_search_call", "message"]);
});

test("a terminal snapshot fills items that never had a done event", () => {
  const { output } = finalOutput(sse({ type: "response.completed", response: { output: [message("only")] } }));
  expect(output).toHaveLength(1);
});

test("web lists cited URLs before consulted ones, without duplicates", () => {
  const found = collect(sse(
    done(0, { type: "web_search_call", action: { sources: [{ url: "https://a.example" }, "https://b.example", "ftp://x"] } }),
    done(1, message("Answer ([a](https://a.example?utm_source=openai)).", ["https://c.example", "https://a.example?utm_source=openai"])),
  ));
  expect(found).toEqual({
    answer: "Answer ([a](https://a.example)).",
    sources: ["https://c.example", "https://a.example", "https://b.example"],
    searched: true,
  });
  expect(render(found)).toBe("Answer ([a](https://a.example)).\n\nSources:\n  https://c.example\n  https://a.example\n  https://b.example");
});

test("web without a search call or answer reports that nothing was searched", () => {
  expect(collect(sse({ type: "response.completed", response: { output: [] } })))
    .toEqual({ answer: "", sources: [], searched: false });
});

test("a failed response carries the provider's reason", () => {
  const failed = { type: "response.failed", response: { error: { code: "server_error", message: "Overloaded." } } };
  expect(collect(sse(failed))).toEqual({ answer: "", sources: [], searched: false, error: "Overloaded." });
});

test("web sends domain filters and effort only when asked", () => {
  const options = { model: "m", domains: [], timeoutSeconds: 1 };
  expect(body("q", options)).toMatchObject({ model: "m", tools: [{ type: "web_search" }] });
  expect(body("q", options)).not.toHaveProperty("reasoning");
  expect(body("q", { ...options, domains: ["bun.sh"], effort: "low" })).toMatchObject({
    tools: [{ type: "web_search", filters: { allowed_domains: ["bun.sh"] } }],
    reasoning: { effort: "low" },
  });
});

test("error bodies are reduced to the provider's sentence", () => {
  expect(errorText('{"detail":"GIF output is not enabled for this request."}'))
    .toBe("GIF output is not enabled for this request.");
  expect(errorText('{ "error": { "message": "Invalid domain \'x\'", "type": "invalid_request_error" } }'))
    .toBe("Invalid domain 'x'");
  expect(errorText(JSON.stringify({ error: { type: "usage_limit_reached", message: "Limit reached", resets_at: 0 } })))
    .toBe(`Limit reached. Resets ${new Date(0).toLocaleString()}.`);
  expect(errorText("<html>\n  Bad  gateway</html>")).toBe("<html> Bad gateway</html>");
});

test("image data is read from Images JSON and from a Responses stream", () => {
  expect(collectImages(JSON.stringify({ data: [{ b64_json: PNG_B64 }] }))).toEqual([PNG_B64]);
  const image = { type: "image_generation_call", result: `data:image/png;base64,${PNG_B64}` };
  expect(collectImages(sse(done(0, image), done(1, message("Done.")), done(2, image)))).toEqual([PNG_B64, PNG_B64]);
  expect(collectImages(JSON.stringify({ data: [{ b64_json: "short" }] }))).toEqual([]);
});

test("session outputs are numbered only when there are several, and skip existing files", () => {
  const none = () => false;
  expect(outputPaths("a.png", 1, none)).toEqual(["a.png"]);
  expect(outputPaths("a.png", 2, none)).toEqual(["a-1.png", "a-2.png"]);
  expect(outputPaths("a.png", 2, path => path === "a-1.png")).toEqual(["a-2.png", "a-3.png"]);
  expect(outputPaths("a.png", 1, path => path === "a.png")).toEqual(["a-2.png"]);
});

test("the account id comes from the token's auth claim", () => {
  const payload = Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "acct" } }))
    .toString("base64url");
  expect(accountId(`h.${payload}.s`)).toBe("acct");
  expect(accountId("opaque")).toBeUndefined();
});

test("GIF settings are checked before a request is sent", () => {
  const request: ImageRequest = { prompt: "p", out: "/nonexistent/a.gif", from: [], transparent: false, timeoutSeconds: 1 };
  expect(() => checkRequest({ ...request, frames: 16, frameMs: 20 })).not.toThrow();
  expect(() => checkRequest({ ...request, out: "/nonexistent/a.png", frames: 4 })).toThrow("give --out a .gif extension");
  expect(() => checkRequest({ ...request, frames: 17 })).toThrow("--frames needs a whole number from 2 to 16");
  expect(() => checkRequest({ ...request, frameMs: 1.5 })).toThrow("--frame-ms needs a whole number from 20 to 2000");
  expect(() => checkRequest({ ...request, out: "/nonexistent/a.jpg" })).toThrow("a .png or .gif extension");
});

test("saved images must match the output's format", () => {
  const gif = Buffer.alloc(24);
  gif.write("GIF89a");
  gif.writeUInt16LE(440, 6);
  gif.writeUInt16LE(220, 8);
  expect(imageSize("a.gif", gif)).toEqual([440, 220]);
  expect(() => imageSize("a.png", gif)).toThrow("invalid PNG data");
});
