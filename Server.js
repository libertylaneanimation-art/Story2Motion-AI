
const express = require("express");
const cors = require("cors");

const app = express();

app.use(cors());
app.use(express.json({ limit: "5mb" }));

const SARVAM_TTS_ENDPOINT = "https://api.sarvam.ai/text-to-speech";
const SARVAM_TTS_MODEL = "bulbul:v4-flash";
const SARVAM_MAX_TEXT_LENGTH = 2500;
const MAX_VOICEOVER_LENGTH = 25000;
const SARVAM_SPEAKERS = {
  "hi-IN": "aparna_hi_customer",
  "en-IN": "simran_en_customer"
};

function getSarvamApiKey() {
  return typeof process.env.SARVAM_API_KEY === "string"
    ? process.env.SARVAM_API_KEY.trim()
    : "";
}

function getSarvamEnvironmentStatus() {
  const value = process.env.SARVAM_API_KEY;
  return {
    present: typeof value === "string",
    length: typeof value === "string" ? value.length : 0,
    configured: typeof value === "string" && Boolean(value.trim())
  };
}

// Website frontend
app.use(express.static(__dirname));

// Backend health check
app.get("/api/health", (req, res) => {
  const voiceEnvironment = getSarvamEnvironmentStatus();
  res.json({
    project: "Story2Motion AI",
    status: "Backend is running!",
    version: "1.1",
    voiceConfigured: voiceEnvironment.configured,
    voiceEnvironment: {
      variable: "SARVAM_API_KEY",
      present: voiceEnvironment.present,
      length: voiceEnvironment.length
    }
  });
});

// Generate story scenes
app.post("/api/story-scenes", (req, res) => {
  const { story, language, style, format } = req.body;

  if (!story || !story.trim()) {
    return res.status(400).json({
      success: false,
      error: "Please enter a story"
    });
  }

  const parts = story
    .split(/[.!?।\n]+/)
    .filter(scene => scene.trim());

  const scenes = parts.map((part, index) => ({
    scene: index + 1,
    text: part.trim(),
    language: language || "Hindi",
    style: style || "Cinematic Realistic",
    format: format || "9:16",
    imagePrompt: `Create a ${style || "Cinematic Realistic"} visual for this scene: ${part.trim()}`,
    videoPrompt: `Animate this scene naturally: ${part.trim()}`,
    status: "ready"
  }));

  res.json({
    success: true,
    project: "Story2Motion AI",
    totalScenes: scenes.length,
    scenes,
    message: "All scenes created successfully"
  });
});

function getVoiceRequest(body) {
  const text = typeof body.text === "string" ? body.text.trim() : "";
  const languageCode = body.languageCode;

  if (!text) {
    const error = new Error("Please provide text to turn into audio.");
    error.statusCode = 400;
    throw error;
  }

  if (!SARVAM_SPEAKERS[languageCode]) {
    const error = new Error("Choose Hindi or English for the voice language.");
    error.statusCode = 400;
    throw error;
  }

  if (Array.from(text).length > MAX_VOICEOVER_LENGTH) {
    const error = new Error("The text is too long. Please keep it under 25,000 characters.");
    error.statusCode = 400;
    throw error;
  }

  return { text, languageCode };
}

function splitText(text) {
  const remaining = Array.from(text);
  const chunks = [];

  while (remaining.length > SARVAM_MAX_TEXT_LENGTH) {
    let splitAt = SARVAM_MAX_TEXT_LENGTH;
    while (splitAt > 0 && !/\s/u.test(remaining[splitAt])) {
      splitAt--;
    }

    if (splitAt === 0) {
      splitAt = SARVAM_MAX_TEXT_LENGTH;
    }

    chunks.push(remaining.splice(0, splitAt).join("").trim());
    while (remaining.length && /\s/u.test(remaining[0])) {
      remaining.shift();
    }
  }

  if (remaining.length) {
    chunks.push(remaining.join("").trim());
  }

  return chunks.filter(Boolean);
}

function readWavChunks(wav) {
  if (
    wav.length < 44 ||
    wav.toString("ascii", 0, 4) !== "RIFF" ||
    wav.toString("ascii", 8, 12) !== "WAVE"
  ) {
    throw new Error("Sarvam returned audio in an unsupported format.");
  }

  let formatChunk;
  let audioData;
  let offset = 12;

  while (offset + 8 <= wav.length) {
    const chunkName = wav.toString("ascii", offset, offset + 4);
    const chunkLength = wav.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;
    const chunkEnd = chunkStart + chunkLength;

    if (chunkEnd > wav.length) {
      throw new Error("Sarvam returned an incomplete audio file.");
    }

    if (chunkName === "fmt ") {
      formatChunk = wav.subarray(offset, chunkEnd + (chunkLength % 2));
    } else if (chunkName === "data") {
      audioData = wav.subarray(chunkStart, chunkEnd);
    }

    offset = chunkEnd + (chunkLength % 2);
  }

  if (!formatChunk || !audioData) {
    throw new Error("Sarvam returned an invalid WAV audio file.");
  }

  return { formatChunk, audioData };
}

