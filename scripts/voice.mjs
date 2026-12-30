// npm run voice [classic|foldaway]: records every line of Odile's that is new or changed into
// public/voice. Uses ElevenLabs when .env.local has ELEVENLABS_API_KEY (ELEVENLABS_VOICE_ID picks
// another voice), otherwise Gemini with GEMINI_API_KEY. Needs ffmpeg on the PATH.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { GoogleGenAI } from "@google/genai";
import { createServer } from "vite";
import { flatten } from "./flat.mjs";

const { ELEVENLABS_API_KEY, GEMINI_API_KEY } = process.env;
if (!ELEVENLABS_API_KEY && !GEMINI_API_KEY)
  throw new Error("Put ELEVENLABS_API_KEY or GEMINI_API_KEY in .env.local");

const HOW = {
  classic:
    "the synthetic voice of a laboratory computer that reads announcements: a young woman, neutral accent, completely level pitch, no emotion at all, every syllable clear and evenly spaced, a short exact pause after each sentence",
  foldaway:
    "a tired and kind postal dispatcher on a desk intercom: a woman in her fifties with a soft British accent, dry humour, close to the microphone, unhurried",
};
const GEMINI = {
  model: "gemini-3.8-flash-tts",
  voice: { classic: "Kore", foldaway: "Vindemiatrix" },
};
const ELEVEN = {
  model: "eleven_v3",
  voice: process.env.ELEVENLABS_VOICE_ID ?? "Xb7hH8MSUJpSbSDYk0k2",
};

async function eleven(text) {
  const r = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${ELEVEN.voice}?output_format=mp3_44100_128`,
    {
      method: "POST",
      headers: { "xi-api-key": ELEVENLABS_API_KEY, "content-type": "application/json" },
      body: JSON.stringify({ text, model_id: ELEVEN.model }),
    },
  );
  if (!r.ok) throw new Error(`ElevenLabs ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return Buffer.from(await r.arrayBuffer());
}

const ai =
  GEMINI_API_KEY &&
  new GoogleGenAI({ apiKey: GEMINI_API_KEY, httpOptions: { apiVersion: "v1beta" } });
async function gemini(text, style) {
  const annotations = [{ type: "speech_metadata", style: HOW[style] }];
  const r = await ai.interactions.create({
    model: GEMINI.model,
    input: [{ type: "user_input", content: [{ type: "text", text, annotations }] }],
    response_format: { type: "audio" },
    generation_config: { speech_config: [{ voice: GEMINI.voice[style] }] },
  });
  if (!r.output_audio?.data) throw new Error("Gemini sent no audio");
  return Buffer.from(r.output_audio.data, "base64");
}

const ffmpeg = (input, args) =>
  new Promise((done, fail) => {
    const p = spawn("ffmpeg", ["-y", "-loglevel", "error", ...args]);
    const out = [];
    p.stdout.on("data", (d) => out.push(d));
    p.stderr.on("data", (d) => process.stderr.write(d));
    p.on("close", (code) => (code ? fail(new Error("ffmpeg failed")) : done(Buffer.concat(out))));
    p.stdin.end(input);
  });

/** The classic Odile is a computer: her pitch moves in steps (see flat.mjs). */
async function machine(audio) {
  const raw = ["-ar", "24000", "-ac", "1", "-f", "f32le"];
  const pcm = await ffmpeg(audio, ["-i", "pipe:0", ...raw, "pipe:1"]);
  const x = new Float32Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length));
  return ffmpeg(Buffer.from(flatten(x, 24000).buffer), [...raw, "-i", "pipe:0", "-f", "wav", "pipe:1"]); // prettier-ignore
}

/** Trims the silence at both ends, evens out the loudness, writes a small mono mp3. */
function encode(audio, file) {
  const cut = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05";
  const chain = `${cut},areverse,${cut},areverse,loudnorm=I=-18:TP=-2:LRA=7`;
  const out = ["-af", chain, "-ar", "44100", "-ac", "1", "-b:a", "64k", file];
  return ffmpeg(audio, ["-i", "pipe:0", ...out]);
}

const server = await createServer({ server: { middlewareMode: true }, logLevel: "error" });
const { allLines } = await server.ssrLoadModule("/src/script.ts");
await server.close();

const dir = "public/voice";
const index = JSON.parse(await readFile(`${dir}/index.json`, "utf8").catch(() => "{}"));
const speaker = ELEVENLABS_API_KEY ? ELEVEN : GEMINI;
const keyOf = (l) => {
  const style = l.id.split("/")[0];
  const made = [l.text, speaker, HOW[style], ...(style === "classic" ? ["flat 1"] : [])];
  return createHash("sha1").update(JSON.stringify(made)).digest("hex").slice(0, 10);
};
const save = () =>
  writeFile(`${dir}/index.json`, `${JSON.stringify(index, Object.keys(index).sort(), 2)}\n`);
await mkdir(dir, { recursive: true });

const lines = allLines();
for (const id of Object.keys(index))
  if (!lines.some((l) => l.id === id)) {
    await rm(`${dir}/${id}.mp3`, { force: true });
    delete index[id];
  }
const only = process.argv[2];
const todo = lines.filter((l) => index[l.id] !== keyOf(l) && (!only || l.id.startsWith(only)));
console.log(`${todo.length} of ${lines.length} lines to record, with ${speaker.model}`);
let failed = 0;
const worker = async () => {
  for (let l = todo.shift(); l; l = todo.shift()) {
    const style = l.id.split("/")[0];
    for (let turn = 0; ; turn++) {
      try {
        const file = `${dir}/${l.id}.mp3`;
        await mkdir(dirname(file), { recursive: true });
        const said = await (ELEVENLABS_API_KEY ? eleven(l.text) : gemini(l.text, style));
        await encode(style === "classic" ? await machine(said) : said, file);
        index[l.id] = keyOf(l);
        await save();
        console.log(l.id);
        break;
      } catch (e) {
        if (turn < 4) await new Promise((r) => setTimeout(r, 4000 * 2 ** turn));
        else {
          failed++;
          console.error(`${l.id}: ${String(e.message).slice(0, 300)}`);
          break;
        }
      }
    }
  }
};
await Promise.all([1, 2, 3, 4].map(worker));
if (failed) {
  console.error(`${failed} lines failed. Run the command again to record only those.`);
  process.exitCode = 1;
}
