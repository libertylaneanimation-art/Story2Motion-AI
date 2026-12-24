
const express = require("express");
const cors = require("cors");

const app = express();

app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
  res.json({
    project: "Story2Motion AI",
    status: "Backend is running!",
    version: "1.0"
  });
});

app.post("/api/story-scenes", (req, res) => {
  const { story } = req.body;

  if (!story || !story.trim()) {
    return res.status(400).json({
      error: "Please enter a story"
    });
  }

  const scenes = story
    .split(/[.!?।\n]+/)
    .filter(scene => scene.trim())
    .map((scene, index) => ({
      scene: index + 1,
      text: scene.trim(),
      status: "ready"
    }));

  res.json({
    success: true,
    project: "Story2Motion AI",
    totalScenes: scenes.length,
    scenes: scenes,
    message: "Scenes created successfully"
  });
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log("Story2Motion AI Backend running on port " + PORT);
});
