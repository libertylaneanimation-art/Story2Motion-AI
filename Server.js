
const express = require("express");
const cors = require("cors");
const path = require("path");

const app = express();

app.use(cors());
app.use(express.json({ limit: "5mb" }));

// Website frontend
app.use(express.static(__dirname));

// Backend health check
app.get("/api/health", (req, res) => {
  res.json({
    project: "Story2Motion AI",
    status: "Backend is running!",
    version: "1.1"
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

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log("Story2Motion AI running on port " + PORT);
});
