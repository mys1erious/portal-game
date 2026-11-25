// Sends a recorded bot run to Gemini and prints what looks wrong, with timestamps.
// Usage: node --env-file=.env.local scripts/review-video.mjs <video.webm> "<what the bot does>"
import { GoogleGenAI, createPartFromUri } from "@google/genai";

const [file, story] = process.argv.slice(2);
if (!file || !story) throw new Error('usage: review-video.mjs <video.webm> "<what the bot does>"');
if (!process.env.GEMINI_API_KEY)
  throw new Error("GEMINI_API_KEY missing (run with --env-file=.env.local)");

const MODEL = "gemini-3.1-pro-preview";
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, apiVersion: "v1beta" }); // preview models live on v1beta;

let up = await ai.files.upload({ file, config: { mimeType: "video/webm" } });
while (up.state === "PROCESSING") {
  await new Promise((r) => setTimeout(r, 2000));
  up = await ai.files.get({ name: up.name });
}
if (up.state !== "ACTIVE") throw new Error(`upload failed: ${up.state}`);

const prompt = `You are QA for a first-person portal puzzle game (three.js, grey-box art).
Rules: two linked portals, blue and orange; walking into one comes out of the other, both ways;
the view inside a portal shows what is beyond the other portal; one portal alone is a solid oval.
In this clip an automated bot: ${story}
Watch the whole clip. List only real problems a player would notice: rendering glitches (black or
flickering frames, wrong view through a portal, z-fighting, things visible that should be hidden),
movement problems (stuck, jitter, sliding, falling through floors), and confusing moments.
For each: timestamp (mm:ss), what you see, how bad (high/medium/low). If nothing is wrong, say so.
Do not comment on the plain grey-box art style. Be concise.`;

const res = await ai.models.generateContent({
  model: MODEL,
  contents: [createPartFromUri(up.uri, up.mimeType), prompt],
});
console.log(res.text);
await ai.files.delete({ name: up.name });
