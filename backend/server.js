import express from "express";
import cors from "cors";
import multer from "multer";
import fs from "fs/promises";
import { spawn } from "child_process";

console.log("SERVER VERSION: 2026-11-23");
const app = express();

const allowedOrigins = (process.env.FRONTEND_URL || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins.length > 0 ? allowedOrigins : "*",
  })
);
app.use(express.json());

await fs.mkdir("uploads", { recursive: true });

const upload = multer({
  dest: "uploads/",
  limits: {
    fileSize: 50 * 1024 * 1024, // 50 MB max audio upload
  },
});

const PYTHON_BIN = process.env.PYTHON_PATH || "python";

// Node -> Python Whisper connection
function runWhisper(filePath) {
  return new Promise((resolve, reject) => {
    const python = spawn(PYTHON_BIN, [
      "./whisper-service/transcribe.py",
      filePath,
    ]);

    let output = "";

    python.stdout.on("data", (data) => {
      output += data.toString();
    });

    python.stderr.on("data", (data) => {
      console.error("Whisper error:", data.toString());
    });

    python.on("close", (code) => {
      if (code === 0) {
        try {
          resolve(JSON.parse(output));
        } catch (err) {
          reject("Invalid JSON from Whisper");
        }
      } else {
        reject("Whisper process failed");
      }
    });
  });
}

app.get("/", (req, res) => {
  res.json({ status: "ok", service: "speakai-backend" });
});

app.get("/health", (req, res) => {
  res.json({ status: "ok", service: "speakai-backend" });
});

app.post(
  "/api/speech/upload",
  upload.single("audio"),
  async (req, res) => {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        error: "No audio file provided",
      });
    }

    try {
      console.log("Audio received:", req.file.originalname, req.file.path);

      const result = await runWhisper(req.file.path);

      res.json({
        success: true,
        transcript: result.transcript || "",
        language: result.language || "en",
        duration: Number(result.duration) || 0,
        words:
          Number(result.words) ||
          (result.transcript
            ? result.transcript.trim().split(/\s+/).filter(Boolean).length
            : 0),
      });
    } catch (error) {
      console.error(error);

      res.status(500).json({
        success: false,
        error: error.toString(),
      });
    } finally {
      await fs.unlink(req.file.path).catch(() => {});
    }
  }
);

const PORT = process.env.PORT || 5000;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on port ${PORT}`);
});