function combineWavFiles(wavFiles) {
  const parsed = wavFiles.map(readWavChunks);
  if (parsed.length === 1) {
    return wavFiles[0];
  }

  const formatChunk = parsed[0].formatChunk;

  if (parsed.some(chunk => !chunk.formatChunk.equals(formatChunk))) {
    throw new Error("Sarvam returned audio with incompatible WAV formats.");
  }

  const audioLength = parsed.reduce((total, chunk) => total + chunk.audioData.length, 0);
  const wav = Buffer.alloc(12 + formatChunk.length + 8 + audioLength + (audioLength % 2));
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVE", 8);
  formatChunk.copy(wav, 12);

  const dataHeaderOffset = 12 + formatChunk.length;
  wav.write("data", dataHeaderOffset);
  wav.writeUInt32LE(audioLength, dataHeaderOffset + 4);

  let audioOffset = dataHeaderOffset + 8;
  for (const chunk of parsed) {
    chunk.audioData.copy(wav, audioOffset);
    audioOffset += chunk.audioData.length;
  }

  return wav;
}

async function requestSarvamAudio(text, languageCode) {
  const apiKey = getSarvamApiKey();
  if (!apiKey) {
    const error = new Error("Voice generation is not configured on the server.");
    error.statusCode = 503;
    throw error;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60000);

  try {
    const response = await fetch(SARVAM_TTS_ENDPOINT, {
      method: "POST",
      headers: {
        "api-subscription-key": apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        text,
        language_code: languageCode,
        model: SARVAM_TTS_MODEL,
        speaker: SARVAM_SPEAKERS[languageCode],
        speech_sample_rate: 24000,
        enable_preprocessing: true
      }),
      signal: controller.signal
    });

    const responseText = await response.text();
    let data;
    try {
      data = JSON.parse(responseText);
    } catch {
      data = null;
    }

    if (!response.ok) {
      const providerMessage =
        data?.message || data?.error?.message || data?.error;
      const message = typeof providerMessage === "string"
        ? providerMessage.slice(0, 400)
        : `Sarvam returned HTTP ${response.status}.`;
      const error = new Error(`Voice generation failed: ${message}`);
      error.statusCode = 502;
      throw error;
    }

    const audioBase64 = data?.audios?.[0];
    if (typeof audioBase64 !== "string" || !audioBase64) {
      throw new Error("Sarvam did not return audio. Please try again.");
    }

    return Buffer.from(audioBase64, "base64");
  } finally {
    clearTimeout(timeout);
  }
}

async function generateWav(text, languageCode) {
  const chunks = splitText(text);
  const audioFiles = [];

  for (const chunk of chunks) {
    audioFiles.push(await requestSarvamAudio(chunk, languageCode));
  }

  return combineWavFiles(audioFiles);
}

function sendVoiceError(res, error) {
  const statusCode = error.statusCode || 502;
  if (statusCode >= 500) {
    console.error("Sarvam voice generation error:", error.message);
  }
  return res.status(statusCode).json({
    success: false,
    error: error.message || "Voice generation failed. Please try again."
  });
}

app.post("/api/scene-voice", async (req, res) => {
  try {
    const { text, languageCode } = getVoiceRequest(req.body);
    const wav = await generateWav(text, languageCode);
    res.type("audio/wav").send(wav);
  } catch (error) {
    sendVoiceError(res, error);
  }
});

app.post("/api/story-voiceover", async (req, res) => {
  try {
    const { text, languageCode } = getVoiceRequest(req.body);
    const wav = await generateWav(text, languageCode);
    res.type("audio/wav").send(wav);
  } catch (error) {
    sendVoiceError(res, error);
  }
});

const PORT = process.env.PORT || 3000;

if (require.main === module) {
  app.listen(PORT, () => {
    console.log("Story2Motion AI running on port " + PORT);
    const voiceEnvironment = getSarvamEnvironmentStatus();
    console.info("Sarvam voice environment:", {
      variable: "SARVAM_API_KEY",
      present: voiceEnvironment.present,
      length: voiceEnvironment.length,
      configured: voiceEnvironment.configured
    });
  });
}

module.exports = app;
