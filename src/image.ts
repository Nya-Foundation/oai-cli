import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import { DEFAULT_MODEL, finalOutput, post } from "./codex.ts";

/** The endpoint picks size and quality itself: it ignores `size`, `quality` and other models. */
const MODEL = "gpt-image-2";
const OUTPUTS: Record<string, { name: string; signature: Buffer; size: (bytes: Buffer) => [number, number] }> = {
  ".png": { name: "PNG", signature: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    size: bytes => [bytes.readUInt32BE(16), bytes.readUInt32BE(20)] },
  ".gif": { name: "GIF", signature: Buffer.from("GIF8"), size: bytes => [bytes.readUInt16LE(6), bytes.readUInt16LE(8)] },
};
const MIME: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
};

export const MAX_REFERENCES = 5;
export const FRAMES = { min: 2, max: 16 };
export const FRAME_MS = { min: 20, max: 2000 };

export const IMAGE_HELP = `oai image <prompt> [--out PATH] [--from PATH ...] [--frames N] [--frame-ms MS] [--session NAME] [--model M] [--transparent] [--timeout S]

Writes one PNG or GIF and reports its real dimensions. --out must be a new .png or
.gif path (default oai-<timestamp>.png); missing parents are created, nothing is
overwritten. The prompt is sent unchanged. Pipe it on stdin when it spans several lines.
--transparent asks for a transparent background.

Animated GIF
A .gif --out makes a looping animated GIF; describe the motion in the prompt.
--frames N (${FRAMES.min}-${FRAMES.max}, default 9) and --frame-ms MS (${FRAME_MS.min}-${FRAME_MS.max}, default 200) set its
length and speed, and alone make the default --out a .gif. References work as
for a PNG, but must be still images. Not available with --session.

References
Repeat --from for up to ${MAX_REFERENCES} reference images (${Object.keys(MIME).map(ext => ext.slice(1)).join(", ")}). Inputs are numbered
Image 1, Image 2, ... in flag order. Name each role: edit target, subject, style
or composition reference. References need not be edit targets.

Sessions
--session NAME keeps a conversation for consistent characters and style: each call
sees every earlier image of that session, so "the same character, now ..." works
without --from. A new NAME starts a new conversation.
- One call can ask for several images; they are saved as PATH-1.png, PATH-2.png, ...
- Sessions make PNGs only. For a GIF of a session's character, pass its saved PNG
  to a call without --session using --from.
- A chat model (--model, default ${DEFAULT_MODEL}) rewrites the prompt before drawing.
  That helps consistency but the prompt is no longer sent unchanged: state what
  must stay the same, and use a call without --session for exact prompt control.
- Start with a plain reference image of the subject (full body, plain background),
  then ask for scenes. --from still works, to bring outside images into a session.
- Size and quality are chosen per image and vary between calls of one session.
- Each generated or referenced image is uploaded to the ChatGPT account's file
  store and cited by id in later calls. Nothing deletes those uploads.
- The transcript is ~/.config/oai-cli/sessions/NAME.json; delete it to end the
  session. If a session stops working because old uploads expired, start a new
  NAME and pass the saved PNGs with --from.
- Slower than a single image: allow about 30 seconds per image.

Prompting guidance (optional scaffolding, not a required form or model schema):
- Describe scene/backdrop, subject, key details, constraints, then intended use.
- For complex requests, use short labeled lines; omit unhelpful fields.
- Preserve detailed user requirements without inventing extra creative requirements.
- For edits, say what changes and what stays; repeat invariants when iterating.
- Quote required image text verbatim; specify placement and typography.
- Ask for aspect ratio/composition in the prompt: there is no size or quality
  setting, and exact dimensions are not guaranteed. Nothing is resized or cropped.

Use only the lines that help:
Use case: <type of image>
Asset type: <where it will be used>
Primary request: <main goal>
Input images: <Image 1: role; Image 2: role>
Scene/backdrop: <setting>
Subject: <main subject>
Style/medium: <photo, illustration, 3D, etc.>
Composition/framing: <viewpoint, placement, aspect ratio>
Lighting/mood: <lighting>
Text (verbatim): "<exact text>"
Constraints: <what must stay or must happen>
Avoid: <specific unwanted elements>

Example session:
oai image --session courier 'Character sheet: a young courier with short teal hair, yellow raincoat, round glasses, red satchel. Full body, front view, plain white background, flat vector.' --out sheet.png
oai image --session courier 'The same courier cycling through a rainy street at night. Keep face, hair, outfit and colors unchanged. Wide landscape.' --out street.png

Example with two inputs:
oai image 'Image 1: edit target. Image 2: style reference. Apply Image 2 coloring to Image 1; keep its subject and framing unchanged.' --from base.png --from style.jpg --out result.png

The result is a saved path, not a displayed picture. Inspect subject, composition,
text and invariants, then iterate with one targeted change.`;

export interface ImageRequest {
  prompt: string;
  out: string;
  /** Reference images; the prompt refers to them as Image 1, Image 2, ... in this order. */
  from: string[];
  transparent: boolean;
  /** GIF frame count and per-frame duration; only for a .gif `out`. */
  frames?: number;
  frameMs?: number;
  timeoutSeconds: number;
}

export const isGif = (out: string): boolean => extname(out).toLowerCase() === ".gif";

export async function readReference(path: string): Promise<{ mime: string; bytes: Buffer }> {
  const mime = MIME[extname(path).toLowerCase()];
  if (!mime) throw new Error(`image failed: ${path} is not a png, jpg, webp or gif.`);
  const bytes = await readFile(path).catch(() => undefined);
  if (!bytes) throw new Error(`image failed: cannot read ${path}.`);
  return { mime, bytes };
}

function checkRange(flag: string, value: number | undefined, { min, max }: { min: number; max: number }): void {
  if (value !== undefined && !(Number.isInteger(value) && value >= min && value <= max)) {
    throw new Error(`image failed: ${flag} needs a whole number from ${min} to ${max}.`);
  }
}

/** Rejects a request before it is paid for: bad extension or GIF settings, existing output, too many references. */
export function checkRequest({ out, from, frames, frameMs }: ImageRequest): void {
  if (!OUTPUTS[extname(out).toLowerCase()]) throw new Error("image failed: --out needs a .png or .gif extension.");
  if (!isGif(out) && (frames !== undefined || frameMs !== undefined)) {
    throw new Error("image failed: --frames and --frame-ms make a GIF; give --out a .gif extension.");
  }
  checkRange("--frames", frames, FRAMES);
  checkRange("--frame-ms", frameMs, FRAME_MS);
  if (existsSync(out)) throw new Error(`image failed: ${out} already exists.`);
  if (from.length > MAX_REFERENCES) throw new Error(`image failed: --from accepts up to ${MAX_REFERENCES} images.`);
}

/** Width and height of image bytes in the format `out` names; throws when the data is not that format. */
export function imageSize(out: string, bytes: Buffer): [number, number] {
  const format = OUTPUTS[extname(out).toLowerCase()]!;
  if (bytes.length < 24 || !bytes.subarray(0, format.signature.length).equals(format.signature)) {
    throw new Error(`image failed: the provider returned invalid ${format.name} data.`);
  }
  return format.size(bytes);
}

/** Validate and write one base64 image without overwriting; returns the line shown to the user. */
export async function saveImage(out: string, data: string): Promise<{ bytes: Buffer; line: string }> {
  const bytes = Buffer.from(data, "base64");
  const [width, height] = imageSize(out, bytes);
  await mkdir(dirname(resolve(out)), { recursive: true });
  await writeFile(out, bytes, { flag: "wx" });
  return { bytes, line: `Wrote ${out}, ${width}x${height}, ${bytes.byteLength} bytes.` };
}

/** Every base64 image in the Codex Images JSON, or in a Responses stream, in output order. */
export function collectImages(payload: string): string[] {
  const found: string[] = [];
  let output: unknown[] = [];
  try {
    const json = JSON.parse(payload) as { data?: unknown } | null;
    if (Array.isArray(json?.data)) output = json.data;
  } catch { output = finalOutput(payload).output; }
  for (const item of output as Array<{ type?: unknown; result?: unknown; b64_json?: unknown } | null>) {
    const result = item?.type === "image_generation_call" ? item.result : item?.b64_json;
    if (typeof result !== "string") continue;
    const data = /^data:image\/[a-z0-9.+-]+;base64,(.+)$/iu.exec(result)?.[1] ?? result;
    // A short partial is not a generated image.
    if (data.length > 100 && /^[A-Za-z0-9+/=]+$/u.test(data)) found.push(data);
  }
  return found;
}

/** Generate, or edit when references are given, and save one PNG or GIF. Never overwrites. */
export async function generateImage(request: ImageRequest): Promise<string> {
  checkRequest(request);
  const images = await Promise.all(request.from.map(async path => {
    const { mime, bytes } = await readReference(path);
    return { image_url: `data:${mime};base64,${bytes.toString("base64")}` };
  }));
  const [data] = collectImages(await post("image", `/codex/images/${images.length ? "edits" : "generations"}`, {
    model: MODEL,
    prompt: request.prompt,
    background: request.transparent ? "transparent" : "auto",
    quality: "auto",
    ...(images.length ? { images } : {}),
    ...(isGif(request.out)
      ? { output_format: "gif", frame_count: request.frames, frame_duration_ms: request.frameMs } : {}),
  }, request.timeoutSeconds, "application/json"));
  if (!data) throw new Error("image failed: the provider returned no image.");
  return (await saveImage(request.out, data)).line;
}
